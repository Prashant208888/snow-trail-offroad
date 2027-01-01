import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function clamp(v, lo = 0, hi = 1) {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const nx = x / (size - 1);

      // Rounded-square clipping mask with dark slate edge
      const rx = Math.max(0, Math.abs(nx - 0.5) - 0.34);
      const ry = Math.max(0, Math.abs(ny - 0.5) - 0.34);
      const cornerDist = Math.hypot(rx, ry);
      const alpha = cornerDist < 0.16 ? 1 : clamp(1 - (cornerDist - 0.16) * 45);

      // Winter sunset sky gradient
      let r = lerp(18, 224, Math.pow(ny, 1.35));
      let g = lerp(34, 128, Math.pow(ny, 1.55));
      let b = lerp(66, 78, Math.pow(ny, 1.7));

      // Warm sunset glow sun disc
      const sunD = Math.hypot(nx - 0.66, ny - 0.44);
      const sunGlow = Math.exp(-sunD * sunD * 22) * 0.72;
      r = Math.min(255, r + sunGlow * 220);
      g = Math.min(255, g + sunGlow * 145);
      b = Math.min(255, b + sunGlow * 65);
      if (sunD < 0.115) {
        r = 255;
        g = 228;
        b = 175;
      }

      // Distant alpine ridge
      const backRidge = 0.56 - Math.max(0, 0.22 - Math.abs(nx - 0.34)) * 1.15 - Math.max(0, 0.2 - Math.abs(nx - 0.74)) * 0.9;
      if (ny > backRidge) {
        const snowCap = ny < backRidge + 0.08 + 0.04 * Math.sin(nx * 18);
        r = snowCap ? 228 : 42;
        g = snowCap ? 236 : 58;
        b = snowCap ? 248 : 84;
      }

      // Foreground dramatic mountain peak
      const peakY = 0.64 - Math.max(0, 0.31 - Math.abs(nx - 0.42)) * 1.28;
      if (ny > peakY) {
        const isLitSide = nx > 0.42;
        const snowLine = peakY + 0.12 + 0.03 * Math.sin(nx * 24);
        if (ny < snowLine) {
          r = isLitSide ? 248 : 196;
          g = isLitSide ? 236 : 212;
          b = isLitSide ? 222 : 235;
        } else {
          r = isLitSide ? 64 : 26;
          g = isLitSide ? 72 : 36;
          b = isLitSide ? 88 : 54;
        }
      }

      // Snow trail road sweeping into bottom center
      if (ny > 0.69) {
        const t = (ny - 0.69) / 0.31;
        r = lerp(r, 210, 0.85 * t + 0.15);
        g = lerp(g, 224, 0.85 * t + 0.15);
        b = lerp(b, 240, 0.85 * t + 0.15);
        const roadHalf = 0.045 + t * 0.24;
        const roadCenter = 0.52 + Math.sin(t * 2.2) * 0.05;
        const dRoad = Math.abs(nx - roadCenter);
        if (dRoad < roadHalf) {
          // Twin dark tyre tracks in the snow
          const rutL = Math.abs(nx - (roadCenter - roadHalf * 0.38));
          const rutR = Math.abs(nx - (roadCenter + roadHalf * 0.38));
          if (rutL < roadHalf * 0.18 || rutR < roadHalf * 0.18) {
            r = 88;
            g = 110;
            b = 142;
          } else {
            r = 176;
            g = 196;
            b = 220;
          }
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(clamp(r, 0, 255));
      rgba[idx + 1] = Math.round(clamp(g, 0, 255));
      rgba[idx + 2] = Math.round(clamp(b, 0, 255));
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const outRoot = path.resolve(process.argv[2] || 'android-app/res');
const densities = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];
for (const [folder, size] of densities) {
  const dir = path.join(outRoot, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), drawIcon(size));
}
console.log('Generated launcher icons in', outRoot);
