// 发布前统一给 MovieEngine 源码中的本地资源引用写入时间戳版本号 ?v=...
// 用法: node .agents/skills/movieengine-release-version/scripts/stamp-version.js [--version=xxx]

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../../..');

function makeTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}

function parseArgs(argv) {
  let version = '';
  for (const arg of argv) {
    if (arg.startsWith('--version=')) version = arg.slice('--version='.length);
    else if (arg === '--version' && argv[argv.indexOf(arg) + 1]) {
      version = argv[argv.indexOf(arg) + 1];
    }
  }
  if (version && !/^[A-Za-z0-9._-]+$/.test(version)) {
    throw new Error(`非法版本号: ${version}`);
  }
  return version;
}

const version = parseArgs(process.argv.slice(2)) || makeTimestamp();

function withVersionParam(url) {
  if (!url) return url;
  if (/^(https?:|data:|blob:|mailto:|javascript:|\/\/|#)/i.test(url)) return url;
  const hashIndex = url.indexOf('#');
  let pathPart = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex) : '';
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
    // 只给带扩展名的本地资源/页面加版本号，避免误改目录链接或接口地址
    if (!/\.[A-Za-z0-9]{1,8}$/.test(pathPart)) return match;
    return `${attr}="${withVersionParam(value)}"`;
  });
}

function rewriteJs(code) {
  code = code.replace(/__BUILD_VERSION__/g, version);
  code = code.replace(/const BUILD_VERSION = ['"][^'"]*['"];/, `const BUILD_VERSION = '${version}';`);
  code = code.replace(/(\bfrom\s*['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${withVersionParam(url)}${post}`;
  });
  code = code.replace(/(\bimport\s+['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${withVersionParam(url)}${post}`;
  });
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

function rewriteFile(filePath, rewriter) {
  const before = fs.readFileSync(filePath, 'utf8');
  const after = rewriter(before);
  if (after !== before) {
    fs.writeFileSync(filePath, after);
    return true;
  }
  return false;
}

const SKIP_DIRS = new Set(['.git', 'dist', 'node_modules']);

function walk(dir, extensions, rewriter, skipDirs = new Set()) {
  let changed = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      changed += walk(full, extensions, rewriter, skipDirs);
    } else if (entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase())) {
      if (rewriteFile(full, rewriter)) changed++;
    }
  }
  return changed;
}

let changed = 0;
// 所有 HTML（递归查找，排除 dist/.git/node_modules）
changed += walk(ROOT, ['.html', '.htm'], rewriteHtml, SKIP_DIRS);
// JS 内部 import 和 BUILD_VERSION
changed += walk(path.join(ROOT, 'js'), ['.js'], rewriteJs);
// movie XML 中的图片/音频 src
changed += walk(path.join(ROOT, 'mv'), ['.xml'], rewriteXml);

console.log(`[stamp-version] 版本号: ${version}`);
console.log(`[stamp-version] 已更新 ${changed} 个文件`);
