// Compile l'installateur signé et écrit latest.json, le fichier que l'app consulte pour se mettre à jour.
// Usage : node scripts/release.mjs <version> <adresse des releases> [options de `tauri build`]
// La clé privée vient de TAURI_SIGNING_PRIVATE_KEY.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const [version, releases, ...options] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version) || !releases) throw new Error("Usage : release.mjs <x.y.z> <adresse des releases>");

const config = {
  version,
  bundle: { createUpdaterArtifacts: true },
  plugins: { updater: { endpoints: [`${releases}/latest/download/latest.json`] } },
};
execFileSync(
  process.execPath,
  ["node_modules/@tauri-apps/cli/tauri.js", "build", "--config", JSON.stringify(config), ...options],
  { stdio: "inherit" },
);

const target = process.env.CARGO_TARGET_DIR ?? "src-tauri/target";
const bundle = `${target}/${options.includes("--debug") ? "debug" : "release"}/bundle/nsis`;
const installer = `Platine_${version}_x64-setup.exe`;
const manifest = {
  version,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(`${bundle}/${installer}.sig`, "utf8"),
      url: `${releases}/download/v${version}/${installer}`,
    },
  },
};
rmSync("release", { recursive: true, force: true });
mkdirSync("release");
copyFileSync(`${bundle}/${installer}`, `release/${installer}`);
writeFileSync("release/latest.json", JSON.stringify(manifest, null, 2));
