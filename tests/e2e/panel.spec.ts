import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function open(page: Page, path = "/") {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto(path);
  await expect(page.locator(".summary .lead strong").first()).not.toHaveText("00");
  return problems;
}
async function expand(page: Page) {
  if (!phone(page)) return;
  await page.locator(".handle").click();
  await expect(page.locator(".app")).toHaveAttribute("data-snap", "half");
  await page.waitForTimeout(500);
}

test("closing a street recalculates routes and can be taken back", async ({ page }) => {
  const problems = await open(page);
  await page.getByRole("button", { name: "Cerrar una calle" }).click();
  await expect(page.locator(".impact h2")).toContainText("cerrada");
  await expect(page.locator(".impact p")).toContainText(/ruta/);
  await page.getByRole("button", { name: "Reabrir" }).click();
  await expect(page.locator(".impact h2")).toContainText("reabierta");
  expect(problems).toEqual([]);
});

test("the city survives a reload with everything that happened", async ({ page }) => {
  await open(page);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/events") && r.status() === 201);
  await page.getByRole("button", { name: "Lluvia" }).click();
  await saved;
  await page.reload();
  await expect(page.getByRole("button", { name: "Lluvia" })).toHaveAttribute("aria-pressed", "true");
});

test("an order changes hands from the keyboard, and undo returns it", async ({ page }) => {
  await open(page);
  await expand(page);
  const row = page.locator(".order", { has: page.locator(".grip") }).first();
  await row.locator(".open").focus();
  await page.keyboard.press("Enter");
  const before = await page.locator(".detail h2").innerText();
  await page.getByRole("button", { name: "Reasignar" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".reassign li button").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveAttribute("data-open", "");
  await expect(page.locator(".why")).toContainText("Asignado a mano");
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".toast")).not.toHaveAttribute("data-open", "");
  await expect(page.locator(".why h3")).toContainText(before);
});

test("an order can be dragged onto a courier", async ({ page }) => {
  test.skip(phone(page), "The list of couriers is behind the sheet on a phone; the button does the same.");
  await open(page);
  await expect(page.locator(".host")).toHaveAttribute("data-ready", "true");
  const grip = page.locator(".grip").first();
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  const map = (await page.locator("main.map").boundingBox())!;
  await page.mouse.move(g.x + 20, g.y + 20);
  await page.mouse.down();
  await page.mouse.move(map.x + 200, map.y + 200, { steps: 4 });
  // Sweeps over the map until a courier with room is under the order.
  const chip = page.locator(".ghost-chip");
  search: for (let y = 60; y < map.height; y += 34) {
    for (let x = 60; x < map.width - 80; x += 34) {
      await page.mouse.move(map.x + x, map.y + y);
      if (/llegaría/.test(await chip.innerText())) break search;
    }
  }
  await expect(chip).toContainText("llegaría");
  await page.mouse.up();
  await expect(page.locator(".toast")).toContainText("pasó a");
});

test("tracking opens on another screen and follows the panel", async ({ page, browser, baseURL }) => {
  await open(page);
  await expand(page);
  await page.getByRole("button", { name: "1x" }).click();
  await page.locator(".order .open").nth(phone(page) ? 1 : 6).click();
  const code = await page.locator(".ticket header h3").innerText();
  await page.getByRole("button", { name: "Compartir seguimiento" }).click();
  const link = page.locator(".share a");
  await expect(link).toHaveAttribute("href", /\/t\/[\w-]{32}$/);
  await expect(page.locator(".qr svg")).toBeVisible();
  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const customer = await other.newPage();
  await customer.goto((await link.getAttribute("href"))!);
  await expect(customer.locator("h1")).toContainText(code);
  await page.keyboard.press("Escape");
  const eta = () => page.locator(".ticket .big").first().innerText().then((x) => x.slice(0, 5));
  await expect.poll(async () => (await customer.locator(".eta strong").innerText()) === (await eta())).toBe(true);
  // Something that changes this arrival must reach the phone on its own.
  await page.keyboard.press("Escape");
  if (phone(page)) await page.locator(".handle").click();
  await page.getByRole("button", { name: "Lluvia" }).click();
  await page.waitForTimeout(6_000);
  if (phone(page)) await expand(page);
  await page.locator(".order .open", { hasText: code }).click();
  await expect.poll(async () => (await customer.locator(".eta strong").innerText()) === (await eta())).toBe(true);
  // The customer has no way into the city.
  expect((await customer.request.get("/api/city")).status()).toBe(404);
  await other.close();
});

test("going back in time shows the past and returns to live", async ({ page }) => {
  await open(page);
  await expand(page);
  await page.getByRole("slider").evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(11 * 3600));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator(".clock")).toContainText("11:0");
  await expect(page.locator(".notices")).toContainText("Viendo el pasado");
  await page.locator(".now").click();
  await expect(page.locator(".clock")).toContainText("12:2");
});

test("filtering a chart filters the lists", async ({ page }) => {
  await open(page);
  await expand(page);
  await page.getByRole("tab", { name: "El día" }).click();
  const zone = page.locator(".zones button").first();
  const total = Number(await zone.locator("b").innerText());
  await zone.click();
  await page.getByRole("tab", { name: "Pedidos" }).click();
  const [active, , delivered] = await page.locator(".chips b").allInnerTexts();
  expect(Math.abs(Number(active) + Number(delivered) - total)).toBeLessThanOrEqual(1);
});

test("a phone loads the interactive map on the first touch", async ({ page }) => {
  test.skip(!phone(page), "On a computer it loads by itself.");
  await open(page);
  await page.getByRole("button", { name: "Cerrar una calle" }).click();
  await expect(page.locator(".host")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".sheet")).toBeVisible();
});

test("works without internet and saves the change afterwards", async ({ page, context }) => {
  await open(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Hora pico" }).click();
  await expect(page.locator(".impact h2")).toContainText("hora pico");
  await expect(page.locator(".notices")).toContainText("Sin internet");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/events") && r.status() === 201);
  await context.setOffline(false);
  await saved;
});

test("shows a still map when WebGL is missing", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith("webgl") ? null : (real as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
    } as typeof real;
  });
  await open(page);
  if (phone(page)) await page.locator("main.map").click({ position: { x: 100, y: 300 } });
  await expect(page.locator(".notices")).toContainText("WebGL");
  await expect(page.locator(".still img")).toBeVisible();
});

for (const [name, path] of [["Spanish", "/"], ["English", "/en"]] as const) {
  test(`has no detectable accessibility problems in ${name}`, async ({ page }) => {
    await open(page, path);
    await expand(page);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
    await page.locator(".order .open").first().click();
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  });
}

test("fits every width without sideways scrolling", async ({ page }) => {
  test.skip(phone(page), "Sizes are set here.");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)).toBe(true);
    for (const name of ["Cerrar una calle", "Lluvia", "Hora pico"]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  }
});
