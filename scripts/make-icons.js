'use strict';

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const svgPath = path.join(root, 'assets', 'logo.svg');
const sizes = [16, 24, 32, 48, 64, 128, 256];

function packIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = [];
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}

(async () => {
  const svg = fs.readFileSync(svgPath);
  const rendered = [];
  for (const size of sizes) {
    const png = await sharp(svg, { density: Math.max(72, Math.ceil((size / 512) * 72 * 4)) })
      .resize(size, size, { fit: 'contain' })
      .png()
      .toBuffer();
    rendered.push({ size, png });
    if (size === 256) fs.writeFileSync(path.join(root, 'assets', 'icon.png'), png);
    if (size === 32) fs.writeFileSync(path.join(root, 'assets', 'tray.png'), png);
  }
  fs.writeFileSync(path.join(root, 'assets', 'icon.ico'), packIco(rendered));
  console.log(`Icons generated: ${sizes.join(', ')} px`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
