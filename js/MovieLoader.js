// MovieLoader.js
// 负责按 mv 引用加载 movie XML、模板、choice 跳转目标 movie，并维护缓存。

import { MovieInfo } from './MovieInfo.js?v=20261230060627';
import { readXmlString, xmlLocalName } from './MovieNode.js?v=20261230060627';

// 发布构建时由 scripts/build.js 替换为时间戳；本地直接运行时保持占位符
const BUILD_VERSION = '20261230060627';
const HAS_BUILD_VERSION = !BUILD_VERSION.startsWith('__');

export function withVersion(url) {
  if (!HAS_BUILD_VERSION) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(BUILD_VERSION)}`;
}

export async function fetchText(url, options = {}) {
  const response = await fetch(withVersion(url), options);
  if (!response.ok) {
    throw new Error(`加载 ${url} 失败: HTTP ${response.status}`);
  }
  return response.text();
}

export function createLoadContext(options = {}) {
  return {
    templates: new Map(),     // movie id -> MovieInfo，用于 template 继承
    cache: new Map(),         // String(ref/id) -> MovieInfo，用于跳转 movie 解析
    loadingStack: new Set(),  // 防止模板循环引用
    resolveFile: typeof options.resolveFile === 'function' ? options.resolveFile : null,
  };
}

export function cacheMovie(ctx, movie, extraKeys = []) {
  if (!movie) return;
  ctx.cache.set(String(movie.id), movie);
  for (const key of extraKeys) {
    if (key !== undefined && key !== null && String(key) !== '') {
      ctx.cache.set(String(key), movie);
    }
  }
}

export async function loadMovieFromUrl(file, ctx, extraKeys = []) {
  const xmlText = await fetchText(file);
  return registerMovieXml(xmlText, ctx, extraKeys);
}

export async function loadMovieByRef(ref, ctx) {
  const key = String(ref || '').trim();
  if (!key) throw new Error('movie 引用为空');
  if (ctx.cache.has(key)) return ctx.cache.get(key);

  let file = ctx.resolveFile ? ctx.resolveFile(key) : null;
  if (!file) {
    file = `mv/${encodeURIComponent(key)}.xml`;
  }
  return loadMovieFromUrl(file, ctx, [key]);
}

export async function registerMovieXml(xmlText, ctx, extraKeys = []) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error(`XML 解析失败: ${parseError.textContent}`);
  }
  const root = doc.documentElement;
  if (!root) throw new Error('XML 内容为空');
  const rootName = xmlLocalName(root);
  if (rootName !== 'movie') {
    throw new Error(`movie.xsd 根节点必须是 <movie>，实际为 <${rootName}>`);
  }

  const templateId = readXmlString(root, 'template', '');
  if (templateId && !ctx.templates.has(templateId)) {
    const stackKey = `template:${templateId}`;
    if (!ctx.loadingStack.has(stackKey)) {
      ctx.loadingStack.add(stackKey);
      try {
        await loadMovieByRef(String(templateId), ctx);
      } catch (err) {
        console.warn(`[MovieLoader] 加载模板 movie 失败: ${templateId}`, err);
      }
      ctx.loadingStack.delete(stackKey);
    }
  }

  const movie = MovieInfo.parse(xmlText, { templates: ctx.templates });
  ctx.templates.set(movie.id, movie);
  cacheMovie(ctx, movie, extraKeys);
  return movie;
}

// 递归加载 choice option / jump 指向的 movie（movie 优先于 clip）
export async function loadMovieDependencies(rootMovie, ctx) {
  const allMovies = [];
  const visited = new Set();
  const queue = [rootMovie];

  while (queue.length > 0) {
    const movie = queue.shift();
    if (!movie || visited.has(movie)) continue;
    visited.add(movie);
    allMovies.push(movie);

    for (const clip of movie.clips) {
      for (const action of clip.actions) {
        if (!action || typeof action.nodeType !== 'function') continue;
        const nodeType = action.nodeType();
        const refs = [];
        if (nodeType === 'choice') {
          const options = Array.isArray(action.options) ? action.options : [];
          for (const option of options) {
            if (option && option.movie) refs.push(option.movie);
          }
        } else if (nodeType === 'jump') {
          if (action.movie) refs.push(action.movie);
        }
        for (const ref of refs) {
          try {
            const target = await loadMovieByRef(ref, ctx);
            if (target && !visited.has(target)) queue.push(target);
          } catch (err) {
            console.warn(`[MovieLoader] 加载跳转 movie 失败: ${ref}`, err);
          }
        }
      }
    }
  }
  return allMovies;
}

export function getCachedMovie(ctx, ref) {
  if (!ctx || !ref) return null;
  return ctx.cache.get(String(ref)) || null;
}
