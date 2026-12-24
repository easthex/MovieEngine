// 精灵表单帧替换工具：PNG 解码/编码、绿幕抠图、包围盒、等比归一化贴回帧格
//
// 用法：
//   node scripts/sprite-frames.js "<JSON 参数>"
//   参数：{ bak, base, cells: [{ file, ref: { x, y, w, h } }], out }
//   - bak  姿势参考表（取包围盒高度与脚部锚点，用于定标和定位）
//   - base 底图（未给则从 bak 出发，每格一帧横向排布）
//   - cells[].file 绿幕背景的新帧图（1717x1373 之类的任意尺寸）
//   - cells[].ref  该帧在整表里的格位矩形（w/h 必须给，320x256）
//   - out  输出整表路径
// 说明：同一批帧统一按中位数定标（±10% 限幅），脚部锚点对齐；内容超出本格时先平移再收缩。
//   另含 unmixWhite（按白底混合反算透明度）与 dewhite（向内 5 像素比较、差 ≥45 才处理）用于除白边。
const fs = require('fs');
const zlib = require('zlib');

function decodePng(file) {
  const buf = fs.readFileSync(file);
  let off = 8;
  let w = 0, h = 0, colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString('ascii');
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = w * bpp + 1;
  const pixels = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(w * bpp);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * stride];
    const line = raw.slice(y * stride + 1, y * stride + 1 + w * bpp);
    const cur = Buffer.alloc(w * bpp);
    for (let x = 0; x < w * bpp; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (bpp === 4) {
        pixels[o] = cur[x * 4]; pixels[o + 1] = cur[x * 4 + 1];
        pixels[o + 2] = cur[x * 4 + 2]; pixels[o + 3] = cur[x * 4 + 3];
      } else if (bpp === 3) {
        pixels[o] = cur[x * 3]; pixels[o + 1] = cur[x * 3 + 1];
        pixels[o + 2] = cur[x * 3 + 2]; pixels[o + 3] = 255;
      } else {
        pixels[o] = pixels[o + 1] = pixels[o + 2] = cur[x]; pixels[o + 3] = 255;
      }
    }
    prev = cur;
  }
  return { width: w, height: h, data: pixels };
}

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
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(file, w, h, rgba) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
}

// 绿幕抠图：绿色占比过高的像素置透明，并抑制残留绿边
function greenKey(img) {
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const other = Math.max(r, b);
    if (g > 90 && g > other + 35 && g > other * 1.25) { data[i + 3] = 0; continue; }
    if (g > other) data[i + 1] = other + Math.min(g - other, 10);
  }
}

// 只统计"身体"像素（排除钢刃与白色描边这类高亮低饱和像素），避免剑尖朝向影响包围盒
function isBody(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return !(mx > 165 && mx - mn < 34 && b >= r - 6);
}

function bbox(img, area) {
  const { width, data } = img;
  const x0 = area ? area.x : 0, y0 = area ? area.y : 0;
  const x1 = area ? area.x + area.w : img.width, y1 = area ? area.y + area.h : img.height;
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * width + x) * 4;
      if (data[o + 3] > 8 && isBody(data[o], data[o + 1], data[o + 2])) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

// 双线性采样绘制：把 src 缩放放到 dst 的 (dx,dy)，缩放比 scale（以包围盒为基准）
function blit(dst, src, scale, dx, dy, softEdge) {
  const { width: dw, height: dh, data: dd } = dst;
  const { width: sw, data: sd } = src;
  const x0 = Math.max(0, Math.floor(dx)), y0 = Math.max(0, Math.floor(dy));
  const x1 = Math.min(dw - 1, Math.ceil(dx + src.width * scale));
  const y1 = Math.min(dh - 1, Math.ceil(dy + src.height * scale));
  for (let y = y0; y <= y1; y++) {
    const sy = (y - dy) / scale;
    if (sy < 0 || sy >= src.height - 1) continue;
    for (let x = x0; x <= x1; x++) {
      const sx = (x - dx) / scale;
      if (sx < 0 || sx >= src.width - 1) continue;
      const i00 = ((Math.floor(sy) * sw) + Math.floor(sx)) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const fx = sx - Math.floor(sx), fy = sy - Math.floor(sy);
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const a = sd[i00 + 3] * w00 + sd[i10 + 3] * w10 + sd[i01 + 3] * w01 + sd[i11 + 3] * w11;
      if (a < 8) continue;
      const o = (y * dw + x) * 4;
      const denom = a;
      for (let c = 0; c < 3; c++) {
        const v = (sd[i00 + c] * sd[i00 + 3] * w00 + sd[i10 + c] * sd[i10 + 3] * w10 +
                   sd[i01 + c] * sd[i01 + 3] * w01 + sd[i11 + c] * sd[i11 + 3] * w11) / denom;
        dd[o + c] = Math.round(v);
      }
      dd[o + 3] = Math.round(a);
    }
  }
}

// 去除贴边白边：距透明区 <=dist 且接近纯白的像素置透明（阈值避开钢刃与高光）
function dewhite(img, dist) {
  const { width, height, data } = img;
  const n = width * height;
  const trans = new Uint8Array(n);
  for (let i = 0; i < n; i++) trans[i] = data[i * 4 + 3] <= 8 ? 1 : 0;
  const near = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (trans[i]) continue;
      let found = 0;
      for (let dy = -dist; dy <= dist && !found; dy++) {
        for (let dx = -dist; dx <= dist; dx++) {
          if (dx * dx + dy * dy > dist * dist) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (trans[ny * width + nx]) { found = 1; break; }
        }
      }
      near[i] = found;
    }
  }
  let removed = 0;
  for (let i = 0; i < n; i++) {
    if (!near[i]) continue;
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    if (mn > 238 && mx - mn < 14) { data[o + 3] = 0; removed++; }
  }
  return removed;
}

// 白底混合反算：只处理"明显比自身内侧更亮"的贴边像素，避免误伤钢刃等本身浅色的部位
function unmixWhite(img, dist, contrast) {
  const { width, height, data } = img;
  const n = width * height;
  const mn = (i) => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 8;
  let changed = 0;
  const todo = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (data[i * 4 + 3] <= 8) continue;
      let near = false;
      for (let dy = -dist; dy <= dist && !near; dy++) {
        for (let dx = -dist; dx <= dist; dx++) {
          if (dx * dx + dy * dy > dist * dist) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (data[(ny * width + nx) * 4 + 3] <= 8) { near = true; break; }
        }
      }
      if (!near) continue;
      // 向内 5 像素取最暗值
      const probe = [[5, 0], [-5, 0], [0, 5], [0, -5]];
      let inward = 255, valid = 0;
      for (const [dx, dy] of probe) {
        const nx = x + dx, ny = y + dy;
        if (!opaque(nx, ny)) continue;
        valid++;
        const v = mn(ny * width + nx);
        if (v < inward) inward = v;
      }
      if (valid < 2) continue;
      if (mn(i) - inward < contrast) continue;
      todo.push(i);
    }
  }
  for (const i of todo) {
    const o = i * 4;
    const m = Math.min(data[o], data[o + 1], data[o + 2]);
    const a = (255 - m) / 255;
    if (a < 0.06) { data[o + 3] = 0; changed++; continue; }
    for (let c = 0; c < 3; c++) {
      const v = (data[o + c] - 255 * (1 - a)) / a;
      data[o + c] = Math.max(0, Math.min(255, Math.round(v)));
    }
    data[o + 3] = Math.round(a * data[o + 3]);
    changed++;
  }
  return changed;
}

module.exports = { decodePng, encodePng, greenKey, bbox, blit, dewhite, unmixWhite };

if (require.main === module) {
  const path = require('path');
  const work = path.dirname(__filename);
  const src = JSON.parse(process.argv[2]);

  const bak = decodePng(src.bak);
  greenKey(bak); // bak 本身透明，无副作用
  const cells = src.cells;
  const n = cells.length;
  let out;
  if (src.base) {
    out = decodePng(src.base);
  } else {
    out = { width: n * 320, height: 256, data: Buffer.alloc(n * 320 * 256 * 4) };
    for (let y = 0; y < 256; y++) for (let x = 0; x < out.width; x++) {
      const o = (y * out.width + x) * 4;
      const g = ((x >> 3) + (y >> 3)) % 2 === 0 ? 200 : 172;
      out.data[o] = g; out.data[o + 1] = g; out.data[o + 2] = g + 6; out.data[o + 3] = 255;
    }
  }
  const cellW = 320, cellH = 256;
  const colsPerRow = src.base ? 8 : n;
  const report = [];
  const plan = [];
  for (let i = 0; i < n; i++) {
    const c = cells[i];
    const gen = decodePng(c.file);
    greenKey(gen);
    const gb = bbox(gen);
    const bb = bbox(bak, c.ref);
    if (!gb) { report.push({ i, err: 'empty' }); continue; }
    plan.push({ i, c, gen, gb, bb });
  }
  // 同一动作统一缩放比（取中位数），避免剑尖朝向影响包围盒导致大小抖动
  const scales = plan.map((p) => p.bb.h / p.gb.h).sort((a, b) => a - b);
  const scale = scales[Math.floor(scales.length / 2)];
  // 脚部锚点：包围盒底部 12% 区域的不透明像素平均横坐标
  const footX = (img, b) => {
    let sum = 0, cnt = 0;
    const y0 = Math.floor(b.y + b.h * 0.88), y1 = b.y + b.h;
    for (let y = y0; y < y1; y++) for (let x = b.x; x < b.x + b.w; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] > 8) { sum += x; cnt++; }
    }
    return cnt ? sum / cnt : b.x + b.w / 2;
  };
  for (const p of plan) {
    const gfx = footX(p.gen, p.gb);
    const bfx = footX(bak, p.bb);
    let s = Math.min(scale * 1.1, Math.max(scale * 0.9, p.bb.h / p.gb.h));
    const cellX = src.base ? p.c.ref.x : p.i * cellW;
    const cellY = src.base ? p.c.ref.y : 0;
    // 若内容超出本格（剑尖等），优先整体平移，平移不够再逐步收缩
    const EXT = (b, s, dx, dy) => [dx + b.x * s, dx + (b.x + b.w) * s, dy + b.y * s, dy + (b.y + b.h) * s];
    const L = cellX + 2, R = cellX + cellW - 3, T = cellY + 2, Bm = cellY + cellH - 3;
    let dx = cellX + (bfx - p.c.ref.x) - gfx * s;
    let dy = cellY + (p.bb.y + p.bb.h - p.c.ref.y) - (p.gb.y + p.gb.h) * s;
    for (let k = 0; k < 16; k++) {
      const e = EXT(p.gb, s, dx, dy);
      const overR = e[1] - R, overL = L - e[0], overB = e[3] - Bm, overT = T - e[2];
      if (overR <= 0 && overL <= 0 && overB <= 0 && overT <= 0) break;
      let moved = false;
      if (overR > 0) { const cap = e[0] - L; if (cap > 0.5) { const d = Math.min(overR, cap); dx -= d; moved = true; } }
      if (overL > 0) { const cap = R - e[1]; if (cap > 0.5) { const d = Math.min(overL, cap); dx += d; moved = true; } }
      if (overB > 0) { const cap = e[2] - T; if (cap > 0.5) { const d = Math.min(overB, cap); dy -= d; moved = true; } }
      if (overT > 0) { const cap = Bm - e[3]; if (cap > 0.5) { const d = Math.min(overT, cap); dy += d; moved = true; } }
      if (!moved) { s *= 0.98; dx = cellX + (bfx - p.c.ref.x) - gfx * s; dy = cellY + (p.bb.y + p.bb.h - p.c.ref.y) - (p.gb.y + p.gb.h) * s; }
    }
    if (src.base) {
      for (let y = 0; y < cellH; y++) for (let x = 0; x < cellW; x++) {
        const gx = cellX + x, gy = cellY + y;
        if (gx >= out.width || gy >= out.height) continue;
        out.data[(gy * out.width + gx) * 4 + 3] = 0;
      }
    }
    blit(out, p.gen, s, dx, dy);
    report.push({ i: p.i, cell: [cellX, cellY], genH: p.gb.h, refH: p.bb.h, scale: +s.toFixed(3), dx: Math.round(dx), dy: Math.round(dy) });
  }
  encodePng(src.out, out.width, out.height, out.data);
  console.log(JSON.stringify(report));
}
