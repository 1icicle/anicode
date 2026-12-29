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
const app = process.env.ANICODE_STAGE_DIR
  ? resolve(process.env.ANICODE_STAGE_DIR)
  : resolve(import.meta.dirname, "target/portable/Anicode");
const client = resolve(import.meta.dirname, "target/client");
const output = join(app, "runtime");
const crossWindows = process.platform === "linux" && !!process.env.ANICODE_WINDOWS_NODE;
const platform = crossWindows ? "win32" : process.platform;
const arch = process.arch;
const runtimeNode = crossWindows ? resolve(process.env.ANICODE_WINDOWS_NODE) : process.execPath;
const windowsModules =
  crossWindows && process.env.ANICODE_WINDOWS_MODULES
    ? resolve(process.env.ANICODE_WINDOWS_MODULES)
    : undefined;
if (crossWindows && (!windowsModules || !process.env.ANICODE_WEBVIEW_LOADER)) {
  throw new Error(
    "Set ANICODE_WINDOWS_MODULES and ANICODE_WEBVIEW_LOADER for a Windows cross-build.",
  );
}
const windows = platform === "win32";
if ((!windows && platform !== "linux") || arch !== "x64")
  throw new Error("Build on Linux x64 or Windows x64");
const nodeLicense = [
  process.env.ANICODE_NODE_LICENSE,
  resolve(dirname(runtimeNode), windows ? "LICENSE" : "../LICENSE"),
  "/usr/share/licenses/nodejs/LICENSE",
  "/usr/share/doc/nodejs/copyright",
].find((path) => path && existsSync(path));
if (!nodeLicense) throw new Error("Set ANICODE_NODE_LICENSE to the Node.js license file");
if (existsSync(output)) throw new Error("Choose a clean staging folder before rebuilding");
if (!existsSync(join(client, "index.html"))) throw new Error("Build the desktop client first");
const manifest = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
const seen = new Map();
function stage(name, parent, dest, optional = false) {
  // Windows-only optional dependencies are absent from a Linux pnpm install.
  const winNative = crossWindows && name.includes("win32-x64");
  let path = parent;
  let candidate = winNative ? join(windowsModules, name) : join(path, "node_modules", name);
  while (!existsSync(join(candidate, "package.json"))) {
    if (winNative) throw new Error("Missing Windows runtime dependency " + name);
    if (dirname(path) === path) {
      if (optional) return;
      throw new Error("Missing runtime dependency " + name);
    }
    path = dirname(path);
    candidate = join(path, "node_modules", name);
  }
  const source = realpathSync(candidate);
  const pkg = manifest(source);
  if (winNative) {
    const owner = manifest(parent);
    const expected = owner.optionalDependencies?.[name] ?? owner.dependencies?.[name];
    if (
      pkg.name !== name ||
      (expected && /^\d+\.\d+\.\d+$/.test(expected) && pkg.version !== expected)
    )
      throw new Error("Unexpected Windows dependency or version for " + name);
  }
  if (optional && ((pkg.os && !pkg.os.includes(platform)) || (pkg.cpu && !pkg.cpu.includes(arch))))
    return;
  if (seen.get(name) === source) return;
  const target = join(seen.has(name) ? dest : output, "node_modules", name);
  if (!seen.has(name)) seen.set(name, source);
  cpSync(source, target, {
    recursive: true,
    filter: (file) => {
      const parts = relative(source, file).split(sep);
      if (parts.includes("node_modules") || file.endsWith(".map")) return false;
      if (
        [
          ".github",
          ".nycrc",
          ".travis.yml",
          ".editorconfig",
          ".eslintrc",
          ".eslintrc.yml",
        ].includes(parts.at(-1))
      )
        return false;
      if (name === "node-pty" && parts[0] === "third_party" && parts[1] === "conpty") {
        return windows && (!parts[3] || parts[3] === "win10-x64");
      }
      if (name === "node-pty" && parts[0] === "prebuilds" && parts[1])
        return parts[1] === `${platform}-${arch}`;
      if (name === "onnxruntime-node" && parts[0] === "bin" && parts[2]) {
        return parts[2] === platform && (!parts[3] || parts[3] === arch);
      }
      return true;
    },
  });
  for (const sub of Object.keys(pkg.dependencies ?? {})) stage(sub, source, target);
  for (const sub of Object.keys(pkg.optionalDependencies ?? {})) stage(sub, source, target, true);
}
mkdirSync(output, { recursive: true });
const executable = windows ? "anicode.exe" : "anicode";
copyFileSync(
  resolve(
    import.meta.dirname,
    crossWindows ? "target/x86_64-pc-windows-gnu/release" : "target/release",
    executable,
  ),
  join(app, windows ? "Anicode.exe" : executable),
);
if (!windows) {
  copyFileSync(
    resolve(import.meta.dirname, "target/release/anicode-host"),
    join(app, "anicode-host"),
  );
  copyFileSync(resolve(import.meta.dirname, "install-linux.sh"), join(app, "install.sh"));
  copyFileSync(resolve(import.meta.dirname, "brand/anicode.png"), join(app, "anicode.png"));
}
copyFileSync(resolve(import.meta.dirname, "README.md"), join(app, "README.md"));
if (windows && process.env.ANICODE_WEBVIEW_LOADER) {
  copyFileSync(process.env.ANICODE_WEBVIEW_LOADER, join(app, "WebView2Loader.dll"));
}
copyFileSync(runtimeNode, join(output, windows ? "node.exe" : "node"));
copyFileSync(nodeLicense, join(output, "Node-LICENSE.txt"));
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
