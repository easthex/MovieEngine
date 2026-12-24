// MovieRuntime.js
// 对应 C++ 中 KERNEL 提供的音频、场景、图片显示等运行时能力。
// 图片使用 Canvas 2D 渲染，舞台逻辑分辨率为 960x540。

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
    this.images = new Set();        // 当前显示的图片记录（按插入顺序绘制）
    this.imageCache = new Map();    // src -> HTMLImageElement
    this.preloadedUrls = new Map(); // 原始 src -> blob URL（预加载后使用）
    this.renderPending = false;
    this._onResize = this.resize.bind(this);
    this.onAudioBlocked = null;     // 浏览器自动播放策略拦截声音时的回调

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
      const w = record.width > 0 ? record.width : img.naturalWidth;
      const h = record.height > 0 ? record.height : img.naturalHeight;
      ctx.drawImage(img, record.x, record.y, w, h);
    }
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

  // ---- 图片（Canvas 绘制） ----
  // 返回图片记录对象，供 MovieActionImage 后续移除使用。
  showImage(options, owner = null) {
    const record = {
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
