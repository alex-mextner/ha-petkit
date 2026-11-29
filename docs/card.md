# Petkit BLE card

`custom:petkit-ble-card` is a local Lovelace card packaged with this integration. It adapts the MIT-licensed [Petkit Device Cards](https://github.com/homeassistant-extras/petkit-device-cards) grouped layout and editor specifically for the `petkit_ble` device registry. It has its own element and resource names; it does not replace the cloud integration's `petkit-device` card.

The card and automatic resource lifecycle are supported and tested on Home Assistant **2026.9.3**. The integration's existing BLE requirements are unchanged. Older Home Assistant installations keep BLE functionality; when the required asynchronous static-file API is absent the optional card setup is skipped. The card contains its runtime dependencies and artwork, with no third-party runtime requests.

## Add the card

For a normal storage resource collection, the integration registers one module automatically. Its URL combines the version with the installed bundle’s SHA256:

```text
/petkit_ble/petkit-ble-card.js?v=1.12.0&h=<bundle-sha256>
```

Reload the browser after upgrading. The automatic URL changes when the module bytes change, including between betas with the same manifest version. The static route does not send a month-long cache policy. Resource registration does not reload an already open browser tab.

For **`lovelace.resource_mode: yaml`**, declare the resource explicitly in `configuration.yaml`:

```yaml
lovelace:
  resource_mode: yaml
  resources:
    - url: /petkit_ble/petkit-ble-card.js?v=1.12.0
      type: module
```

Merge this entry into your existing Lovelace configuration and update its version when upgrading. For manual beta updates that share a manifest version, append `&h=` followed by the release companion’s `bundle_sha256` and update that hash with the installed module. Stable version URLs remain supported. A YAML dashboard can use storage resources, and a storage dashboard can use YAML resources: the resource collection determines the behavior.

Add the card in the dashboard editor and choose a **Petkit BLE** device, or use:

```yaml
type: custom:petkit-ble-card
device_id: YOUR_HOME_ASSISTANT_DEVICE_ID
title: Fountain
show_diagnostics: false
```

`device_id` is the Home Assistant device registry ID, not a Bluetooth address or a key. The editor filters to this integration. The stub selects a device automatically only when exactly one enabled Petkit BLE device exists. Entity renaming is supported because mapping uses device ID, integration, domain and translation key, not entity-name prefixes.

## What it shows

Power is the configured fountain setting; pump activity is the actual reported pump flag. The water indicator shows the device's **water-missing warning**, not a measured tank level. Unknown or unavailable values remain explicit. If Home Assistant disconnects or a supplied connectivity helper turns off, retained metrics are labeled as last known.

Battery and filter values are the reported percentages. Low filter life is a maintenance reminder. Diagnostic estimates are labeled as estimates; water circulation is not measured drinking volume. The cleaning counter starts when the integration is configured or the owner resets it; its timestamp does not prove a physical cleaning occurred.

The CTW3 / Eversweet Max 2 view exposes all fourteen usable controls:

| Group | Controls |
| --- | --- |
| Operation | Power; normal/smart mode |
| Smart mode | Work minutes; rest minutes; pet detection |
| Battery mode | Work seconds; rest seconds; pet detection |
| Settings | Light; brightness; do not disturb; child lock |
| Care | Filter reset; cleaning reset |

Selecting a mode also turns the fountain on, following the integration's existing behavior. Numbers and schedule times commit when leaving the field or pressing Enter. Intermediate, invalid, empty, and unchanged edits send no command. The card preserves an in-progress edit when unrelated HA state updates arrive. It shows authoritative HA states and never treats a service response as proof of a physical result.

Reset actions require separate confirmation. A never-pressed button normally has state `unknown` and remains usable; `unavailable` disables it. The recovery-only Initialize CTW3 Settings action is deliberately excluded.

Other supported fountain models show the controls and readings that their integration entities expose, including schedule controls where available. The card adds no new BLE device support. Current driver aliases are CTW3, CTW2, W5C, W5N, W5, W4XUVC and W4X; firmware capabilities vary.

## Optional household helpers

These helpers are supplied by your own automations. The reusable card contains no household entity IDs or notification policy:

```yaml
type: custom:petkit-ble-card
device_id: YOUR_HOME_ASSISTANT_DEVICE_ID
alerts:
  connection: binary_sensor.your_fountain_connection
  voice_enabled: input_boolean.your_fountain_voice
  voice_volume: input_number.your_fountain_voice_volume
  voice_hours: "08:00–22:00"
```

All fields are optional. `voice_hours` is explanatory text; your automation enforces the schedule. `voice_volume` uses the supplied helper's actual limits, step and unit. Do not add a helper reference unless that entity exists.

`read_only: true` disables card actions. Home Assistant remains the authority for user permissions; denied actions show an error and can be retried after permissions change. Controls are disabled when unavailable or while a command is pending. A response timeout is uncertain: check the reported state before retrying.

## Resource ownership and removal

Entry reloads and temporary unavailability preserve the module. The integration manages its automatic storage resource: deleting that resource manually while a device entry remains causes it to be restored on the next setup. During final-entry cleanup, ignored discoveries and disabled entries do not retain the resource. Re-enabling a configured device restores its resource. Deleting the final Petkit BLE entry removes only a storage resource that this integration created and still owns. Manual resources and YAML resources remain under user control. If a managed resource's URL is changed to an unrelated resource, it is preserved. The running HTTP route remains until HA restarts, because removing routes from the live router is unsupported.

If the module is absent in an unbuilt source checkout, setup logs a warning and skips the optional route and resource. Build the frontend or install the tested release ZIP, then reload the integration.

The release ZIP places the module at `www/petkit-ble-card.js`; installation puts it under `custom_components/petkit_ble/` alongside the static serving code. HACS installs this ZIP using the integration’s standard `zip_release` support. No copy to `www` and no separate frontend repository installation are required.

## Development and evidence

Frontend source is in `frontend/src/`. Git stores the TypeScript source, lockfile and licenses; release artifacts contain the compiled module. With Node.js 24, run `npm ci --ignore-scripts` and `npm run build` from `frontend/` to create it. The generated file is visibly untracked and must not be committed. `npm run check:bundle` rebuilds and checks that the generated bytes are reproducible. CI runs TypeScript checks, pure state/registry tests, browser interaction tests using the actual module, and a separate real Home Assistant 2026.9.3 resource-lifecycle suite. The lightweight browser fixture is a service-boundary test, not a replica of the Home Assistant frontend.

For dashboard visual acceptance, render the exact packaged module inside the real supported Home Assistant frontend and retain its source commit and asset hash with desktop/mobile and light/dark images. Physical fountain controls and audible announcements are not exercised by these synthetic CI scenarios.

Attribution and the complete original MIT notice are in [`frontend/THIRD_PARTY_NOTICES.md`](../frontend/THIRD_PARTY_NOTICES.md) and [`frontend/LICENSE.upstream`](../frontend/LICENSE.upstream). The notice is also included in the shipped module.

## Tested release packages

The `Petkit BLE card` workflow builds the exact source commit and runs the existing Python, Ruff, HACS, hassfest and secret checks, plus the browser and packaged HA suites. The native [card and editor preview](native-preview.md) uses the same built module. Publication waits for every required job.

`petkit_ble.zip` contains the tracked integration files at its root, its MIT license, and the compiled `www/petkit-ble-card.js` with full bundled license notices. Entries have fixed timestamps, sorted names and regular-file permissions, so the archive is reproducible. The separate `petkit-build.json` records `schema`, `source_commit`, `version`, `bundle_sha256`, `package_sha256` and the genuine GitHub Actions `run_id`; it is outside the ZIP to avoid a self-referential hash.

Stable release tags are `v<manifest version>` (this release: `v1.12.0`). Existing tags and assets are never overwritten; a new release needs a new version. A Git-based deployment can keep its source checkout pinned and add only the verified generated module after checking every tracked integration file against that source commit.
