"""Exercise real HA HTTP, resource collections and native storage in CI."""

import hashlib
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.components.lovelace.dashboard import LovelaceStorage
from homeassistant.components.lovelace.resources import ResourceStorageCollection, ResourceYAMLCollection
from homeassistant.config_entries import SOURCE_IGNORE, SOURCE_USER, ConfigEntryDisabler
from homeassistant.helpers.storage import Store
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.petkit_ble import async_remove_entry, async_setup, async_setup_entry
from custom_components.petkit_ble.const import DOMAIN
from custom_components.petkit_ble.frontend import (
    ASSET_PATH,
    CARD_URL,
    CARD_VERSION,
    DATA_FRONTEND,
    RESOURCE_URL,
    STORAGE_KEY,
    STORAGE_VERSION,
    async_remove_frontend_resource,
    async_setup_frontend,
)


@pytest.fixture
async def resource_url(hass):
    """Expected URL identifies the real packaged bytes without reading on the event loop."""
    digest = await hass.async_add_executor_job(lambda: hashlib.sha256(ASSET_PATH.read_bytes()).hexdigest())
    return f"{RESOURCE_URL}&h={digest}"


def storage_resources(hass):
    """Use the actual HA collection, not a stand-in resource dictionary."""
    resources = ResourceStorageCollection(hass, LovelaceStorage(hass, None))
    hass.data["lovelace"] = SimpleNamespace(resources=resources, resource_mode="storage")
    return resources


async def test_headless_and_old_http_do_not_block_ble_setup(hass):
    """Optional frontend support must preserve setup without a modern HTTP API."""
    assert await async_setup(hass, {}) is True
    assert DATA_FRONTEND not in hass.data
    hass.http = SimpleNamespace()
    assert await async_setup(hass, {}) is True
    assert DATA_FRONTEND not in hass.data


async def test_native_http_serves_exact_bundle_once(hass, hass_client, resource_url):
    """The real HTTP server returns the packaged module without a long cache TTL."""
    assert await async_setup_component(hass, "http", {})
    await async_setup_frontend(hass)
    await async_setup_frontend(hass)
    client = await hass_client()
    response = await client.get(resource_url)
    assert response.status == 200
    assert "javascript" in response.content_type
    assert await response.text() == await hass.async_add_executor_job(ASSET_PATH.read_text)
    assert "max-age=2678400" not in response.headers.get("Cache-Control", "")
    manual = await client.get(RESOURCE_URL)
    assert manual.status == 200  # Existing stable YAML URLs remain compatible.


async def test_missing_bundle_skips_route_and_resource_and_can_recover(hass, tmp_path, caplog, resource_url):
    """An unbuilt source checkout cannot inject a broken module into every dashboard."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    with (
        patch("custom_components.petkit_ble.frontend.ASSET_PATH", tmp_path / "missing.js"),
        patch.object(hass.http, "async_register_static_paths", AsyncMock()) as register,
    ):
        await async_setup_frontend(hass)
        await async_setup_frontend(hass)
    register.assert_not_awaited()
    assert resources.async_items() == []
    assert not hass.data[DATA_FRONTEND].static_registered
    assert caplog.text.count("Petkit BLE card bundle is missing") == 1
    assert await Store(hass, STORAGE_VERSION, STORAGE_KEY).async_load() is None
    await async_setup_frontend(hass)
    assert [item["url"] for item in resources.async_items()] == [resource_url]


async def test_storage_create_reload_upgrade_and_remove(hass, resource_url):
    """Owned resources are idempotent and upgrade in place through native APIs."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    first = resources.async_items()
    assert len(first) == 1
    resource_id = first[0]["id"]
    assert first[0]["url"] == resource_url
    assert first[0]["type"] == "module"

    await async_setup_frontend(hass)
    assert [item["id"] for item in resources.async_items()] == [resource_id]
    await resources.async_update_item(resource_id, {"url": CARD_URL + "?v=old"})
    await async_setup_frontend(hass)
    assert resources.async_items()[0]["url"] == resource_url
    assert resources.async_items()[0]["id"] == resource_id

    await async_remove_frontend_resource(hass)
    assert resources.async_items() == []
    assert hass.data[DATA_FRONTEND].static_registered
    # Re-adding an entry in the same HA process can restore the resource.
    await async_setup_frontend(hass)
    assert len(resources.async_items()) == 1


async def test_yaml_resource_mode_is_never_modified(hass):
    """A storage dashboard can still have resource_mode: yaml."""
    assert await async_setup_component(hass, "http", {})
    original = [{"url": "/local/other.js", "type": "module"}]
    resources = ResourceYAMLCollection(original.copy())
    hass.data["lovelace"] = SimpleNamespace(resources=resources, resource_mode="yaml", mode="storage")
    await async_setup_frontend(hass)
    await async_remove_frontend_resource(hass)
    assert resources.async_items() == original
    assert await Store(hass, STORAGE_VERSION, STORAGE_KEY).async_load() is None


async def test_manual_resource_and_external_urls_remain_user_owned(hass):
    """Never take ownership of a resource the user created."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    manual = await resources.async_create_item({"url": CARD_URL + "?custom=1", "res_type": "module"})
    external = await resources.async_create_item({"url": "https://example.com" + CARD_URL, "res_type": "module"})
    await async_setup_frontend(hass)
    await async_remove_frontend_resource(hass)
    assert {item["id"] for item in resources.async_items()} == {manual["id"], external["id"]}
    assert await Store(hass, STORAGE_VERSION, STORAGE_KEY).async_load() is None


async def test_changed_owned_resource_is_preserved(hass):
    """A user changing a managed resource's URL releases it from our cleanup."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    resource_id = resources.async_items()[0]["id"]
    await resources.async_update_item(resource_id, {"url": "/local/user-choice.js"})
    await async_remove_frontend_resource(hass)
    assert resources.async_items()[0]["url"] == "/local/user-choice.js"


async def test_removing_one_device_keeps_shared_resource(hass):
    """A resource belongs to the integration, not the first loaded device."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    first = SimpleNamespace(entry_id="first")
    other = SimpleNamespace(entry_id="other")
    with patch.object(hass.config_entries, "async_entries", return_value=[first, other]):
        await async_remove_entry(hass, first)
    assert len(resources.async_items()) == 1
    with patch.object(hass.config_entries, "async_entries", return_value=[first]):
        await async_remove_entry(hass, first)
    assert resources.async_items() == []


async def test_resource_failure_does_not_fail_integration_setup(hass, caplog):
    """An optional dashboard storage failure cannot take the fountain offline."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    with patch.object(resources, "async_create_item", AsyncMock(side_effect=OSError("test storage failure"))):
        assert await async_setup(hass, {}) is True
    assert "optional Petkit BLE card" in caplog.text


async def test_persistent_ownership_survives_lifecycle_state_recreation(hass):
    """A fresh resource collection still recognizes the stored owned ID."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    resource_id = resources.async_items()[0]["id"]
    await resources.store.async_save({"items": resources.async_items()})
    hass.data.pop(DATA_FRONTEND)
    resources = storage_resources(hass)
    # The real HTTP route is covered separately; this seam models a new router.
    with patch.object(hass.http, "async_register_static_paths", AsyncMock()):
        await async_setup_frontend(hass)
    assert [item["id"] for item in resources.async_items()] == [resource_id]
    await async_remove_frontend_resource(hass)
    assert resources.async_items() == []


def test_resource_version_matches_shipped_manifest():
    """An upgrade must change the same cache version used by the built asset."""
    manifest = json.loads((ASSET_PATH.parent.parent / "manifest.json").read_text())
    assert manifest["version"] == CARD_VERSION
    assert f"Petkit BLE card {CARD_VERSION}" in ASSET_PATH.read_text()


@pytest.mark.parametrize(
    ("source", "disabled_by", "keep_resource"),
    [(SOURCE_IGNORE, None, False), (SOURCE_USER, ConfigEntryDisabler.USER, False), (SOURCE_USER, None, True)],
)
async def test_final_resource_counts_only_enabled_configured_devices(hass, source, disabled_by, keep_resource):
    """Use the real entry collection's source/disabled filtering semantics."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    first = MockConfigEntry(domain=DOMAIN, source=SOURCE_USER, data={})
    other = MockConfigEntry(domain=DOMAIN, source=source, disabled_by=disabled_by, data={})
    first.add_to_hass(hass)
    other.add_to_hass(hass)
    await async_remove_entry(hass, first)
    assert bool(resources.async_items()) is keep_resource


@pytest.mark.parametrize("failure", [AttributeError("changed HA API"), TypeError("malformed frontend metadata")])
async def test_unexpected_optional_frontend_failure_does_not_break_entry_setup(hass, caplog, failure):
    """Frontend errors after platform forwarding cannot turn BLE setup into an error."""
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    coordinator = MagicMock()
    coordinator.async_load_persistent_state = AsyncMock()
    coordinator.async_config_entry_first_refresh = AsyncMock()
    hass.data[DATA_FRONTEND] = SimpleNamespace()
    with (
        patch("custom_components.petkit_ble.frontend.async_setup_frontend", AsyncMock(side_effect=failure)),
        patch("custom_components.petkit_ble._apply_debug_option", AsyncMock()),
        patch("custom_components.petkit_ble.PetkitBleCoordinator", return_value=coordinator),
        patch.object(hass.config_entries, "async_forward_entry_setups", AsyncMock()) as forward,
    ):
        assert await async_setup(hass, {}) is True
        assert await async_setup_entry(hass, entry) is True
    forward.assert_awaited_once()
    assert entry.runtime_data is coordinator
    assert "optional Petkit BLE card" in caplog.text


async def test_actual_lovelace_component_registers_the_packaged_resource(hass, resource_url):
    """Exercise the production LovelaceData layout, not only collection-level seams."""
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup(hass, {}) is True
    resources = hass.data["lovelace"].resources
    assert isinstance(resources, ResourceStorageCollection)
    assert [item["url"] for item in resources.async_items()] == [resource_url]


async def test_entry_setup_restores_resource_after_final_removal(hass, resource_url):
    """Re-adding a BLE entry in the same HA process traverses the real frontend hook."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    await async_setup_frontend(hass)
    await async_remove_frontend_resource(hass)
    assert resources.async_items() == []
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    coordinator = MagicMock()
    coordinator.async_load_persistent_state = AsyncMock()
    coordinator.async_config_entry_first_refresh = AsyncMock()
    with (
        patch("custom_components.petkit_ble._apply_debug_option", AsyncMock()),
        patch("custom_components.petkit_ble.PetkitBleCoordinator", return_value=coordinator),
        patch.object(hass.config_entries, "async_forward_entry_setups", AsyncMock()),
    ):
        assert await async_setup_entry(hass, entry) is True
    assert [item["url"] for item in resources.async_items()] == [resource_url]


async def test_new_bundle_changes_auto_cache_key_without_a_version_bump(hass, hass_client, tmp_path):
    """Same-version beta bytes cannot reuse the previous automatically managed URL."""
    assert await async_setup_component(hass, "http", {})
    resources = storage_resources(hass)
    asset = tmp_path / "card.js"
    await hass.async_add_executor_job(asset.write_text, "// first synthetic module\n")
    with patch("custom_components.petkit_ble.frontend.ASSET_PATH", asset):
        await async_setup_frontend(hass)
        first = resources.async_items()[0].copy()
        await hass.async_add_executor_job(asset.write_text, "// second synthetic module\n")
        await async_setup_frontend(hass)
    updated = resources.async_items()[0]
    assert updated["id"] == first["id"]
    assert updated["url"] != first["url"]
    assert updated["url"].startswith(RESOURCE_URL + "&h=")
    client = await hass_client()
    response = await client.get(updated["url"])
    assert response.status == 200
    assert await response.text() == "// second synthetic module\n"
