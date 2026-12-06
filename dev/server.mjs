import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { openLedger } from "./runtime.mjs";
import { assetFiles } from "../scripts/build-apps-script.mjs";

const assets = new Map(assetFiles.map((file) => ["/assets/" + file, file]));

function renderPage() {
  const source = readFileSync(
    new URL("../src/index.html", import.meta.url),
    "utf8",
  );
  return source
    .replace(/<\?!= include_\("([\w-]+(?:\/[\w-]+)*)"\); \?>/g, (_, name) =>
      readFileSync(
        new URL("../src/" + name + ".html", import.meta.url),
        "utf8",
      ),
    )
    .replaceAll("<?= sheetUrl ?>", "/test-data")
    .replaceAll("<?= appTitle ?>", "Monetra — Local")
    .replaceAll("<?= environmentLabel ?>", "LOCAL · Datos de prueba")
    .replace(
      "</head>",
      '<script src="/google-script-mock.js"></script></head>',
    );
}

const dataFile =
  process.env.MONETRA_DATA_FILE ??
  fileURLToPath(new URL("./data/ledger.json", import.meta.url));
const ledger = openLedger(dataFile);
if (process.argv.includes("--reset")) {
  ledger.reset();
  console.log("Datos locales restaurados en " + dataFile);
} else {
  const bridge = readFileSync(
    new URL("./google-script-mock.js", import.meta.url),
  );
  const server = createServer(async (request, response) => {
    const send = (status, type, body) =>
      response
        .writeHead(status, {
          "Content-Type": type,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        })
        .end(body);
    const json = (status, payload) =>
      send(status, "application/json; charset=utf-8", JSON.stringify(payload));
    const path = request.url?.split("?")[0];
    if (request.method === "GET" && path === "/") {
      try {
        return send(200, "text/html; charset=utf-8", renderPage());
      } catch (error) {
        console.error("No se pudo montar la plantilla local:", error.message);
        return json(500, { error: "No se pudo montar la plantilla local." });
      }
    }
    if (request.method === "GET" && path === "/google-script-mock.js") {
      return send(200, "text/javascript; charset=utf-8", bridge);
    }
    if (request.method === "GET" && assets.has(path)) {
      const file = assets.get(path);
      const type = file.endsWith(".css") ? "text/css" : "text/javascript";
      try {
        return send(
          200,
          type + "; charset=utf-8",
          readFileSync(new URL("../src/" + file, import.meta.url)),
        );
      } catch {
        return json(500, { error: "No se pudo cargar el recurso local." });
      }
    }
    if (request.method === "GET" && path === "/test-data") {
      return json(200, ledger.call("getDashboardData", []));
    }
    if (request.method !== "POST" || path !== "/rpc")
      return json(404, { error: "Ruta no disponible." });
    if (
      request.headers["content-type"] !== "application/json" ||
      (request.headers.origin &&
        request.headers.origin !== "http://" + request.headers.host)
    ) {
      return json(403, { error: "La petición debe venir de la app local." });
    }
    try {
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 16000)
          return json(413, { error: "Solicitud demasiado grande." });
      }
      const { method, args } = JSON.parse(body);
      return json(200, { result: ledger.call(method, args) });
    } catch (error) {
      return json(400, { error: error.message });
    }
  });
  server.listen(Number(process.env.PORT ?? 4173), "127.0.0.1", () => {
    console.log("Monetra local: http://127.0.0.1:" + server.address().port);
  });
}
