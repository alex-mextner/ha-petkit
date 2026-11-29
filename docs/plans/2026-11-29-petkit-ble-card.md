# Petkit BLE card implementation plan

## Goal and contract

Ship a reusable `custom:petkit-ble-card` with this integration. Adapt the MIT-licensed header, grouped sections, device registry mapping, and visual editor from [Petkit Device Cards](https://github.com/homeassistant-extras/petkit-device-cards/tree/c5945d740b08bd3f3bb8ae8be0017dfe8c16ef5f), retaining its notice. Bundle every runtime dependency; do not fetch branding or code from external sites.

```yaml
type: custom:petkit-ble-card
device_id: YOUR_DEVICE_REGISTRY_ID
title: Fountain
show_diagnostics: false
# Optional household helpers; none are required or inferred.
alerts:
  connection: binary_sensor.fountain_connection
  voice_enabled: input_boolean.fountain_voice
  voice_volume: input_number.fountain_voice_volume
  voice_hours: "08:00–22:00"
```

Asset: `custom_components/petkit_ble/www/petkit-ble-card.js`.
Resource: `/petkit_ble/petkit-ble-card.js?v=1.12.0`, type `module`.
YAML resource collections require an explicit resource declaration. Storage resources are registered idempotently; only a resource created and owned by the integration may be removed on deletion of the last entry. Reloading an entry must not remove the resource. Static HTTP routes remain until Home Assistant restarts.

## Implementation

1. Write pure registry/state/action model tests and browser interaction tests. Resolve by device ID, platform, domain and translation key; renamed entity IDs remain supported.
2. Implement the TypeScript/Lit card and editor under `frontend/src/`. Keep the original grouped-card structure and add a responsive fountain summary, metric tiles and usable controls.
3. Expose all fourteen real CTW3 controls: six switches, five numbers, mode selection, filter reset and cleaning reset. Never include settings initialization. Button state `unknown` means never pressed and is usable.
4. Separate configured power, actual pump activity, and the water-missing flag. Show battery/filter readings; no tank percentage, drinking volume or invented device capability. Low filter life is maintenance. Unknown/unavailable must stay visible. Timestamps mean last entity change, not last successful Bluetooth poll.
5. Add keyboard/focus behavior, responsive light/dark styling, localized English/Russian labels, reset confirmations, bounded pending state and explicit service/permission errors. Optional voice helpers are supplied by the dashboard; this card never implements or infers household notification policy.
6. Add optional frontend setup without changing the BLE protocol or polling sequence. Preserve BLE operation without frontend/Lovelace and on older Home Assistant; document the card's static-serving version requirement. Use supported HTTP and Lovelace collection APIs.
7. Keep TypeScript, lockfiles and complete license notices in Git. Build the deterministic module in established CI and include it in the standard HACS release ZIP with all tracked integration files. A separate six-field companion records exact source commit, version, module/package SHA256 and real CI run ID. Test the packaged module and run Python integration lifecycle tests against actual Home Assistant 2026.9.3 in a separate CI environment from existing stub tests. Publish only after every existing and new applicable gate passes; never overwrite an existing release tag.
8. Produce premerge source evidence using the official pinned Home Assistant frontend renderer: four before images of the unchanged recommended integration YAML at commit 90f1ce520f3e213fc542f0cf6716aa7cc4365d18, and twelve new card/editor screenshots across desktop/mobile and light/dark, collapsed/expanded states. Both phases share explicit synthetic CTW3 values and empty recorder history; the before is not production. Bind the baseline to its original Git blob and SHA256, images to exact source SHA and packaged asset hash, and independently inspect them. After a successful main release, the parent dashboard uses the exact released asset for its broader household-state preview.
9. Run required native independent final-diff reviews, genuine CI, merge/release through the normal workflow, then let the production owner deploy and verify.

## Acceptance and boundaries

All fourteen usable controls are visible or accessible through clearly labeled sections; disabled/recovery-only entities are not substituted. Editor/stub selection works for `petkit_ble`; multiple devices require explicit selection. Reset buttons require a separate confirmation; non-admin permission errors never appear as success. BLE commands and speech are not exercised physically at night. Component tests use synthetic states and a fake service boundary, while production observation remains read-only until the runtime owner schedules safe verification.

No parent configuration, production files, Bluetooth secrets, pairing behavior or unrelated device support changes belong to this source task. Source task: [#8](https://github.com/alex-mextner/ha-petkit/issues/8).
