// Browser tests: the player (tests/e2e/player.*.spec.mjs) and the editor (tests/e2e/editor.*.spec.mjs),
// against the built files in dist/ served over HTTP. Run `node build.mjs` first (npm test does).
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/setup.mjs",
  testMatch: /.*\.spec\.mjs/,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1400, height: 880 },
    trace: "retain-on-failure",
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 880 } } }],
  webServer: { command: "node tests/serve.mjs", url: "http://localhost:4173/package.json", reuseExistingServer: !process.env.CI },
});
