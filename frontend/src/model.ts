// Registry mapping adapted from Petkit Device Cards (MIT); see ../LICENSE.upstream.
import type { CardConfig, DeviceEntity, DeviceUnit, Hass, ServiceAction } from "./types";

export const CONTROL_GROUPS = {
  primary: ["switch.power", "select.mode"],
  smart: ["number.smart_work_minutes", "number.smart_sleep_minutes", "switch.smart_inductive_switch"],
  battery: ["number.battery_work_seconds", "number.battery_sleep_seconds", "switch.battery_inductive_switch"],
  settings: ["switch.led", "number.led_brightness", "switch.do_not_disturb", "switch.child_lock",
    "time.dnd_start_time", "time.dnd_end_time", "time.led_on_time", "time.led_off_time"],
  maintenance: ["button.reset_filter", "button.reset_clean"],
} as const;
export const CONTROL_KEYS: Set<string> = new Set(Object.values(CONTROL_GROUPS).flat());
export const EXCLUDED_KEYS = new Set(["button.initialize_ctw3_settings", "sensor.state_tail_hex"]);
export const ESTIMATED_KEYS = new Set(["sensor.water_purified_today", "sensor.power", "sensor.energy_today",
  "sensor.energy_today_wh", "sensor.filter_days_remaining"]);
export const keyOf = (entity: DeviceEntity): string => entity.domain + "." + entity.key;

export function deviceIds(hass: Hass): string[] {
  return [...new Set(Object.values(hass.entities ?? {})
    .filter((e) => e.platform === "petkit_ble" && e.device_id && !e.disabled_by)
    .map((e) => e.device_id!))].sort();
}

export function getDeviceUnit(hass: Hass, config: CardConfig): DeviceUnit | undefined {
  const device = hass.devices?.[config.device_id];
  if (!device || !deviceIds(hass).includes(config.device_id)) return undefined;
  const entities = Object.values(hass.entities ?? {})
    .filter((e) => e.platform === "petkit_ble" && e.device_id === device.id && !e.disabled_by)
    .filter((e) => !!e.translation_key)
    .map((e): DeviceEntity => ({
      id: e.entity_id, key: e.translation_key!, domain: e.entity_id.split(".")[0],
      category: e.entity_category, state: hass.states[e.entity_id],
    }))
    .filter((e) => !EXCLUDED_KEYS.has(keyOf(e)));
  return {
    id: device.id, name: config.title || device.name_by_user || device.name || "Petkit",
    model: device.model || "Petkit", firmware: device.sw_version,
    entities, byKey: new Map(entities.map((e) => [keyOf(e), e])),
  };
}

export function isAvailable(entity?: DeviceEntity): boolean {
  if (!entity?.state || entity.state.state === "unavailable") return false;
  // A button's state is its last press time; unknown is normal before the first press.
  return entity.domain === "button" || entity.state.state !== "unknown";
}

export function binaryValue(entity?: DeviceEntity): boolean | undefined {
  const state = entity?.state?.state;
  return state === "on" ? true : state === "off" ? false : undefined;
}

export function percentValue(entity?: DeviceEntity): number | undefined {
  if (!isAvailable(entity)) return undefined;
  const raw = entity!.state!.state;
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

export function latestChange(unit: DeviceUnit): string | undefined {
  const dates = unit.entities.filter((e) => e.domain !== "button")
    .map((e) => e.state?.last_changed)
    .filter((date): date is string => !!date && Number.isFinite(Date.parse(date)));
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

function numberAction(entity: DeviceEntity, value: unknown): ServiceAction {
  const { min, max, step } = entity.state!.attributes;
  if (typeof value !== "number" || !Number.isFinite(value) ||
      !Number.isFinite(min) || !Number.isFinite(max) || value < min || value > max)
    throw new Error("Value is outside the entity limits");
  if (Number.isFinite(step) && step > 0 && Math.abs((value - min) / step - Math.round((value - min) / step)) > 1e-6)
    throw new Error("Value does not match the entity step");
  return { domain: entity.domain, service: "set_value", data: { entity_id: entity.id, value } };
}

function selectAction(entity: DeviceEntity, value: unknown): ServiceAction {
  if (typeof value !== "string" || !entity.state!.attributes.options?.includes(value))
    throw new Error("Unsupported option");
  return { domain: "select", service: "select_option", data: { entity_id: entity.id, option: value } };
}

function timeAction(entity: DeviceEntity, value: unknown): ServiceAction {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value))
    throw new Error("Invalid time");
  return { domain: "time", service: "set_value", data: { entity_id: entity.id, time: value } };
}

function switchAction(entity: DeviceEntity, value: unknown): ServiceAction {
  if (typeof value !== "boolean") throw new Error("A switch requires a boolean value");
  return { domain: entity.domain, service: value ? "turn_on" : "turn_off", data: { entity_id: entity.id } };
}

export function actionFor(entity: DeviceEntity, value?: string | number | boolean): ServiceAction {
  if (!isAvailable(entity)) throw new Error("Entity is unavailable");
  switch (entity.domain) {
    case "switch":
    case "input_boolean": return switchAction(entity, value);
    case "number":
    case "input_number": return numberAction(entity, value);
    case "select": return selectAction(entity, value);
    case "time": return timeAction(entity, value);
    case "button":
      if (CONTROL_KEYS.has(keyOf(entity))) return { domain: "button", service: "press", data: { entity_id: entity.id } };
  }
  throw new Error("Unsupported control");
}
