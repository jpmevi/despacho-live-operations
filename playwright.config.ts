import { defineConfig, devices } from "@playwright/test";

const gl = { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }) };

/** Runs against a production build with a throwaway database. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:3210", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: gl } },
    { name: "phone", use: { ...devices["Pixel 7"], launchOptions: gl } },
  ],
  webServer: { command: "npm run start -- -p 3210", env: { LOCAL_DB: "memory" }, url: "http://localhost:3210/robots.txt", reuseExistingServer: false },
});
