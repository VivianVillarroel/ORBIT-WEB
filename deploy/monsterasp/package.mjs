import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32")
  throw new Error("Build the MonsterASP package on Windows.");

const args = process.argv.slice(2);
const includeQa = args.length === 1 && args[0] === "--include-qa-assets";
if (args.length && !includeQa)
  throw new Error(
    "Usage: node deploy/monsterasp/package.mjs [--include-qa-assets]",
  );

const repo = fileURLToPath(new URL("../../", import.meta.url));
const outputPath = path.join(repo, ".private", "monsterasp");
mkdirSync(outputPath, { recursive: true });
const output = realpathSync(outputPath);
const stage = mkdtempSync(path.join(output, "stage-"));
const temporaryZip = stage + ".zip";
const filename = includeQa
  ? "orbit-monsterasp-pruebas.zip"
  : "orbit-monsterasp.zip";

try {
  for (const file of ["package.json", "package-lock.json"])
    copyFileSync(path.join(repo, file), path.join(stage, file));
  copyFileSync(
    new URL("./web.config", import.meta.url),
    path.join(stage, "web.config"),
  );

  const server = path.join(stage, "server");
  mkdirSync(server);
  const sourceServer = path.join(repo, "server");
  for (const file of readdirSync(sourceServer, { withFileTypes: true }))
    if (file.isFile() && file.name.endsWith(".js"))
      copyFileSync(
        path.join(sourceServer, file.name),
        path.join(server, file.name),
      );
  cpSync(path.join(sourceServer, "routes"), path.join(server, "routes"), {
    recursive: true,
  });

  const web = path.join(stage, "orbit-web");
  mkdirSync(web);
  const sourceWeb = path.join(repo, "orbit-web");
  for (const file of readdirSync(sourceWeb, { withFileTypes: true }))
    if (file.isFile() && file.name.endsWith(".html"))
      copyFileSync(path.join(sourceWeb, file.name), path.join(web, file.name));
  for (const folder of [
    "css",
    "fonts",
    "img",
    "js",
    "plantillas",
    "simuladores",
  ])
    cpSync(path.join(sourceWeb, folder), path.join(web, folder), {
      recursive: true,
    });

  if (includeQa) {
    for (const file of [
      "uploads/modelos/orbit-qa-cubo-20261126.glb",
      "uploads/libros/orbit-qa-guia-20261126.pdf",
    ]) {
      const target = path.join(web, file);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(sourceWeb, file), target);
    }
  }

  execFileSync(
    "cmd.exe",
    ["/d", "/c", "npm.cmd ci --omit=dev --no-audit --no-fund"],
    {
      cwd: stage,
      stdio: "inherit",
    },
  );
  execFileSync(
    "tar.exe",
    ["-a", "-cf", temporaryZip, "-C", stage, ...readdirSync(stage)],
    { stdio: "inherit" },
  );
  const result = path.join(output, filename);
  renameSync(temporaryZip, result);
  console.log(result);
} finally {
  rmSync(temporaryZip, { force: true });
  const resolvedStage = realpathSync(stage);
  if (path.dirname(resolvedStage) === output)
    rmSync(resolvedStage, { recursive: true, force: true });
}
