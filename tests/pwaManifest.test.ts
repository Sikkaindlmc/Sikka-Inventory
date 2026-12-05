import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const publicDirectory = path.resolve(process.cwd(), "public");

test("PWA manifest uses the branded install identity and every referenced PNG exists at its declared size", async () => {
  const manifest = JSON.parse(await readFile(path.join(publicDirectory, "manifest.json"), "utf8")) as {
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
    display: string;
    display_override: string[];
    icons: { src: string; sizes: string; purpose?: string }[];
    screenshots: { src: string; sizes: string; form_factor: string }[];
  };

  assert.equal(manifest.name, "Sikka Inventory");
  assert.equal(manifest.short_name, "Sikka Inventory");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.display_override.includes("standalone"));

  for (const asset of [...manifest.icons, ...manifest.screenshots]) {
    const file = path.join(publicDirectory, asset.src.replace(/^\//, ""));
    const image = await sharp(file).metadata();
    const [width, height] = asset.sizes.split("x").map(Number);
    assert.deepEqual([image.width, image.height], [width, height], `${asset.src} dimensions`);
  }

  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  assert.ok(manifest.screenshots.some(image => image.form_factor === "narrow"));
  assert.ok(manifest.screenshots.some(image => image.form_factor === "wide"));
});

test("Windows favicon is a valid PNG-backed ICO resource", async () => {
  const icon = await readFile(path.join(publicDirectory, "favicon.ico"));
  assert.equal(icon.readUInt16LE(0), 0);
  assert.equal(icon.readUInt16LE(2), 1);
  assert.equal(icon.readUInt16LE(4), 1);
  assert.ok(icon.subarray(22, 30).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
});
