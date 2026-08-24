// 依存パッケージなしで PNG を生成する簡易スクリプト。
// assets/icon.png (アプリ用) と assets/trayTemplate.png (macOS メニューバー用) を作る。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// 距離場でアンチエイリアスをかけた三日月を描く
function crescentCoverage(x, y, size) {
  const u = x / size, v = y / size;
  const px = 1 / size;
  const dOuter = Math.hypot(u - 0.52, v - 0.5) - 0.33;       // 満ちた円
  const dCut = Math.hypot(u - 0.70, v - 0.38) - 0.30;        // 削る円
  const d = Math.max(dOuter, -dCut);                          // 差集合
  return Math.max(0, Math.min(1, 0.5 - d / (1.6 * px)));
}

function roundedRectCoverage(x, y, size, radius) {
  const r = radius * size;
  const dx = Math.max(r - x, 0, x - (size - r));
  const dy = Math.max(r - y, 0, y - (size - r));
  const d = Math.hypot(dx, dy) - r;
  return Math.max(0, Math.min(1, 0.5 - d));
}

function makeAppIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const t = (x / size + y / size) / 2;
      // 背景: 濃紺 -> 藍のグラデーション
      const bg = [
        Math.round(18 + t * 26),
        Math.round(20 + t * 22),
        Math.round(46 + t * 52),
      ];
      const bgA = roundedRectCoverage(x + 0.5, y + 0.5, size, 0.22);
      const moon = crescentCoverage(x + 0.5, y + 0.5, size);
      // 月: 暖色アンバー
      const fg = [255, 186, 92];
      const a = bgA;
      const r = bg[0] * (1 - moon) + fg[0] * moon;
      const g = bg[1] * (1 - moon) + fg[1] * moon;
      const b = bg[2] * (1 - moon) + fg[2] * moon;
      buf[i] = Math.round(r);
      buf[i + 1] = Math.round(g);
      buf[i + 2] = Math.round(b);
      buf[i + 3] = Math.round(a * 255);
    }
  }
  return encodePng(size, size, buf);
}

function makeTemplateIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const moon = crescentCoverage(x + 0.5, y + 0.5, size);
      buf[i] = 0;
      buf[i + 1] = 0;
      buf[i + 2] = 0;
      buf[i + 3] = Math.round(moon * 255);
    }
  }
  return encodePng(size, size, buf);
}

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.png'), makeAppIcon(512));
fs.writeFileSync(path.join(out, 'trayTemplate.png'), makeTemplateIcon(64));
fs.writeFileSync(path.join(out, 'trayTemplate@2x.png'), makeTemplateIcon(128));
console.log('generated: assets/icon.png, assets/trayTemplate.png, assets/trayTemplate@2x.png');
