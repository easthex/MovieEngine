// edit.js
// 编辑/调试页面入口：加载 movie XML，预加载当前 movie 及其跳转目标 movie 的资源，
// 显示进度条，资源加载完成后才允许点击播放按钮。

import { MovieInfo } from './MovieInfo.js?v=20261224143809';
import { MoviePlayer } from './MoviePlayer.js?v=20261224143809';
import { MovieRecorder, isRecordingSupported } from './MovieRecorder.js?v=20261224143809';
import { movieRuntime } from './MovieRuntime.js?v=20261224143809';
import { readXmlInt } from './MovieNode.js?v=20261224143809';
import {
  createLoadContext,
  loadMovieFromUrl,
  registerMovieXml,
  loadMovieDependencies,
  getCachedMovie,
  fetchText,
  withVersion,
} from './MovieLoader.js?v=20261224143809';
import {
  collectResourcesFromMovies,
  preloadResources,
  waitForStylesheets,
} from './MoviePreloader.js?v=20261224143809';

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
};

// Canvas 图片显示层（逻辑分辨率 960x540）
movieRuntime.setCanvas(els.stageCanvas);
// 默认场景，clip 的 scene 属性需要在此处注册后才存在
movieRuntime.addScene('main');

const player = new MoviePlayer(movieRuntime);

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
      return { id: parseInt(name, 10) || 0, file: `mv/${name}`, name };
    }
  }));
  entries.sort((a, b) => (a.id - b.id) || a.file.localeCompare(b.file));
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
      manifestList = await loader();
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
      { id: 1, file: 'mv/1.xml', name: '示例 1：基础播放' },
      { id: 2, file: 'mv/2.xml', name: '示例 2：循环播放' },
      { id: 3, file: 'mv/3.xml', name: '示例 3：模板继承' },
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

  const id = parseInt(els.movieSelect.value, 10);
  const entry = manifestList.find((item) => item.id === id);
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
  if (!recordSupported) {
    log('当前浏览器不支持视频生成（需要 MediaRecorder 与 canvas.captureStream）');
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
