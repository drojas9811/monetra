import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const sourceDir = join(root, "src");
export const assetFiles = [
  "base/app.js",
  "base/estilos.css",
  "registro/comportamiento.js",
  "registro/estilos.css",
];
const copied = ["appsscript.json", "code.gs", "registro/formulario.html"];
const fragment = (file) => file.replace(/\.(js|css)$/, "-$1");
export const sourceFiles = [...assetFiles, "index.html", ...copied].sort();
export const appsScriptFiles = [
  ...assetFiles.map((file) => fragment(file) + ".html"),
  "index.html",
  ...copied,
].sort();

function read(file) {
  return readFileSync(join(sourceDir, file), "utf8");
}

function write(directory, file, content) {
  const path = join(directory, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export function buildAppsScript(directory, { environment = "production" } = {}) {
  assert(["production", "staging"].includes(environment), "Entorno de Apps Script inválido.");
  const marker = 'const DEFAULT_APP_ENV = "production";';
  for (const file of copied) {
    const source = read(file);
    if (file === "code.gs") {
      assert(source.includes(marker), "Falta el entorno predeterminado en code.gs.");
      write(directory, file, source.replace(marker, 'const DEFAULT_APP_ENV = "' + environment + '";'));
    } else {
      write(directory, file, source);
    }
  }
  for (const file of assetFiles) {
    const tag = file.endsWith(".css") ? "style" : "script";
    write(
      directory,
      fragment(file) + ".html",
      "<" + tag + ">\n" + read(file) + "\n</" + tag + ">\n",
    );
  }
  const html = read("index.html").replace(
    /<link rel="stylesheet" href="\/assets\/([^"]+\.css)"\s*\/?>|<script src="\/assets\/([^"]+\.js)"><\/script>/g,
    (_, stylesheet, script) => {
      const asset = stylesheet ?? script;
      assert(assetFiles.includes(asset), "Recurso no registrado: " + asset);
      return '<?!= include_("' + fragment(asset) + '"); ?>';
    },
  );
  assert(
    !html.includes('"/assets/'),
    "Quedaron recursos locales sin empaquetar en index.html",
  );
  write(directory, "index.html", html);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const output = join(root, ".apps-script");
  buildAppsScript(output, {
    environment: process.argv.includes("--staging") ? "staging" : "production",
  });
  console.log("Paquete generado en .apps-script/");
}
