# Source CI native component preview

`frontend/render-native-preview.mjs` is a separate premerge/source-CI entrypoint.
It does not relax the production verifier, which requires a published package
from a fully successful main push workflow at the exact deployment pin.

The runner reuses the official embed renderer, English asset integrity checks,
local-only HTTP/browser boundary and scroller checks from the parent preview. It
extends the source repository's generic interaction fixture only for this
preview, in `frontend/tests/preview-fixture.mjs`. The same 41 supported synthetic
CTW3 states and entity registry are used for both phases. Entity IDs follow the
original public template's documented `petkit_ctw3_100` prefix; values are
fictional examples and the interaction-test fixture is unchanged.
No observed household entity, device, room, endpoint or credential is included.
The generated receipt says `production_eligible: false` and requires separate
verification of the actual final GitHub CI result.

## Genuine CI setup

The source checkout for this job uses `fetch-depth: 0` so the real previous
template commit is available and can be verified as an ancestor of source HEAD.

Check out official `home-assistant/frontend` at the immutable commit
`8f0a6539ac2ad57efd76f8a57e931ee61dc09063`, then use `actions/setup-node` with that
checkout's `.nvmrc` (24.22.3). Its package manager is pinned to pnpm 12.23.0.
Inside that checkout, run:

```sh
corepack enable
pnpm install --frozen-lockfile
./node_modules/.bin/gulp build-demo-e2e
```

That build step must set these environment values:

```yaml
NODE_OPTIONS: --max_old_space_size=6144
IS_TEST: "true"
SKIP_FETCH_NIGHTLY_TRANSLATIONS: "true"
```

The supported skip flag prevents the demo target's interactive OAuth setup.
The unchanged official pipeline generates English from tracked `en.json`; the
runner verifies the generated language hashes and actual English base asset.
It does not claim a complete Russian framework translation.

In the source `frontend` directory, use the existing lockfile and Playwright
1.58.2 dependency:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npx playwright install --with-deps chromium
```

All installs, browser/dependency setup and rendering above belong only in the
configured genuine CI job, never a manual workstation or owner-server run.

Download this source run's `petkit-ble-<source_commit>` artifact and use the same
validated extraction of its integration ZIP as the packaged HA test. From the
source repository root, run:

```sh
node frontend/render-native-preview.mjs \
  --frontend-root petkit-preview-frontend/demo/dist \
  --package-dir "$RUNNER_TEMP/petkit-package" \
  --card-asset "custom_components/petkit_ble/www/petkit-ble-card.js" \
  --output "$RUNNER_TEMP/petkit-source-native-preview"
```

The package directory contains `petkit_ble.zip` and `petkit-build.json`. The
six-key companion schema, source HEAD, current workflow run ID, package hash and
extracted bundle hash must match. The workflow artifact should include the
entire preview output plus `/tmp/petkit-source-native-preview-*/execution.log`
even on failure. A final successful CI result and visual inspection remain
required before counting the images as acceptance evidence.

If a browser case fails, `failure-debug.png` and `failure-debug.json` may record
its current page and original error before the context closes. These files are
failure-only diagnostics and never count as accepted screenshots. The original
error is rethrown, and the workflow remains failed.

## Scope and provenance

The runner retains 16 primary images at 390px and 1440px widths in light and dark themes:
four before images, eight collapsed/expanded card images and four actual editor
images. The before is the previously recommended native integration template
`docs/dashboard.yaml` at commit `90f1ce520f3e213fc542f0cf6716aa7cc4365d18`,
Git blob `9125018055f980b787495fa5c129456480cc735a`, SHA-256
`330b0f330d635d1c29dc49b868ef7f26b3dd91b3af49717bfc8f772736c2d5bb`.
Its exact bytes are passed to the official embed's native `text/yaml` parser,
copied into the artifact, and never rewritten. Every supported entity used by
that template is included in the common fixture. Its four unsupported CTW3 time
entities remain absent. The before label explicitly says this is the previous
recommended integration dashboard with synthetic data, not production.

For readable proof, pages taller than 1568px also have direct Chromium detail
captures: balanced full-width rectangles at most 1344px high, overlapping by at
least 64px and covering the entire page. The editor resets only its preview
container height and adds a direct frame containing the page header and the whole
actual editor. No PNG is resized or edited. The receipt retains primary hashes,
every detail rectangle and hash, and the complete before/after `proof_selection`.
The same strict browser, network, rejection and service guards run after every
capture; the original 16 primary images remain in the artifact.

The official mock backend's recorder and history handlers are explicitly
overridden with empty results. No fabricated historical values are supplied to
the original statistic cards. Every read and its zero record count is recorded
in the receipt. Actual native missing-data or configuration messages remain
visible in the before and are listed in the receipt. A console error is allowed
there only if it exactly matches the pinned native card/row creation format and
the message of a visibly rendered native error card. All other console errors,
page exceptions, HTTP failures and external requests fail. The new card and
editor retain the strict zero-error requirement.

The runner loads native
`ha-card`, `ha-icon` and `ha-form` using official `window.loadCardHelpers`, an
ordinary native entities card and its standard `getConfigElement()` API. It
does not register substitute native elements. Only card disclosure summaries
are clicked; no service, maintenance, phone or speaker action is sent.

The official native editor is loaded to register the framework components. The
actual PETKIT editor from `getConfigElement()` is then rendered with the same
provider fixture and inherited native theme. Preview-only sizing is applied
directly to that editor inside the native shadow tree. It waits for the real
Title text input, Read only switch and selected synthetic device, then verifies
one title edit produces the actual editor's `config-changed` event with the same
device and card type. This changes only the synthetic editor configuration.
The runner fails on missing native
rendered shadow roots, errors, external network/WebSocket attempts, document
overflow or nested dashboard clipping. Device-control interaction contracts are
covered separately by source component tests; these images do not test live HA,
device commands, history or a production dashboard.

Primary sources at the pinned official renderer:

- [Original recommended integration template](https://github.com/alex-mextner/ha-petkit/blob/90f1ce520f3e213fc542f0cf6716aa7cc4365d18/docs/dashboard.yaml)
- [Official native YAML embed example](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/demo/src/html/components.html.template)
- [Embed entrypoint and public card helpers](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/demo/src/embed/entrypoint.ts)
- [Provider mock backend](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/demo/src/embed/ha-embed-provider.ts)
- [Native entities card editor API](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/src/panels/lovelace/cards/hui-entities-card.ts)
- [Genuine ha-card/form/icon imports](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/src/panels/lovelace/editor/config-elements/hui-entities-card-editor.ts)
- [Native error-card console format](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/src/panels/lovelace/create-element/create-element-base.ts)
- [Native recorder mock replaced with empty data](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/demo/src/stubs/recorder.ts)
- [Native history mock replaced with empty data](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/demo/src/stubs/history.ts)
- [Supported demo build target](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/build-scripts/gulp/demo.js)
- [Noninteractive translation fetch opt-out](https://github.com/home-assistant/frontend/blob/8f0a6539ac2ad57efd76f8a57e931ee61dc09063/build-scripts/gulp/fetch-nightly-translations.mts)
