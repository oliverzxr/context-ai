import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:3211";
export default defineConfig({
  testDir: "tests/auth",
  outputDir: ".data/playwright-auth-results",
  workers: 1,
  use: { ...devices["Desktop Chrome"], baseURL: url, trace: "off" },
  webServer: { command: "node tests/fixtures/start-auth.mjs", url, timeout: 60_000 },
});
