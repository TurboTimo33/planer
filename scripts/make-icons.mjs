// Erzeugt die App-Icons als PNG (ohne Zusatzpakete): ruhiger dunkler Grund, ein Punkt = „die eine Sache“.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

function png(size) {
  const bg = [0x12, 0x14, 0x17];
  const dot = [0x9c, 0xc3, 0xad];
  const ring = [0x3a, 0x45, 0x40];
  const cx = size / 2, cy = size / 2;
  const rDot = size * 0.17, rRing = size * 0.3, wRing = size * 0.025;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let col = bg;
      let r = 0, g = 0, b = 0;
      // 4x Supersampling für weiche Kanten
      for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
        const d = Math.hypot(x + (sx + 0.5) / 2 - cx, y + (sy + 0.5) / 2 - cy);
        col = d <= rDot ? dot : Math.abs(d - rRing) <= wRing ? ring : bg;
        r += col[0]; g += col[1]; b += col[2];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r / 4; raw[o + 1] = g / 4; raw[o + 2] = b / 4;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

writeFileSync('public/icon-192.png', png(192));
writeFileSync('public/icon-512.png', png(512));
writeFileSync('public/apple-touch-icon.png', png(180));
writeFileSync(
  'public/icon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#121417"/><circle cx="50" cy="50" r="30" fill="none" stroke="#3a4540" stroke-width="5"/><circle cx="50" cy="50" r="17" fill="#9cc3ad"/></svg>`,
);
console.log('Icons erzeugt');
