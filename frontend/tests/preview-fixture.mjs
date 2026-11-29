// SPDX-License-Identifier: MIT
// Generic synthetic CTW3 states shared by the original template and new card.
// These values are examples, never observations or recorded history.
import assert from "node:assert/strict";
import { makeHass } from "./fixture.mjs";

export const UNSUPPORTED_TIME_ENTITIES = [
  "time.petkit_ctw3_100_dnd_end_time",
  "time.petkit_ctw3_100_dnd_start_time",
  "time.petkit_ctw3_100_led_off_time",
  "time.petkit_ctw3_100_led_on_time",
];

const SENSOR_ROWS = [
  ["battery_percent", "64", "%", "battery", "measurement"],
  ["battery_voltage_mv", "3850", "mV", "voltage", "measurement"],
  ["days_since_clean", "3", "d", "duration", "measurement"],
  ["drink_count", "8", null, null, "measurement"],
  ["energy_today", "0.004", "kWh", "energy", "total_increasing"],
  ["energy_today_wh", "4", "Wh"],
  ["filter_days_remaining", "13", "d", "duration", "measurement"],
  ["filter_percent", "42", "%", null, "measurement"],
  ["firmware", "111", null, null, null, "diagnostic"],
  ["hardware_version", "1.0", null, null, null, "diagnostic"],
  ["last_cleaned", "2025-12-29T10:00:00Z", null, "timestamp", null, "diagnostic"],
  ["power", "2.3", "W", "power", "measurement"],
  ["pump_runtime", "216000", "s", "duration", "measurement", "diagnostic"],
  ["pump_runtime_today", "7200", "s", "duration", "measurement", "diagnostic"],
  ["rssi", "-62", "dBm", "signal_strength", "measurement", "diagnostic"],
  ["water_purified_today", "0.8", "L", "volume", "total_increasing"],
];

const BINARY_ROWS = [
  ["dnd_active", "off"],
  ["low_battery", "off", "battery"],
  ["on_ac_power", "on", "plug"],
  ["pet_detected", "off", "occupancy"],
  ["pump_running", "on", "running"],
  ["suspended", "off", null, "diagnostic"],
  ["uvc_active", "off"],
  ["warning_breakdown", "off", "problem"],
  ["warning_filter", "off", "problem"],
  ["warning_water_missing", "off", "problem"],
];

function addState(hass, domain, key, state, attributes, category = null) {
  const id = `${domain}.petkit_ctw3_100_${key}`;
  hass.entities[id] = { entity_id: id, device_id: "fountain-one", platform: "petkit_ble",
    translation_key: key, entity_category: category };
  hass.states[id] = { entity_id: id, state,
    attributes: { friendly_name: key.replaceAll("_", " "), ...attributes },
    last_changed: "2026-01-01T10:00:00Z", last_updated: "2026-01-01T10:00:00Z",
    last_reported: "2026-01-01T10:00:00Z" };
}

export function makePreviewHass() {
  const original = makeHass();
  const hass = { ...original, states: {}, entities: {} };
  for (const [id, state] of Object.entries(original.states)) {
    addState(hass, id.split(".")[0], original.entities[id].translation_key,
      state.state, state.attributes, original.entities[id].entity_category);
  }
  for (const [key, state, unit, deviceClass, stateClass, category] of SENSOR_ROWS) {
    const attributes = {};
    if (unit) attributes.unit_of_measurement = unit;
    if (deviceClass) attributes.device_class = deviceClass;
    if (stateClass) attributes.state_class = stateClass;
    addState(hass, "sensor", key, state, attributes, category);
  }
  for (const [key, state, deviceClass, category] of BINARY_ROWS) {
    addState(hass, "binary_sensor", key, state,
      deviceClass ? { device_class: deviceClass } : {}, category);
  }
  // No synthetic time entities or historical records are added.
  hass.states["number.petkit_ctw3_100_led_brightness"].attributes.mode = "slider";
  assert.equal(Object.keys(hass.states).length, 41);
  assert.equal(Object.keys(hass.entities).length, 41);
  for (const id of UNSUPPORTED_TIME_ENTITIES) assert.equal(hass.states[id], undefined);
  return hass;
}
