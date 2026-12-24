// MoviePreloader.js
// 收集 movie 中使用的资源，并在播放前预加载（图片 / 音频），提供进度回调。

import { movieRuntime } from './MovieRuntime.js?v=20261224143809';
import { parseSpriteXml } from './SpriteDef.js?v=20261224143809';

// 已预加载完成的资源 key: `${type}:${src}`
const preloadedKeys = new Set();

// 等待页面样式表加载完成（HTML 头部会提前挂好 window.__cssReady）
export function waitForStylesheets() {
  if (window.__cssReady && typeof window.__cssReady.then === 'function') {
    return Promise.resolve(window.__cssReady);
  }
  const links = [...document.querySelectorAll('link[rel="stylesheet"]')];
  if (links.length === 0) return Promise.resolve(true);
  const tasks = links.map((link) => new Promise((resolve) => {
    if (link.sheet) {
      resolve(true);
      return;
    }
    let settled = false;
    let timer = 0;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      link.removeEventListener('load', onLoad);
      link.removeEventListener('error', onError);
      if (timer) clearTimeout(timer);
      resolve(ok);
    };
    const onLoad = () => finish(true);
    const onError = () => finish(false);
    link.addEventListener('load', onLoad);
    link.addEventListener('error', onError);
    timer = setTimeout(() => finish(false), 8000);
  }));
  return Promise.all(tasks).then((results) => results.every(Boolean));
}

export function collectResourcesFromMovie(movie) {
  const result = [];
  const seen = new Set();
  if (!movie || !Array.isArray(movie.clips)) return result;

  const add = (src, type) => {
    if (!src) return;
    const key = `${type}:${src}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ src, type });
  };

  for (const clip of movie.clips) {
    for (const action of clip.actions) {
      if (!action) continue;
      if (typeof action.src === 'string' && action.src) {
        const nodeType = action.nodeType();
        const type = nodeType === 'image' ? 'image' : nodeType === 'sprite' ? 'sprite' : 'audio';
        add(action.src, type);
      }
    }
  }
  return result;
}

// 合并多个 movie（含 choice 跳转目标）的资源并去重
export function collectResourcesFromMovies(movies) {
  const result = [];
  const seen = new Set();
  for (const movie of movies || []) {
    for (const resource of collectResourcesFromMovie(movie)) {
      const key = `${resource.type}:${resource.src}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(resource);
    }
  }
  return result;
}

async function fetchResourceWithProgress(url, onFraction) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const total = parseInt(response.headers.get('content-length') || '0', 10) || 0;

  if (!response.body || typeof response.body.getReader !== 'function') {
    const blob = await response.blob();
    onFraction(1);
    return blob;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    const fraction = total > 0 ? Math.min(1, loaded / total) : 0;
    onFraction(fraction);
  }
  const type = response.headers.get('content-type') || '';
  return new Blob(chunks, { type });
}

function preloadAudio(src) {
  return new Promise((resolve) => {
    const audio = new Audio(movieRuntime.resolve(src));
    audio.preload = 'auto';
    let settled = false;
    let timer = 0;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };
    const onCanPlay = () => finish(true);
    const onError = () => finish(false);
    const cleanup = () => {
      audio.removeEventListener('canplaythrough', onCanPlay);
      audio.removeEventListener('loadeddata', onCanPlay);
      audio.removeEventListener('error', onError);
      if (timer) clearTimeout(timer);
    };

    audio.addEventListener('canplaythrough', onCanPlay);
    audio.addEventListener('loadeddata', onCanPlay);
    audio.addEventListener('error', onError);
    timer = setTimeout(() => finish(true), 3000);
    try {
      audio.load();
    } catch (err) {
      finish(false);
    }
  });
}

async function preloadSprite(src, onFraction) {
  const response = await fetch(movieRuntime.resolve(src), { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const text = await response.text();
  onFraction(0.4);
  const def = parseSpriteXml(text, src);
  movieRuntime.setSpriteDef(src, def);
  await movieRuntime.preloadImage(def.textureSrc);
  onFraction(1);
}

async function preloadOne(resource, onFraction) {
  const src = resource.src;
  if (resource.type === 'sprite') {
    await preloadSprite(src, (fraction) => onFraction(Math.min(1, fraction)));
    preloadedKeys.add(`sprite:${src}`);
    onFraction(1);
    return;
  }
  try {
    const blob = await fetchResourceWithProgress(
      movieRuntime.resolve(src),
      (fraction) => onFraction(fraction),
    );
    const blobUrl = URL.createObjectURL(blob);
    movieRuntime.setPreloadedUrl(src, blobUrl);
  } catch (err) {
    // 回退：直接使用原地址预加载
    console.warn('[MoviePreloader] fetch 预加载失败，尝试直接加载:', src, err.message);
    onFraction(0.3);
  }

  if (resource.type === 'image') {
    await movieRuntime.preloadImage(src);
  } else {
    const ok = await preloadAudio(src);
    if (!ok) throw new Error(`音频加载失败: ${src}`);
  }

  preloadedKeys.add(`${resource.type}:${src}`);
  onFraction(1);
}

// onProgress({ percent, doneCount, totalCount, current })
export async function preloadResources(resources, onProgress = null) {
  const list = Array.isArray(resources) ? resources : [];
  const total = list.length;
  if (total === 0) {
    if (onProgress) onProgress({ percent: 100, doneCount: 0, totalCount: 0, current: '' });
    return { failed: [] };
  }

  const fractions = new Array(total).fill(0);
  const failed = [];
  let doneCount = 0;

  const emit = (current = '') => {
    let sum = 0;
    for (let i = 0; i < total; i++) sum += fractions[i];
    const percent = Math.min(100, Math.floor((sum / total) * 100));
    if (onProgress) {
      onProgress({ percent, doneCount, totalCount: total, current });
    }
  };

  const tasks = [];
  for (let i = 0; i < total; i++) {
    const resource = list[i];
    const key = `${resource.type}:${resource.src}`;
    if (preloadedKeys.has(key)) {
      fractions[i] = 1;
      doneCount++;
      continue;
    }
    const task = preloadOne(resource, (fraction) => {
      fractions[i] = Math.max(fractions[i], Math.min(1, fraction));
      emit(resource.src);
    }).then(() => {
      fractions[i] = 1;
      doneCount++;
      emit('');
    }).catch((err) => {
      fractions[i] = 1;
      doneCount++;
      failed.push(resource);
      console.warn('[MoviePreloader] 资源加载失败:', resource.src, err);
      emit('');
    });
    tasks.push(task);
  }

  emit('');
  await Promise.all(tasks);
  emit('');
  return { failed };
}
