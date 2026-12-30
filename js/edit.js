// edit.js
// 编辑/调试页面入口：加载 movie XML，预加载当前 movie 及其跳转目标 movie 的资源，
// 显示进度条，资源加载完成后才允许点击播放按钮。

import { MovieInfo } from './MovieInfo.js?v=20261230020813';
import { MoviePlayer } from './MoviePlayer.js?v=20261230020813';
import { MovieRecorder, isRecordingSupported } from './MovieRecorder.js?v=20261230020813';
import { movieRuntime } from './MovieRuntime.js?v=20261230020813';
import { readXmlString } from './MovieNode.js?v=20261230020813';
import {
  createLoadContext,
  loadMovieFromUrl,
  registerMovieXml,
  loadMovieDependencies,
  getCachedMovie,
  fetchText,
  withVersion,
} from './MovieLoader.js?v=20261230020813';
import {
  collectResourcesFromMovies,
  preloadResources,
  waitForStylesheets,
} from './MoviePreloader.js?v=20261230020813';

const els = {
  movieSelect: document.getElementById('movie-select'),
  reloadBtn: document.getElementById('reload-btn'),
  fileInput: document.getElementById('file-input'),
  playBtn: document.getElementById('play-btn'),
  pauseBtn: document.getElementById('pause-btn'),
  stopBtn: document.getElementById('stop-btn'),
  skipBtn: document.getElementById('skip-btn'),
  recordBtn: document.getElementById('record-btn'),
  status: document.getElementById('status'),
  log: document.getElementById('log'),
  stage: document.getElementById('stage'),
  stageCanvas: document.getElementById('stage-canvas'),
  progressBar: document.getElementById('progress-bar'),
  progressText: document.getElementById('progress-text'),
  runtimeMovie: document.getElementById('runtime-movie'),
  xmlView: document.getElementById('xml-view'),
  objectsList: document.getElementById('objects-list'),
  objectsCount: document.getElementById('objects-count'),
};

// Canvas 图片显示层（逻辑分辨率 960x540）
movieRuntime.setCanvas(els.stageCanvas);
// 默认场景，clip 的 scene 属性需要在此处注册后才存在
movieRuntime.addScene('main');

const player = new MoviePlayer(movieRuntime);

const pageParams = new URLSearchParams(location.search);
const initialMovieParam = (() => {
  let mv = (pageParams.get('mv') || '').trim();
  if (!mv) return '';
  if (/\.xml$/i.test(mv)) mv = mv.slice(0, -4);
  if (/^\d+$/.test(mv)) return `test${mv}`;
  return mv;
})();
const startClipRef = (pageParams.get('clip') || '').trim();

const manifest = [];
let manifestList = [];
let preloadSeq = 0;
let selectedMovie = null;
let selectedLoaded = false;
let recorder = null;
let recording = false;
let recordMovie = null;
let recordStartedAt = 0;
let recordMinUntil = 0;
let recordActiveSeen = false;
let recordTimer = 0;
const recordSupported = isRecordingSupported();
let hiddenAutoPaused = false;

// 运行时 / 对象窗口状态
let inspectorMovie = null;
let xmlViewKey = '';
let xmlLineEls = new Map();
let highlightedXmlRows = new Set();
let lastHighlightKey = '';
let lastScrolledXmlRow = null;
let objectsSignature = '';

const loadCtx = createLoadContext({
  resolveFile: (ref) => {
    const key = String(ref);
    const entry = manifestList.find((item) => {
      if (String(item.id) === key) return true;
      if (item.file === `mv/${key}.xml`) return true;
      const base = item.file.split('/').pop().replace(/\.xml$/i, '');
      return base === key;
    });
    return entry ? entry.file : null;
  },
});

// 跳转目标 movie 从已预加载的缓存中获取
player.setMovieResolver((ref) => getCachedMovie(loadCtx, ref));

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

function formatInspectorNumber(value) {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value * 100) / 100);
}

function renderXmlView(movie) {
  const text = movie && movie.xmlText ? String(movie.xmlText).replace(/\r\n?/g, '\n') : '';
  const key = `${movie ? movie.id : ''}::${text}`;
  if (key === xmlViewKey) return;
  xmlViewKey = key;
  xmlLineEls = new Map();
  highlightedXmlRows = new Set();
  lastHighlightKey = '';
  lastScrolledXmlRow = null;
  els.xmlView.innerHTML = '';
  els.xmlView.scrollTop = 0;
  els.runtimeMovie.textContent = movie
    ? `${movie.id}${movie.desc ? ` - ${movie.desc}` : ''}`
    : '未加载';
  if (!text) {
    const empty = document.createElement('div');
    empty.className = 'xml-empty';
    empty.textContent = '暂无 XML';
    els.xmlView.appendChild(empty);
    return;
  }
  const lines = text.split('\n');
  const frag = document.createDocumentFragment();
  lines.forEach((line, index) => {
    const row = document.createElement('div');
    row.className = 'xml-line';
    row.dataset.line = String(index + 1);
    const no = document.createElement('span');
    no.className = 'xml-line-no';
    no.textContent = String(index + 1);
    const code = document.createElement('span');
    code.className = 'xml-line-text';
    code.textContent = line || ' ';
    const timer = document.createElement('span');
    timer.className = 'xml-line-timer';
    row.appendChild(no);
    row.appendChild(code);
    row.appendChild(timer);
    frag.appendChild(row);
    xmlLineEls.set(index + 1, row);
  });
  els.xmlView.appendChild(frag);
}

function setInspectorMovie(movie) {
  if (!movie) return;
  inspectorMovie = movie;
  renderXmlView(movie);
}

function nodeBelongsToMovie(node, movie) {
  if (!node || !node.sourceLine || !movie) return false;
  if (!node.sourceXml || !movie.xmlText) return true;
  return node.sourceXml === movie.xmlText;
}

function estimateActionRemaining(action, clipStarted) {
  if (!action || action.isCompleted()) return 0;
  const delay = Number.isFinite(action.delay) && action.delay > 0 ? action.delay : 0;
  const duration = Number.isFinite(action.duration) && action.duration > 0 ? action.duration : 0;
  const nodeType = typeof action.nodeType === 'function' ? action.nodeType() : '';

  if (!action.isStarted()) {
    const delayLeft = clipStarted
      ? Math.max(0, delay - (action.sumElapse || 0))
      : delay;
    if (duration > 0) return delayLeft + duration;
    if (nodeType === 'sprite') {
      const def = action.src && movieRuntime.getSpriteDef(action.src);
      const anim = def && typeof def.getAnimation === 'function'
        ? def.getAnimation(action.animation || def.defaultAnimation)
        : null;
      if (anim && anim.frames && anim.frames.length > 0 && anim.fps > 0) {
        if (anim.loop) return delayLeft;
        return delayLeft + anim.frames.length / anim.fps;
      }
    }
    if (nodeType === 'choice') return null;
    return delayLeft;
  }

  if (duration > 0) {
    return Math.max(0, duration - (action.elapsed || 0));
  }

  if (nodeType === 'sprite') {
    const record = action.element;
    if (!record) return 0;
    if (record.finished) return 0;
    const frames = record.frames || [];
    const fps = record.fps || 0;
    if (frames.length === 0 || !(fps > 0)) return 0;
    const remainingFrames = Math.max(0, frames.length - 1 - record.frameIndex);
    const frameDuration = 1 / fps;
    return remainingFrames * frameDuration + Math.max(0, frameDuration - (record.frameTime || 0));
  }

  return null;
}

function estimateClipRemaining(clip) {
  if (!clip || clip.isCompleted()) return 0;
  const clipStarted = clip.isStarted() || (clip.sumElapse || 0) >= (clip.delay || 0);
  const clipDelayLeft = clipStarted ? 0 : Math.max(0, (clip.delay || 0) - (clip.sumElapse || 0));
  let maxActionRemaining = 0;
  let unknown = false;
  for (const action of clip.actions || []) {
    if (!action || action.isCompleted()) continue;
    const remaining = estimateActionRemaining(action, clipStarted);
    if (remaining === null) {
      unknown = true;
      continue;
    }
    if (remaining > maxActionRemaining) maxActionRemaining = remaining;
  }
  if (unknown) return null;
  return clipDelayLeft + maxActionRemaining;
}

function updateXmlHighlight() {
  if (!inspectorMovie || !xmlViewKey) return;
  const clipLines = new Set();
  const actionLines = new Set();
  const clipTimers = new Map();
  const activeMovies = [];
  const current = player.currentMovieRef();
  if (current) activeMovies.push(current);
  for (const movie of player.concurrentMoviesRef()) {
    if (movie && !movie.isCompleted()) activeMovies.push(movie);
  }
  for (const movie of activeMovies) {
    if (!movie || !movie.clips) continue;
    const clip = movie.clips[movie.clipIdx];
    if (!clip) continue;
    if (nodeBelongsToMovie(clip, inspectorMovie)) {
      clipLines.add(clip.sourceLine);
      clipTimers.set(clip.sourceLine, estimateClipRemaining(clip));
    }
    for (const action of clip.actions) {
      if (!action || action.isCompleted()) continue;
      if (nodeBelongsToMovie(action, inspectorMovie)) actionLines.add(action.sourceLine);
    }
  }
  const clipKey = [...clipLines].sort((a, b) => a - b).join(',');
  const actionKey = [...actionLines].sort((a, b) => a - b).join(',');
  const key = `${clipKey}|${actionKey}`;
  if (key !== lastHighlightKey) {
    lastHighlightKey = key;
    for (const row of highlightedXmlRows) {
      row.classList.remove('current-clip', 'current-action');
      const timer = row.querySelector('.xml-line-timer');
      if (timer) timer.textContent = '';
    }
    highlightedXmlRows = new Set();
    let focusRow = null;
    let focusLine = Infinity;
    const markRow = (lineNo, className) => {
      const row = xmlLineEls.get(lineNo);
      if (!row) return;
      row.classList.add(className);
      highlightedXmlRows.add(row);
      if (lineNo < focusLine) {
        focusLine = lineNo;
        focusRow = row;
      }
    };
    for (const lineNo of clipLines) markRow(lineNo, 'current-clip');
    for (const lineNo of actionLines) markRow(lineNo, 'current-action');
    if (focusRow && focusRow !== lastScrolledXmlRow) {
      lastScrolledXmlRow = focusRow;
      const view = els.xmlView;
      const viewRect = view.getBoundingClientRect();
      const rowRect = focusRow.getBoundingClientRect();
      const rowTop = rowRect.top - viewRect.top + view.scrollTop;
      const target = rowTop - 8;
      const maxScroll = Math.max(0, view.scrollHeight - view.clientHeight);
      view.scrollTop = Math.max(0, Math.min(maxScroll, target));
    }
  }
  for (const [lineNo, remaining] of clipTimers) {
    const row = xmlLineEls.get(lineNo);
    if (!row) continue;
    const timer = row.querySelector('.xml-line-timer');
    if (!timer) continue;
    timer.textContent = remaining === null ? '倒计时 --' : `倒计时 ${remaining.toFixed(2)}s`;
  }
}

function updateRuntimeInspector() {
  const current = player.currentMovieRef();
  const concurrent = player.concurrentMoviesRef().find((movie) => movie && !movie.isCompleted());
  const active = current || concurrent || null;
  if (active) setInspectorMovie(active);
  else if (!inspectorMovie && selectedMovie) setInspectorMovie(selectedMovie);
  updateXmlHighlight();
}

function updateObjectInspector() {
  const records = [...movieRuntime.images, ...movieRuntime.choiceRecords];
  const items = records.map((record) => {
    const action = record.action;
    const auto = !!(action && action.autoId);
    let detail = '';
    if (record.kind === 'sprite') {
      const frameCount = record.frames ? record.frames.length : 0;
      const frame = frameCount > 0 ? `${Math.min(record.frameIndex + 1, frameCount)}/${frameCount}` : '0/0';
      detail = `动画 ${record.animation || '-'} 帧 ${frame} | x=${formatInspectorNumber(record.x)} y=${formatInspectorNumber(record.y)} | scale=${formatInspectorNumber(record.scale)}`;
    } else if (record.kind === 'choice') {
      detail = `文本 ${record.text || '-'} | 选项 ${record.options ? record.options.length : 0} | opacity=${formatInspectorNumber(record.opacity)} scale=${formatInspectorNumber(record.scale)}`;
    } else if (record.kind === 'label') {
      detail = `文本 ${record.text || '-'} | x=${formatInspectorNumber(record.x)} y=${formatInspectorNumber(record.y)} | size=${formatInspectorNumber(record.size)} color=${record.color || '-'}`;
    } else {
      const width = record.width > 0 ? record.width : (record.image && record.image.naturalWidth) || 0;
      const height = record.height > 0 ? record.height : (record.image && record.image.naturalHeight) || 0;
      detail = `x=${formatInspectorNumber(record.x)} y=${formatInspectorNumber(record.y)} | ${formatInspectorNumber(width)}×${formatInspectorNumber(height)}`;
    }
    if (record.owner) detail += ` | movie ${record.owner.id}`;
    return { record, auto, detail };
  });
  const signature = items
    .map(({ record, auto, detail }) => `${record.kind}|${record.id}|${auto}|${record.src || ''}|${detail}`)
    .join('\n');
  if (signature === objectsSignature) return;
  objectsSignature = signature;
  els.objectsCount.textContent = String(items.length);
  els.objectsList.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'objects-empty';
    empty.textContent = '当前没有对象';
    els.objectsList.appendChild(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const { record, auto, detail } of items) {
    const item = document.createElement('div');
    item.className = 'object-item';
    const head = document.createElement('div');
    head.className = 'object-head';
    const kind = document.createElement('span');
    kind.className = `object-kind ${record.kind}`;
    kind.textContent = record.kind;
    const id = document.createElement('code');
    id.className = 'object-id';
    id.textContent = record.id || '(无 id)';
    head.appendChild(kind);
    head.appendChild(id);
    if (auto) {
      const tag = document.createElement('span');
      tag.className = 'object-tag';
      tag.textContent = '自动ID';
      head.appendChild(tag);
    }
    item.appendChild(head);
    const meta = document.createElement('div');
    meta.className = 'object-meta';
    meta.textContent = detail;
    item.appendChild(meta);
    const src = document.createElement('div');
    src.className = 'object-src';
    src.textContent = record.src || '';
    src.title = record.src || '';
    item.appendChild(src);
    frag.appendChild(item);
  }
  els.objectsList.appendChild(frag);
}

function updateInspector() {
  updateRuntimeInspector();
  updateObjectInspector();
}

function setPlayEnabled(enabled) {
  selectedLoaded = !!enabled && !!selectedMovie;
  els.playBtn.disabled = !selectedLoaded;
  updateRecordButton();
}

function updateRecordButton() {
  els.recordBtn.disabled = !recordSupported || recording || !selectedLoaded;
  if (!recordSupported) {
    els.recordBtn.title = '当前浏览器不支持视频录制';
  }
}

function setRecordingUi(active) {
  els.movieSelect.disabled = active;
  els.reloadBtn.disabled = active;
  els.fileInput.disabled = active;
  els.playBtn.disabled = active || !selectedLoaded;
  els.pauseBtn.disabled = active;
  els.skipBtn.disabled = active;
  els.stopBtn.textContent = active ? '取消生成' : '停止';
  updateRecordButton();
}

function parseMovieMeta(xmlText, fileName) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const root = doc.documentElement;
  const fallbackId = fileName.replace(/\.xml$/i, '');
  const id = root ? readXmlString(root, 'id', fallbackId) : fallbackId;
  const desc = root ? (root.getAttribute('desc') || '') : '';
  return {
    id: id || fallbackId,
    file: `mv/${fileName}`,
    name: desc || fileName,
  };
}

// 兼容旧版 server / 静态目录返回的异常 id：若出现 0、空 id 或重复 id，直接从 XML 重新解析。
async function ensureValidManifest(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const seen = new Set();
  let invalid = false;
  for (const entry of list) {
    const id = String(entry && entry.id != null ? entry.id : '');
    if (!id || id === '0' || seen.has(id)) {
      invalid = true;
      break;
    }
    seen.add(id);
  }
  if (!invalid) return list;
  console.warn('[edit] movie 列表 id 异常，重新从 XML 解析');
  return Promise.all(list.map(async (entry) => {
    if (!entry || !entry.file) return entry;
    try {
      const text = await fetchText(entry.file);
      const fileName = String(entry.file).split('/').pop();
      const meta = parseMovieMeta(text, fileName);
      return { ...entry, ...meta };
    } catch (err) {
      return entry;
    }
  }));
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
  const html = await fetchText('mv/');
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
      const text = await fetchText(`mv/${encodeURIComponent(name)}`);
      return parseMovieMeta(text, name);
    } catch (err) {
      return { id: name.replace(/\.xml$/i, ''), file: `mv/${name}`, name };
    }
  }));
  entries.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true, sensitivity: 'base' }) || a.file.localeCompare(b.file));
  return entries;
}

// 3) 兼容旧的 mv/movies.json
async function fetchManifestFromJson() {
  const text = await fetchText('mv/movies.json');
  const data = JSON.parse(text);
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
      manifestList = await ensureValidManifest(await loader());
      loaded = true;
      if (label !== 'api') {
        console.warn(`[edit] 使用${label}方式加载 movie 列表`);
      }
      break;
    } catch (err) {
      console.warn(`[edit] 通过${label}加载 movie 列表失败:`, err.message);
    }
  }
  if (!loaded) {
    console.warn('[edit] 无法加载 movie 列表，使用内置示例列表');
    manifestList = [
      { id: 'test1', file: 'mv/test1.xml', name: '示例 1：基础播放' },
      { id: 'test2', file: 'mv/test2.xml', name: '示例 2：循环播放' },
      { id: 'test3', file: 'mv/test3.xml', name: '示例 3：模板继承' },
    ];
  }
  manifest.length = 0;
  manifest.push(...manifestList);
  els.movieSelect.innerHTML = '';
  for (const entry of manifestList) {
    const option = document.createElement('option');
    option.value = String(entry.id);
    option.textContent = `${entry.id} - ${entry.name || entry.file}`;
    els.movieSelect.appendChild(option);
  }
  if (manifestList.length === 0) {
    log('mv 目录下没有找到 xml 文件');
  } else {
    log(`已加载 ${manifestList.length} 个 movie`);
  }
}

async function preloadMovieForSelected() {
  const seq = ++preloadSeq;
  selectedLoaded = false;
  selectedMovie = null;
  setPlayEnabled(false);
  setProgress(0, '0%');

  const id = els.movieSelect.value;
  const entry = manifestList.find((item) => String(item.id) === id);
  if (!entry) {
    setProgress(0, '未选择');
    return;
  }

  log(`开始加载 movie ${id} ...`);
  try {
    const source = await loadMovieFromUrl(entry.file, loadCtx, [String(entry.id)]);
    if (seq !== preloadSeq) return;

    // 递归加载 choice option 指向的 movie，确保跳转目标资源也提前加载
    const allMovies = await loadMovieDependencies(source, loadCtx);
    if (seq !== preloadSeq) return;

    const resources = collectResourcesFromMovies(allMovies);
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
    if (!player.currentMovieRef() && player.concurrentMoviesRef().length === 0) {
      setInspectorMovie(source);
    }

    if (result.failed.length > 0) {
      log(`movie ${id} 资源加载完成，${result.failed.length} 个资源失败`);
    } else {
      log(`movie ${id} 资源加载完成（${resources.length} 个资源，含跳转目标 movie）`);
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
  if (startClipRef) player.applyStartClip(movie, startClipRef);
  player.pushMovie(movie);
  player.start();
  setInspectorMovie(movie);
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
    const movie = await registerMovieXml(xmlText, loadCtx);
    const allMovies = await loadMovieDependencies(movie, loadCtx);
    if (seq !== preloadSeq) return;

    const resources = collectResourcesFromMovies(allMovies);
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
    setInspectorMovie(movie);
    log(`已加载本地文件: ${name} (movie ${movie.id})${result.failed.length ? `，${result.failed.length} 个资源失败` : ''}`);

    // 本地文件加载完成后自动播放
    const clone = movie.clone();
    if (startClipRef) player.applyStartClip(clone, startClipRef);
    player.pushMovie(clone);
    player.start();
    setInspectorMovie(clone);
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

function updateRecordingTick() {
  if (!recording) return;
  const elapsed = (performance.now() - recordStartedAt) / 1000;
  els.recordBtn.textContent = `生成中 ${elapsed.toFixed(1)}s`;
  const busy =
    !!player.currentMovieRef() ||
    player.waitingMoviesRef().length > 0 ||
    player.concurrentMoviesRef().length > 0;
  if (busy) recordActiveSeen = true;
  if (recordActiveSeen && !busy && performance.now() >= recordMinUntil) {
    finishRecording();
  }
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function safeFileName(text) {
  return String(text || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim();
}

async function startRecording() {
  if (recording || !selectedLoaded || !selectedMovie) return;
  if (!recordSupported) {
    log('当前浏览器不支持视频生成（需要 MediaRecorder 与 canvas.captureStream）');
    return;
  }

  const movie = selectedMovie.clone();
  if (startClipRef) player.applyStartClip(movie, startClipRef);
  recording = true;
  recordMovie = movie;
  recordActiveSeen = false;
  setRecordingUi(true);
  els.recordBtn.textContent = '准备录制...';
  log(`开始生成 movie ${movie.id} 的视频 ...`);

  player.reset();
  els.pauseBtn.textContent = '暂停';
  movieRuntime.render();

  const activeRecorder = new MovieRecorder(movieRuntime, els.stageCanvas, {
    width: movieRuntime.logicalWidth,
    height: movieRuntime.logicalHeight,
    fps: 30,
  });
  recorder = activeRecorder;
  try {
    await activeRecorder.start();
  } catch (err) {
    console.error(err);
    recorder = null;
    recording = false;
    recordMovie = null;
    setRecordingUi(false);
    updateRecordButton();
    els.recordBtn.textContent = '生成视频';
    log(`生成视频失败: ${err.message}`);
    return;
  }

  if (!recording || recorder !== activeRecorder) {
    // 启动过程中被取消
    activeRecorder.cancel();
    return;
  }

  recordStartedAt = performance.now();
  recordMinUntil = recordStartedAt + 800;
  els.recordBtn.textContent = '生成中 0.0s';
  recordTimer = setInterval(updateRecordingTick, 100);
  player.pushMovie(movie);
  player.start();
  setInspectorMovie(movie);
}

async function finishRecording() {
  if (!recording || !recorder) return;
  recording = false;
  if (recordTimer) {
    clearInterval(recordTimer);
    recordTimer = 0;
  }
  const activeRecorder = recorder;
  recorder = null;
  const movie = recordMovie;
  const elapsed = (performance.now() - recordStartedAt) / 1000;
  els.recordBtn.textContent = '保存中...';

  let blob = null;
  try {
    blob = await activeRecorder.stop();
  } catch (err) {
    activeRecorder.error = err;
  }
  player.reset();
  if (selectedMovie) setInspectorMovie(selectedMovie);
  els.pauseBtn.textContent = '暂停';
  setRecordingUi(false);
  updateRecordButton();
  els.recordBtn.textContent = '生成视频';
  recordMovie = null;

  if (!blob || blob.size === 0) {
    const reason = activeRecorder.error ? activeRecorder.error.message : '录制结果为空';
    log(`生成视频失败: ${reason}`);
    return;
  }

  const ext = /mp4/i.test(activeRecorder.mimeType) ? 'mp4' : 'webm';
  const desc = movie && movie.desc ? `_${safeFileName(movie.desc)}` : '';
  const fileName = `movie_${movie ? movie.id : 'video'}${desc}.${ext}`;
  downloadBlob(blob, fileName);
  const sizeMb = (blob.size / 1024 / 1024).toFixed(2);
  log(`视频生成完成: ${fileName}（${elapsed.toFixed(1)}s，${sizeMb} MB）`);
}

async function cancelRecording() {
  if (!recording) return;
  recording = false;
  if (recordTimer) {
    clearInterval(recordTimer);
    recordTimer = 0;
  }
  const activeRecorder = recorder;
  recorder = null;
  recordMovie = null;
  player.reset();
  if (selectedMovie) setInspectorMovie(selectedMovie);
  els.pauseBtn.textContent = '暂停';
  setRecordingUi(false);
  updateRecordButton();
  els.recordBtn.textContent = '生成视频';
  if (activeRecorder) {
    try {
      await activeRecorder.cancel();
    } catch (err) {
      // ignore
    }
  }
  log('已取消视频生成');
}

els.recordBtn.addEventListener('click', () => {
  startRecording();
});

els.reloadBtn.addEventListener('click', async () => {
  loadCtx.cache.clear();
  loadCtx.templates.clear();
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
  if (recording) {
    cancelRecording();
    return;
  }
  player.reset();
  if (selectedMovie) setInspectorMovie(selectedMovie);
  els.pauseBtn.textContent = '暂停';
  log('已停止所有 movie');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (recording) {
      cancelRecording();
      log('页面隐藏，已取消视频生成');
    }
    const busy = !!player.currentMovieRef()
      || player.waitingMoviesRef().length > 0
      || player.concurrentMoviesRef().length > 0
      || movieRuntime.audioRecords.size > 0;
    if (!player.paused && busy) {
      hiddenAutoPaused = true;
      player.pause();
      els.pauseBtn.textContent = '继续';
      log('页面隐藏，已暂停播放');
    }
  } else if (hiddenAutoPaused) {
    hiddenAutoPaused = false;
    player.resume();
    els.pauseBtn.textContent = '暂停';
    log('页面恢复，继续播放');
  }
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
  if (initialMovieParam) {
    const entry = manifestList.find((item) => {
      const id = String(item.id || '');
      const fileBase = String(item.file || '').split('/').pop().replace(/\.xml$/i, '');
      return id === initialMovieParam || fileBase === initialMovieParam;
    });
    if (entry) {
      els.movieSelect.value = String(entry.id);
      log(`URL 指定 movie: ${entry.id}`);
    } else {
      log(`URL 指定的 movie 不存在: ${initialMovieParam}`);
    }
  }
  const cssOk = await waitForStylesheets();
  if (!cssOk) {
    log('样式加载失败，请强制刷新页面重试');
    setProgress(0, '样式加载失败');
    setPlayEnabled(false);
    return;
  }
  if (!recordSupported) {
    log('当前浏览器不支持视频生成（需要 MediaRecorder 与 canvas.captureStream）');
  }
  log('movie 编辑器已就绪');
  await preloadMovieForSelected();
})();
setInterval(() => {
  updateStatus();
  updateInspector();
}, 100);
updateStatus();
updateInspector();

// 便于调试
window.moviePlayer = player;
window.movieRuntime = movieRuntime;
window.MovieInfo = MovieInfo;
