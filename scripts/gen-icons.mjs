/**
 * 生成 PWA / App 图标（PNG，无第三方依赖：手写 PNG 编码 + 3x3 超采样抗锯齿）
 * 运行：npm run icons
 */
import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

const BG_TOP = [22, 36, 56];
const BG_BOTTOM = [9, 16, 28];
const RING = [59, 163, 196];
const RING_ACCENT = [224, 138, 60];
const HAND = [232, 238, 247];

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function makeSampler(size) {
  const half = size / 2;
  const margin = size * 0.03;
  const boxHalf = half - margin;
  const cornerR = size * 0.225;
  const ringR = size * 0.305;
  const ringW = size * 0.055;
  const handW = size * 0.042;
  const dotR = size * 0.028;

  return (px, py) => {
    // 圆角矩形 SDF
    const mx = Math.abs(px - half) - (boxHalf - cornerR);
    const my = Math.abs(py - half) - (boxHalf - cornerR);
    const sdf =
      Math.hypot(Math.max(mx, 0), Math.max(my, 0)) + Math.min(Math.max(mx, my), 0) - cornerR;
    if (sdf > 0) return [0, 0, 0, 0];

    let color = mix(BG_TOP, BG_BOTTOM, py / size);
    let alpha = 255;

    // 进度环：完整蓝环 + 从 12 点顺时针 90° 的橙色弧
    const dx = px - half;
    const dy = py - half;
    const dist = Math.hypot(dx, dy);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI; // -180..180，-90 为正上方
    const inArc = angle >= -90 && angle <= 0;
    if (Math.abs(dist - ringR) <= ringW / 2) {
      color = inArc ? RING_ACCENT : RING;
    }

    // 指针：长针指向 12 点，短针指向 4 点方向
    const handUp = distToSegment(px, py, half, half, half, half - ringR * 0.62);
    const handSide = distToSegment(
      px,
      py,
      half,
      half,
      half + ringR * 0.42,
      half + ringR * 0.26,
    );
    if (handUp <= handW / 2 || handSide <= handW / 2) color = HAND;
    if (dist <= dotR) {
      color = HAND;
      alpha = 255;
    }

    return [color[0], color[1], color[2], alpha];
  };
}

function renderIcon(size) {
  const sample = makeSampler(size);
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 3;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const [cr, cg, cb, ca] = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
          const w = ca / 255;
          r += cr * w;
          g += cg * w;
          b += cb * w;
          a += ca;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const weight = a / 255 || 1;
      const offset = (y * size + x) * 4;
      rgba[offset] = Math.round(r / weight);
      rgba[offset + 1] = Math.round(g / weight);
      rgba[offset + 2] = Math.round(b / weight);
      rgba[offset + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of [192, 512]) {
  const png = renderIcon(size);
  writeFileSync(resolve(OUT_DIR, `icon-${size}.png`), png);
  console.log(`icon-${size}.png`, (png.length / 1024).toFixed(1), 'KB');
}

// iOS App 图标（1024x1024）：若已存在 Capacitor 生成的资源目录则一并更新
const IOS_ICON = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
);
if (existsSync(dirname(IOS_ICON))) {
  writeFileSync(IOS_ICON, renderIcon(1024));
  console.log('iOS AppIcon-512@2x.png 已更新');
}
