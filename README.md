# Petkit BLE — Home Assistant Integration

[![Package checks](https://github.com/alex-mextner/ha-petkit/actions/workflows/card.yml/badge.svg?branch=main)](https://github.com/alex-mextner/ha-petkit/actions/workflows/card.yml)
[![HACS](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://hacs.xyz)

Local Bluetooth integration for **Petkit water fountains** (W4, W5, CTW3 series).  
Communicates directly over BLE — no cloud, no API token, no Petkit account required.

## Supported Devices

| Model     | BLE Name       | Notes                          |
|-----------|---------------|-------------------------------|
| CTW3      | Petkit_CTW3*  | Battery + AC, extra sensors   |
| CTW2      | Petkit_CTW2   |                               |
| W5C       | Petkit_W5C    |                               |
| W5N       | Petkit_W5N    |                               |
| W5        | Petkit_W5     |                               |
| W4X UVC   | Petkit_W4XUVC |                               |
| W4X       | Petkit_W4X    |                               |

## Local fountain card

This integration includes **custom:petkit-ble-card**, a local responsive dashboard card with device selection, actual fountain status, all supported controls and confirmed care actions. It adapts the MIT-licensed Petkit Device Cards for the BLE registry. See [card setup and resource configuration](docs/card.md). The card is supported/tested on Home Assistant 2026.9.3; existing BLE requirements remain unchanged.

## Features

- **Sensors**: filter life %, pump runtime, water purified, energy today, filter days remaining, days since clean, last cleaned, battery (CTW3), RSSI
- **Binary sensors**: pump running, water missing, filter warning, hardware failure, DND, pet detected (CTW3), AC power (CTW3), low battery (CTW3), UVC active (CTW3)
- **Select**: operating mode (Normal / Smart)
- **Number**: Smart mode work & sleep duration (minutes), LED brightness (max 3 on CTW3, 10 on others), battery work & sleep duration in seconds (CTW3)
- **Time**: Do Not Disturb (DND) start & end times, LED schedule start & end times (non-CTW3)
- **Buttons**: reset filter, reset clean counter, pump on, pump off
- **Switches**: power on/off; CTW3 smart-mode and battery-mode detection
- **ESPHome Bluetooth proxy support** — works transparently via Home Assistant's native Bluetooth stack

## Documentation & Wiki

For full documentation, entity reference, setup guides, and automation examples, see the [Documentation Suite](docs/README.md):

- [Supported Devices & Hardware Variants](docs/supported-devices.md)
- [Entity Reference & Calculation Formulas](docs/entities.md)
- [Installation & ESPHome Proxy Setup](docs/setup.md)
- [Troubleshooting & Debug Logging](docs/troubleshooting.md)
- [Automation Examples](docs/automations.md)

## Requirements

- Home Assistant 2024.1 or newer
- A Bluetooth adapter or [ESPHome Bluetooth proxy](https://esphome.io/components/bluetooth_proxy.html)

## Installation via HACS

1. In HACS → **Integrations** → ⋮ → **Custom repositories**
2. Add `https://github.com/alex-mextner/ha-petkit` with category **Integration**
3. Install **Petkit BLE** and restart Home Assistant

HACS installs the tested release ZIP, including the compiled card. The default source branch is not offered as an installable release.

## Testing the Dev Branch

> **Note:** HACS 2.x no longer supports branch selection in the UI. Use one of the methods below to test the `dev` branch.

### Option A — Install a tested release ZIP

Download **`petkit_ble.zip`** from this repository's [releases](https://github.com/alex-mextner/ha-petkit/releases), then extract its contents directly into `/config/custom_components/petkit_ble/` and restart Home Assistant. The ZIP includes the integration and the compiled local card. GitHub's automatically generated source-code archives contain the source only.

### Option B — HACS beta release

A successful `dev` pipeline publishes a pre-release such as `v1.12.0-beta.42` after all package checks pass. Enable **Show beta releases** in HACS and select that pre-release. Stable versions use `v<manifest version>`; the publisher refuses to overwrite an existing version.

### Option C — Build a source checkout

On a development machine with **Node.js 24**, clone the desired source revision, then build the card before copying the integration:

```bash
git clone -b dev https://github.com/alex-mextner/ha-petkit.git
cd ha-petkit/frontend
npm ci --ignore-scripts --no-audit --no-fund
npm run build
```

Copy the resulting `custom_components/petkit_ble/` folder into Home Assistant. No Node.js installation is needed on the HA host when using the release ZIP or HACS.

## Configuration

After installation, go to **Settings → Devices & Services → Add Integration → Petkit BLE**.

HA will scan for nearby Petkit fountains automatically. If none appear, enter the device's Bluetooth MAC address manually (found in the Petkit app or your router's ARP table).

The integration polls the fountain every 60 seconds. Commands (pump on/off, filter reset) connect on demand and refresh the state immediately after.

## Dashboard

A ready-made dashboard YAML is included in [`docs/dashboard.yaml`](docs/dashboard.yaml) that mirrors the Petkit iOS app layout.

### Import the dashboard

1. In Home Assistant, go to **Settings → Dashboards → Add Dashboard**
2. Choose **New dashboard from scratch**
3. Open the new dashboard, click ⋮ → **Edit dashboard** → ⋮ → **Raw configuration editor**
4. Paste the contents of [`docs/dashboard.yaml`](docs/dashboard.yaml)
5. Save

> **Note:** The YAML uses entity prefix `petkit_ctw3_100`. If your device has a different prefix, use find-and-replace to update all entity IDs.

### Sections

| Section | Contents |
|---------|----------|
| **Controls** | Power switch, mode selector (Normal/Smart) |
| **Status** | Pump running, pet drinking, AC power, DND, warnings |
| **Daily Statistics** | Water purified, energy used, pump runtime, drink events |
| **Filter** | Filter life gauge, days remaining, reset button |
| **Battery** | Battery gauge, voltage, AC power, pump suspended |
| **Settings** | Smart work/sleep timing, LED brightness & schedule, DND schedule |
| **Device Info** | Firmware, hardware version, BLE RSSI, total pump runtime, UVC |

---

## Troubleshooting

### "This device is already initialized with a secret" / re-pair loop

Each fountain stores a pairing **secret**. The first time you add a device, the
integration registers a random secret with it; on later connections it
authenticates with that stored secret. A device that was previously paired —
with the PetKit app, or with an earlier Home Assistant setup whose secret was
lost — already holds a secret.

When this happens the config flow shows a **"Device Already Paired"** step
instead of failing, offering **Re-pair now** or **Cancel**. Choosing
**Re-pair now** registers a fresh secret with the device. This overwrites the
existing pairing, so:

- The PetKit app will no longer connect to the fountain until you factory reset it.
- Only one controller (the app **or** Home Assistant) owns the device at a time.

If re-pairing keeps failing, bring the fountain closer to the Bluetooth adapter
(or proxy) and retry. As a last resort, factory reset the device: detach the
control module, hold the power button for ~3 seconds until the LEDs flash, then
add it again.

> Older releases dead-ended here with an "already initialized, factory reset
> first" error even though a reset often did not clear the binding. The re-pair
> step replaces that loop.

---

## Protocol Notes

Communication uses a proprietary BLE protocol over two GATT characteristics (notify + write-without-response). Authentication is required on every connection.

---

## Development

### Branching Strategy

```
feature/* or fix/*
        │
        ▼  Pull Request + lint check
       dev         ← development & testing
        │
        ▼  Pull Request + lint check
      main         ← production (HACS users)
                      → automatic GitHub Release
```

| Branch | Purpose | Protected |
|---|---|---|
| `main` | Stable production release | ✅ PR required + lint must pass |
| `dev` | Integration & testing | ✅ PR required + lint must pass |
| `feature/*` | New functionality | Free — PR to `dev` |
| `fix/*` | Bug fixes | Free — PR to `dev` |
| `chore/*` | Non-code changes (docs, CI, repo tooling) | Free — PR to `dev` (or direct to `main` if unrelated to integration) |

### Contributing

1. Branch off `dev`:
   ```bash
   git checkout dev
   git checkout -b feature/my-feature
   ```
2. Commit your changes:
   ```bash
   git commit -m "feat: description of the change"
   ```
3. Push and open a **Pull Request to `dev`**:
   ```bash
   git push origin feature/my-feature
   ```
4. The lint check (ruff) and Copilot code review run automatically.
5. When `dev` is stable, a PR to `main` is opened to trigger a release.

### Releases

A successful `main` pipeline publishes the tested integration ZIP after Python, HACS, hassfest, secret scanning, component/browser and native frontend checks pass. Stable tags use the `version` field in `manifest.json`; existing tags are not overwritten.

Before a new release, update `custom_components/petkit_ble/manifest.json`, `CARD_VERSION` in `custom_components/petkit_ble/frontend.py`, and `frontend/package.json`; regenerate `frontend/package-lock.json` with the same package version. CI checks that the bundle and resource cache version match the manifest. A `main` push with an existing stable tag stops publication with an error, including a rerun: the release is immutable and a new source commit needs a new version.

The six-field build companion binds the release to its exact source commit, bundle/package SHA256 hashes and real workflow run. See [release package details](docs/card.md#tested-release-packages).

### Local Development

```bash
# Install linter
pip install ruff

# Check for lint errors
ruff check custom_components/

# Check formatting
ruff format --check custom_components/

# Auto-fix issues
ruff check --fix custom_components/
```
