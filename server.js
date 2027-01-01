// server.js
// 零依赖静态服务器，并提供 /api/movies 自动列出 mv 目录下的所有 xml。
// 用法: node server.js [port]

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const ROOT = __dirname;
const PORT = parseInt(process.argv[2], 10) || 8080;
const NO_CACHE = process.argv.includes('--no-cache') || process.env.NO_CACHE === '1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.xsd': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
};

function readMovieMeta(fileName) {
  const filePath = path.join(ROOT, 'mv', fileName);
  let attrs = '';
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const match = /<movie\b([^>]*)>/i.exec(text);
    if (match) attrs = match[1];
  } catch (err) {
    // ignore
  }
  const getAttr = (name) => {
    const reg = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i');
    const m = reg.exec(attrs);
    return m ? m[1] : '';
  };
  const fallbackId = path.basename(fileName, path.extname(fileName));
  const id = getAttr('id') || fallbackId;
  const desc = getAttr('desc');
  return {
    id,
    file: `mv/${fileName}`,
    name: desc || fileName,
  };
}

function syncMovieManifest(movies) {
  const manifestPath = path.join(ROOT, 'mv', 'movies.json');
  const content = `${JSON.stringify(movies, null, 2)}\n`;
  try {
    if (fs.readFileSync(manifestPath, 'utf8') === content) return;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[server] 读取 mv/movies.json 失败:', err.message);
      return;
    }
  }

  try {
    fs.writeFileSync(manifestPath, content, 'utf8');
    console.log(`[server] 已更新 mv/movies.json (${movies.length} 个 movie)`);
  } catch (err) {
    console.error('[server] 写入 mv/movies.json 失败:', err.message);
  }
}

function listMovies() {
  const mvDir = path.join(ROOT, 'mv');
  let files = [];
  try {
    files = fs.readdirSync(mvDir)
      .filter((name) => name.toLowerCase().endsWith('.xml'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  } catch (err) {
    console.error('[server] 读取 mv 目录失败:', err.message);
    return [];
  }
  const movies = files.map(readMovieMeta);
  movies.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true, sensitivity: 'base' }) || a.file.localeCompare(b.file));
  syncMovieManifest(movies);
  return movies;
}


function readSpriteMeta(fileName) {
  const filePath = path.join(ROOT, "assets", fileName);
  let attrs = "";
  try {
    const text = fs.readFileSync(filePath, "utf8");
    const match = /<sprite\b([^>]*)>/i.exec(text);
    if (match) attrs = match[1];
  } catch (err) {
    // ignore
  }
  const getAttr = (name) => {
    const reg = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i");
    const m = reg.exec(attrs);
    return m ? m[1] : "";
  };
  const name = getAttr("name") || path.basename(fileName, path.extname(fileName));
  return { file: `assets/${fileName}`, name };
}

function listSprites() {
  const assetsDir = path.join(ROOT, "assets");
  let files = [];
  try {
    files = fs.readdirSync(assetsDir)
      .filter((name) => name.toLowerCase().endsWith(".xml"))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  } catch (err) {
    console.error("[server] 读取 assets 目录失败:", err.message);
  }
  return files.map(readSpriteMeta);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendFile(res, filePath, reqUrl) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    let cacheControl = 'no-cache';
    if (NO_CACHE) {
      cacheControl = 'no-store, no-cache, must-revalidate';
    } else {
      try {
        const hasVersion = new URL(reqUrl, 'http://localhost').searchParams.has('v');
        if (hasVersion) {
          cacheControl = 'public, max-age=31536000, immutable';
        }
      } catch (err) {
        cacheControl = 'no-cache';
      }
    }
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (urlPath === '/api/movies') {
    sendJson(res, 200, listMovies());
    return;
  }

  if (urlPath === '/api/sprites') {
    sendJson(res, 200, listSprites());
    return;
  }

  if (urlPath === '/') {
    urlPath = '/index.html';
  }

  // 禁止目录穿越
  const filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  // 如果请求的是 mv/ 目录，返回简单的文件列表（方便调试）
  if (urlPath === '/mv/' || urlPath === '/mv') {
    const movies = listMovies();
    const links = movies
      .map((m) => `<a href="${encodeURI(m.file)}">${m.file}</a>`)
      .join('<br>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><meta charset="utf-8"><title>mv</title>${links}`);
    return;
  }

  // 如果请求的是 assets/ 目录，返回序列帧 XML 列表（方便调试页自动发现）
  if (urlPath === "/assets/" || urlPath === "/assets") {
    const sprites = listSprites();
    const links = sprites
      .map((s) => `<a href="${encodeURI(s.file)}">${s.file}</a>`)
      .join("<br>");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html><meta charset="utf-8"><title>assets</title>${links}`);
    return;
  }

  sendFile(res, filePath, req.url);
});

function openBrowser(url) {
  let command;
  if (process.platform === 'win32') {
    command = `start "" "${url}"`;
  } else if (process.platform === 'darwin') {
    command = `open "${url}"`;
  } else {
    command = `xdg-open "${url}"`;
  }
  exec(command, (err) => {
    if (err) console.warn('[server] 自动打开浏览器失败，请手动访问:', url);
  });
}

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}/`;
  console.log(`MovieEngine 已启动: ${url}`);
  console.log(`自动扫描目录: ${path.join(ROOT, 'mv')}`);
  console.log(`当前 movie 数量: ${listMovies().length}`);
  if (NO_CACHE) console.log('[server] 已启用 --no-cache：所有静态资源禁用缓存');
  if (process.argv.includes('--open')) {
    openBrowser(url);
  }
});
