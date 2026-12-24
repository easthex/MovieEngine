// scripts/build.js
// 构建发布目录 dist/：给 HTML/CSS/JS/XML 中的本地资源引用自动加上时间戳版本参数 ?v=...
// 用法: node scripts/build.js
// 可选环境变量 BUILD_VERSION 指定版本号，否则使用当前 UTC 时间戳。

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');

function makeTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}

const version = process.env.BUILD_VERSION || makeTimestamp();

function withVersionParam(url) {
  if (!url) return url;
  if (/^(https?:|data:|blob:|mailto:|javascript:|\/\/|#)/i.test(url)) return url;
  const hashIndex = url.indexOf('#');
  let pathPart = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex) : '';
  // 去掉已有的 v 参数，避免重复
  pathPart = pathPart
    .replace(/([?&])v=[^&]*&?/g, (match, sep) => (sep === '?' ? '?' : '&'))
    .replace(/[?&]$/, '');
  const sep = pathPart.includes('?') ? '&' : '?';
  return `${pathPart}${sep}v=${encodeURIComponent(version)}${hashPart}`;
}

function rewriteHtml(html) {
  return html.replace(/\b(href|src|poster)="([^"]+)"/g, (match, attr, value) => {
    if (!value) return match;
    if (/^(https?:|data:|blob:|mailto:|javascript:|tel:|#|\/\/)/i.test(value)) return match;
    const pathPart = value.split('#')[0].split('?')[0];
    if (!pathPart) return match;
    if (!/\.[A-Za-z0-9]{1,8}$/.test(pathPart)) return match;
    return `${attr}="${withVersionParam(value)}"`;
  });
}

function rewriteJs(code) {
  code = code.replace(/__BUILD_VERSION__/g, version);
  code = code.replace(/const BUILD_VERSION = ['"][^'"]*['"];/, `const BUILD_VERSION = '${version}';`);
  // import ... from './xxx.js'
  code = code.replace(/(\bfrom\s*['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${withVersionParam(url)}${post}`;
  });
  // import './xxx.js'
  code = code.replace(/(\bimport\s+['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${withVersionParam(url)}${post}`;
  });
  // import('./xxx.js')
  code = code.replace(/(\bimport\s*\(\s*['"])([^'"]+\.js)(?:\?[^'"]*)?(['"]\s*\))/g, (match, pre, url, post) => {
    return `${pre}${withVersionParam(url)}${post}`;
  });
  return code;
}

function rewriteXml(xml) {
  return xml.replace(/\bsrc="([^"]+)"/g, (match, value) => {
    if (/^(https?:|data:|blob:|\/\/)/i.test(value)) return match;
    return `src="${withVersionParam(value)}"`;
  });
}

function copyDir(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDir(src, dst);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

function rewriteDir(dir, extensions, rewriter) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rewriteDir(full, extensions, rewriter);
    } else if (entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase())) {
      const text = fs.readFileSync(full, 'utf8');
      fs.writeFileSync(full, rewriter(text));
    }
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// HTML（根目录下所有 html 文件）
for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const ext = path.extname(entry.name).toLowerCase();
  if (ext !== '.html' && ext !== '.htm') continue;
  const src = path.join(ROOT, entry.name);
  const html = fs.readFileSync(src, 'utf8');
  fs.writeFileSync(path.join(OUT, entry.name), rewriteHtml(html));
}

// 静态目录
for (const dir of ['css', 'js', 'assets', 'mv']) {
  const src = path.join(ROOT, dir);
  if (!fs.existsSync(src)) continue;
  copyDir(src, path.join(OUT, dir));
}

// 改写 dist 中的 JS import 和 XML src
rewriteDir(path.join(OUT, 'js'), ['.js'], rewriteJs);
rewriteDir(path.join(OUT, 'mv'), ['.xml'], rewriteXml);

// 避免 GitHub Pages 走 Jekyll
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

console.log(`[build] 版本号: ${version}`);
console.log(`[build] 输出目录: ${OUT}`);
console.log('[build] 已完成 HTML/CSS/JS/XML 资源引用版本替换');
