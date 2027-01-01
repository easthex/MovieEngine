// play.js
// 全屏播放页面入口：从 URL query 读取 mv 参数（mv=1 -> mv/test1.xml），
// 预加载当前 movie 及其跳转目标 movie 的全部资源并显示进度条，加载完成后播放。

import { MoviePlayer } from './MoviePlayer.js?v=20270101015127';
import { movieRuntime } from './MovieRuntime.js?v=20270101015127';
import {
  createLoadContext,
  loadMovieByRef,
  loadMovieDependencies,
  getCachedMovie,
} from './MovieLoader.js?v=20270101015127';
import {
  collectResourcesFromMovies,
  preloadResources,
  waitForStylesheets,
} from './MoviePreloader.js?v=20270101015127';

const els = {
  stageCanvas: document.getElementById('stage-canvas'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingTitle: document.getElementById('loading-title'),
  progressBar: document.getElementById('progress-bar'),
  progressText: document.getElementById('progress-text'),
  startOverlay: document.getElementById('start-overlay'),
  startBtn: document.getElementById('start-btn'),
  replayBtn: document.getElementById('replay-btn'),
  fullscreenBtn: document.getElementById('fullscreen-btn'),
};

movieRuntime.setCanvas(els.stageCanvas);
movieRuntime.addScene('main');

const player = new MoviePlayer(movieRuntime);
const loadCtx = createLoadContext({
  resolveFile: (ref) => {
    const key = String(ref || '').trim();
    if (/^\d+$/.test(key)) return `mv/test${key}.xml`;
    if (/^test\d+$/i.test(key)) return `mv/${key}.xml`;
    return null;
  },
});
player.setMovieResolver((ref) => getCachedMovie(loadCtx, ref));

let currentMovie = null;
let audioBlocked = false;
let hiddenAutoPaused = false;
let hasAudioResources = false;

function setProgress(percent, text) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  els.progressBar.style.width = `${value}%`;
  els.progressText.textContent = text || `${value}%`;
}

function hideLoadingOverlay() {
  els.loadingOverlay.classList.add('hidden');
}

function showStartOverlay() {
  els.startOverlay.classList.remove('hidden');
  els.startOverlay.style.display = 'flex';
  els.startOverlay.style.visibility = 'visible';
  els.startOverlay.style.opacity = '1';
  requestAnimationFrame(() => {
    els.startOverlay.classList.remove('hidden');
    els.startOverlay.style.display = 'flex';
  });
}

function hideStartOverlay() {
  els.startOverlay.classList.add('hidden');
}

function showError(message) {
  els.loadingTitle.textContent = '加载失败';
  els.progressBar.style.width = '0%';
  els.progressText.textContent = message;
}

// mv=1 -> test1.xml；也允许 mv=test1 / mv=test1.xml
function getMovieParam() {
  const params = new URLSearchParams(location.search);
  let mv = params.get('mv');
  if (!mv) return null;
  mv = mv.trim();
  if (/\.xml$/i.test(mv)) mv = mv.slice(0, -4);
  if (!mv || /[\\/]/.test(mv) || mv.includes('..')) return null;
  return mv;
}

function getClipParam() {
  const params = new URLSearchParams(location.search);
  const clip = params.get('clip');
  return clip ? clip.trim() : '';
}

function startPlayback() {
  if (!currentMovie) return;
  hideStartOverlay();
  audioBlocked = false;
  player.reset();
  const movie = currentMovie.clone();
  const startClip = getClipParam();
  if (startClip) player.applyStartClip(movie, startClip);
  player.pushMovie(movie);
  player.start();
}

async function unlockAndCheckAudio() {
  const ctx = movieRuntime.ensureAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    try {
      await ctx.resume();
    } catch (err) {
      return false;
    }
  }
  return ctx.state === 'running';
}

async function preparePlayback() {
  showStartOverlay();
}

async function main() {
  const mv = getMovieParam();
  if (!mv) {
    showError('缺少 mv 参数，例如 play.html?mv=1');
    return;
  }
  document.title = `Movie ${mv} 全屏播放`;
  els.loadingTitle.textContent = '正在加载样式...';
  setProgress(0, '0%');

  try {
    const cssOk = await waitForStylesheets();
    if (!cssOk) {
      showError('样式加载失败，请强制刷新页面重试');
      return;
    }

    els.loadingTitle.textContent = `正在加载 movie ${mv} ...`;
    const movie = await loadMovieByRef(mv, loadCtx);
    // 递归加载 choice option 指向的 movie，确保跳转目标资源也提前预加载
    const allMovies = await loadMovieDependencies(movie, loadCtx);
    const resources = collectResourcesFromMovies(allMovies);
    hasAudioResources = resources.some((resource) => resource.type === 'audio');

    els.loadingTitle.textContent = `正在加载资源 (${resources.length}) ...`;
    setProgress(0, `0% (0/${resources.length})`);
    const result = await preloadResources(resources, (info) => {
      setProgress(info.percent, `${info.percent}% (${info.doneCount}/${info.totalCount})`);
    });
    setProgress(100, `100% (${resources.length}/${resources.length})`);
    if (result.failed.length > 0) {
      console.warn('[play] 部分资源加载失败:', result.failed);
    }

    // 让 100% 状态短暂可见
    await new Promise((resolve) => setTimeout(resolve, 120));
    hideLoadingOverlay();
    currentMovie = movie;
    await preparePlayback();
  } catch (err) {
    console.error(err);
    showError(err.message);
  }
}

// 浏览器自动播放策略拦截声音时，提示用户点击开始
movieRuntime.onAudioBlocked = () => {
  if (audioBlocked) return;
  audioBlocked = true;
  player.pause();
  showStartOverlay();
};

els.startBtn.addEventListener('click', async () => {
  const canPlayAudio = !hasAudioResources || await unlockAndCheckAudio();
  if (canPlayAudio) {
    startPlayback();
  }
});

els.replayBtn.addEventListener('click', () => {
  preparePlayback();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (currentMovie && !player.paused) {
      hiddenAutoPaused = true;
      player.pause();
    }
  } else if (hiddenAutoPaused) {
    hiddenAutoPaused = false;
    player.resume();
  }
});

els.fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
});

document.addEventListener('fullscreenchange', () => {
  els.fullscreenBtn.textContent = document.fullscreenElement ? '退出全屏' : '进入全屏';
});

main();
