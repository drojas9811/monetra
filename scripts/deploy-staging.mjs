import { appendFileSync } from "node:fs";
import { checkPackage, withClasp } from "./check-package.mjs";

const env = process.env;
const original = "1H-AjbyWB6COAKGwqpvGOnLln6Wzx9AJc2qW1Fan8QpUGoOshsP6EtWpe";
const scriptId = env.STAGING_SCRIPT_ID;
const deploymentId = env.STAGING_DEPLOYMENT_ID;
const sha = env.GITHUB_SHA;

if (
  env.GITHUB_ACTIONS !== "true" ||
  env.GITHUB_REF !== "refs/heads/main" ||
  env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
  !/^[a-f0-9]{40}$/.test(sha ?? "")
) {
  throw new Error(
    "El despliegue requiere una ejecución manual de GitHub Actions en main.",
  );
}
if (
  !/^[\w-]{30,150}$/.test(scriptId ?? "") ||
  scriptId === original ||
  !/^AKfy[\w-]{20,160}$/.test(deploymentId ?? "")
) {
  throw new Error(
    "Destino de staging inválido o corresponde al proyecto original.",
  );
}
if (
  !env.STAGING_CLASP_AUTH ||
  !/^[a-f0-9]{64}$/.test(env.STAGING_MANIFEST_SHA256 ?? "")
) {
  throw new Error(
    "Faltan credenciales de staging o la huella del manifiesto revisado.",
  );
}

withClasp(scriptId, env.STAGING_CLASP_AUTH, (run, packageDir) => {
  if (checkPackage(run, packageDir) !== env.STAGING_MANIFEST_SHA256) {
    throw new Error(
      "Este manifiesto no coincide con el que fue revisado para staging.",
    );
  }
  const user = JSON.parse(run("--json", "show-authorized-user"));
  if (user.email !== env.STAGING_OWNER_EMAIL || !env.STAGING_OWNER_EMAIL) {
    throw new Error("La cuenta OAuth no coincide con la dueña de staging.");
  }
  const deployments = JSON.parse(run("--json", "list-deployments"));
  const current = deployments.find(
    (item) => item.deploymentId === deploymentId,
  );
  if (!Number.isInteger(current?.versionNumber) || current.versionNumber < 1) {
    throw new Error(
      "El despliegue indicado no es una versión de este proyecto de staging.",
    );
  }
  const description = "Monetra staging " + sha;
  run("push", "--force");
  const { versionNumber } = JSON.parse(
    run("--json", "create-version", description),
  );
  if (!Number.isInteger(versionNumber) || versionNumber < 1)
    throw new Error("Apps Script no reportó la nueva versión.");
  const result = JSON.parse(
    run(
      "--json",
      "update-deployment",
      deploymentId,
      "-V",
      String(versionNumber),
      "-d",
      description,
    ),
  );
  if (
    result.versionNumber !== versionNumber ||
    result.deploymentId !== deploymentId
  ) {
    throw new Error(
      "El despliegue informado no coincide con la versión solicitada.",
    );
  }
  const summary = [
    "Commit: " + sha,
    "Versión anterior: " + current.versionNumber,
    "Versión publicada: " + versionNumber,
    "Despliegue: " + deploymentId,
  ].join("\n");
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      "### Monetra staging\n\n" +
        summary
          .split("\n")
          .map((line) => "- " + line)
          .join("\n") +
        "\n",
    );
}, { environment: "staging" });
