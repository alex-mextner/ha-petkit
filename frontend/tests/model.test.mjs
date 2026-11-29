import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTROL_KEYS, actionFor, binaryValue, deviceIds, getDeviceUnit, isAvailable,
  latestChange, percentValue } from "../src/model.ts";
const entity = (domain, key, state, attributes = {}) => ({
  id: domain + ".renamed_" + key, domain, key,
  state: { entity_id: domain + ".renamed_" + key, state, attributes },
});
const fixture = () => ({
  states: {
    "switch.renamed": { entity_id: "switch.renamed", state: "on", attributes: {} },
    "sensor.renamed": { entity_id: "sensor.renamed", state: "2", attributes: { unit_of_measurement: "W" } },
  },
  devices: { selected: { id: "selected", name_by_user: "Fountain", model: "CTW3" } },
  entities: {
    "switch.renamed": { entity_id: "switch.renamed", platform: "petkit_ble", device_id: "selected", translation_key: "power" },
    "sensor.renamed": { entity_id: "sensor.renamed", platform: "petkit_ble", device_id: "selected", translation_key: "power" },
    "switch.foreign": { entity_id: "switch.foreign", platform: "petkit", device_id: "selected", translation_key: "led" },
    "button.recovery": { entity_id: "button.recovery", platform: "petkit_ble", device_id: "selected", translation_key: "initialize_ctw3_settings" },
    "sensor.disabled": { entity_id: "sensor.disabled", platform: "petkit_ble", device_id: "selected", translation_key: "rssi", disabled_by: "user" },
  },
});
test("renamed registry entries resolve by platform, device, domain and translation key", () => {
  const hass = fixture();
  const unit = getDeviceUnit(hass, { device_id: "selected" });
  assert.equal(unit.byKey.get("switch.power").id, "switch.renamed");
  assert.equal(unit.byKey.get("sensor.power").id, "sensor.renamed");
  assert.equal(unit.entities.length, 2);
  assert.deepEqual(deviceIds(hass), ["selected"]);
  assert.equal(getDeviceUnit(hass, { device_id: "wrong" }), undefined);
});
test("unknown before first button press is usable, unavailable is not; recovery button is never an action", () => {
  const button = entity("button", "reset_filter", "unknown");
  assert.equal(isAvailable(button), true);
  assert.deepEqual(actionFor(button), { domain: "button", service: "press", data: { entity_id: button.id } });
  assert.equal(isAvailable(entity("button", "reset_clean", "unavailable")), false);
  assert.throws(() => actionFor(entity("button", "initialize_ctw3_settings", "unknown")), /Unsupported/);
});
test("all fourteen CTW3 controls are represented, without assuming time or UVC controls", () => {
  const observed = [
    "switch.power", "switch.led", "switch.do_not_disturb", "switch.child_lock",
    "switch.smart_inductive_switch", "switch.battery_inductive_switch",
    "number.smart_work_minutes", "number.smart_sleep_minutes", "number.led_brightness",
    "number.battery_work_seconds", "number.battery_sleep_seconds", "select.mode",
    "button.reset_filter", "button.reset_clean",
  ];
  assert.equal(observed.length, 14);
  for (const key of observed) assert.ok(CONTROL_KEYS.has(key), key);
  assert.equal(CONTROL_KEYS.has("button.initialize_ctw3_settings"), false);
});
test("unknown water and percentages stay unknown rather than becoming healthy or zero", () => {
  assert.equal(binaryValue(entity("binary_sensor", "warning_water_missing", "unknown")), undefined);
  assert.equal(binaryValue(entity("binary_sensor", "warning_water_missing", "unavailable")), undefined);
  assert.equal(binaryValue(entity("binary_sensor", "warning_water_missing", "off")), false);
  for (const value of ["unknown", "unavailable", "", "nan", "-1", "101"])
    assert.equal(percentValue(entity("sensor", "filter_percent", value)), undefined);
  assert.equal(percentValue(entity("sensor", "filter_percent", "0")), 0);
});
test("number action uses actual limits and step; select accepts only reported options", () => {
  const number = entity("number", "led_brightness", "2", { min: 1, max: 3, step: 1 });
  assert.equal(actionFor(number, 3).data.value, 3);
  for (const value of [0, 4, 2.5, NaN, "3"]) assert.throws(() => actionFor(number, value));
  assert.throws(() => actionFor(entity("number", "led_brightness", "2"), 3));
  const select = entity("select", "mode", "normal", { options: ["normal", "smart"] });
  assert.equal(actionFor(select, "smart").data.option, "smart");
  assert.throws(() => actionFor(select, "invented"));
});
test("last change reports actual state change and does not invent a poll time", () => {
  const hass = fixture();
  hass.states["switch.renamed"].last_changed = "2026-01-01T01:00:00Z";
  hass.states["switch.renamed"].last_updated = "2026-01-02T01:00:00Z";
  const unit = getDeviceUnit(hass, { device_id: "selected" });
  assert.equal(latestChange(unit), "2026-01-01T01:00:00Z");
});
