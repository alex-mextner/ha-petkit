"""Optional local Lovelace card delivery; no device or Bluetooth operations."""

from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
DATA_FRONTEND = f"{DOMAIN}_frontend"
CARD_VERSION = "1.12.0"
CARD_URL = "/petkit_ble/petkit-ble-card.js"
RESOURCE_URL = f"{CARD_URL}?v={CARD_VERSION}"
ASSET_PATH = Path(__file__).parent / "www" / "petkit-ble-card.js"
STORAGE_KEY = f"{DOMAIN}.frontend"
STORAGE_VERSION = 1


@dataclass
class FrontendState:
    """One static route and one serialized resource operation per HA instance."""

    static_registered: bool = False
    missing_asset_reported: bool = False
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


def _is_card_url(url: str) -> bool:
    """Match our local route without claiming external or unrelated resources."""
    parts = urlsplit(url)
    return not parts.scheme and not parts.netloc and parts.path == CARD_URL


def _resource_collection(hass: HomeAssistant) -> Any:
    """Support both Lovelace dataclass and earlier dictionary layouts."""
    data = hass.data.get("lovelace")
    return data.get("resources") if isinstance(data, dict) else getattr(data, "resources", None)


def _asset_resource_url() -> str | None:
    """Fingerprint the installed bytes in the executor, including same-version betas."""
    if not ASSET_PATH.is_file():
        return None
    digest = hashlib.sha256(ASSET_PATH.read_bytes()).hexdigest()
    return f"{RESOURCE_URL}&h={digest}"


async def _async_register_resource(hass: HomeAssistant, resource_url: str) -> None:
    """Register an owned storage resource; never write a YAML collection."""
    from homeassistant.components.lovelace.resources import ResourceStorageCollection

    resources = _resource_collection(hass)
    if not isinstance(resources, ResourceStorageCollection):
        return

    await resources.async_get_info()
    store = Store[dict[str, str]](hass, STORAGE_VERSION, STORAGE_KEY)
    ownership = await store.async_load() or {}
    resource_id = ownership.get("resource_id")
    items = resources.async_items()
    owned = next((item for item in items if item["id"] == resource_id), None)
    if owned is not None and _is_card_url(owned.get("url", "")):
        if owned.get("url") != resource_url or owned.get("type") != "module":
            await resources.async_update_item(resource_id, {"url": resource_url, "res_type": "module"})
        return

    # An existing manually configured resource remains under the user's control.
    # Do not adopt its ownership or delete it when the last device is removed.
    if any(_is_card_url(item.get("url", "")) for item in items):
        return

    created = await resources.async_create_item({"url": resource_url, "res_type": "module"})
    await store.async_save({"resource_id": created["id"]})


async def async_setup_frontend(hass: HomeAssistant) -> None:
    """Serve and register the card when HA's optional frontend is available.

    Older releases without async static-path registration retain BLE operation.
    The card and resource lifecycle are supported/tested on HA 2026.9.3.
    """
    http = getattr(hass, "http", None)
    if http is None:
        return
    if not hasattr(http, "async_register_static_paths"):
        _LOGGER.info("Bundled Petkit card needs a newer HA HTTP API; BLE operation is unchanged")
        return

    state: FrontendState = hass.data.setdefault(DATA_FRONTEND, FrontendState())
    async with state.lock:
        try:
            resource_url = await hass.async_add_executor_job(_asset_resource_url)
            if resource_url is None:
                if not state.missing_asset_reported:
                    _LOGGER.warning("Petkit BLE card bundle is missing; install the release ZIP or build frontend/")
                    state.missing_asset_reported = True
                return
            state.missing_asset_reported = False
            if not state.static_registered:
                from homeassistant.components.http import StaticPathConfig

                await http.async_register_static_paths(
                    [StaticPathConfig(CARD_URL, str(ASSET_PATH), cache_headers=False)]
                )
                state.static_registered = True
            await _async_register_resource(hass, resource_url)
        except (HomeAssistantError, OSError, ValueError, RuntimeError, ImportError) as err:
            # The dashboard is optional. A resource/storage failure must not
            # prevent the existing BLE entry from loading or being controlled.
            _LOGGER.warning("Could not prepare the optional Petkit BLE card: %s", err)


async def async_remove_frontend_resource(hass: HomeAssistant) -> None:
    """Remove only our owned storage resource after the final entry is deleted.

    Static routes cannot be removed from the running HTTP router. They remain
    until HA restarts. Entry reload/unload never removes a resource.
    """
    from homeassistant.components.lovelace.resources import ResourceStorageCollection

    resources = _resource_collection(hass)
    if not isinstance(resources, ResourceStorageCollection):
        return
    state: FrontendState = hass.data.setdefault(DATA_FRONTEND, FrontendState())
    async with state.lock:
        try:
            store = Store[dict[str, str]](hass, STORAGE_VERSION, STORAGE_KEY)
            ownership = await store.async_load() or {}
            await resources.async_get_info()
            for item in resources.async_items():
                if item["id"] == ownership.get("resource_id") and _is_card_url(item.get("url", "")):
                    await resources.async_delete_item(item["id"])
                    break
            await store.async_remove()
        except (HomeAssistantError, OSError, ValueError, RuntimeError) as err:
            _LOGGER.warning("Could not remove the optional Petkit BLE card resource: %s", err)
