// Visual editor adapted from Petkit Device Cards (MIT); see ../LICENSE.upstream.
import { LitElement, html, nothing } from "lit";
import type { CardConfig, Hass } from "./types";
export class PetkitBleCardEditor extends LitElement {
  static properties = { hass: { attribute: false }, _config: { state: true } };
  hass?: Hass;
  private _config?: CardConfig;
  setConfig(config: CardConfig): void { this._config = { ...config }; }
  private _changed(event: CustomEvent<{ value: CardConfig }>): void {
    const config = { ...event.detail.value, type: "custom:petkit-ble-card" };
    this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config } }));
  }
  protected override render() {
    if (!this.hass || !this._config) return nothing;
    const ru = (this.hass.locale?.language || this.hass.language)?.startsWith("ru");
    const schema = [
      { name: "device_id", required: true, label: ru ? "Устройство Petkit BLE" : "Petkit BLE device",
        selector: { device: { filter: { integration: "petkit_ble" } } } },
      { name: "title", label: ru ? "Название" : "Title", selector: { text: {} } },
      { name: "show_diagnostics", label: ru ? "Раскрыть все показания" : "Expand all readings", selector: { boolean: {} } },
      { name: "read_only", label: ru ? "Только просмотр" : "Read only", selector: { boolean: {} } },
      { name: "alerts", type: "expandable", title: ru ? "Необязательные помощники уведомлений" : "Optional notification helpers",
        schema: [
          { name: "connection", label: ru ? "Связь" : "Connection", selector: { entity: { filter: { domain: "binary_sensor" } } } },
          { name: "voice_enabled", label: ru ? "Голосовые уведомления" : "Voice notifications", selector: { entity: { filter: { domain: "input_boolean" } } } },
          { name: "voice_volume", label: ru ? "Громкость" : "Voice volume", selector: { entity: { filter: { domain: "input_number" } } } },
          { name: "voice_hours", label: ru ? "Время голосовых сообщений (текст)" : "Voice hours (display text)", selector: { text: {} } },
        ] },
    ];
    return html`<ha-form .hass=${this.hass} .data=${this._config} .schema=${schema}
      .computeLabel=${(entry: { label?: string; name: string }) => entry.label || entry.name}
      @value-changed=${this._changed}></ha-form>`;
  }
}
