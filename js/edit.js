// edit.js
// 编辑/调试页面入口：加载 movie XML，预加载资源并显示进度条，
// 资源加载完成后才允许点击播放按钮。

import { MovieInfo } from './MovieInfo.js?v=20261224032019';
import { MoviePlayer } from './MoviePlayer.js?v=20261224032019';
import { movieRuntime } from './MovieRuntime.js?v=20261224032019';
import { readXmlInt } from './MovieNode.js?v=20261224032019';
import { collectResourcesFromMovie, preloadResources, waitForStylesheets } from './MoviePreloader.js?v=20261224032019';

// 发布构建时由 scripts/build.js 替换为时间戳；本地直接运行时保持占位符
const BUILD_VERSION = '20261224032019';
const HAS_BUILD_VERSION = !BUILD_VERSION.startsWith('__');

function withVersion(url) {
  if (!HAS_BUILD_VERSION) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(BUILD_VERSION)}`;
}

const els = {
  movieSelect: document.getElementById('movie-select'),
  reloadBtn: document.getElementById('reload-btn'),
  fileInput: document.getElementById('file-input'),
  playBtn: document.getElementById('play-btn'),
  pauseBtn: document.getElementById('pause-btn'),
  stopBtn: document.getElementById('stop-btn'),
  skipBtn: document.getElementById('skip-btn'),
  status: document.getElementById('status'),
  log: document.getElementById('log'),
  stage: document.getElementById('stage'),
  stageCanvas: document.getElementById('stage-canvas'),
  progressBar: document.getElementById('progress-bar'),
  progressText: document.getElementById('progress-text'),
};

// Canvas 图片显示层（逻辑分辨率 960x540）
movieRuntime.setCanvas(els.stageCanvas);
// 默认场景，clip 的 scene 属性需要在此处注册后才存在
movieRuntime.addScene('main');

const player = new MoviePlayer(movieRuntime);

// 已解析的 movie 缓存（也用于 template）
const moviesById = new Map();
let manifest = [];
let preloadSeq = 0;
let selectedMovie = null;
let selectedLoaded = false;

function log(message) {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const line = document.createElement('div');
  line.className = 'log-line';
  line.textContent = `[${time}] ${message}`;
  els.log.appendChild(line);
  els.log.scrollTop = els.log.scrollHeight;
}

function setProgress(percent, text) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  els.progressBar.style.width = `${value}%`;
  els.progressText.textContent = text || `${value}%`;
}

function setPlayEnabled(enabled) {
  els.playBtn.disabled = !enabled;
}

function peekTemplateId(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const root = doc.documentElement;
  if (!root) return 0;
  return readXmlInt(root, 'template', 0);
}

async function fetchText(file) {
  const response = await fetch(withVersion(file));
  if (!response.ok) {
    throw new Error(`加载 ${file} 失败: HTTP ${response.status}`);
  }
  return response.text();
}

async function loadMovieFile(file) {
  const xmlText = await fetchText(file);
  const templateId = peekTemplateId(xmlText);
  if (templateId > 0 && !moviesById.has(templateId)) {
    const templateEntry = manifest.find((entry) => entry.id === templateId);
    if (templateEntry) {
      await loadMovieFile(templateEntry.file);
    }
  }
  const movie = MovieInfo.parse(xmlText, { templates: moviesById });
  moviesById.set(movie.id, movie);
  return movie;
}

async function ensureMovie(entry) {
  if (!moviesById.has(entry.id)) {
    await loadMovieFile(entry.file);
  }
  return moviesById.get(entry.id);
}

function parseMovieMeta(xmlText, fileName) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const root = doc.documentElement;
  const fallbackId = parseInt(fileName.replace(/\.xml$/i, ''), 10);
  const id = root ? readXmlInt(root, 'id', 0) : 0;
  const desc = root ? (root.getAttribute('desc') || '') : '';
  return {
    id: id || (Number.isFinite(fallbackId) ? fallbackId : 0),
    file: `mv/${fileName}`,
    name: desc || fileName,
  };
}

// 1) 通过 server.js 提供的 /api/movies 自动列出 mv 下所有 xml
async function fetchManifestFromApi() {
  const response = await fetch('api/movies', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('返回格式不是数组');
  return data;
}

// 2) 没有 api 时，尝试解析静态服务器的目录列表（例如 python -m http.server）
async function fetchManifestFromDirectory() {
  const response = await fetch('mv/', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  const files = new Set();
  const reg = /href="([^"]+\.xml)"/gi;
  let match;
  while ((match = reg.exec(html)) !== null) {
    let href = match[1];
    try { href = decodeURIComponent(href); } catch (err) { /* ignore */ }
    const name = href.split('/').pop().split('?')[0];
    if (name && name.toLowerCase().endsWith('.xml')) files.add(name);
  }
  if (files.size === 0) throw new Error('目录列表中没有 xml');
  const names = [...files].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const entries = await Promise.all(names.map(async (name) => {
    try {
      const res = await fetch(withVersion(`mv/${encodeURIComponent(name)}`), { cache: 'no-store' });
      const text = await res.text();
      return parseMovieMeta(text, name);
    } catch (err) {
      return { id: parseInt(name, 10) || 0, file: `mv/${name}`, name };
    }
  }));
  entries.sort((a, b) => (a.id - b.id) || a.file.localeCompare(b.file));
  return entries;
}

// 3) 兼容旧的 mv/movies.json
async function fetchManifestFromJson() {
  const response = await fetch(withVersion('mv/movies.json'), { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('返回格式不是数组');
  return data;
}

async function loadManifest() {
  const loaders = [
    ['api', fetchManifestFromApi],
    ['目录列表', fetchManifestFromDirectory],
    ['movies.json', fetchManifestFromJson],
  ];
  let loaded = false;
  for (const [label, loader] of loaders) {
    try {
      manifest = await loader();
      loaded = true;
      if (label !== 'api') {
        console.warn(`[main] 使用${label}方式加载 movie 列表`);
      }
      break;
    } catch (err) {
      console.warn(`[main] 通过${label}加载 movie 列表失败:`, err.message);
    }
  }
  if (!loaded) {
    console.warn('[main] 无法加载 movie 列表，使用内置示例列表');
    manifest = [
      { id: 1, file: 'mv/1.xml', name: '示例 1：基础播放' },
      { id: 2, file: 'mv/2.xml', name: '示例 2：循环播放' },
      { id: 3, file: 'mv/3.xml', name: '示例 3：模板继承' },
    ];
  }
  els.movieSelect.innerHTML = '';
  for (const entry of manifest) {
    const option = document.createElement('option');
    option.value = String(entry.id);
    option.textContent = `${entry.id} - ${entry.name || entry.file}`;
    els.movieSelect.appendChild(option);
  }
  if (manifest.length === 0) {
    log('mv 目录下没有找到 xml 文件');
  } else {
    log(`已加载 ${manifest.length} 个 movie`);
  }
}

async function preloadMovieForSelected() {
  const seq = ++preloadSeq;
  selectedLoaded = false;
  selectedMovie = null;
  setPlayEnabled(false);
  setProgress(0, '0%');

  const id = parseInt(els.movieSelect.value, 10);
  const entry = manifest.find((item) => item.id === id);
  if (!entry) {
    setProgress(0, '未选择');
    return;
  }

  log(`开始加载 movie ${id} ...`);
  try {
    const source = await ensureMovie(entry);
    if (seq !== preloadSeq) return;

    const resources = collectResourcesFromMovie(source);
    setProgress(0, `0% (0/${resources.length})`);

    const result = await preloadResources(resources, (info) => {
      if (seq !== preloadSeq) return;
      setProgress(info.percent, `${info.percent}% (${info.doneCount}/${info.totalCount})`);
    });
    if (seq !== preloadSeq) return;

    selectedMovie = source;
    selectedLoaded = true;
    setProgress(100, `100% (${resources.length}/${resources.length})`);
    setPlayEnabled(true);

    if (result.failed.length > 0) {
      log(`movie ${id} 资源加载完成，${result.failed.length} 个资源失败`);
    } else {
      log(`movie ${id} 资源加载完成（${resources.length} 个资源）`);
    }
  } catch (err) {
    if (seq !== preloadSeq) return;
    console.error(err);
    log(`加载 movie ${id} 失败: ${err.message}`);
    setProgress(0, '加载失败');
    setPlayEnabled(false);
  }
}

function playSelected() {
  if (!selectedLoaded || !selectedMovie) return;
  const movie = selectedMovie.clone();
  player.pushMovie(movie);
  player.start();
  if (player.currentMovieRef() === movie) {
    log(`开始播放 movie ${movie.id}${movie.desc ? `（${movie.desc}）` : ''}`);
  } else if (movie.isConcurrent()) {
    log(`并发播放 movie ${movie.id}`);
  } else {
    log(`movie ${movie.id} 已加入等待队列（当前队列 ${player.waitingMoviesRef().length}）`);
  }
}

async function handleLocalXml(xmlText, name) {
  const seq = ++preloadSeq;
  selectedLoaded = false;
  selectedMovie = null;
  setPlayEnabled(false);

  try {
    const templateId = peekTemplateId(xmlText);
    if (templateId > 0 && !moviesById.has(templateId)) {
      const templateEntry = manifest.find((entry) => entry.id === templateId);
      if (templateEntry) await loadMovieFile(templateEntry.file);
    }
    const movie = MovieInfo.parse(xmlText, { templates: moviesById });
    moviesById.set(movie.id, movie);

    const resources = collectResourcesFromMovie(movie);
    setProgress(0, `0% (0/${resources.length})`);
    const result = await preloadResources(resources, (info) => {
      if (seq !== preloadSeq) return;
      setProgress(info.percent, `${info.percent}% (${info.doneCount}/${info.totalCount})`);
    });
    if (seq !== preloadSeq) return;

    selectedMovie = movie;
    selectedLoaded = true;
    setProgress(100, `100% (${resources.length}/${resources.length})`);
    setPlayEnabled(true);
    log(`已加载本地文件: ${name} (movie ${movie.id})${result.failed.length ? `，${result.failed.length} 个资源失败` : ''}`);

    // 本地文件加载完成后自动播放
    const clone = movie.clone();
    player.pushMovie(clone);
    player.start();
    log(`开始播放 movie ${movie.id}`);
  } catch (err) {
    if (seq !== preloadSeq) return;
    console.error(err);
    log(`文件解析/加载失败: ${err.message}`);
    setProgress(0, '加载失败');
    setPlayEnabled(false);
  }
}

function updateStatus() {
  const current = player.currentMovieRef();
  const waiting = player.waitingMoviesRef().length;
  const concurrent = player.concurrentMoviesRef().length;
  const parts = [];
  if (current) {
    const total = current.clips.length;
    parts.push(`当前 movie: ${current.id} (${Math.min(current.clipIndex() + 1, total)}/${total})`);
  } else {
    parts.push('当前 movie: 无');
  }
  parts.push(`等待: ${waiting}`);
  parts.push(`并发: ${concurrent}`);
  if (player.paused) parts.push('已暂停');
  els.status.textContent = parts.join(' | ');
}

player.setCompletedCallback((movie) => {
  log(`movie ${movie.id} 播放完成`);
});

els.movieSelect.addEventListener('change', () => {
  preloadMovieForSelected();
});

els.playBtn.addEventListener('click', playSelected);

els.reloadBtn.addEventListener('click', async () => {
  moviesById.clear();
  await loadManifest();
  await preloadMovieForSelected();
  log('已重新加载 movie 列表');
});

els.pauseBtn.addEventListener('click', () => {
  const paused = player.togglePause();
  els.pauseBtn.textContent = paused ? '继续' : '暂停';
  log(paused ? '已暂停' : '继续播放');
});

els.stopBtn.addEventListener('click', () => {
  player.reset();
  els.pauseBtn.textContent = '暂停';
  log('已停止所有 movie');
});

els.skipBtn.addEventListener('click', () => {
  player.skip();
  log('跳过当前 movie');
});

els.fileInput.addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const text = await file.text();
  await handleLocalXml(text, file.name);
  event.target.value = '';
});

// 支持把 xml 文件拖到舞台上
els.stage.addEventListener('dragover', (event) => {
  event.preventDefault();
});
els.stage.addEventListener('drop', async (event) => {
  event.preventDefault();
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (!file) return;
  const text = await file.text();
  await handleLocalXml(text, file.name);
});

// 启动
(async () => {
  setProgress(0, '加载样式...');
  await loadManifest();
  const cssOk = await waitForStylesheets();
  if (!cssOk) {
    log('样式加载失败，请强制刷新页面重试');
    setProgress(0, '样式加载失败');
    setPlayEnabled(false);
    return;
  }
  log('movie 编辑器已就绪');
  await preloadMovieForSelected();
})();
setInterval(updateStatus, 100);
updateStatus();

// 便于调试
window.moviePlayer = player;
window.movieRuntime = movieRuntime;
window.MovieInfo = MovieInfo;
