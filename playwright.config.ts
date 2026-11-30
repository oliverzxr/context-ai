import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:3210";
const externalUrl = process.env.PLAYWRIGHT_BASE_URL;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: externalUrl ?? url, trace: "retain-on-failure" },
  webServer: externalUrl ? undefined : {
    command: "npm run start -- --hostname localhost --port 3210",
    url,
    timeout: 60_000,
    reuseExistingServer: false,
    env: { DATA_DIRECTORY: "memory://", AI_MODE: "demo", DATABASE_URL: "", POSTGRES_URL: "", PUBLIC_DEMO: "false",
      CONTEXTAI_AUTH_ENABLED: "false" },
  },
});
