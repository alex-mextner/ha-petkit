# Third-party notices

The Petkit BLE card adapts the device registry mapping, grouped-card structure, card header styles and visual editor from [Home Assistant Extras — Petkit Device Cards](https://github.com/homeassistant-extras/petkit-device-cards), revision `c5945d740b08bd3f3bb8ae8be0017dfe8c16ef5f`.

Original author: Patrick Masters / Home Assistant Extras. The repository's [LICENSE](https://github.com/homeassistant-extras/petkit-device-cards/blob/c5945d740b08bd3f3bb8ae8be0017dfe8c16ef5f/LICENSE) grants the MIT license; its complete notice is included in `LICENSE.upstream` and the packaged asset. The upstream package metadata separately says ISC; this adaptation follows the explicit repository LICENSE accompanying the copied source.

Adapted paths: `src/cards/card.ts`, `src/cards/editor.ts`, `src/delegates/utils/card-entities.ts`, `src/theme/styles.ts`. The BLE card uses its own element names, registry filtering, state model, controls, local artwork and styles. It does not register or replace `petkit-device`.

Lit is distributed under its BSD-3-Clause license. The complete notices for the locked lit, lit-html, lit-element and @lit/reactive-element packages are included in the packaged module, alongside their retained source license comments.
