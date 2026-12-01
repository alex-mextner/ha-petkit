// Adapted from Petkit Device Cards (MIT). See ../LICENSE.upstream.
import { LitElement, html, nothing, svg } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { CONTROL_GROUPS, CONTROL_KEYS, ESTIMATED_KEYS, actionFor, binaryValue, deviceIds,
  getDeviceUnit, isAvailable, keyOf, latestChange, percentValue } from "./model";
import { label } from "./strings";
import { styles } from "./styles";
import type { CardConfig, DeviceEntity, DeviceUnit, Hass } from "./types";

export class PetkitBleCard extends LitElement {
  static styles = styles;
  static properties = {
    _config: { state: true }, _hass: { state: true }, _error: { state: true },
    _busy: { state: true }, _confirm: { state: true },
  };
  private _config?: CardConfig;
  private _hass?: Hass;
  private _error = "";
  private _busy = "";
  private _confirm?: DeviceEntity;
  private _drafts = new Map<string, string>();
  private _expanded = new Set<string>();
  private _generation = 0;

  set hass(hass: Hass) {
    this._hass = hass;
  }
  get hass(): Hass | undefined { return this._hass; }

  setConfig(config: CardConfig): void {
    if (!config || typeof config.device_id !== "string") throw new Error("device_id must be a device registry ID");
    if (config.alerts && (typeof config.alerts !== "object" || Array.isArray(config.alerts)))
      throw new Error("alerts must be an object");
    for (const key of ["connection", "voice_enabled", "voice_volume", "voice_hours"] as const) {
      const value = config.alerts?.[key];
      if (value !== undefined && typeof value !== "string") throw new Error("alerts." + key + " must be a string");
    }
    if (config.alerts?.connection && !config.alerts.connection.startsWith("binary_sensor."))
      throw new Error("alerts.connection must be a binary_sensor");
    if (config.alerts?.voice_enabled && !config.alerts.voice_enabled.startsWith("input_boolean."))
      throw new Error("alerts.voice_enabled must be an input_boolean");
    if (config.alerts?.voice_volume && !config.alerts.voice_volume.startsWith("input_number."))
      throw new Error("alerts.voice_volume must be an input_number");
    this._config = { ...config, alerts: config.alerts ? { ...config.alerts } : undefined };
    this._drafts.clear();
    this._error = "";
    this._confirm = undefined;
    this._expanded = new Set(config.show_diagnostics ? ["diagnostics"] : []);
    this._generation++;
  }

  static getConfigElement(): HTMLElement { return document.createElement("petkit-ble-card-editor"); }
  static getStubConfig(hass: Hass): CardConfig {
    const ids = deviceIds(hass);
    return { type: "custom:petkit-ble-card", device_id: ids.length === 1 ? ids[0] : "" };
  }
  getCardSize(): number { return 8; }
  getGridOptions(): object { return { columns: 12, min_columns: 6 }; }

  private _t(key: string): string { return label(this._hass?.locale?.language || this._hass?.language, key); }
  private _unit(): DeviceUnit | undefined {
    return this._hass && this._config ? getDeviceUnit(this._hass, this._config) : undefined;
  }
  private _name(entity: DeviceEntity): string {
    const key = keyOf(entity);
    const translated = this._t(key);
    if (translated !== key) return translated;
    return entity.state?.attributes.friendly_name || entity.key.replaceAll("_", " ");
  }
  private _value(entity?: DeviceEntity): string {
    if (!entity?.state) return this._t("noData");
    const value = entity.state.state;
    if (value === "unknown" || value === "unavailable") return this._t(value);
    if (value === "on" || value === "off") return this._t(value);
    if (this._hass?.formatEntityState) return this._hass.formatEntityState(entity.state);
    return value + (entity.state.attributes.unit_of_measurement ? " " + entity.state.attributes.unit_of_measurement : "");
  }
  private _disabled(entity: DeviceEntity): boolean {
    return !!this._busy || !!this._config?.read_only || this._hass?.connected === false ||
      !isAvailable(entity);
  }
  private _moreInfo(entity?: DeviceEntity): void {
    if (!entity) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", {
      bubbles: true, composed: true, detail: { entityId: entity.id },
    }));
  }
  private _helper(kind: "connection" | "voice_enabled" | "voice_volume"): DeviceEntity | undefined {
    const id = this._config?.alerts?.[kind];
    if (!id) return undefined;
    return { id, domain: id.split(".")[0], key: kind, state: this._hass?.states[id] };
  }
  private _currentEntity(id: string): DeviceEntity | undefined {
    return this._unit()?.entities.find((e) => e.id === id) ||
      (["voice_enabled", "voice_volume"] as const).map((k) => this._helper(k)).find((e) => e?.id === id);
  }

  private async _request(entity: DeviceEntity, value?: string | number | boolean): Promise<void> {
    const current = this._currentEntity(entity.id);
    if (!current || this._disabled(current) || !this._hass) return;
    const generation = this._generation;
    this._busy = current.id;
    this._error = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const action = actionFor(current, value);
      await Promise.race([
        this._hass.callService(action.domain, action.service, action.data),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject({ code: "timeout", message: this._t("timeout") }), 45000);
        }),
      ]);
      // Never replace the reported state with an optimistic hardware-success value.
    } catch (error) {
      if (generation === this._generation) {
        const failure = error as { code?: string; message?: string };
        const denied = failure.code === "unauthorized" || failure.code === "not_allowed" ||
          /unauthori[sz]ed|permission|not allowed/i.test(failure.message || "");
        this._error = denied ? this._t("permission") : failure.code === "timeout" ? this._t("timeout") :
          this._t("error") + ": " + (failure.message || String(error));
      }
    } finally {
      if (timer) clearTimeout(timer);
      this._drafts.delete(current.id);
      this._busy = "";
    }
  }

  private async _askReset(entity: DeviceEntity): Promise<void> {
    if (this._disabled(entity)) return;
    this._confirm = entity;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.showModal();
  }
  private _closeConfirm(): void {
    this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.close();
    this._confirm = undefined;
  }
  private _confirmReset(): void {
    const entity = this._confirm;
    this._closeConfirm();
    if (entity) void this._request(entity);
  }
  private _date(value: string): string {
    return new Intl.DateTimeFormat(this._hass?.locale?.language || this._hass?.language || "en",
      { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  }

  private _renderControl(entity: DeviceEntity, customName?: string) {
    const name = customName || this._name(entity);
    const disabled = this._disabled(entity);
    const state = entity.state?.state;
    const fieldId = "control-" + entity.id;
    const unavailable = !isAvailable(entity);
    const note = unavailable ? this._value(entity) : "";
    let control;
    if (entity.domain === "switch" || entity.domain === "input_boolean") {
      control = html`<label class="toggle"><input type="checkbox" role="switch"
        id=${fieldId} aria-label=${name} .checked=${live(state === "on")} ?disabled=${disabled}
        @change=${(event: Event) => void this._request(entity, (event.target as HTMLInputElement).checked)} /></label>`;
    } else if (entity.domain === "select") {
      const options: string[] = entity.state?.attributes.options || [];
      control = html`<select id=${fieldId} aria-label=${name} .value=${live(state || "")} ?disabled=${disabled}
        @change=${(event: Event) => void this._request(entity, (event.target as HTMLSelectElement).value)}>
        ${!options.includes(state || "") ? html`<option value=${state || ""}>${this._value(entity)}</option>` : nothing}
        ${options.map((option) => html`<option value=${option} .selected=${live(option === state)}>${this._t(option === "smart" ? "smart_option" : option)}</option>`)}
      </select>`;
    } else if (entity.domain === "time") {
      control = html`<input id=${fieldId} aria-label=${name} type="time"
        .value=${live(this._drafts.get(entity.id) ?? (unavailable ? "" : (state || "").slice(0, 5)))} ?disabled=${disabled}
        @input=${(event: Event) => this._drafts.set(entity.id, (event.target as HTMLInputElement).value)}
        @change=${(event: Event) => void this._request(entity, (event.target as HTMLInputElement).value)} />`;
    } else {
      const attrs = entity.state?.attributes || {};
      const unit = entity.key.endsWith("_minutes") ? this._t("mins") :
        entity.key.endsWith("_seconds") ? this._t("secs") : attrs.unit_of_measurement || "";
      const limitsValid = Number.isFinite(attrs.min) && Number.isFinite(attrs.max);
      control = html`<div class="number-control"><input id=${fieldId} aria-label=${name}
        type="number" inputmode="decimal" min=${attrs.min ?? ""} max=${attrs.max ?? ""} step=${attrs.step ?? 1}
        .value=${live(this._drafts.get(entity.id) ?? (unavailable ? "" : state || ""))} ?disabled=${disabled || !limitsValid}
        @input=${(event: Event) => this._drafts.set(entity.id, (event.target as HTMLInputElement).value)}
        @change=${(event: Event) => {
          const input = event.target as HTMLInputElement;
          if (!input.reportValidity() || input.value.trim() === "") return;
          void this._request(entity, input.valueAsNumber);
        }} /><span class="unit">${unit}</span></div>`;
    }
    return html`<div class="control-row" data-entity=${entity.id}>
      <label class="control-label" for=${fieldId}>${name}${note ? html`<small>${note}</small>` : nothing}</label>
      ${control}
    </div>`;
  }

  private _renderGroup(unit: DeviceUnit, group: "primary" | "smart" | "battery" | "settings") {
    const entries = CONTROL_GROUPS[group].map((key) => unit.byKey.get(key)).filter((e): e is DeviceEntity => !!e);
    if (!entries.length) return nothing;
    const content = html`${repeat(entries, (e) => e.id, (e) => this._renderControl(e))}
      ${group === "primary" && unit.byKey.has("select.mode") ? html`<p class="note">${this._t("modeHint")}</p>` : nothing}`;
    const title = this._t(group === "battery" ? "batterySettings" : group);
    return group === "primary"
      ? html`<section aria-label=${title}><h3 class="section-heading">${title}</h3>${content}</section>`
      : html`<details .open=${this._expanded.has(group)} @toggle=${(event: Event) => {
          (event.target as HTMLDetailsElement).open ? this._expanded.add(group) : this._expanded.delete(group);
        }}><summary>${title}</summary>${content}</details>`;
  }

  private _renderMetric(entity: DeviceEntity | undefined, title: string, icon: string, caption: string, warn = false) {
    if (!entity) return nothing;
    const value = percentValue(entity);
    return html`<button class="metric ${warn ? "warning" : ""}" @click=${() => this._moreInfo(entity)}
      aria-label=${this._t(title) + ": " + this._value(entity) + ". " + this._t("details")}>
      <span class="metric-title"><ha-icon icon=${icon}></ha-icon>${this._t(title)}</span>
      <span class="metric-value">${value === undefined ? "—" : value}${value === undefined ? nothing : html`<small>%</small>`}</span>
      ${value === undefined ? nothing : html`<progress max="100" value=${value} aria-label=${this._t(title)}></progress>`}
      <span class="metric-caption">${value === undefined ? this._value(entity) : caption}</span>
    </button>`;
  }

  private _renderAlerts() {
    const config = this._config?.alerts;
    if (!config || !Object.values(config).some(Boolean)) return nothing;
    const connection = this._helper("connection");
    const voice = this._helper("voice_enabled");
    const volume = this._helper("voice_volume");
    return html`<details .open=${this._expanded.has("alerts")} @toggle=${(event: Event) => {
      (event.target as HTMLDetailsElement).open ? this._expanded.add("alerts") : this._expanded.delete("alerts");
    }}><summary>${this._t("alerts")}</summary>
      ${connection ? html`<div class="control-row"><span>${this._t("connection")}</span><span>${this._value(connection)}</span></div>` : nothing}
      ${voice ? this._renderControl(voice, this._t("voice")) : nothing}
      ${volume ? this._renderControl(volume, this._t("volume")) : nothing}
      ${config.voice_hours ? html`<p class="note"><strong>${this._t("hours")}: ${config.voice_hours}</strong><br />${this._t("hoursHint")}</p>` : nothing}
    </details>`;
  }

  private _renderReadings(unit: DeviceUnit) {
    const entries = unit.entities.filter((e) => !CONTROL_KEYS.has(keyOf(e)));
    return html`<details .open=${this._expanded.has("diagnostics")} @toggle=${(event: Event) => {
      (event.target as HTMLDetailsElement).open ? this._expanded.add("diagnostics") : this._expanded.delete("diagnostics");
    }}><summary>${this._t("diagnostics")} · ${entries.length}</summary>
      <div class="reading"><span>${this._t("model")}</span><span class="reading-value">${unit.model}</span></div>
      ${repeat(entries, (e) => e.id, (e) => html`<button class="reading" @click=${() => this._moreInfo(e)}>
        <span class="reading-name">${this._name(e)}${ESTIMATED_KEYS.has(keyOf(e)) ? html`<small>${this._t("estimated")}</small>` : nothing}</span>
        <span class="reading-value">${this._value(e)}</span>
      </button>`)}
      ${entries.some((e) => ESTIMATED_KEYS.has(keyOf(e))) ? html`<p class="note">${this._t("estimates")}</p>` : nothing}
    </details>`;
  }

  protected override render() {
    if (!this._config || !this._hass) return html`<ha-card><p role="status">${this._t("noData")}</p></ha-card>`;
    const unit = this._unit();
    if (!unit) return html`<ha-card><h2>${this._t("title")}</h2><p role="status">${this._t(this._config.device_id ? "wrongDevice" : "missing")}</p></ha-card>`;
    const get = (key: string) => unit.byKey.get(key);
    let pump = binaryValue(get("binary_sensor.pump_running"));
    let water = binaryValue(get("binary_sensor.warning_water_missing"));
    const ac = binaryValue(get("binary_sensor.on_ac_power"));
    const filter = get("sensor.filter_percent");
    const filterValue = percentValue(filter);
    const core = ["binary_sensor.pump_running", "binary_sensor.warning_water_missing", "switch.power"].map(get);
    const offline = core.every((e) => !e?.state || e.state.state === "unavailable") ||
      binaryValue(this._helper("connection")) === false;
    const stale = this._hass.connected === false || offline;
    if (stale) { pump = undefined; water = undefined; }
    const warnings = [
      ["binary_sensor.warning_breakdown", "fault"],
      ["binary_sensor.low_battery", "batteryLow"],
      ["binary_sensor.warning_filter", "filterWarning"],
    ].filter(([key]) => binaryValue(get(key)) === true);
    const changed = latestChange(unit);
    const resets = CONTROL_GROUPS.maintenance.map(get).filter((e): e is DeviceEntity => !!e);
    return html`<ha-card aria-busy=${!!this._busy}>
      <div class="card-header"><div class="title"><h2>${unit.name}</h2><span class="model">PETKIT · ${unit.model.toUpperCase() === "CTW3" ? "Eversweet Max 2" : unit.model}</span></div>
        <span class="badge" title=${this._t("local")}><ha-icon icon="mdi:bluetooth"></ha-icon><span class="badge-text">BLE · LOCAL</span></span>
      </div>
      ${this._hass.connected === false ? html`<div class="alert" role="status">${this._t("disconnected")}</div>` :
        offline ? html`<div class="alert" role="status">${this._t("offline")}</div>` : nothing}
      <section class="hero" aria-label=${this._t("primary")}>
        <svg class="fountain" viewBox="0 0 72 80" fill="none" aria-hidden="true">
          <path d="M12 30h48v30c0 11-48 11-48 0V30Z" fill="currentColor" fill-opacity=".1" stroke="currentColor" stroke-width="2"/>
          <ellipse cx="36" cy="30" rx="25" ry="9" fill="var(--ha-card-background,var(--card-background-color,#fff))" stroke="currentColor" stroke-width="2"/>
          <ellipse cx="36" cy="30" rx="16" ry="4" stroke="currentColor" stroke-opacity=".45"/>
          <path d="M36 30V15c0-6 11-6 11 0v4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
          ${pump === true ? svg`<path d="M47 21v7M43 27h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>` : nothing}
          <path d="M27 52h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <div class="hero-copy"><h3>${this._t(pump === true ? "pumpOn" : pump === false ? "pumpOff" : "pumpUnknown")}</h3>
          <div class="water ${water === true ? "critical" : ""}"><ha-icon icon=${water === true ? "mdi:water-alert" : water === false ? "mdi:water-check" : "mdi:water-question"}></ha-icon>
            <span>${this._t(water === true ? "waterLow" : water === false ? "waterOk" : "waterUnknown")}</span></div>
        </div>
      </section>
      ${warnings.map(([, name]) => html`<div class="status ${name === "fault" ? "critical" : "warning"}" role="status">${this._t(name)}</div>`)}
      ${stale ? html`<p class="note">${this._t("lastKnown")}</p>` : nothing}
      <div class="metrics ${stale ? "stale" : ""}">
        ${this._renderMetric(get("sensor.battery_percent"), "battery", "mdi:battery",
          this._t(ac === true ? "ac" : ac === false ? "batteryPower" : "powerUnknown"))}
        ${this._renderMetric(filter, "filter", "mdi:air-filter",
          filterValue !== undefined && filterValue <= 10 ? this._t("filterHint") : this._t("filter"),
          filterValue !== undefined && filterValue <= 10)}
      </div>
      ${this._config.read_only ? html`<p class="note">${this._t("readonly")}</p>` : nothing}
      ${this._error ? html`<div class="alert" role="alert"><span>${this._error}</span><button class="icon" aria-label=${this._t("dismiss")} @click=${() => this._error = ""}><ha-icon icon="mdi:close"></ha-icon></button></div>` : nothing}
      ${this._busy ? html`<div class="status" role="status">${this._t("sending")}</div>` : nothing}
      ${this._renderGroup(unit, "primary")}
      ${this._renderGroup(unit, "smart")}
      ${this._renderGroup(unit, "battery")}
      ${this._renderGroup(unit, "settings")}
      ${resets.length ? html`<section class="section" aria-label=${this._t("maintenance")}>
        <h3 class="section-heading">${this._t("maintenance")}</h3>
        <div class="maintenance-actions">${resets.map((e) => html`<button data-entity=${e.id} ?disabled=${this._disabled(e)} @click=${() => void this._askReset(e)}>${this._t(e.key)}</button>`)}</div>
      </section>` : nothing}
      ${this._renderAlerts()}
      ${this._renderReadings(unit)}
      <footer>${changed ? html`${this._t("change")}: <time datetime=${changed}>${this._date(changed)}</time><br />` : nothing}
        ${this._t("supported")}</footer>
      ${this._confirm ? html`<dialog aria-labelledby="reset-title" aria-describedby="reset-description" @cancel=${() => this._confirm = undefined}>
        <h3 id="reset-title">${this._t(this._confirm.key)}</h3><p id="reset-description">${this._t(this._confirm.key + "_confirm")}</p>
        <div class="dialog-actions"><button @click=${this._closeConfirm}>${this._t("cancel")}</button><button class="primary" @click=${this._confirmReset}>${this._t("confirm")}</button></div>
      </dialog>` : nothing}
    </ha-card>`;
  }
}
