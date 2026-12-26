// 发布前给 MovieEngine 本地资源引用写入时间戳版本号 ?v=...
// 用法:
//   node .../stamp-version.js --mode=assets [--version=xxx]
//   node .../stamp-version.js --mode=codes [--version=xxx]
//   node .../stamp-version.js --mode=clean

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
  let mode = '';
  for (const arg of argv) {
    if (arg.startsWith('--version=')) version = arg.slice('--version='.length);
    else if (arg === '--version' && argv[argv.indexOf(arg) + 1]) {
      version = argv[argv.indexOf(arg) + 1];
    }
    if (arg.startsWith('--mode=')) mode = arg.slice('--mode='.length);
  }
  if (version && !/^[A-Za-z0-9._-]+$/.test(version)) {
    throw new Error(`非法版本号: ${version}`);
  }
  if (mode && !['assets', 'codes', 'clean'].includes(mode)) {
    throw new Error(`非法模式: ${mode}`);
  }
  return { version, mode };
}

const args = parseArgs(process.argv.slice(2));
const mode = args.mode || 'clean';
const version = args.version || makeTimestamp();

function isAssetUrl(url) {
  if (!url) return false;
  const pathPart = url.split('#')[0].split('?')[0];
  return /(^|\/)assets(?:\/|$)/i.test(pathPart.replace(/\\/g, '/'));
}

function shouldRewriteUrl(url) {
  if (mode === 'clean') return true;
  if (mode === 'assets') return isAssetUrl(url);
  return !isAssetUrl(url);
}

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

function removeVersionParam(url) {
  if (!url) return url;
  const hashIndex = url.indexOf('#');
  const pathPart = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex) : '';
  const queryIndex = pathPart.indexOf('?');
  if (queryIndex < 0) return url;

  const base = pathPart.slice(0, queryIndex);
  const query = pathPart.slice(queryIndex + 1);
  const params = query.split('&').filter((part) => {
    const key = part.split('=')[0].toLowerCase();
    return key !== 'v';
  });
  return `${base}${params.length ? `?${params.join('&')}` : ''}${hashPart}`;
}

function rewriteUrlParam(url) {
  if (!shouldRewriteUrl(url)) return url;
  if (/^(https?:|data:|blob:|mailto:|javascript:|tel:|#|\/\/)/i.test(url)) return url;
  return mode === 'clean' ? removeVersionParam(url) : withVersionParam(url);
}

function rewriteHtml(html) {
  return html.replace(/\b(href|src|poster)="([^"]+)"/g, (match, attr, value) => {
    if (!value) return match;
    const pathPart = value.split('#')[0].split('?')[0];
    if (!pathPart) return match;
    // 只给带扩展名的本地资源/页面加版本号，避免误改目录链接或接口地址
    if (mode !== 'clean' && !/\.[A-Za-z0-9]{1,8}$/.test(pathPart)) return match;
    return `${attr}="${rewriteUrlParam(value)}"`;
  });
}

function rewriteJs(code) {
  if (mode === 'clean') {
    code = code.replace(/__BUILD_VERSION__/g, '__BUILD_VERSION__');
    code = code.replace(/const BUILD_VERSION = ['"][^'"]*['"];/, `const BUILD_VERSION = '__BUILD_VERSION__';`);
    code = code.replace(/(['"])([^'"\\r\\n]*\?[^'"\\r\\n]*)(['"])/g, (match, quote1, value, quote2) => {
      if (quote1 !== quote2) return match;
      return `${quote1}${removeVersionParam(value)}${quote2}`;
    });
  } else if (mode === 'codes') {
    code = code.replace(/__BUILD_VERSION__/g, version);
    code = code.replace(/const BUILD_VERSION = ['"][^'"]*['"];/, `const BUILD_VERSION = '${version}';`);
  }
  code = code.replace(/(\bfrom\s*['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${rewriteUrlParam(url)}${post}`;
  });
  code = code.replace(/(\bimport\s+['"])([^'"]+\.js)(?:\?[^'"]*)?(['"])/g, (match, pre, url, post) => {
    return `${pre}${rewriteUrlParam(url)}${post}`;
  });
  code = code.replace(/(\bimport\s*\(\s*['"])([^'"]+\.js)(?:\?[^'"]*)?(['"]\s*\))/g, (match, pre, url, post) => {
    return `${pre}${rewriteUrlParam(url)}${post}`;
  });
  return code;
}

function rewriteXml(xml) {
  return xml.replace(/\bsrc="([^"]+)"/g, (match, value) => {
    if (/^(https?:|data:|blob:|\/\/)/i.test(value)) return match;
    return `src="${rewriteUrlParam(value)}"`;
  });
}

function rewriteAssetXml(xml) {
  return xml.replace(/\b(src|texture)="([^"]+)"/g, (match, attr, value) => {
    if (/^(https?:|data:|blob:|\/\/)/i.test(value)) return match;
    let rewritten = value;
    if (mode === 'clean') rewritten = removeVersionParam(value);
    else if (mode === 'assets') rewritten = withVersionParam(value);
    return `${attr}="${rewritten}"`;
  });
}

function rewriteCss(css) {
  if (mode === 'clean') {
    return css.replace(/url\(([^)]+)\)/gi, (match, value) => {
      const trimmed = value.trim();
      const quote = /^(['"]).*\1$/.test(trimmed) ? trimmed[0] : '';
      const raw = quote ? trimmed.slice(1, -1) : trimmed;
      return `url(${quote}${removeVersionParam(raw)}${quote})`;
    });
  }
  return css;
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
if (mode === 'clean') {
  changed += walk(ROOT, ['.html', '.htm'], rewriteHtml, SKIP_DIRS);
  changed += walk(path.join(ROOT, 'css'), ['.css'], rewriteCss);
  changed += walk(path.join(ROOT, 'js'), ['.js'], rewriteJs);
  changed += walk(path.join(ROOT, 'mv'), ['.xml'], rewriteXml);
  changed += walk(path.join(ROOT, 'assets'), ['.xml'], rewriteAssetXml);
} else {
  changed += walk(ROOT, ['.html', '.htm'], rewriteHtml, SKIP_DIRS);
  changed += walk(path.join(ROOT, 'js'), ['.js'], rewriteJs);
  changed += walk(path.join(ROOT, 'mv'), ['.xml'], rewriteXml);
  if (mode === 'assets') {
    changed += walk(path.join(ROOT, 'assets'), ['.xml'], rewriteAssetXml);
  }
}

console.log(`[stamp-version] 模式: ${mode}${mode === 'clean' ? '' : `, 版本号: ${version}`}`);
console.log(`[stamp-version] 已更新 ${changed} 个文件`);
