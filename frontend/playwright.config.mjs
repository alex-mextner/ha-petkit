import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests", testMatch: "card.spec.mjs",
  fullyParallel: true, retries: 0, workers: 2,
  use: { baseURL: "http://127.0.0.1:8129", browserName: "chromium", screenshot: "only-on-failure" },
  reporter: [["list"], ["html", { open: "never" }]],
  webServer: { command: "node tests/server.mjs", url: "http://127.0.0.1:8129", reuseExistingServer: false },
});
