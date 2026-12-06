import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import {
  appsScriptFiles,
  buildAppsScript,
  root,
  sourceDir,
  sourceFiles,
} from "./build-apps-script.mjs";
const claspEntry = join(
  root,
  "node_modules",
  "@google",
  "clasp",
  "build",
  "src",
  "index.js",
);

export function withClasp(scriptId, authJson, use, buildOptions) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "monetra-clasp-"));
  try {
    const project = join(directory, ".clasp.json");
    const auth = join(directory, ".clasprc.json");
    const packageDir = join(directory, "src");
    assert.deepEqual(packageFiles(sourceDir, sourceFiles).sort(), sourceFiles);
    buildAppsScript(packageDir, buildOptions);
    writeFileSync(project, JSON.stringify({ scriptId, rootDir: "src" }), {
      mode: 0o600,
    });
    writeFileSync(auth, authJson, { mode: 0o600 });
    const run = (...args) => {
      try {
        return execFileSync(
          process.execPath,
          [
            claspEntry,
            "--project",
            project,
            "--auth",
            auth,
            "--ignore",
            join(root, ".claspignore"),
            ...args,
          ],
          { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        );
      } catch (error) {
        const command = args.find((arg) => !arg.startsWith("-"));
        if (scriptId === "monetra-package-check") {
          throw new Error(
            "No se pudo comprobar el paquete: " +
              (error.stderr?.trim() || error.message),
          );
        }
        throw new Error(
          "Falló clasp " +
            command +
            ". Revisa la autorización y el destino. Consulta el estado remoto antes de reintentar.",
        );
      }
    };
    return use(run, packageDir);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function packageFiles(directory, allowed, prefix = "") {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name;
    if (
      entry.isDirectory() &&
      allowed.some((file) => file.startsWith(name + "/"))
    ) {
      return packageFiles(join(directory, entry.name), allowed, name + "/");
    }
    assert(entry.isFile(), "Ruta fuera del paquete: " + name);
    return name;
  });
}

export function checkPackage(run, packageDir) {
  assert.deepEqual(
    packageFiles(packageDir, appsScriptFiles).sort(),
    appsScriptFiles,
  );
  const raw = readFileSync(join(packageDir, "appsscript.json"));
  const manifest = JSON.parse(raw);
  assert.equal(manifest.timeZone, "America/Bogota");
  assert.equal(manifest.runtimeVersion, "V8");
  assert.equal(manifest.webapp?.access, "MYSELF");
  assert.equal(manifest.webapp?.executeAs, "USER_DEPLOYING");
  for (const file of sourceFiles) {
    const source = readFileSync(join(sourceDir, file), "utf8");
    if (file.endsWith(".js")) new Script(source, { filename: file });
    if (file.endsWith(".html")) {
      assert(
        !/<(?:style\b|script\b(?![^>]*\bsrc=))|\son\w+=/i.test(source),
        "CSS o JavaScript incrustado en " + file,
      );
    }
    assert(
      !/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}/.test(source),
      "Enlace de hoja fijo en " + file,
    );
    assert(
      !/\b(?:SPREADSHEET_ID|CLOSING_PIN)\s*:\s*['"]/.test(source),
      "Configuración fija en " + file,
    );
  }
  const status = JSON.parse(run("--json", "show-file-status"));
  assert.deepEqual(
    status.filesToPush
      .map((file) => relative(packageDir, file).split(sep).join("/"))
      .sort(),
    appsScriptFiles,
  );
  return createHash("sha256").update(raw).digest("hex");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const hash = withClasp("monetra-package-check", "{}", checkPackage);
  console.log("Paquete válido:", appsScriptFiles.join(", "));
  console.log("SHA-256 del manifiesto:", hash);
}
