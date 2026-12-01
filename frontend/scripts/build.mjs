import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const logDir = resolve(tmpdir(), "petkit-ble-card-build");
await mkdir(logDir, { recursive: true, mode: 0o700 });
const logPath = resolve(logDir, new Date().toISOString().replaceAll(":", "-") + "-" + process.pid + ".log");
await writeFile(logPath, "", { mode: 0o600 });
async function report(message) {
  const line = new Date().toISOString() + " " + message;
  console.log(line);
  await writeFile(logPath, line + "\n", { flag: "a" });
}
await report("Build log: " + logPath);
try {
  const manifest = JSON.parse(await readFile(resolve(root, "../custom_components/petkit_ble/manifest.json"), "utf8"));
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  if (manifest.version !== pkg.version) throw new Error("Card and integration versions differ");
  const notice = await readFile(resolve(root, "LICENSE.upstream"), "utf8");
  const dependencyNames = ["lit", "lit-html", "lit-element", "@lit/reactive-element"];
  const dependencyNotices = (await Promise.all(dependencyNames.map(async (name) =>
    name + "\n" + await readFile(resolve(root, "node_modules", name, "LICENSE"), "utf8")))).join("\n\n");
  const result = await build({
    absWorkingDir: root, entryPoints: ["src/index.ts"], bundle: true, write: false,
    format: "esm", target: ["es2022"], minify: true, legalComments: "inline",
    // Lower template literals so embedded dependency regex whitespace remains escaped.
    supported: { "template-literal": false },
    banner: { js: "/*! Petkit BLE card " + pkg.version + "\nAdapted from Home Assistant Extras Petkit Device Cards.\n" + notice + "\n\nBundled dependency notices:\n" + dependencyNotices + "\n*/" },
  });
  const output = resolve(root, "../custom_components/petkit_ble/www/petkit-ble-card.js");
  const content = result.outputFiles[0].text;
  if (process.argv.includes("--check")) {
    if (await readFile(output, "utf8") !== content) throw new Error("Packaged card does not match source; run npm run build");
    await report("Packaged asset matches source (" + content.length + " characters)");
  } else {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, content);
    await report("Built " + output + " (" + content.length + " characters)");
  }
  await report("Complete; log: " + logPath);
} catch (error) {
  await report("Failed: " + (error.stack || error));
  process.exitCode = 1;
}
