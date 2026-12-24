// play.js
// 全屏播放页面入口：从 URL query 读取 mv 参数（mv=1 -> mv/1.xml），
// 预加载 movie 使用的全部资源并显示进度条，加载完成后播放。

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
let currentMovie = null;
let audioBlocked = false;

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
}

function hideStartOverlay() {
  els.startOverlay.classList.add('hidden');
}

function showError(message) {
  els.loadingTitle.textContent = '加载失败';
  els.progressBar.style.width = '0%';
  els.progressText.textContent = message;
}

// mv=1 -> 1.xml；也允许 mv=1.xml
function getMovieParam() {
  const params = new URLSearchParams(location.search);
  let mv = params.get('mv');
  if (!mv) return null;
  mv = mv.trim();
  if (/\.xml$/i.test(mv)) mv = mv.slice(0, -4);
  if (!mv || /[\\/]/.test(mv) || mv.includes('..')) return null;
  return mv;
}

async function fetchText(url) {
  const response = await fetch(withVersion(url), { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`加载 ${url} 失败: HTTP ${response.status}`);
  }
  return response.text();
}

async function loadMovieWithTemplates(fileBaseName, templates, stack = new Set()) {
  const url = `mv/${encodeURIComponent(fileBaseName)}.xml`;
  const xmlText = await fetchText(url);

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) throw new Error(`XML 解析失败: ${parseError.textContent}`);
  const root = doc.documentElement;
  const templateId = root ? readXmlInt(root, 'template', 0) : 0;

  if (templateId > 0 && !templates.has(templateId)) {
    if (stack.has(templateId)) {
      throw new Error(`模板循环引用: ${templateId}`);
    }
    stack.add(templateId);
    try {
      await loadMovieWithTemplates(String(templateId), templates, stack);
    } catch (err) {
      console.warn('[play] 加载模板 movie 失败:', err);
    }
    stack.delete(templateId);
  }

  const movie = MovieInfo.parse(xmlText, { templates });
  templates.set(movie.id, movie);
  return movie;
}

function startPlayback() {
  if (!currentMovie) return;
  hideStartOverlay();
  audioBlocked = false;
  player.reset();
  const movie = currentMovie.clone();
  player.pushMovie(movie);
  player.start();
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
    const templates = new Map();
    const movie = await loadMovieWithTemplates(mv, templates);
    const resources = collectResourcesFromMovie(movie);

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
    startPlayback();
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

els.startBtn.addEventListener('click', () => {
  startPlayback();
});

els.replayBtn.addEventListener('click', () => {
  startPlayback();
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
  els.fullscreenBtn.textContent = document.fullscreenElement ? '退出全屏' : '全屏';
});

main();
