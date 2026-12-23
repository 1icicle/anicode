// Use the workspace's image encoder so no icon editor is required to rebuild the EXE.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const sharp = createRequire(new URL("../../../scripts/package.json", import.meta.url))("sharp");
const svg = readFileSync(new URL("./anicode.svg", import.meta.url));
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const table = Buffer.alloc(6 + sizes.length * 16);
table.writeUInt16LE(1, 2);
table.writeUInt16LE(sizes.length, 4);
let offset = table.length;
const images = [];
for (const [i, size] of sizes.entries()) {
  const image = await sharp(svg).resize(size, size).png().toBuffer();
  const pos = 6 + i * 16;
  table[pos] = table[pos + 1] = size % 256;
  table.writeUInt16LE(1, pos + 4);
  table.writeUInt16LE(32, pos + 6);
  table.writeUInt32LE(image.length, pos + 8);
  table.writeUInt32LE(offset, pos + 12);
  images.push(image);
  offset += image.length;
  if (size === 256) writeFileSync(new URL("./anicode.png", import.meta.url), image);
}
writeFileSync(new URL("./anicode.ico", import.meta.url), Buffer.concat([table, ...images]));
