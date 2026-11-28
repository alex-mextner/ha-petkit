"""An unavailable retry must not finish setup without a verified secret."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest


class _FlowBase:
    """Return ordinary flow results instead of the suite's MagicMock base."""

    def __init_subclass__(cls, **kwargs):
        pass

    def async_show_form(self, **kwargs):
        return {"type": "form", **kwargs}

    def async_create_entry(self, **kwargs):
        return {"type": "create_entry", **kwargs}


@pytest.mark.asyncio
async def test_identity_timeout_then_unavailable_retry_keeps_setup_open(monkeypatch):
    """A retry after CMD 213 timeout cannot create a secretless entry."""
    monkeypatch.setattr(sys.modules["homeassistant.config_entries"], "ConfigFlow", _FlowBase)
    monkeypatch.setattr(sys.modules["homeassistant.config_entries"], "OptionsFlow", _FlowBase)
    path = Path(__file__).resolve().parents[1] / "custom_components/petkit_ble/config_flow.py"
    name = "custom_components.petkit_ble._test_init_retry_flow"
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, name, module)
    spec.loader.exec_module(module)

    # An except clause needs a real exception type, not conftest's MagicMock.
    class MissingCharacteristic(Exception):
        pass

    monkeypatch.setattr(module, "BleakCharacteristicNotFoundError", MissingCharacteristic)
    monkeypatch.setattr(module, "async_ble_device_from_address", MagicMock(side_effect=[object(), None]))
    client = MagicMock(async_check_initialized=AsyncMock(side_effect=RuntimeError("CMD 213 reply missing")))
    monkeypatch.setattr(module, "PetkitBleClient", MagicMock(return_value=client))
    flow = module.PetkitBleConfigFlow()
    flow.hass = object()
    flow._pending_data = {
        module.CONF_ADDRESS: "AA:BB:CC:DD:EE:FF",
        module.CONF_NAME: "Petkit_CTW3_100",
        module.CONF_MODEL: "CTW3",
    }

    first = await flow.async_step_init_device()
    retry = await flow.async_step_init_device({})

    for result in (first, retry):
        assert result["type"] == "form"
        assert result["step_id"] == "init_device"
        assert result["errors"] == {"base": "cannot_connect"}
