import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { createApp } from "../app.js";
import { pool, query } from "../core.js";
import { chromiumLaunchOptions } from "./browser-helper.js";

if (!/test/.test(process.env.DB_NAME || ""))
  throw new Error("Integration tests require a dedicated test database.");

test("browser: a quote is confirmed after saving and can be retried after failure", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  process.env.APP_ORIGIN = base;
  const email = "quote-" + randomUUID() + "@example.invalid";
  const message = "Queremos probar el formulario de cotización.";
  const releaseError = Promise.withResolvers();
  let browser;
  try {
    server.on("request", createApp());
    browser = await chromium.launch(chromiumLaunchOptions());
    const page = await browser.newPage({ locale: "es-BO" });
    let attempts = 0;
    await page.route("**/api/solicitudes", async (route) => {
      if (++attempts !== 1) return route.continue();
      await releaseError.promise;
      await route.fulfill({ status: 503, json: { error: "No disponible." } });
    });
    await page.goto(base);
    const submit = page.getByRole("button", { name: "Enviar solicitud" });
    await page.locator("#f-name").fill("Revisión de cotización");
    await page.locator("#f-mail").fill(email);
    await page.locator("#f-msg").fill(message);
    const firstRequest = page.waitForRequest("**/api/solicitudes");
    await submit.click();
    await firstRequest;
    assert.equal(await page.locator("#formOk").isVisible(), false);
    assert.equal(await page.locator("#quoteForm button").isDisabled(), true);
    await page.locator("#quoteForm").evaluate((form) => form.requestSubmit());
    releaseError.resolve();
    await page.locator("#formErr").waitFor({ state: "visible" });
    assert.match(
      await page.locator("#formErr").innerText(),
      /No pudimos guardar tu solicitud/,
    );
    assert.equal(await page.locator("#f-msg").inputValue(), message);
    assert.equal(await page.locator("#formOk").isVisible(), false);
    assert.equal(attempts, 1);

    await submit.click();
    await page.locator("#formOk").waitFor({ state: "visible" });
    assert.match(
      await page.locator("#formOk").innerText(),
      /Recibimos tu solicitud/,
    );
    assert.equal(await page.locator("#f-msg").inputValue(), "");
    assert.equal(await page.locator("#formErr").isVisible(), false);
    assert.equal(new URL(page.url()).origin, base);
    assert.deepEqual(
      await query("SELECT mensaje FROM solicitudes WHERE email=?", [email]),
      [{ mensaje: message }],
    );
    assert.equal(attempts, 2);
  } finally {
    releaseError.resolve();
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
    try {
      await query("DELETE FROM solicitudes WHERE email=?", [email]);
    } finally {
      await pool.end();
    }
  }
});
