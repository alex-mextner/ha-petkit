export function makeHass() {
  const device = "fountain-one";
  const entities = {};
  const states = {};
  const add = (domain, key, state, attributes = {}, category = null) => {
    const id = domain + ".renamed_" + key;
    entities[id] = { entity_id: id, device_id: device, platform: "petkit_ble",
      translation_key: key, entity_category: category };
    states[id] = { entity_id: id, state, attributes: { friendly_name: key, ...attributes },
      last_changed: "2026-01-01T10:00:00Z", last_updated: "2026-01-01T10:00:00Z" };
  };
  for (const [key, value] of Object.entries({ power: "on", led: "on", do_not_disturb: "off",
    child_lock: "off", smart_inductive_switch: "on", battery_inductive_switch: "off" }))
    add("switch", key, value);
  for (const [key, value, min, max] of [
    ["smart_work_minutes", "3", 1, 60], ["smart_sleep_minutes", "20", 1, 60],
    ["led_brightness", "2", 1, 3], ["battery_work_seconds", "25", 1, 3600],
    ["battery_sleep_seconds", "3600", 1, 7200],
  ]) add("number", key, value, { min, max, step: 1, mode: "box" });
  add("select", "mode", "normal", { options: ["normal", "smart"] });
  add("button", "reset_filter", "unknown");
  add("button", "reset_clean", "unknown");
  add("button", "initialize_ctw3_settings", "unavailable");
  add("sensor", "battery_percent", "100", { unit_of_measurement: "%" });
  add("sensor", "filter_percent", "7", { unit_of_measurement: "%" });
  add("sensor", "rssi", "-87", { unit_of_measurement: "dBm" }, "diagnostic");
  add("sensor", "power", "3", { unit_of_measurement: "W" }, "diagnostic");
  for (const [key, value] of Object.entries({ pump_running: "on", warning_water_missing: "off",
    warning_breakdown: "off", warning_filter: "off", low_battery: "off", on_ac_power: "on" }))
    add("binary_sensor", key, value);
  return {
    states, entities, devices: { [device]: { id: device, name_by_user: "Test fountain", model: "CTW3" } },
    connected: true, user: { id: "test-user", is_admin: false }, locale: { language: "en" },
  };
}
