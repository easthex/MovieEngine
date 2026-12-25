// MovieRuntime.js
// 对应 C++ 中 KERNEL 提供的音频、场景、图片显示等运行时能力。
// 图片使用 Canvas 2D 渲染，舞台逻辑分辨率为 960x540。

import { parseSpriteXml } from './SpriteDef.js?v=20261224143809';

class MovieRuntime {
  constructor() {
    this.scenes = new Set();
    this.music = null;
    this.sounds = new Set();

    // Canvas 图片渲染
    this.canvas = null;
    this.ctx = null;
    this.logicalWidth = 960;
    this.logicalHeight = 540;
    this.images = new Set();        // 当前显示的图片/精灵记录（按插入顺序绘制）
    this.imageCache = new Map();    // src -> HTMLImageElement
    this.preloadedUrls = new Map(); // 原始 src -> blob URL（预加载后使用）
    this.spriteDefs = new Map();    // resolved src -> SpriteDef
    this.spriteDefLoading = new Map();
    this.onSpriteHit = null;        // 精灵命中帧回调 (detail) => void
    this.renderPending = false;
    this._onResize = this.resize.bind(this);
    this.onAudioBlocked = null;     // 浏览器自动播放策略拦截声音时的回调
    this.jumpHandler = null;        // MovieActionChoice 跳转处理回调

    this.basePath = '';
    this.resolvePath = null;
  }

  // ---- 图片层 Canvas ----
  setCanvas(canvas) {
    if (this.canvas === canvas) return;
    if (this.canvas) {
      window.removeEventListener('resize', this._onResize);
    }
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas) {
      window.addEventListener('resize', this._onResize);
      this.resize();
    }
  }

  // 兼容旧接口名
  setImageLayer(canvas) {
    this.setCanvas(canvas);
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.scheduleRender();
  }

  scheduleRender() {
    if (this.renderPending) return;
    this.renderPending = true;
    requestAnimationFrame(() => {
      this.renderPending = false;
      this.render();
    });
  }

  render() {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const sx = cw / this.logicalWidth;
    const sy = ch / this.logicalHeight;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.imageSmoothingEnabled = true;

    for (const record of this.images) {
      const img = record.image;
      if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) continue;
      if (record.kind === 'sprite') {
        this.drawSpriteRecord(ctx, record, img);
        continue;
      }
      const w = record.width > 0 ? record.width : img.naturalWidth;
      const h = record.height > 0 ? record.height : img.naturalHeight;
      ctx.drawImage(img, record.x, record.y, w, h);
    }
  }

  drawSpriteRecord(ctx, record, img) {
    const def = record.def;
    const frame = record.frames[record.frameIndex];
    if (!def || !frame) return;
    const scale = record.scale > 0 ? record.scale : 1;
    ctx.save();
    ctx.translate(record.x, record.y);
    if (record.flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      img,
      frame.x, frame.y, frame.width, frame.height,
      -def.anchorX * scale, -def.anchorY * scale, frame.width * scale, frame.height * scale,
    );
    ctx.restore();
  }

  loadImage(src) {
    const resolved = this.resolve(src);
    if (!resolved) return null;
    let img = this.imageCache.get(resolved);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.addEventListener('load', () => this.scheduleRender());
      img.addEventListener('error', () => {
        console.warn('[MovieRuntime] 图片加载失败:', src);
      });
      img.src = resolved;
      this.imageCache.set(resolved, img);
    }
    return img;
  }

  preloadImage(src) {
    const img = this.loadImage(src);
    if (!img) return Promise.resolve();
    if (img.complete) {
      if (img.naturalWidth > 0) return Promise.resolve();
      return Promise.reject(new Error(`图片加载失败: ${src}`));
    }
    return new Promise((resolve, reject) => {
      const onLoad = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error(`图片加载失败: ${src}`));
      };
      const cleanup = () => {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
      };
      img.addEventListener('load', onLoad);
      img.addEventListener('error', onError);
    });
  }

  setPreloadedUrl(src, url) {
    if (src && url) {
      this.preloadedUrls.set(src, url);
    }
  }

  setBasePath(path) {
    this.basePath = path || '';
  }

  resolve(src) {
    if (!src) return '';
    if (this.preloadedUrls.has(src)) return this.preloadedUrls.get(src);
    if (this.resolvePath) return this.resolvePath(src);
    if (/^(https?:|data:|blob:|\/)/i.test(src)) return src;
    const base = this.basePath;
    if (!base) return src;
    return base.replace(/\/+$/, '') + '/' + src.replace(/^\/+/, '');
  }

  // ---- 跳转 / 选择 ----
  setJumpHandler(handler) {
    this.jumpHandler = typeof handler === 'function' ? handler : null;
  }

  requestJump(payload) {
    if (!this.jumpHandler) return false;
    return this.jumpHandler(payload) !== false;
  }

  showChoice(text, options, onSelect) {
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay';
    const panel = document.createElement('div');
    panel.className = 'choice-panel';
    if (text) {
      const title = document.createElement('div');
      title.className = 'choice-title';
      title.textContent = text;
      panel.appendChild(title);
    }
    const list = document.createElement('div');
    list.className = 'choice-options';
    (options || []).forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice-option';
      button.textContent = option.text || `选项 ${index + 1}`;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (typeof onSelect === 'function') onSelect(option, index);
      });
      list.appendChild(button);
    });
    panel.appendChild(list);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    return overlay;
  }

  hideChoice(handle) {
    if (handle && handle.parentNode) {
      handle.parentNode.removeChild(handle);
    }
  }

  // ---- 场景 ----
  addScene(name) {
    if (name) this.scenes.add(name);
  }

  removeScene(name) {
    this.scenes.delete(name);
  }

  clearScenes() {
    this.scenes.clear();
  }

  hasScene(name) {
    return this.scenes.has(name);
  }

  // ---- 音频 ----
  playSound(src) {
    if (!src) return null;
    const audio = new Audio(this.resolve(src));
    this.sounds.add(audio);
    const cleanup = () => this.sounds.delete(audio);
    audio.addEventListener('ended', cleanup);
    audio.addEventListener('error', cleanup);
    audio.play().catch((err) => {
      console.warn('[MovieRuntime] 播放音效失败:', src, err);
      cleanup();
      if (err && err.name === 'NotAllowedError' && this.onAudioBlocked) {
        this.onAudioBlocked(err);
      }
    });
    return audio;
  }

  playMusic(src, loop = false) {
    this.stopMusic();
    if (!src) return null;
    const audio = new Audio(this.resolve(src));
    audio.loop = !!loop;
    this.music = audio;
    audio.play().catch((err) => {
      console.warn('[MovieRuntime] 播放音乐失败:', src, err);
      if (err && err.name === 'NotAllowedError' && this.onAudioBlocked) {
        this.onAudioBlocked(err);
      }
    });
    return audio;
  }

  stopMusic() {
    if (this.music) {
      this.music.pause();
      this.music.currentTime = 0;
      this.music = null;
    }
  }

  stopSounds() {
    for (const audio of this.sounds) {
      audio.pause();
      audio.currentTime = 0;
    }
    this.sounds.clear();
  }

  // ---- 序列帧精灵 ----
  getSpriteDef(src) {
    if (!src) return null;
    return this.spriteDefs.get(this.resolve(src)) || null;
  }

  setSpriteDef(src, def) {
    if (!src || !def) return;
    this.spriteDefs.set(this.resolve(src), def);
  }

  loadSpriteDef(src) {
    const cached = this.getSpriteDef(src);
    if (cached) return Promise.resolve(cached);
    const key = this.resolve(src);
    if (this.spriteDefLoading.has(key)) return this.spriteDefLoading.get(key);
    const task = fetch(key, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        const def = parseSpriteXml(text, src);
        this.spriteDefs.set(key, def);
        this.spriteDefLoading.delete(key);
        this.loadImage(def.textureSrc);
        return def;
      })
      .catch((err) => {
        this.spriteDefLoading.delete(key);
        throw err;
      });
    this.spriteDefLoading.set(key, task);
    return task;
  }

  // 创建一个精灵记录；若同 id 元素已在场上，则原地更新（替换）该记录。
  // x/y 为锚点（脚底中心）在舞台上的逻辑坐标。
  showSprite(options = {}, owner = null) {
    const def = options.def || this.getSpriteDef(options.src);
    if (!def) return null;
    const id = options.id != null ? String(options.id) : '';
    if (id) {
      const existing = this.findImagesById(id);
      if (existing.length > 0) {
        const record = existing[0];
        for (let i = 1; i < existing.length; i++) this.images.delete(existing[i]);
        return this.updateSpriteRecord(record, options, def, owner);
      }
    }
    const record = {
      kind: 'sprite',
      id,
      action: options.action || null,
      src: options.src || def.src,
      def,
      image: this.loadImage(def.textureSrc),
      x: options.x || 0,
      y: options.y || 0,
      scale: options.scale > 0 ? options.scale : 1,
      flipX: !!options.flipX,
      animation: '',
      frames: [],
      fps: 12,
      loop: false,
      frameIndex: 0,
      frameTime: 0,
      hitFrame: -1,
      hitFired: false,
      finished: false,
      owner,
    };
    this.images.add(record);
    this.setSpriteAnimation(record, options.animation || def.defaultAnimation, options);
    this.scheduleRender();
    return record;
  }

  updateSpriteRecord(record, options, def, owner) {
    record.kind = 'sprite';
    record.id = options.id != null ? String(options.id) : '';
    record.action = options.action || null;
    record.src = options.src || def.src;
    record.def = def;
    record.image = this.loadImage(def.textureSrc);
    record.x = options.x || 0;
    record.y = options.y || 0;
    record.scale = options.scale > 0 ? options.scale : 1;
    record.flipX = !!options.flipX;
    record.animation = '';
    record.frames = [];
    record.fps = 12;
    record.loop = false;
    record.frameIndex = 0;
    record.frameTime = 0;
    record.hitFrame = -1;
    record.hitFired = false;
    record.finished = false;
    record.owner = owner;
    delete record.width;
    delete record.height;
    this.setSpriteAnimation(record, options.animation || def.defaultAnimation, options);
    this.scheduleRender();
    return record;
  }

  setSpriteAnimation(record, name, options = {}) {
    if (!record || !record.def) return false;
    const anim = record.def.getAnimation(name);
    if (!anim) {
      console.warn(`[MovieRuntime] 找不到动画: ${name}`);
      return false;
    }
    record.animation = anim.name;
    record.frames = anim.frames;
    record.fps = anim.fps;
    record.loop = typeof options.loop === 'boolean' ? options.loop : anim.loop;
    record.hitFrame = Number.isInteger(anim.hitFrame) ? anim.hitFrame : -1;
    record.frameIndex = 0;
    record.frameTime = 0;
    record.hitFired = false;
    record.finished = false;
    this.scheduleRender();
    return true;
  }

  // 由 MoviePlayer 每帧调用，推进所有精灵动画（与 action 是否已完成无关）
  updateSprites(elapse) {
    if (!(elapse > 0) || this.images.size === 0) return;
    let changed = false;
    for (const record of [...this.images]) {
      if (record.kind !== 'sprite') continue;
      if (this.advanceSprite(record, elapse)) changed = true;
    }
    if (changed) this.scheduleRender();
  }

  advanceSprite(record, elapse) {
    const frames = record.frames;
    if (!frames || frames.length === 0 || record.finished) return false;
    const frameDuration = record.fps > 0 ? 1 / record.fps : 0;
    if (!(frameDuration > 0)) return false;
    let changed = false;
    record.frameTime += elapse;
    while (record.frameTime >= frameDuration) {
      record.frameTime -= frameDuration;
      if (record.frameIndex + 1 < frames.length) {
        record.frameIndex++;
        changed = true;
      } else if (record.loop) {
        record.frameIndex = 0;
        record.hitFired = false;
        changed = true;
      } else {
        record.frameTime = 0;
        record.finished = true;
        break;
      }
      this.checkSpriteHit(record);
    }
    if (record.frameIndex === 0 && record.hitFrame === 0) this.checkSpriteHit(record);
    return changed;
  }

  checkSpriteHit(record) {
    if (record.hitFired) return;
    if (record.hitFrame < 0 || record.frameIndex < record.hitFrame) return;
    record.hitFired = true;
    const detail = {
      id: record.id,
      src: record.src,
      animation: record.animation,
      frameIndex: record.frameIndex,
      record,
    };
    if (typeof this.onSpriteHit === 'function') {
      try {
        this.onSpriteHit(detail);
      } catch (err) {
        console.warn('[MovieRuntime] onSpriteHit 回调出错:', err);
      }
    }
    if (this.canvas && typeof CustomEvent === 'function') {
      this.canvas.dispatchEvent(new CustomEvent('sprite-hit', { detail, bubbles: true }));
    }
  }

  findSpritesById(id) {
    const key = String(id || '');
    if (!key) return [];
    return [...this.images].filter((record) => record.kind === 'sprite' && String(record.id) === key);
  }

  // ---- 图片（Canvas 绘制） ----
  // 返回图片记录对象，供 MovieActionImage 后续移除使用。
  // 若同 id 元素已在场上，则原地更新（替换）该记录。
  showImage(options, owner = null) {
    const id = options.id != null ? String(options.id) : '';
    if (id) {
      const existing = this.findImagesById(id);
      if (existing.length > 0) {
        const record = existing[0];
        for (let i = 1; i < existing.length; i++) this.images.delete(existing[i]);
        return this.updateImageRecord(record, options, owner);
      }
    }
    const record = {
      kind: 'image',
      id,
      action: options.action || null,
      src: options.src,
      image: this.loadImage(options.src),
      x: options.x || 0,
      y: options.y || 0,
      width: options.width || 0,
      height: options.height || 0,
      owner,
    };
    this.images.add(record);
    this.scheduleRender();
    return record;
  }

  updateImageRecord(record, options, owner) {
    record.kind = 'image';
    record.id = options.id != null ? String(options.id) : '';
    record.action = options.action || null;
    record.src = options.src;
    record.image = this.loadImage(options.src);
    record.x = options.x || 0;
    record.y = options.y || 0;
    record.width = options.width || 0;
    record.height = options.height || 0;
    record.owner = owner;
    record.def = null;
    record.frames = [];
    record.animation = '';
    record.loop = false;
    record.finished = true;
    record.hitFired = false;
    this.scheduleRender();
    return record;
  }

  findImagesById(id) {
    const key = String(id || '');
    if (!key) return [];
    return [...this.images].filter((record) => String(record.id) === key);
  }

  setImagePosition(record, x, y) {
    if (!record) return;
    if (Number.isFinite(x)) record.x = x;
    if (Number.isFinite(y)) record.y = y;
    this.scheduleRender();
  }

  moveImageById(id, x, y) {
    const records = this.findImagesById(id);
    for (const record of records) {
      if (Number.isFinite(x)) record.x = x;
      if (Number.isFinite(y)) record.y = y;
    }
    if (records.length > 0) this.scheduleRender();
    return records.length;
  }

  removeImagesById(id) {
    const records = this.findImagesById(id);
    for (const record of records) {
      this.images.delete(record);
    }
    if (records.length > 0) this.scheduleRender();
    return records.length;
  }

  hideImage(record) {
    if (!record) return;
    if (this.images.delete(record)) {
      this.scheduleRender();
    }
  }

  clearImagesFor(owner) {
    let changed = false;
    for (const record of [...this.images]) {
      if (owner == null || record.owner === owner) {
        this.images.delete(record);
        changed = true;
      }
    }
    if (changed) this.scheduleRender();
  }

  clearImages() {
    if (this.images.size > 0) {
      this.images.clear();
      this.scheduleRender();
    }
  }
}

export const movieRuntime = new MovieRuntime();
