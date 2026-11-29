import { createServer } from "node:http";
import { readFile, mkdtemp, writeFile, appendFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
const root = dirname(fileURLToPath(import.meta.url));
const files = {
  "/": [resolve(root, "index.html"), "text/html"],
  "/fixture.mjs": [resolve(root, "fixture.mjs"), "text/javascript"],
  "/petkit-ble-card.js": [resolve(root, "../../custom_components/petkit_ble/www/petkit-ble-card.js"), "text/javascript"],
};
const logDir = await mkdtemp(resolve(tmpdir(), "petkit-ble-card-component-"));
const logPath = resolve(logDir, "server.log");
await writeFile(logPath, "", { mode: 0o600, flag: "wx" });
const log = async (message) => {
  console.log(message);
  await appendFile(logPath, new Date().toISOString() + " " + message + "\n", { mode: 0o600 });
};
await log("Component server log: " + logPath);
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const entry = files[path];
  if (!entry) { res.writeHead(404).end(); return; }
  try { const data = await readFile(entry[0]); res.writeHead(200, { "Content-Type": entry[1] }); res.end(data); }
  catch (error) { await log("Read failed: " + error.message); res.writeHead(500).end(); }
});
server.listen(8129, "127.0.0.1", () => void log("Listening at http://127.0.0.1:8129"));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.close(() => process.exit()));
