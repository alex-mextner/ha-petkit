// SPDX-License-Identifier: MIT
// Source-CI component proof only. Never authorizes a production deployment.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { parseArgs } from "node:util";
import { makePreviewHass, UNSUPPORTED_TIME_ENTITIES } from "./tests/preview-fixture.mjs";

const FRONTEND_COMMIT = "8f0a6539ac2ad57efd76f8a57e931ee61dc09063";
const BASELINE = {
  source_commit: "90f1ce520f3e213fc542f0cf6716aa7cc4365d18",
  path: "docs/dashboard.yaml",
  blob: "9125018055f980b787495fa5c129456480cc735a",
  sha256: "330b0f330d635d1c29dc49b868ef7f26b3dd91b3af49717bfc8f772736c2d5bb",
};
const require = createRequire(import.meta.url);
const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const logDirectory = fs.mkdtempSync("/tmp/petkit-source-native-preview-");
fs.chmodSync(logDirectory, 0o700);
const logPath = path.join(logDirectory, "execution.log");
fs.writeFileSync(logPath, "", { mode: 0o600 });
function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  process.stdout.write(line);
  fs.appendFileSync(logPath, line);
}

function rendererMetadata(frontendRoot, output) {
  const checkout = path.resolve(frontendRoot, "../..");
  const commit = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(commit, FRONTEND_COMMIT, "Unexpected official frontend source");
  const wrapper = fs.readFileSync(path.join(frontendRoot, "embed.js"));
  const manifestBytes = fs.readFileSync(path.join(frontendRoot, "frontend_latest", "manifest.json"));
  fs.writeFileSync(path.join(output, "renderer-embed.js"), wrapper);
  fs.writeFileSync(path.join(output, "renderer-manifest.json"), manifestBytes);
  const manifest = JSON.parse(manifestBytes);
  assert.equal(typeof manifest["embed.js"], "string");
  const imported = wrapper.toString().match(/^\s*import\s*(["'])([^"'\r\n]+)\1\s*;?\s*$/)?.[2];
  assert.ok(imported, "Official embed wrapper must import a compiled entry");
  const entryUrl = new URL(imported, "http://127.0.0.1/embed.js");
  assert.equal(entryUrl.origin, "http://127.0.0.1", "The renderer must use local built assets");
  const entryPath = path.resolve(frontendRoot, `.${entryUrl.pathname}`);
  assert.ok(entryPath.startsWith(frontendRoot + path.sep));
  assert.equal(path.basename(manifest["embed.js"]), path.basename(entryPath));
  const entry = fs.readFileSync(entryPath);
  const translationMetadataBytes = fs.readFileSync(path.join(checkout, "build/translations/translationMetadata.json"));
  const translationMetadata = JSON.parse(translationMetadataBytes);
  const builtLanguages = Object.entries(translationMetadata.translations)
    .filter(([, metadata]) => metadata.hash).map(([language]) => language).sort();
  assert.deepEqual(builtLanguages, ["en"], "Expected the explicit English-only renderer build");
  const englishTranslationPath = path.join("static/translations", `en-${translationMetadata.translations.en.hash}.json`);
  const englishTranslation = fs.readFileSync(path.join(frontendRoot, englishTranslationPath));
  assert.ok(Object.keys(JSON.parse(englishTranslation)).length > 0, "Missing generated English translations");
  fs.writeFileSync(path.join(output, "renderer-translation-metadata.json"), translationMetadataBytes);
  fs.writeFileSync(path.join(output, "renderer-english-translations.json"), englishTranslation);
  return {
    repository: "https://github.com/home-assistant/frontend",
    source_commit: commit,
    build_target: "IS_TEST=true SKIP_FETCH_NIGHTLY_TRANSLATIONS=true gulp build-demo-e2e",
    translations: {
      mode: "Official fetch opt-out; English generated from tracked src/translations/en.json",
      built_languages: builtLanguages,
      metadata_sha256: sha256(translationMetadataBytes),
      english_asset: englishTranslationPath,
      english_asset_sha256: sha256(englishTranslation),
      native_framework_language: "en",
      custom_card_language: "en (bundled card strings)",
      complete_russian_frontend_verified: false,
    },
    embed_wrapper_sha256: sha256(wrapper),
    manifest_sha256: sha256(manifestBytes),
    compiled_entry: path.relative(frontendRoot, entryPath),
    compiled_entry_sha256: sha256(entry),
    newer_than_installed_frontend: true,
  };
}

function baselineTemplate(sourceCommit, fixture, output) {
  execFileSync("git", ["merge-base", "--is-ancestor", BASELINE.source_commit, sourceCommit], { stdio: "pipe" });
  const revision = `${BASELINE.source_commit}:${BASELINE.path}`;
  const blob = execFileSync("git", ["rev-parse", revision], { encoding: "utf8" }).trim();
  const bytes = execFileSync("git", ["show", revision]);
  assert.equal(blob, BASELINE.blob);
  assert.equal(sha256(bytes), BASELINE.sha256, "Original template bytes must not be rewritten");
  const entities = [...new Set(bytes.toString().match(/\b(?:sensor|binary_sensor|switch|number|select|button|time)\.petkit_ctw3_100_\w+/g))].sort();
  const missing = entities.filter((id) => !fixture.states[id]);
  assert.deepEqual(missing, UNSUPPORTED_TIME_ENTITIES, "Every supported original-template entity must be present");
  fs.writeFileSync(path.join(output, "previous-dashboard.yaml"), bytes);
  return { bytes, metadata: { ...BASELINE, actual_blob: blob, ancestor_of_source: true,
    label: "Previous recommended integration dashboard; synthetic fixture; not production",
    entities_referenced: entities, unsupported_entities_absent: missing,
    modified_yaml: false, fabricated_history_records: 0 } };
}

function observeUnhandledRejections() {
  window.previewUnhandledRejections = [];
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const record = { code: reason?.code ?? null, message: reason?.message ?? String(reason), stack: reason?.stack ?? null };
    try { record.reason = JSON.parse(JSON.stringify(reason)); }
    catch { record.reason = String(reason); }
    window.previewUnhandledRejections.push(record);
  });
}

function emptyHistory(hass) {
  window.previewHistoryRequests = [];
  const record = (type, ids = []) => window.previewHistoryRequests.push({ type, entity_ids: ids, records_returned: 0 });
  for (const type of ["recorder/get_statistics_metadata", "recorder/list_statistic_ids"]) {
    hass.mockWS(type, () => { record(type); return []; });
  }
  hass.mockWS("recorder/statistic_during_period", ({ statistic_id }) => {
    record("recorder/statistic_during_period", [statistic_id]);
    return {}; // The real recorder returns no fields when metadata is absent.
  });
  hass.mockWS("recorder/statistics_during_period", ({ statistic_ids }) => {
    record("recorder/statistics_during_period", statistic_ids);
    return Object.fromEntries(statistic_ids.map((id) => [id, []]));
  });
  hass.mockWS("history/stream", ({ entity_ids, start_time, end_time }, _hass, onChange) => {
    record("history/stream", entity_ids);
    const timer = setTimeout(() => onChange?.({
      states: Object.fromEntries(entity_ids.map((id) => [id, []])),
      start_time: new Date(start_time), end_time: end_time ? new Date(end_time) : new Date(),
    }), 1);
    return () => clearTimeout(timer);
  });
}

async function mountDashboard(provider, baseline) {
  const dashboard = document.createElement("ha-embed-dashboard");
  dashboard.id = "dashboard";
  const config = document.createElement("script");
  config.type = baseline ? "text/yaml" : "application/json";
  config.textContent = baseline ? await fetch("/baseline.yaml").then((response) => response.text()) :
    JSON.stringify({ title: "Synthetic PETKIT preview", views: [{
      title: "Synthetic Max2", path: "preview", panel: true,
      cards: [{ type: "custom:petkit-ble-card", device_id: "fountain-one" }],
    }] });
  dashboard.append(config);
  provider.append(dashboard);
  window.previewMounted = true;
}

async function bootstrap() {
  const parameters = new URL(location.href).searchParams;
  const theme = parameters.get("theme");
  const baseline = parameters.get("phase") === "before";
  if (!["light", "dark"].includes(theme)) throw new Error("Unknown theme");
  document.documentElement.dataset.theme = theme;
  await Promise.all([customElements.whenDefined("ha-embed-provider"), customElements.whenDefined("ha-embed-dashboard")]);
  // The official public custom-card helper loads genuine native components.
  // The native entities editor imports ha-card, ha-form and ha-icon itself.
  const helpers = await window.loadCardHelpers();
  helpers.createCardElement({ type: "entities", entities: [] });
  await customElements.whenDefined("hui-entities-card");
  await customElements.get("hui-entities-card").getConfigElement();
  await Promise.all(["ha-card", "ha-icon", "ha-form"].map((name) => customElements.whenDefined(name)));
  if (!baseline) {
    await import("/petkit-ble-card.js");
    await customElements.whenDefined("petkit-ble-card");
  }
  const data = await fetch("/fixture.json").then((response) => response.json());
  const provider = document.createElement("ha-embed-provider");
  provider.id = "provider";
  provider.setAttribute("color-scheme", theme);
  const script = document.createElement("script");
  script.type = "application/json";
  script.textContent = JSON.stringify({
    entities: Object.values(data.states),
    devices: Object.values(data.devices),
  });
  provider.append(script);
  document.querySelector("main").append(provider);
  await provider.updateComplete;
  const entities = { ...provider.hass.entities };
  for (const [id, entity] of Object.entries(data.entities)) entities[id] = { ...entities[id], ...entity };
  const devices = { ...provider.hass.devices };
  for (const [id, device] of Object.entries(data.devices)) devices[id] = { ...devices[id], ...device };
  window.previewServiceCalls = [];
  provider.hass.updateHass({
    entities,
    devices,
    language: "en", locale: { ...provider.hass.locale, language: "en" },
    callService: async (domain, service) => {
      window.previewServiceCalls.push({ domain, service });
      throw new Error("Visual preview must never call a service");
    },
  });
  provider.hass.updateStates(data.states);
  // The synthetic registry has no config entries; entity.platform supplies the integration filter.
  provider.hass.mockWS("config_entries/get", () => []);
  emptyHistory(provider.hass);
  await mountDashboard(provider, baseline);
}

function htmlPage(baseline) {
  const heading = baseline ? "Previous recommended integration dashboard; synthetic fixture; not production" :
    "PETKIT BLE card · synthetic source-CI preview";
  const explanation = baseline ? "Original integration template, unchanged. Unsupported time entities remain absent; statistic cards have no recorded history." :
    "Real packaged card and official Home Assistant components. The same generic synthetic fixture as the previous template.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PETKIT native component preview</title>
<style>html,body{margin:0;background:#fafafa;color:#212121;font-family:Roboto,Arial,sans-serif}html[data-theme=dark],html[data-theme=dark] body{background:#101317;color:#eef1f7}header{padding:12px 16px;border-bottom:1px solid #8885}h1{font-size:18px;margin:0 0 6px}p{font-size:12px;line-height:1.4;margin:4px 0;overflow-wrap:anywhere}ha-embed-provider,ha-embed-dashboard{display:block}ha-embed-dashboard{height:600px}</style>
<script type="module" src="/embed.js"></script></head><body><header>
<h1 id="phase">${heading}</h1>
<p>${explanation} No household observations or production connection.</p>
<p>Renderer ${FRONTEND_COMMIT.slice(0, 12)} · English-only framework. No device actions, history or production compatibility claim.</p>
</header><main></main><script type="module">${emptyHistory.toString()}\n${mountDashboard.toString()}\n(${bootstrap.toString()})();</script></body></html>`;
}

async function serverFor(frontendRoot, bundle, fixture, baseline, served) {
  const mime = { ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };
  const server = http.createServer((request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      const pathname = decodeURIComponent(url.pathname);
      if (pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
      let bytes; let contentType;
      if (pathname === "/") { bytes = Buffer.from(htmlPage(url.searchParams.get("phase") === "before")); contentType = "text/html; charset=utf-8"; }
      else if (pathname === "/fixture.json") { bytes = Buffer.from(JSON.stringify(fixture)); contentType = "application/json"; }
      else if (pathname === "/baseline.yaml") { bytes = baseline.bytes; contentType = "text/yaml; charset=utf-8"; }
      else if (pathname === "/petkit-ble-card.js") { bytes = bundle; contentType = "text/javascript"; }
      else {
        const filename = path.resolve(frontendRoot, "." + pathname);
        if (!filename.startsWith(frontendRoot + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
          response.writeHead(404); response.end("Not found"); return;
        }
        bytes = fs.readFileSync(filename); contentType = mime[path.extname(filename)] || "application/octet-stream";
      }
      served.set(pathname + url.search, { path: pathname + url.search, bytes: bytes.length, sha256: sha256(bytes) });
      response.writeHead(200, { "Content-Type": contentType }); response.end(bytes);
    } catch (error) {
      log("Local request failed: " + error.message);
      response.writeHead(400); response.end("Invalid request");
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return server;
}

async function fitDashboard(page) {
  let layout;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.evaluate(() => {
      const dashboard = document.querySelector("#dashboard");
      const scroller = dashboard.shadowRoot.querySelector(".scroller");
      if (!scroller) throw new Error("Official dashboard scroller missing");
      const height = Math.max(600, scroller.scrollHeight + Math.max(0, dashboard.clientHeight - scroller.clientHeight) + 2);
      if (height >= 12000) throw new Error("Unbounded content height");
      dashboard.style.height = height + "px";
    });
    await page.waitForTimeout(150);
    layout = await page.evaluate(() => {
      const scroller = document.querySelector("#dashboard").shadowRoot.querySelector(".scroller");
      return { content: scroller.scrollHeight, viewport: scroller.clientHeight };
    });
    if (layout.content <= layout.viewport + 2) break;
  }
  assert.ok(layout.content <= layout.viewport + 2, "Nested native scroller clips content");
  return layout;
}

async function nativeMessages(page) {
  return page.locator("hui-error-card, hui-warning").evaluateAll((elements) => {
    const content = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (["STYLE", "SCRIPT"].includes(node.nodeName)) return "";
      return [...node.childNodes].map(content).join(" ") + (node.shadowRoot ? content(node.shadowRoot) : "");
    };
    return elements.filter((element) => element.getBoundingClientRect().height > 0).map((element) => ({
      tag: element.localName,
      visible_text: content(element).replace(/\s+/g, " ").trim(),
      native_configuration_message: element._config?.message || null,
      native_configuration_error: element._config?.error || null,
    }));
  });
}

function baselineConsoleMatch(error, messages) {
  if (error.kind !== "console") return false;
  // The pinned native createLovelaceElement reports these exact arguments when
  // replacing invalid template cards/rows with a visible hui-error-card.
  const match = /^(?:card (?:statistic|entities|glance|gauge|entity|button|heading)|row undefined) Error: ([^\n]+)((?:\n\s+at [^\n]+)*)$/.exec(error.message);
  if (!match) return false;
  return messages.some((message) => message.tag === "hui-error-card" && message.visible_text &&
    message.native_configuration_message === match[1]);
}

function pngMetadata(output, file) {
  const bytes = fs.readFileSync(path.join(output, file));
  assert.ok(bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "Expected a genuine PNG capture");
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR");
  return { file, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes: bytes.length, sha256: sha256(bytes) };
}

function detailFramePlan({ width, height }) {
  assert.ok(Number.isInteger(width) && width >= 100 && width <= 1568, "Unsupported proof width");
  assert.ok(Number.isInteger(height) && height >= 100 && height < 12000, "Unbounded proof height");
  const bounds = { x: 0, y: 0, width, height };
  if (height <= 1568) return { mode: "primary-full-page", bounds, rectangles: [] };
  const overlap = 64;
  const count = Math.ceil((height - overlap) / (1344 - overlap));
  assert.ok(count >= 2 && count <= 10, "Unbounded detail count");
  const frameHeight = Math.ceil((height + (count - 1) * overlap) / count);
  assert.ok(frameHeight >= 100 && frameHeight <= 1344);
  const step = (height - frameHeight) / (count - 1);
  const rectangles = Array.from({ length: count }, (_, index) => ({
    x: 0, y: Math.round(index * step), width, height: frameHeight,
  }));
  assert.equal(rectangles[0].y, 0);
  assert.equal(rectangles.at(-1).y + frameHeight, height);
  for (let index = 1; index < rectangles.length; index += 1) {
    assert.ok(rectangles[index].y > rectangles[index - 1].y);
    assert.ok(rectangles[index - 1].y + frameHeight - rectangles[index].y >= overlap, "Detail coverage gap");
  }
  return { mode: "complete-page-overlap", bounds, overlap_min_px: overlap, rectangles };
}

async function captureReadableDetails(page, output, primary, plan, verify) {
  const captures = [];
  for (const [index, rectangle] of plan.rectangles.entries()) {
    const file = primary.file.replace(/\.png$/, `-detail-${String(index + 1).padStart(2, "0")}.png`);
    await page.screenshot({ path: path.join(output, file), fullPage: true, clip: rectangle, animations: "disabled" });
    await verify();
    const image = pngMetadata(output, file);
    assert.equal(image.width, rectangle.width, "Chromium clipped or scaled the detail width");
    assert.equal(image.height, rectangle.height, "Chromium clipped or scaled the detail height");
    assert.ok(image.bytes <= 5 * 1024 * 1024, "Detail exceeds native proof image limit");
    captures.push({ ...image, part: index + 1, parts: plan.rectangles.length,
      document_rect: rectangle, capture_method: "direct-chromium-page-clip",
      primary_file: primary.file, primary_sha256: primary.sha256 });
    log("Captured readable detail: " + file);
  }
  return captures;
}


async function editorDetailPlan(page, primary) {
  const bounds = await page.locator("petkit-ble-card-editor").evaluate((editor) => {
    const rectangle = editor.getBoundingClientRect();
    return { left: rectangle.left + scrollX, top: rectangle.top + scrollY,
      right: rectangle.right + scrollX, bottom: rectangle.bottom + scrollY,
      width: rectangle.width, height: rectangle.height };
  });
  assert.ok(bounds.width > 0 && bounds.height > 0, "The entire editor must have visible bounds");
  assert.ok(bounds.left >= 0 && bounds.right <= primary.width && bounds.top >= 0 && bounds.bottom <= primary.height, "Editor falls outside the primary capture");
  const rectangle = { x: 0, y: 0, width: primary.width, height: Math.min(primary.height, Math.ceil(bounds.bottom + 16)) };
  assert.ok(rectangle.height >= 100 && rectangle.height <= 1344, "Unexpected editor detail height");
  return { mode: "page-header-and-entire-editor", bounds, rectangles: [rectangle] };
}

async function assertCaptureClean(page, errors, blocked, baseline, messages) {
  const rejections = await page.evaluate(() => window.previewUnhandledRejections);
  assert.deepEqual(rejections, [], "Unhandled browser promise rejection after screenshot");
  assert.deepEqual(await page.evaluate(() => window.previewServiceCalls), []);
  const unexpected = baseline ? errors.filter((error) => !baselineConsoleMatch(error, messages)) : errors;
  assert.deepEqual(unexpected, [], "Unexpected native component/browser errors after screenshot");
  assert.deepEqual(blocked, [], "External network attempted after screenshot");
  return rejections;
}

async function capture(page, output, descriptor, errors, blocked) {
  await page.evaluate(() => document.fonts.ready);
  const layout = await fitDashboard(page);
  const messages = await nativeMessages(page);
  const baseline = descriptor.phase === "before";
  if (!baseline) assert.equal(await page.locator("hui-error-card").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2), false, "Horizontal overflow");
  assert.deepEqual(await page.evaluate(() => window.previewServiceCalls), []);
  const unexpected = baseline ? errors.filter((error) => !baselineConsoleMatch(error, messages)) : errors;
  assert.deepEqual(unexpected, [], "Unexpected native component/browser errors");
  assert.deepEqual(blocked, [], "External network attempted");
  let rejections = await page.evaluate(() => window.previewUnhandledRejections);
  assert.deepEqual(rejections, [], "Unhandled browser promise rejection");
  const history = await page.evaluate(() => window.previewHistoryRequests);
  assert.ok(history.every((request) => request.records_returned === 0));
  const file = `${descriptor.width}-${descriptor.theme}-${descriptor.phase}.png`;
  await page.screenshot({ path: path.join(output, file), fullPage: true, animations: "disabled" });
  const verify = async () => { rejections = await assertCaptureClean(page, errors, blocked, baseline, messages); };
  await verify();
  const primary = pngMetadata(output, file);
  assert.equal(primary.width, descriptor.width);
  const plan = descriptor.phase === "editor" ? await editorDetailPlan(page, primary) : detailFramePlan(primary);
  const details = await captureReadableDetails(page, output, primary, plan, verify);
  log("Captured " + file);
  return { ...descriptor, ...primary, layout, native_messages: messages,
    matched_baseline_console_errors: baseline ? structuredClone(errors) : [], history_requests: history, unhandled_rejections: rejections,
    detail_coverage: plan, detail_captures: details, proof_files: details.length ? details.map((image) => image.file) : [file] };
}

async function saveFailureDebug(page, output, descriptor, error, errors, blocked, captures) {
  const debug = {
    kind: "failed-native-preview-debug", acceptance_eligible: false,
    production_eligible: false, descriptor, page_url: page.url(),
    original_error: String(error.stack || error),
    browser_errors: structuredClone(errors), blocked_requests: [...blocked],
    screenshot: null, captures: structuredClone(captures),
  };
  let observationsTimeout;
  try {
    debug.page_observations = await Promise.race([
      page.evaluate(() => ({
        unhandled_rejections: window.previewUnhandledRejections ?? [],
        history_requests: window.previewHistoryRequests ?? [],
        editor_events: window.previewEditorEvents ?? [],
      })),
      new Promise((_, reject) => {
        observationsTimeout = setTimeout(() => reject(new Error("Failure-only page observations timed out after 10000 ms")), 10000);
      }),
    ]);
  } catch (diagnosticError) { debug.page_observations_error = String(diagnosticError); }
  finally { clearTimeout(observationsTimeout); }
  try {
    const file = "failure-debug.png";
    const target = path.join(output, file);
    await page.screenshot({ path: target, fullPage: true, animations: "disabled", timeout: 10000 });
    debug.screenshot = { file, sha256: sha256(fs.readFileSync(target)) };
  } catch (diagnosticError) {
    debug.screenshot_error = String(diagnosticError);
  }
  try {
    fs.writeFileSync(path.join(output, "failure-debug.json"), JSON.stringify(debug, null, 2) + "\n");
  } catch (diagnosticError) {
    process.stderr.write("Failure-only diagnostic metadata unavailable: " + String(diagnosticError) + "\n");
  }
}

async function captureBaseline(page, origin, output, width, theme, errors, blocked) {
  await page.goto(`${origin}/?theme=${theme}&phase=before`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.previewMounted && document.querySelector("#dashboard")?.config?.views?.length === 1);
  await page.locator("hui-sections-view").waitFor({ state: "visible" });
  await page.locator("hui-gauge-card").first().waitFor({ state: "visible" });
  await page.locator("hui-entities-card").last().waitFor({ state: "visible" });
  await page.waitForFunction(() => customElements.get("hui-statistic-card"));
  const statistics = page.locator("hui-statistic-card ha-card");
  await statistics.nth(0).waitFor({ state: "visible" });
  await statistics.nth(1).waitFor({ state: "visible" });
  await page.waitForFunction(() => ["sensor.petkit_ctw3_100_energy_today", "sensor.petkit_ctw3_100_water_purified_today"].every((id) =>
    window.previewHistoryRequests.some((request) => request.type === "recorder/statistic_during_period" && request.entity_ids.includes(id))));
  assert.equal(await page.locator("petkit-ble-card").count(), 0);
  assert.equal(await statistics.count(), 2, "Both original statistic cards must render");
  assert.ok(await statistics.evaluateAll((cards) => cards.every((card) => card.getBoundingClientRect().width > 0 && card.getBoundingClientRect().height > 0)), "Both statistic cards must be visible");
  const requests = await page.evaluate(() => window.previewHistoryRequests.filter((request) => request.type === "recorder/statistic_during_period"));
  assert.deepEqual([...new Set(requests.flatMap((request) => request.entity_ids))].sort(), ["sensor.petkit_ctw3_100_energy_today", "sensor.petkit_ctw3_100_water_purified_today"], "Both original statistic entities must request history");
  assert.ok(requests.every((request) => request.records_returned === 0), "Synthetic history must remain empty");
  assert.equal(await page.locator("hui-statistic-card ha-alert").count(), 0, "Empty history must not create statistic-card alerts");
  const screenshot = await capture(page, output, { width, theme, phase: "before" }, errors, blocked);
  errors.length = 0;
  return screenshot;
}

async function main() {
  const { values } = parseArgs({ options: {
    "frontend-root": { type: "string" }, "package-dir": { type: "string" },
    "card-asset": { type: "string" }, output: { type: "string" },
  } });
  for (const key of ["frontend-root", "package-dir", "card-asset", "output"]) assert.ok(values[key]);
  assert.equal(process.env.GITHUB_ACTIONS, "true", "Heavy rendering belongs in genuine configured GitHub CI");
  assert.equal(process.env.GITHUB_REPOSITORY, "alex-mextner/ha-petkit");
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  execFileSync("git", ["diff", "--exit-code", "HEAD", "--", "frontend", "custom_components/petkit_ble"], { stdio: "pipe" });
  const packageDirectory = path.resolve(values["package-dir"]);
  const buildBytes = fs.readFileSync(path.join(packageDirectory, "petkit-build.json"));
  const build = JSON.parse(buildBytes);
  assert.deepEqual(Object.keys(build).sort(), ["bundle_sha256", "package_sha256", "run_id", "schema", "source_commit", "version"]);
  const integrationManifest = JSON.parse(fs.readFileSync("custom_components/petkit_ble/manifest.json", "utf8"));
  assert.equal(build.schema, "petkit-ble-build/v1"); assert.equal(build.version, integrationManifest.version);
  assert.equal(build.source_commit, sourceCommit); assert.equal(String(build.run_id), process.env.GITHUB_RUN_ID);
  const packageBytes = fs.readFileSync(path.join(packageDirectory, "petkit_ble.zip"));
  const bundle = fs.readFileSync(values["card-asset"]);
  assert.ok(packageBytes.length <= 4 * 1024 * 1024 && bundle.length > 1000 && bundle.length <= 2 * 1024 * 1024);
  assert.equal(sha256(packageBytes), build.package_sha256); assert.equal(sha256(bundle), build.bundle_sha256);
  const frontendRoot = path.resolve(values["frontend-root"]);
  const output = path.resolve(values.output); fs.mkdirSync(output, { recursive: true });
  const renderer = rendererMetadata(frontendRoot, output);
  const fixture = makePreviewHass();
  const baseline = baselineTemplate(sourceCommit, fixture, output);
  fs.writeFileSync(path.join(output, "synthetic-fixture.json"), JSON.stringify(fixture, null, 2) + "\n");
  fs.writeFileSync(path.join(output, "petkit-build.json"), buildBytes);
  fs.writeFileSync(path.join(output, "petkit-ble-card.js"), bundle);
  const served = new Map(); const server = await serverFor(frontendRoot, bundle, fixture, baseline, served);
  const origin = "http://127.0.0.1:" + server.address().port;
  const { chromium } = require("playwright");
  let browser;
  const screenshots = [];
  try {
    browser = await chromium.launch({ headless: true });
    for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme, locale: "en-US", timezoneId: "UTC" });
      await context.addInitScript(observeUnhandledRejections);
      const errors = []; const blocked = [];
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) { blocked.push(route.request().url()); return route.abort(); }
        return route.continue();
      });
      await context.routeWebSocket("**", (socket) => { blocked.push("Unexpected WebSocket"); socket.close(); });
      const page = await context.newPage(); page.setDefaultTimeout(45000);
      page.on("pageerror", (error) => errors.push({ kind: "exception", message: String(error), name: error.name, stack: error.stack }));
      page.on("console", (message) => { if (message.type() === "error") errors.push({ kind: "console", message: message.text() }); });
      page.on("response", (response) => { if (response.status() >= 400) errors.push({ kind: "http", message: `HTTP ${response.status()} ${response.url()}` }); });
      try {
        await page.clock.setFixedTime(new Date("2026-01-01T10:00:00Z"));
        screenshots.push(await captureBaseline(page, origin, output, width, theme, errors, blocked));
        await page.goto(origin + "/?theme=" + theme, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => window.previewMounted && document.querySelector("#dashboard")?.config?.views?.length === 1);
        await page.locator("petkit-ble-card ha-card").waitFor({ state: "visible" });
        assert.equal(await page.locator("petkit-ble-card ha-card").evaluate((el) => !!el.shadowRoot), true, "Native ha-card must actually render");
        await page.locator("petkit-ble-card ha-icon").first().waitFor({ state: "visible" });
        screenshots.push(await capture(page, output, { width, theme, phase: "card" }, errors, blocked));
        const summaries = page.locator("petkit-ble-card details:not([open]) > summary");
        let count = 0;
        while (await summaries.count()) { await summaries.first().click(); assert.ok(++count <= 8); }
        assert.ok(count > 0);
        screenshots.push(await capture(page, output, { width, theme, phase: "expanded" }, errors, blocked));
        await page.locator("petkit-ble-card").evaluate(async (card) => {
          const editor = customElements.get("petkit-ble-card").getConfigElement();
          editor.style.cssText = "display:block;box-sizing:border-box;width:100%;max-width:720px;margin:16px auto;padding:16px";
          editor.hass = document.querySelector("#provider").hass;
          editor.setConfig({ type: "custom:petkit-ble-card", device_id: "fountain-one" });
          window.previewEditorEvents = [];
          editor.addEventListener("config-changed", (event) => {
            window.previewEditorEvents.push(structuredClone(event.detail.config));
            editor.setConfig(event.detail.config);
          });
          card.parentNode.append(editor); card.style.display = "none";
          document.querySelector("#dashboard").style.height = "600px";
          document.querySelector("#phase").textContent = "PETKIT BLE editor · synthetic source-CI preview";
          await editor.updateComplete;
        });
        const editor = page.locator("petkit-ble-card-editor");
        // Only the outer form owns Title; the optional helpers render a nested form.
        const form = editor.locator("ha-form").filter({ has: page.getByRole("textbox", { name: "Title", exact: true }) });
        await form.waitFor({ state: "visible" });
        assert.equal(await form.evaluate((el) => el.getRootNode().host?.localName === "petkit-ble-card-editor" && !!el.shadowRoot && el.shadowRoot.children.length > 0), true, "The outer native ha-form must actually render");
        const title = form.getByRole("textbox", { name: "Title", exact: true });
        await title.waitFor({ state: "visible" });
        await editor.getByRole("switch", { name: "Read only", exact: true }).waitFor({ state: "visible" });
        await editor.getByText("Test fountain", { exact: true }).first().waitFor({ state: "visible" });
        await title.fill("Synthetic fountain — editor verified");
        await title.press("Tab");
        await page.waitForFunction(() => window.previewEditorEvents.some((config) => config.title === "Synthetic fountain — editor verified"));
        const events = await page.evaluate(() => window.previewEditorEvents);
        assert.equal(events.at(-1).title, "Synthetic fountain — editor verified");
        assert.equal(events.at(-1).device_id, "fountain-one");
        assert.equal(events.at(-1).type, "custom:petkit-ble-card");
        screenshots.push(await capture(page, output, { width, theme, phase: "editor", editor_config_change: { event_count: events.length, config: events.at(-1) } }, errors, blocked));
      } catch (error) {
        await saveFailureDebug(page, output, { width, theme }, error, errors, blocked, screenshots);
        throw error;
      } finally { await context.close(); }
    }
    assert.equal(screenshots.length, 16);
    fs.writeFileSync(path.join(output, "receipt.json"), JSON.stringify({
      kind: "source-ci-official-ha-component-preview", production_eligible: false,
      fixture_kind: "41 generic synthetic CTW3 states, identical before/after; no household observations",
      fixture_sha256: sha256(fs.readFileSync(path.join(output, "synthetic-fixture.json"))),
      source_commit: sourceCommit, build, renderer, baseline: baseline.metadata,
      run_url: `https://github.com/alex-mextner/ha-petkit/actions/runs/${build.run_id}`,
      final_successful_ci_must_be_verified_separately: true,
      rendered_at: new Date().toISOString(), service_calls: 0,
      native_components: ["ha-card", "ha-icon", "ha-form"],
      live_ha_used: false, device_actions_verified: false, history_verified: false,
      history_mode: "All recorder/history reads return empty data; no historical values are fabricated",
      proof_selection: {
        before: screenshots.filter((shot) => shot.phase === "before").flatMap((shot) => shot.proof_files),
        after: screenshots.filter((shot) => shot.phase !== "before").flatMap((shot) => shot.proof_files),
        method: "Original primary images retained; long pages use complete overlapping direct Chromium frames, editors use their entire actual bounds with the page header",
      },
      served_local_assets: [...served.values()], screenshots,
    }, null, 2) + "\n");
    log("DONE 4 original-template and 12 actual component/editor screenshots; no production authorization");
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
    fs.copyFileSync(logPath, path.join(output, "execution.log"));
  }
}

log("Private automatic log: " + logPath);
main().catch((error) => { log(error.stack || String(error)); process.exitCode = 1; });
