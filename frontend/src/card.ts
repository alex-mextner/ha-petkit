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
    for (const id of this._drafts.keys()) {
      const current = this._currentEntity(id);
      if (!current || this._disabled(current)) this._drafts.delete(id);
    }
  }
  get hass(): Hass | undefined { return this._hass; }

  private _validateAlertTypes(alerts: NonNullable<CardConfig["alerts"]>): void {
    for (const key of ["connection", "voice_enabled", "voice_volume", "voice_hours"] as const) {
      const value = alerts[key];
      if (value !== undefined && typeof value !== "string") throw new Error("alerts." + key + " must be a string");
    }
  }

  private _validateAlertDomains(alerts: NonNullable<CardConfig["alerts"]>): void {
    for (const [key, prefix] of [["connection", "binary_sensor."], ["voice_enabled", "input_boolean."],
      ["voice_volume", "input_number."]] as const) {
      if (alerts[key] && !alerts[key]!.startsWith(prefix)) throw new Error("alerts." + key + " must be a " + prefix.slice(0, -1));
    }
  }

  private _validateAlerts(alerts: CardConfig["alerts"]): void {
    if (!alerts) return;
    if (typeof alerts !== "object" || Array.isArray(alerts)) throw new Error("alerts must be an object");
    this._validateAlertTypes(alerts);
    this._validateAlertDomains(alerts);
  }

  setConfig(config: CardConfig): void {
    if (!config || (config.device_id !== undefined && typeof config.device_id !== "string"))
      throw new Error("device_id must be a device registry ID");
    this._validateAlerts(config.alerts);
    this._config = { ...config, device_id: config.device_id || "", alerts: config.alerts ? { ...config.alerts } : undefined };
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

  private _failureMessage(error: unknown): string {
    const failure = error && typeof error === "object" ? error as { code?: string; message?: string } : {};
    const denied = failure.code === "unauthorized" || failure.code === "not_allowed";
    if (denied) return this._t("permission");
    if (failure.code === "timeout") return this._t("timeout");
    return this._t("error") + ": " + (failure.message || String(error));
  }

  private _focusedControl(id: string): HTMLElement | undefined {
    const focused = this.renderRoot.querySelector<HTMLElement>(":focus");
    return focused?.closest("[data-entity]")?.getAttribute("data-entity") === id ? focused : undefined;
  }

  private _canRestoreFocus(): boolean {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (!active || active === document.body) return true;
    let node: Node = this;
    while (true) {
      if (node === active) return true;
      const root = node.getRootNode();
      if (!(root instanceof ShadowRoot)) return false;
      node = root.host;
    }
  }

  private async _restoreFocus(origin: HTMLElement | undefined, generation: number): Promise<void> {
    if (!origin) return;
    await this.updateComplete;
    if (!origin.isConnected || generation !== this._generation || this.renderRoot.querySelector(":focus")) return;
    if (this._canRestoreFocus()) origin.focus({ preventScroll: true });
  }

  private async _request(entity: DeviceEntity, value?: string | number | boolean): Promise<void> {
    const current = this._currentEntity(entity.id);
    if (!current || this._disabled(current) || !this._hass) {
      this._drafts.delete(entity.id);
      this.requestUpdate();
      return;
    }
    const generation = this._generation;
    const focusOrigin = this._focusedControl(current.id);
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
      if (generation === this._generation) this._error = this._failureMessage(error);
    } finally {
      if (timer) clearTimeout(timer);
      this._drafts.delete(current.id);
      this._busy = "";
      await this._restoreFocus(focusOrigin, generation);
    }
  }

  private _commitInput(entity: DeviceEntity, input: HTMLInputElement): void {
    const edited = this._drafts.has(entity.id);
    this._drafts.delete(entity.id);
    this.requestUpdate();
    if (!edited) return;
    if (!input.checkValidity()) {
      this._error = `${this._name(entity)}: ${this._t("invalidInput")} ${input.validationMessage}`;
      return;
    }
    if (input.value.trim() === "") return;
    const current = this._currentEntity(entity.id);
    const reported = current?.state?.state;
    const value = entity.domain === "time" ? input.value : input.valueAsNumber;
    const unchanged = entity.domain === "time" ? value === reported?.slice(0, 5) : value === Number(reported);
    if (!unchanged) void this._request(entity, value);
  }

  private _commitOnEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter") return;
    event.preventDefault();
    (event.target as HTMLInputElement).blur();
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
    if (!entity) return;
    const current = this._currentEntity(entity.id);
    if (!current || this._disabled(current)) {
      this.requestUpdate();
      return;
    }
    this._closeConfirm();
    void this._request(current);
  }
  private _date(value: string): string {
    return new Intl.DateTimeFormat(this._hass?.locale?.language || this._hass?.language || "en",
      { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  }

  private _renderToggle(entity: DeviceEntity, name: string, fieldId: string) {
    return html`<label class="toggle"><input type="checkbox" role="switch"
      id=${fieldId} aria-label=${name} .checked=${live(entity.state?.state === "on")} ?disabled=${this._disabled(entity)}
      @change=${(event: Event) => void this._request(entity, (event.target as HTMLInputElement).checked)} /></label>`;
  }

  private _renderSelect(entity: DeviceEntity, name: string, fieldId: string) {
    const state = entity.state?.state || "";
    const options: string[] = entity.state?.attributes.options || [];
    return html`<select id=${fieldId} aria-label=${name} .value=${live(state)} ?disabled=${this._disabled(entity)}
      @change=${(event: Event) => void this._request(entity, (event.target as HTMLSelectElement).value)}>
      ${!options.includes(state) ? html`<option value=${state}>${this._value(entity)}</option>` : nothing}
      ${options.map((option) => html`<option value=${option} .selected=${live(option === state)}>${this._t(option === "smart" ? "smart_option" : option)}</option>`)}
    </select>`;
  }

  private _renderTime(entity: DeviceEntity, name: string, fieldId: string) {
    const state = entity.state?.state || "";
    return html`<input id=${fieldId} aria-label=${name} type="time"
      .value=${live(this._drafts.get(entity.id) ?? (isAvailable(entity) ? state.slice(0, 5) : ""))} ?disabled=${this._disabled(entity)}
      @input=${(event: Event) => this._drafts.set(entity.id, (event.target as HTMLInputElement).value)}
      @blur=${(event: Event) => this._commitInput(entity, event.target as HTMLInputElement)}
      @keydown=${this._commitOnEnter} />`;
  }

  private _renderNumber(entity: DeviceEntity, name: string, fieldId: string) {
    const attrs = entity.state?.attributes || {};
    const unit = entity.key.endsWith("_minutes") ? this._t("mins") :
      entity.key.endsWith("_seconds") ? this._t("secs") : attrs.unit_of_measurement || "";
    const limitsValid = Number.isFinite(attrs.min) && Number.isFinite(attrs.max);
    return html`<div class="number-control"><input id=${fieldId} aria-label=${name}
      type="number" inputmode="decimal" min=${attrs.min ?? ""} max=${attrs.max ?? ""} step=${attrs.step ?? 1}
      .value=${live(this._drafts.get(entity.id) ?? (isAvailable(entity) ? entity.state!.state : ""))}
      ?disabled=${this._disabled(entity) || !limitsValid}
      @input=${(event: Event) => this._drafts.set(entity.id, (event.target as HTMLInputElement).value)}
      @blur=${(event: Event) => this._commitInput(entity, event.target as HTMLInputElement)}
      @keydown=${this._commitOnEnter} /><span class="unit">${unit}</span></div>`;
  }

  private _controlElement(entity: DeviceEntity, name: string, fieldId: string) {
    switch (entity.domain) {
      case "switch":
      case "input_boolean": return this._renderToggle(entity, name, fieldId);
      case "select": return this._renderSelect(entity, name, fieldId);
      case "time": return this._renderTime(entity, name, fieldId);
      default: return this._renderNumber(entity, name, fieldId);
    }
  }

  private _renderControl(entity: DeviceEntity, customName?: string) {
    const name = customName || this._name(entity);
    const fieldId = "control-" + entity.id;
    const note = isAvailable(entity) ? "" : this._value(entity);
    return html`<div class="control-row" data-entity=${entity.id}>
      <label class="control-label" for=${fieldId}>${name}${note ? html`<small>${note}</small>` : nothing}</label>
      ${this._controlElement(entity, name, fieldId)}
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

  private _offline(unit: DeviceUnit): boolean {
    const core = ["binary_sensor.pump_running", "binary_sensor.warning_water_missing", "switch.power"]
      .map((key) => unit.byKey.get(key)).filter((e): e is DeviceEntity => !!e?.state);
    return (core.length > 0 && core.every((e) => e.state?.state === "unavailable")) ||
      binaryValue(this._helper("connection")) === false;
  }

  private _stateKey(value: boolean | undefined, on: string, off: string, unknown: string): string {
    if (value === undefined) return unknown;
    return value ? on : off;
  }

  private _renderConnection(offline: boolean) {
    if (this._hass?.connected === false) return html`<div class="alert" role="status">${this._t("disconnected")}</div>`;
    if (offline) return html`<div class="alert" role="status">${this._t("offline")}</div>`;
    return nothing;
  }

  private _renderHero(unit: DeviceUnit, stale: boolean) {
    const pump = stale ? undefined : binaryValue(unit.byKey.get("binary_sensor.pump_running"));
    const water = stale ? undefined : binaryValue(unit.byKey.get("binary_sensor.warning_water_missing"));
    return html`<section class="hero" aria-label=${this._t("primary")}>
      <svg class="fountain" viewBox="0 0 72 80" fill="none" aria-hidden="true">
        <path d="M12 30h48v30c0 11-48 11-48 0V30Z" fill="currentColor" fill-opacity=".1" stroke="currentColor" stroke-width="2"/>
        <ellipse cx="36" cy="30" rx="25" ry="9" fill="var(--ha-card-background,var(--card-background-color,#fff))" stroke="currentColor" stroke-width="2"/>
        <ellipse cx="36" cy="30" rx="16" ry="4" stroke="currentColor" stroke-opacity=".45"/>
        <path d="M36 30V15c0-6 11-6 11 0v4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        ${pump === true ? svg`<path d="M47 21v7M43 27h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>` : nothing}
        <path d="M27 52h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <div class="hero-copy"><h3>${this._t(this._stateKey(pump, "pumpOn", "pumpOff", "pumpUnknown"))}</h3>
        <div class="water ${water === true ? "critical" : ""}"><ha-icon icon=${this._stateKey(water, "mdi:water-alert", "mdi:water-check", "mdi:water-question")}></ha-icon>
          <span>${this._t(this._stateKey(water, "waterLow", "waterOk", "waterUnknown"))}</span></div>
      </div>
    </section>`;
  }

  private _renderWarnings(unit: DeviceUnit) {
    const warnings = [
      ["binary_sensor.warning_breakdown", "fault"],
      ["binary_sensor.low_battery", "batteryLow"],
      ["binary_sensor.warning_filter", "filterWarning"],
    ].filter(([key]) => binaryValue(unit.byKey.get(key)) === true);
    return warnings.map(([, name]) => html`<div class="status ${name === "fault" ? "critical" : "warning"}" role="status">${this._t(name)}</div>`);
  }

  private _renderMetrics(unit: DeviceUnit, stale: boolean) {
    const ac = binaryValue(unit.byKey.get("binary_sensor.on_ac_power"));
    const filter = unit.byKey.get("sensor.filter_percent");
    const filterValue = percentValue(filter);
    const filterLow = filterValue !== undefined && filterValue <= 10;
    return html`${stale ? html`<p class="note">${this._t("lastKnown")}</p>` : nothing}
      <div class="metrics ${stale ? "stale" : ""}">
        ${this._renderMetric(unit.byKey.get("sensor.battery_percent"), "battery", "mdi:battery",
          this._t(this._stateKey(ac, "ac", "batteryPower", "powerUnknown")))}
        ${this._renderMetric(filter, "filter", "mdi:air-filter", this._t(filterLow ? "filterHint" : "filter"), filterLow)}
      </div>`;
  }

  private _renderCommandStatus() {
    return html`${this._config?.read_only ? html`<p class="note">${this._t("readonly")}</p>` : nothing}
      ${this._error ? html`<div class="alert" role="alert"><span>${this._error}</span><button class="icon" aria-label=${this._t("dismiss")} @click=${() => this._error = ""}><ha-icon icon="mdi:close"></ha-icon></button></div>` : nothing}
      ${this._busy ? html`<div class="status" role="status">${this._t("sending")}</div>` : nothing}`;
  }

  private _renderMaintenance(unit: DeviceUnit) {
    const resets = CONTROL_GROUPS.maintenance.map((key) => unit.byKey.get(key)).filter((e): e is DeviceEntity => !!e);
    if (!resets.length) return nothing;
    return html`<section class="section" aria-label=${this._t("maintenance")}>
      <h3 class="section-heading">${this._t("maintenance")}</h3>
      <div class="maintenance-actions">${resets.map((e) => html`<button data-entity=${e.id} ?disabled=${this._disabled(e)} @click=${() => void this._askReset(e)}>${this._t(e.key)}</button>`)}</div>
    </section>`;
  }

  private _renderFooter(unit: DeviceUnit) {
    const changed = latestChange(unit);
    return html`<footer>${changed ? html`${this._t("change")}: <time datetime=${changed}>${this._date(changed)}</time><br />` : nothing}
      ${this._t("supported")}</footer>`;
  }

  private _renderConfirm() {
    const entity = this._confirm;
    if (!entity) return nothing;
    const current = this._currentEntity(entity.id);
    const disabled = !current || this._disabled(current);
    return html`<dialog aria-labelledby="reset-title" aria-describedby="reset-description" @cancel=${() => this._confirm = undefined}>
      <h3 id="reset-title">${this._t(entity.key)}</h3><p id="reset-description">${this._t(entity.key + "_confirm")}</p>
      ${disabled ? html`<p class="note" role="status">${this._t("resetUnavailable")}</p>` : nothing}
      <div class="dialog-actions"><button @click=${this._closeConfirm}>${this._t("cancel")}</button><button class="primary" ?disabled=${disabled} @click=${this._confirmReset}>${this._t("confirm")}</button></div>
    </dialog>`;
  }

  protected override render() {
    if (!this._config || !this._hass) return html`<ha-card><p role="status">${this._t("noData")}</p></ha-card>`;
    const unit = this._unit();
    if (!unit) return html`<ha-card><h2>${this._t("title")}</h2><p role="status">${this._t(this._config.device_id ? "wrongDevice" : "missing")}</p></ha-card>`;
    const offline = this._offline(unit);
    const stale = this._hass.connected === false || offline;
    return html`<ha-card aria-busy=${!!this._busy}>
      <div class="card-header"><div class="title"><h2>${unit.name}</h2><span class="model">PETKIT · ${unit.model.toUpperCase() === "CTW3" ? "Eversweet Max 2" : unit.model}</span></div>
        <span class="badge" title=${this._t("local")}><ha-icon icon="mdi:bluetooth"></ha-icon><span class="badge-text">BLE · LOCAL</span></span>
      </div>
      ${this._renderConnection(offline)}
      ${this._renderHero(unit, stale)}
      ${this._renderWarnings(unit)}
      ${this._renderMetrics(unit, stale)}
      ${this._renderCommandStatus()}
      ${this._renderGroup(unit, "primary")}
      ${this._renderGroup(unit, "smart")}
      ${this._renderGroup(unit, "battery")}
      ${this._renderGroup(unit, "settings")}
      ${this._renderMaintenance(unit)}
      ${this._renderAlerts()}
      ${this._renderReadings(unit)}
      ${this._renderFooter(unit)}
      ${this._renderConfirm()}
    </ha-card>`;
  }
}
