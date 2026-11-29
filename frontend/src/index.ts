import { PetkitBleCard } from "./card";
import { PetkitBleCardEditor } from "./editor";
if (!customElements.get("petkit-ble-card")) customElements.define("petkit-ble-card", PetkitBleCard);
if (!customElements.get("petkit-ble-card-editor")) customElements.define("petkit-ble-card-editor", PetkitBleCardEditor);
window.customCards ??= [];
if (!window.customCards.some((card) => card.type === "petkit-ble-card")) {
  window.customCards.push({
    type: "petkit-ble-card", name: "Petkit BLE",
    description: "Local Petkit fountain status, controls and maintenance.", preview: true,
  });
}
