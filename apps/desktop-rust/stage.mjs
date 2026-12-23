// Stage the existing server bundle without pnpm symlinks or a machine-wide Node install.
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { selectCliRuntimeExternalDependencies } from "../../scripts/lib/cli-external-packages.ts";

const server = resolve(import.meta.dirname, "../server");
const app = resolve(import.meta.dirname, "target/portable/Anicode");
const client = resolve(import.meta.dirname, "target/client");
const output = join(app, "runtime");
if (process.platform !== "win32" || process.arch !== "x64") throw new Error("Build on Windows x64");
if (existsSync(output)) throw new Error("Choose a clean staging folder before rebuilding");
if (!existsSync(join(client, "index.html"))) throw new Error("Build the desktop client first");
const manifest = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
const seen = new Map();
function stage(name, parent, dest, optional = false) {
  let path = parent;
  while (!existsSync(join(path, "node_modules", name, "package.json"))) {
    if (dirname(path) === path) {
      if (optional) return;
      throw new Error("Missing runtime dependency " + name);
    }
    path = dirname(path);
  }
  const source = realpathSync(join(path, "node_modules", name));
  const pkg = manifest(source);
  if (optional && ((pkg.os && !pkg.os.includes("win32")) || (pkg.cpu && !pkg.cpu.includes("x64"))))
    return;
  if (seen.get(name) === source) return;
  const target = join(seen.has(name) ? dest : output, "node_modules", name);
  if (!seen.has(name)) seen.set(name, source);
  cpSync(source, target, {
    recursive: true,
    filter: (file) => {
      const parts = relative(source, file).split(sep);
      if (parts.includes("node_modules") || file.endsWith(".map")) return false;
      if (name === "node-pty" && parts[0] === "prebuilds" && parts[1])
        return parts[1] === "win32-x64";
      if (name === "onnxruntime-node" && parts[0] === "bin" && parts[2]) {
        return parts[2] === "win32" && (!parts[3] || parts[3] === "x64");
      }
      return true;
    },
  });
  for (const sub of Object.keys(pkg.dependencies ?? {})) stage(sub, source, target);
  for (const sub of Object.keys(pkg.optionalDependencies ?? {})) stage(sub, source, target, true);
}
mkdirSync(output, { recursive: true });
copyFileSync(resolve(import.meta.dirname, "target/release/anicode.exe"), join(app, "Anicode.exe"));
if (process.env.ANICODE_WEBVIEW_LOADER) {
  copyFileSync(process.env.ANICODE_WEBVIEW_LOADER, join(app, "WebView2Loader.dll"));
}
copyFileSync(process.execPath, join(output, "node.exe"));
copyFileSync(join(dirname(process.execPath), "LICENSE"), join(output, "Node-LICENSE.txt"));
copyFileSync(resolve(server, "../../LICENSE"), join(output, "T3-LICENSE.txt"));
const service = resolve(import.meta.dirname, "target/service");
cpSync(service, join(output, "dist"), {
  recursive: true,
  filter: (file) => !file.endsWith(".map") && relative(service, file) !== "client",
});
const ui = join(output, "dist/client");
cpSync(client, ui, { recursive: true, filter: (file) => !file.endsWith(".map") });
const index = join(ui, "index.html");
writeFileSync(
  index,
  readFileSync(index, "utf8").replace(/<title>[^<]*<\/title>/, "<title>Anicode</title>"),
);
copyFileSync(resolve(import.meta.dirname, "brand/anicode.ico"), join(ui, "favicon.ico"));
const sharp = createRequire(new URL("../../scripts/package.json", import.meta.url))("sharp");
for (const [name, size] of Object.entries({
  "apple-touch-icon": 180,
  "icon-192x192": 192,
  "icon-512x512": 512,
  "favicon-16x16": 16,
  "favicon-32x32": 32,
})) {
  await sharp(resolve(import.meta.dirname, "brand/anicode.svg"), { density: 144 })
    .resize(size, size)
    .png()
    .toFile(join(ui, name + ".png"));
}
const webManifest = join(ui, "manifest.webmanifest");
writeFileSync(
  webManifest,
  JSON.stringify({
    ...JSON.parse(readFileSync(webManifest, "utf8")),
    name: "Anicode",
    short_name: "Anicode",
    background_color: "#080708",
    theme_color: "#080708",
  }),
);
for (const name of Object.keys(
  selectCliRuntimeExternalDependencies(manifest(server).dependencies),
)) {
  stage(name, server, output);
}
console.log("Staged runtime with", seen.size, "external packages.");
