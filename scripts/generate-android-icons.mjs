import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const source = path.join(root, "public", "logo.jpg");
const resourceRoot = path.join(root, "android", "app", "src", "main", "res");
const densities = [
  ["mdpi", 48, 108], ["hdpi", 72, 162], ["xhdpi", 96, 216],
  ["xxhdpi", 144, 324], ["xxxhdpi", 192, 432]
];

async function logo(size, padding) {
  const image = await sharp(source).rotate().resize(Math.round(size * (1 - padding * 2)), Math.round(size * (1 - padding * 2)), {
    fit: "contain",
    background: "#ffffff"
  }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } })
    .composite([{ input: image, gravity: "centre" }]).png().toBuffer();
}

for (const [density, launcherSize, foregroundSize] of densities) {
  const folder = path.join(resourceRoot, `mipmap-${density}`);
  await mkdir(folder, { recursive: true });
  const legacy = await logo(launcherSize, 0.06);
  await Promise.all([
    writeFile(path.join(folder, "ic_launcher.png"), legacy),
    writeFile(path.join(folder, "ic_launcher_round.png"), legacy),
    writeFile(path.join(folder, "ic_launcher_foreground.png"), await logo(foregroundSize, 0.18))
  ]);
}
