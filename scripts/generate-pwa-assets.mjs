import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const publicDir = path.join(root, "public");
const iconDir = path.join(publicDir, "icons");
const splashDir = path.join(publicDir, "splash");
const source = path.join(publicDir, "logo.jpg");

const iconSizes = [48, 72, 96, 144, 180, 192, 256, 384, 512];
const splashSizes = [
  [640, 1136], [750, 1334], [828, 1792], [1125, 2436],
  [1170, 2532], [1284, 2778], [1536, 2048], [1668, 2388], [2048, 2732]
];

async function centeredLogo(width, height, paddingRatio = 0.1) {
  const maxWidth = Math.round(width * (1 - paddingRatio * 2));
  const maxHeight = Math.round(height * (1 - paddingRatio * 2));
  const logo = await sharp(source).rotate().resize(maxWidth, maxHeight, {
    fit: "contain",
    background: "#ffffff"
  }).png().toBuffer();

  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    }
  }).composite([{ input: logo, gravity: "centre" }]).png().toBuffer();
}

await Promise.all([mkdir(iconDir, { recursive: true }), mkdir(splashDir, { recursive: true })]);

for (const size of iconSizes) {
  const png = await centeredLogo(size, size, size === 512 ? 0.1 : 0.08);
  await writeFile(path.join(iconDir, `icon-${size}.png`), png);
  if (size === 180) await writeFile(path.join(iconDir, "apple-touch-icon.png"), png);
}

const maskable = await centeredLogo(512, 512, 0.22);
await writeFile(path.join(iconDir, "icon-maskable-512.png"), maskable);

for (const size of [70, 150, 310]) {
  await writeFile(path.join(iconDir, `mstile-${size}x${size}.png`), await centeredLogo(size, size, 0.12));
}
await writeFile(path.join(iconDir, "mstile-310x150.png"), await centeredLogo(310, 150, 0.12));

const faviconPng = await centeredLogo(48, 48, 0.08);
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);
icoHeader.writeUInt8(48, 6);
icoHeader.writeUInt8(48, 7);
icoHeader.writeUInt8(0, 8);
icoHeader.writeUInt8(0, 9);
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(faviconPng.length, 14);
icoHeader.writeUInt32LE(22, 18);
await writeFile(path.join(publicDir, "favicon.ico"), Buffer.concat([icoHeader, faviconPng]));

for (const [width, height] of splashSizes) {
  const splash = await centeredLogo(width, height, 0.28);
  await writeFile(path.join(splashDir, `apple-splash-${width}x${height}.png`), splash);
}
