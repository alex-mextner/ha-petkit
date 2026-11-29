import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => window.ready);
});
const card = (page) => page.locator("petkit-ble-card");
const expand = async (page) => {
  for (const name of ["Smart mode", "Battery mode", "Device settings"])
    await card(page).getByText(name, { exact: true }).click();
};
test("actual packaged component exposes fourteen usable controls, including unknown buttons", async ({ page }) => {
  await expand(page);
  await expect(card(page).locator("[data-entity]")).toHaveCount(14);
  await expect(card(page).getByRole("switch")).toHaveCount(6);
  await expect(card(page).getByRole("spinbutton")).toHaveCount(5);
  await expect(card(page).getByRole("combobox")).toHaveCount(1);
  await expect(card(page).getByRole("button", { name: "Filter replaced" })).toBeEnabled();
  await expect(card(page).getByRole("button", { name: "Fountain cleaned" })).toBeEnabled();
  await expect(card(page).getByText("initialize_ctw3_settings")).toHaveCount(0);
  await expect(card(page).getByText("Prepare a replacement filter")).toBeVisible();
  await expect(card(page).getByText("Device fault", { exact: true })).not.toBeVisible();
});
test("reset requires separate confirmation and cancellation sends nothing", async ({ page }) => {
  await card(page).getByRole("button", { name: "Filter replaced" }).click();
  await expect(card(page).getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await card(page).getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await card(page).getByRole("button", { name: "Filter replaced" }).click();
  await card(page).getByRole("button", { name: "Confirm reset", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([
    ["button", "press", { entity_id: "button.renamed_reset_filter" }],
  ]);
});
test("failed switch and select restore authoritative DOM and clear busy state", async ({ page }) => {
  await page.evaluate(() => {
    window.hass.callService = async (...args) => { window.calls.push(args); throw { code: "unauthorized", message: "Denied" }; };
    window.card.hass = { ...window.hass };
  });
  const power = card(page).getByRole("switch", { name: "Power", exact: true });
  await power.click();
  await expect(card(page).getByRole("alert")).toContainText("denied");
  await expect(power).toBeChecked();
  await expect(power).toBeEnabled();
  const mode = card(page).getByRole("combobox", { name: "Mode", exact: true });
  await mode.selectOption("smart");
  await expect(mode).toHaveValue("normal");
  await expect(mode).toBeEnabled();
  // A permission grant for the same user can be retried without reloading the card.
  await page.evaluate(() => {
    window.hass.callService = async (...args) => { window.calls.push(args); };
    window.card.hass = { ...window.hass };
  });
  await power.click();
  await expect.poll(() => page.evaluate(() => window.calls.length)).toBe(3);
});
test("number draft keeps focus across hass updates and dispatches only on commit", async ({ page }) => {
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  await input.fill("17");
  expect(await page.evaluate(() => window.calls.length)).toBe(0);
  await page.evaluate(async () => {
    const id = "sensor.renamed_rssi";
    window.hass.states = { ...window.hass.states, [id]: { ...window.hass.states[id], state: "-80" } };
    window.card.hass = { ...window.hass };
    await window.card.updateComplete;
  });
  await expect(input).toHaveValue("17");
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => window.calls.length)).toBe(0);
  await input.press("Tab");
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([
    ["number", "set_value", { entity_id: "number.renamed_smart_work_minutes", value: 17 }],
  ]);
  await expect(input).toHaveValue("3"); // No optimistic claim that the device applied 17.
});
test("invalid number blur keeps the next control focused and sends no command", async ({ page }) => {
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  const next = card(page).locator('[data-entity="number.renamed_smart_sleep_minutes"] input');
  await input.fill("90");
  await input.press("Tab");
  await expect(next).toBeFocused();
  await expect(input).toHaveValue("3");
  await expect(card(page).getByRole("alert")).toContainText("The edited value was not sent.");
  expect(await page.evaluate(() => window.calls)).toEqual([]);
});
test("unparsable number blur reports the rejected edit without stealing focus", async ({ page }) => {
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  const next = card(page).locator('[data-entity="number.renamed_smart_sleep_minutes"] input');
  await input.fill("");
  await input.pressSequentially("9e");
  await expect(input).toHaveValue("");
  expect(await input.evaluate((element) => element.validity.badInput)).toBe(true);
  await input.press("Tab");
  await expect(next).toBeFocused();
  await expect(input).toHaveValue("3");
  await expect(card(page).getByRole("alert")).toContainText("The edited value was not sent.");
  expect(await page.evaluate(() => window.calls)).toEqual([]);
});
test("unknown water is explicit and disconnected retained data is marked last known", async ({ page }) => {
  await page.evaluate(async () => {
    window.hass.states["binary_sensor.renamed_warning_water_missing"].state = "unknown";
    window.card.hass = { ...window.hass };
    await window.card.updateComplete;
  });
  await expect(card(page).getByText("Water warning is unknown", { exact: true })).toBeVisible();
  await page.evaluate(() => { window.hass.connected = false; window.card.hass = { ...window.hass }; });
  await expect(card(page).getByText("Home Assistant disconnected", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Pump state is unknown", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Water is circulating", { exact: true })).toHaveCount(0);
  await expect(card(page).getByText(/Last known values/)).toBeVisible();
  await expect(card(page).getByRole("switch", { name: "Power", exact: true })).toBeDisabled();
});
test("read-only mode disables actions while preserving diagnostic details", async ({ page }) => {
  await page.evaluate(() => window.card.setConfig({ type: "custom:petkit-ble-card", device_id: "fountain-one", read_only: true }));
  await expect(card(page).getByRole("button", { name: "Filter replaced" })).toBeDisabled();
  await expect(card(page).getByRole("switch", { name: "Power", exact: true })).toBeDisabled();
  await card(page).locator("summary").filter({ hasText: "All readings" }).click();
  await expect(card(page).getByRole("button", { name: /Bluetooth signal/ })).toBeEnabled();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
});
test("unavailable reset is disabled and warnings preserve severity styling", async ({ page }) => {
  await page.evaluate(() => {
    window.hass.states["button.renamed_reset_filter"].state = "unavailable";
    window.hass.states["binary_sensor.renamed_warning_breakdown"].state = "on";
    window.hass.states["binary_sensor.renamed_low_battery"].state = "on";
    window.card.hass = { ...window.hass };
  });
  await expect(card(page).getByRole("button", { name: "Filter replaced" })).toBeDisabled();
  const critical = card(page).locator(".status.critical");
  const warning = card(page).locator(".status.warning");
  await expect(critical).toContainText("Device fault");
  await expect(warning).toContainText("Low battery");
  expect(await critical.evaluate((e) => getComputedStyle(e).color)).not.toBe(await warning.evaluate((e) => getComputedStyle(e).color));
});
test("editor filters BLE devices and stub refuses ambiguous device selection", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const C = customElements.get("petkit-ble-card");
    const single = C.getStubConfig(window.hass);
    const many = structuredClone({ entities: window.hass.entities, devices: window.hass.devices });
    many.entities["switch.other"] = { entity_id: "switch.other", platform: "petkit_ble", device_id: "other", translation_key: "power" };
    const ambiguous = C.getStubConfig({ ...window.hass, ...many });
    const editor = C.getConfigElement();
    editor.hass = window.hass;
    editor.setConfig(single);
    document.body.append(editor);
    await editor.updateComplete;
    const form = editor.shadowRoot.querySelector("ha-form");
    return { single, ambiguous, filter: form.schema[0].selector.device.filter };
  });
  expect(result.single.device_id).toBe("fountain-one");
  expect(result.ambiguous.device_id).toBe("");
  expect(result.filter).toEqual({ integration: "petkit_ble" });
});
test("small viewport has no horizontal overflow and reset dialog is keyboard accessible", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await expand(page);
  expect(await card(page).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await card(page).getByRole("button", { name: "Fountain cleaned" }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page).getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.calls)).toEqual([]);
});

test("pending timeout clears busy, restores reported state and records one uncertain command", async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    window.hass.callService = (...args) => { window.calls.push(args); return new Promise(() => {}); };
    window.card.hass = { ...window.hass };
  });
  const power = card(page).getByRole("switch", { name: "Power", exact: true });
  await power.click();
  await expect(power).toBeDisabled();
  await expect(card(page).getByRole("status")).toContainText("Sending command");
  await page.clock.fastForward(45001);
  await expect(power).toBeEnabled();
  await expect(power).toBeChecked();
  await expect(card(page).getByRole("alert")).toContainText("outcome is unknown");
  await expect(card(page).getByRole("alert")).not.toContainText("Command failed");
  expect(await page.evaluate(() => window.calls)).toEqual([
    ["switch", "turn_off", { entity_id: "switch.renamed_power" }],
  ]);
});

for (const draft of ["", "0", "3"]) {
  test(`discarded number edit ${JSON.stringify(draft)} does not mask later HA state`, async ({ page }) => {
    await card(page).getByText("Smart mode", { exact: true }).click();
    const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
    await input.fill("17");
    await input.fill(draft);
    await input.press("Tab");
    await expect(input).toHaveValue("3");
    expect(await page.evaluate(() => window.calls)).toEqual([]);
    await page.evaluate(() => {
      const id = "number.renamed_smart_work_minutes";
      window.hass.states = { ...window.hass.states, [id]: { ...window.hass.states[id], state: "8" } };
      window.card.hass = { ...window.hass };
    });
    await expect(input).toHaveValue("8");
  });
}

test("disconnect during editing discards the unsent draft before reconnect", async ({ page }) => {
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  await input.fill("17");
  await page.evaluate(() => { window.hass.connected = false; window.card.hass = { ...window.hass }; });
  await expect(input).toBeDisabled();
  await page.evaluate(() => {
    window.hass.connected = true;
    window.hass.states["number.renamed_smart_work_minutes"].state = "8";
    window.card.hass = { ...window.hass };
  });
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue("8");
  expect(await page.evaluate(() => window.calls)).toEqual([]);
});

test("denied number command restores the reported value", async ({ page }) => {
  await page.evaluate(() => {
    window.hass.callService = async (...args) => { window.calls.push(args); throw { code: "unauthorized" }; };
    window.card.hass = { ...window.hass };
  });
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  await input.fill("17");
  await input.press("Enter");
  await expect(card(page).getByRole("alert")).toContainText("denied");
  await expect(input).toHaveValue("3");
  await expect(input).toBeEnabled();
  expect(await page.evaluate(() => window.calls.length)).toBe(1);
});

test("time segment changes send only the final value on Enter", async ({ page }) => {
  await page.evaluate(() => {
    const id = "time.renamed_dnd_start_time";
    window.hass.entities[id] = { entity_id: id, device_id: "fountain-one", platform: "petkit_ble", translation_key: "dnd_start_time" };
    window.hass.states[id] = { entity_id: id, state: "22:00:00", attributes: {} };
    window.hass.devices["fountain-one"].model = "W5";
    window.card.hass = { ...window.hass };
  });
  await card(page).getByText("Device settings", { exact: true }).click();
  const input = card(page).locator('[data-entity="time.renamed_dnd_start_time"] input');
  await input.fill("07:00");
  await input.dispatchEvent("change"); // Native time inputs can change after each completed segment.
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await input.fill("07:30");
  await input.dispatchEvent("change");
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await input.press("Enter");
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([
    ["time", "set_value", { entity_id: "time.renamed_dnd_start_time", time: "07:30" }],
  ]);
  await expect(input).toHaveValue("22:00");
});

test("missing primary entities do not imply that the fountain is offline", async ({ page }) => {
  await page.evaluate(() => {
    for (const id of ["binary_sensor.renamed_pump_running", "binary_sensor.renamed_warning_water_missing", "switch.renamed_power"]) {
      delete window.hass.entities[id];
      delete window.hass.states[id];
    }
    window.card.hass = { ...window.hass };
  });
  await expect(card(page).getByText("Fountain unavailable", { exact: true })).toHaveCount(0);
  await expect(card(page).getByText("Water warning is unknown", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Pump state is unknown", { exact: true })).toBeVisible();
});


test("number arrow steps remain a draft until blur", async ({ page }) => {
  await card(page).getByText("Smart mode", { exact: true }).click();
  const input = card(page).locator('[data-entity="number.renamed_smart_work_minutes"] input');
  await input.focus();
  await input.press("ArrowUp");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("5");
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await input.press("Tab");
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([
    ["number", "set_value", { entity_id: "number.renamed_smart_work_minutes", value: 5 }],
  ]);
});

test("reset confirmation stays open and explains changed availability", async ({ page }) => {
  await card(page).getByRole("button", { name: "Filter replaced" }).click();
  const dialog = card(page).getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Confirm reset", exact: true });
  await page.evaluate(() => {
    window.hass.states["button.renamed_reset_filter"].state = "unavailable";
    window.card.hass = { ...window.hass };
  });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole("status")).toContainText("Reset is unavailable");
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await page.evaluate(() => {
    window.hass.states["button.renamed_reset_filter"].state = "unknown";
    window.hass.connected = false;
    window.card.hass = { ...window.hass };
  });
  await expect(confirm).toBeDisabled();
  await page.evaluate(() => { window.hass.connected = true; window.card.hass = { ...window.hass }; });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([
    ["button", "press", { entity_id: "button.renamed_reset_filter" }],
  ]);
});

for (const nested of [false, true]) {
  test(`keyboard focus survives a command inside ${nested ? "nested native-style" : "direct"} roots`, async ({ page }) => {
    if (nested) await page.evaluate(() => {
      const host = document.createElement("div");
      host.attachShadow({ mode: "open" }).append(window.card);
      document.body.append(host);
    });
  await page.evaluate(() => {
    window.hass.callService = (...args) => {
      window.calls.push(args);
      return new Promise((resolve) => { window.finishCommand = resolve; });
    };
    window.card.hass = { ...window.hass };
  });
  const power = card(page).getByRole("switch", { name: "Power", exact: true });
  await power.focus();
  await power.press("Space");
  await expect(power).toBeDisabled();
  await page.evaluate(() => window.finishCommand());
  await expect(power).toBeEnabled();
  await expect(power).toBeFocused();
  expect(await page.evaluate(() => window.calls.length)).toBe(1);
});
}
