"""Compare the card's declared controls with actual integration entity descriptions."""

import importlib
import re
from pathlib import Path
from types import SimpleNamespace

from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.petkit_ble.ble_client import PetkitFountainData
from custom_components.petkit_ble.const import CONF_ADDRESS, CONF_MODEL, CONF_NAME, DOMAIN


async def test_card_controls_match_actual_ctw3_and_generic_entities(hass):
    """Instantiate platform entities at the BLE boundary without connecting to a device."""
    source = (Path(__file__).resolve().parents[1] / "frontend/src/model.ts").read_text()
    groups = source.split("export const CONTROL_GROUPS = {", 1)[1].split("} as const;", 1)[0]
    controls = set(re.findall(r'"((?:switch|number|select|time|button)\.[a-z0-9_]+)"', groups))
    exclusion_block = source.split("export const EXCLUDED_KEYS = new Set([", 1)[1].split("]);", 1)[0]
    exclusions = set(re.findall(r'"([a-z0-9_]+\.[a-z0-9_]+)"', exclusion_block))
    actual_controls = set()
    recovery_key = "button.initialize_ctw3_settings"
    for model in ("CTW3", "W5"):
        entry = MockConfigEntry(
            domain=DOMAIN,
            data={
                CONF_ADDRESS: "AA:BB:CC:DD:EE:FF",
                CONF_NAME: "Contract fountain",
                CONF_MODEL: model,
            },
        )
        coordinator = SimpleNamespace(hass=hass, config_entry=entry, data=PetkitFountainData(alias=model))
        entry.runtime_data = coordinator
        model_controls = set()
        for platform in ("switch", "number", "select", "time", "button"):
            entities = []
            module = importlib.import_module("custom_components.petkit_ble." + platform)
            await module.async_setup_entry(hass, entry, entities.extend)
            model_controls.update(platform + "." + entity.entity_description.translation_key for entity in entities)
        if model == "CTW3":
            assert recovery_key in model_controls
            assert recovery_key in exclusions
            assert len(model_controls - exclusions) == 14
        actual_controls.update(model_controls - exclusions)
    assert controls == actual_controls
