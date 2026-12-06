import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { openLedger } from "../dev/runtime.mjs";
import { buildAppsScript } from "../scripts/build-apps-script.mjs";

async function temporaryLedger(t) {
  const directory = await mkdtemp(join(tmpdir(), "monetra-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "ledger.json");
}

const clock = () => new Date("2026-12-05T17:00:00Z");
const expense = [
  "Transporte de prueba",
  15000,
  "🎉 Esparcimiento",
  "DC",
  "Bancolombia",
  "test-request-000001",
];

test("registra, consulta y no duplica un reintento después de reiniciar", async (t) => {
  const file = await temporaryLedger(t);
  const result = openLedger(file, { clock }).call("registrarGastoV2", expense);
  const reopened = openLedger(file, { clock });
  assert.equal(result.month, "2026-12");
  assert.deepEqual(reopened.call("registrarGastoV2", expense), result);
  const { movements, pockets } = reopened.call("getDashboardData", ["2026-12"]);
  assert.equal(movements.length, 1);
  assert.equal(movements[0].concept, expense[0]);
  assert.equal(
    pockets.find((pocket) => pocket.category === expense[2]).spent,
    15000,
  );
});

test("rechaza monto inválido y propiedades obligatorias faltantes", async (t) => {
  const file = await temporaryLedger(t);
  const book = openLedger(file, { clock });
  assert.throws(
    () => book.call("registrarGastoV2", [expense[0], 0, ...expense.slice(2)]),
    /pesos enteros/,
  );
  assert.throws(
    () =>
      openLedger(file, { clock, sheetId: "" }).call(
        "registrarGastoV2",
        expense,
      ),
    /SPREADSHEET_ID/,
  );
  assert.throws(
    () =>
      openLedger(file, { clock, pin: "" }).call("cerrarMes", [
        "0000",
        true,
        "2026-11",
        "test",
      ]),
    /CLOSING_PIN/,
  );
  assert.equal(book.call("getDashboardData", [""]).movements.length, 0);
});

test("cierra un mes anterior con confirmación, PIN y resumen vigente", async (t) => {
  const file = await temporaryLedger(t);
  const book = openLedger(file, { clock });
  assert.throws(
    () => book.call("getCloseMonthPreview", ["2026-12"]),
    /cuando termine el mes/,
  );
  const preview = book.call("getCloseMonthPreview", ["2026-11"]);
  const request = ["0000", true, preview.month, preview.fingerprint];
  assert.equal(preview.totals.spent, 58000);
  assert.throws(
    () => book.call("cerrarMes", ["1111", ...request.slice(1)]),
    /PIN incorrecto/,
  );
  assert.throws(
    () => book.call("cerrarMes", ["0000", false, ...request.slice(2)]),
    /Confirma/,
  );
  assert.throws(
    () => book.call("cerrarMes", [...request.slice(0, 3), "otra-huella"]),
    /datos cambiaron/,
  );
  assert.equal(book.call("cerrarMes", request).ok, true);
  const closed = openLedger(file, { clock }).call("getDashboardData", [
    preview.month,
  ]);
  assert.equal(closed.closed, true);
  assert.equal(closed.budgetSource, "closing");
  assert.equal(closed.movements.length, 1);
  assert.throws(() => book.call("cerrarMes", request), /ya está cerrado/);
});

test("la publicación de staging muestra la etiqueta aunque APP_ENV esté vacío", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "monetra-banner-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const environment of ["production", "staging"]) {
    buildAppsScript(directory, { environment });
    const output = {
      setTitle(title) { this.title = title; return this; },
      addMetaTag() { return this; },
    };
    const template = { evaluate: () => output };
    const sandbox = {
      HtmlService: { createTemplateFromFile: () => template },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (name) => name === "SPREADSHEET_ID" ? "hoja-de-prueba" : null,
        }),
      },
    };
    const code = await readFile(join(directory, "code.gs"), "utf8");
    runInNewContext(code + "\ndoGet();", sandbox);
    assert.equal(template.environmentLabel, environment === "staging" ? "STAGING · Hoja de pruebas" : "");
    assert.equal(output.title, environment === "staging" ? "Monetra — Staging" : "Mis Gastos");
  }
});

async function start(file) {
  const child = spawn(process.execPath, ["dev/server.mjs"], {
    env: { ...process.env, PORT: "0", MONETRA_DATA_FILE: file },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout });
  try {
    const url = await Promise.race([
      once(lines, "line").then(
        ([line]) => line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0],
      ),
      exited.then(([code]) => {
        throw new Error("El servidor se cerró con código " + code);
      }),
    ]);
    assert(url, "El servidor debe anunciar la URL");
    return {
      url,
      stop: async () => {
        child.kill();
        await exited;
      },
    };
  } catch (error) {
    child.kill();
    throw error;
  } finally {
    lines.close();
  }
}

async function rpc(url, method, args) {
  const res = await fetch(url + "/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, args }),
  });
  return { status: res.status, ...(await res.json()) };
}

test(
  "sirve la app y sus recursos, retira la ruta anterior y conserva un gasto al reiniciar",
  { timeout: 15000 },
  async (t) => {
    const file = await temporaryLedger(t);
    let server = await start(file);
    try {
      const page = await fetch(server.url + "/");
      assert.equal(page.status, 200);
      const html = await page.text();
    assert(html.includes("<title>Monetra — Local</title>"));
    assert(html.includes("LOCAL · Datos de prueba"));
      assert(html.includes("/google-script-mock.js"));
      assert(html.includes('href="/test-data"'));
      assert(!html.includes("<?= sheetUrl ?>"));
      assert(
        !html.includes("<?!="),
        "No deben quedar inclusiones de plantilla sin resolver",
      );
      assert.doesNotMatch(html, /<style\b|<script\s*>/);
      assert.match(html, /<form id="demo-form">/);
      const assets = [
        ...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g),
      ].map((match) => match[1]);
      assert.deepEqual(assets, [
        "/assets/base/estilos.css",
        "/assets/registro/estilos.css",
        "/assets/registro/comportamiento.js",
        "/assets/base/app.js",
      ]);
      for (const route of assets) {
        const asset = await fetch(server.url + route);
        assert.equal(asset.status, 200);
        assert.match(
          asset.headers.get("content-type"),
          route.endsWith(".css") ? /^text\/css/ : /^text\/javascript/,
        );
        assert((await asset.text()).trim().length > 0);
      }
      for (const route of [
        "/legacy",
        "/assets/anterior/app.js",
        "/assets/anterior/estilos.css",
      ]) {
        const retired = await fetch(server.url + route);
        assert.equal(retired.status, 404);
        await retired.text();
      }
      assert.equal(
        (await rpc(server.url, "registrarGastoV2", expense)).result.ok,
        true,
      );
      const bad = await rpc(server.url, "getDashboardData", ["mes inválido"]);
      assert.equal(bad.status, 400);
      assert.match(bad.error, /mes válido/);
      await server.stop();
      server = await start(file);
      const loaded = await rpc(server.url, "getDashboardData", [""]);
      assert.equal(loaded.result.movements[0].concept, expense[0]);
    } finally {
      await server.stop();
    }
  },
);
