// MovieRuntime.js
// 对应 C++ 中 KERNEL 提供的音频、场景、图片显示等运行时能力。
// 图片使用 Canvas 2D 渲染，舞台逻辑分辨率为 960x540。

import { parseSpriteXml } from './SpriteDef.js?v=20261230060627';
import { MovieClock } from './MovieClock.js?v=20261230060627';

const CHOICE_TITLE_FONT = 'bold 18px "Microsoft YaHei", "Segoe UI", Arial, sans-serif';
const CHOICE_OPTION_FONT = '14px "Microsoft YaHei", "Segoe UI", Arial, sans-serif';
const DEFAULT_MUSIC_CROSSFADE = 0.025; // 背景音乐切换默认 25ms 交叉淡化
const MAX_AUDIO_VOLUME = 4;
const DEFAULT_TEXT_FONT = '"Microsoft YaHei", "Segoe UI", Arial, sans-serif';
const DEFAULT_TEXT_SIZE = 24;
const DEFAULT_TEXT_COLOR = '#ffffff';

function normalizeTextAlign(value) {
  return value === 'center' || value === 'right' ? value : 'left';
}

function normalizeTextBaseline(value) {
  return value === 'middle' || value === 'bottom' ? value : 'top';
}

function buildTextFont(record) {
  const size = Number.isFinite(record.size) && record.size > 0 ? record.size : DEFAULT_TEXT_SIZE;
  const family = record.font || DEFAULT_TEXT_FONT;
  const style = record.italic ? 'italic ' : '';
  const weight = record.bold ? 'bold ' : '';
  return `${style}${weight}${size}px ${family}`;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function buildCanvasFilter(record) {
  const parts = [];
  const grayscale = clamp01(record.grayscale);
  const sepia = clamp01(record.sepia);
  const blur = Number.isFinite(record.blur) ? Math.max(0, record.blur) : 0;
  const brightness = Number.isFinite(record.brightness) ? Math.max(0, record.brightness) : 1;
  const contrast = Number.isFinite(record.contrast) ? Math.max(0, record.contrast) : 1;
  if (grayscale > 0) parts.push(`grayscale(${grayscale})`);
  if (sepia > 0) parts.push(`sepia(${sepia})`);
  if (brightness !== 1) parts.push(`brightness(${brightness})`);
  if (contrast !== 1) parts.push(`contrast(${contrast})`);
  if (blur > 0) parts.push(`blur(${blur}px)`);
  return parts.join(' ');
}

function drawVignette(ctx, record, w, h) {
  const vignette = clamp01(record.vignette);
  if (vignette <= 0) return;
  const inner = Math.min(w, h) * 0.25;
  const outer = Math.hypot(w / 2, h / 2);
  const gradient = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
  gradient.addColorStop(0.65, `rgba(0, 0, 0, ${vignette * 0.25})`);
  gradient.addColorStop(1, `rgba(0, 0, 0, ${vignette})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(-w / 2, -h / 2, w, h);
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth) {
  const source = String(text || '');
  if (!source) return [''];
  const result = [];
  for (const paragraph of source.split('\n')) {
    if (!paragraph) {
      result.push('');
      continue;
    }
    let line = '';
    for (const ch of paragraph) {
      const next = line + ch;
      if (line && ctx.measureText(next).width > maxWidth) {
        result.push(line);
        line = ch;
      } else {
        line = next;
      }
    }
    result.push(line);
  }
  return result.length ? result : [''];
}

class MovieRuntime {
  constructor() {
    this.scenes = new Set();
    this.music = null;              // 当前背景音乐记录
    this.audioRecords = new Set();  // 音乐 / 音效记录（按插入顺序）
    this.audioPaused = false;
    this.clock = new MovieClock();
    this.audioBuffers = new Map();       // resolved src -> AudioBuffer
    this.audioBufferLoading = new Map();
    this._onUserGesture = () => this.unlockAudio();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._onUserGesture, { passive: true });
      window.addEventListener('keydown', this._onUserGesture, { passive: true });
    }

    // Canvas 图片渲染
    this.canvas = null;
    this.ctx = null;
    this.logicalWidth = 960;
    this.logicalHeight = 540;
    this.images = new Set();        // 当前显示的图片/精灵记录（按插入顺序绘制）
    this.choiceRecords = new Set(); // Canvas 内的 choice 弹层记录（绘制在图片上层）
    this.imageCache = new Map();    // src -> HTMLImageElement
    this.preloadedUrls = new Map(); // 原始 src -> blob URL（预加载后使用）
    this.spriteDefs = new Map();    // resolved src -> SpriteDef
    this.spriteDefLoading = new Map();
    this.onSpriteHit = null;        // 精灵命中帧回调 (detail) => void
    this.renderPending = false;
    this._onResize = this.resize.bind(this);
    this._onPointerMove = this.handlePointerMove.bind(this);
    this._onPointerDown = this.handlePointerDown.bind(this);
    this._onPointerLeave = this.handlePointerLeave.bind(this);
    this.onAudioBlocked = null;     // 浏览器自动播放策略拦截声音时的回调
    this.jumpHandler = null;        // MovieActionChoice / MovieActionJump 跳转处理回调
    this.audioContext = null;       // 录制时用于捕获音频的 AudioContext
    this.audioDestination = null;   // 录制时音频输出目标节点

    this.basePath = '';
    this.resolvePath = null;
  }

  // ---- 图片层 Canvas ----
  setCanvas(canvas) {
    if (this.canvas === canvas) return;
    if (this.canvas) {
      window.removeEventListener('resize', this._onResize);
      this.canvas.removeEventListener('pointermove', this._onPointerMove);
      this.canvas.removeEventListener('pointerdown', this._onPointerDown);
      this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    }
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas) {
      window.addEventListener('resize', this._onResize);
      canvas.addEventListener('pointermove', this._onPointerMove);
      canvas.addEventListener('pointerdown', this._onPointerDown);
      canvas.addEventListener('pointerleave', this._onPointerLeave);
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
    this.renderScene(this.ctx, this.canvas.width, this.canvas.height);
  }

  // 按指定输出尺寸绘制当前场景；供页面 Canvas 与视频导出共用。
  renderScene(ctx, cw, ch, options = {}) {
    if (!ctx || !(cw > 0) || !(ch > 0)) return;
    const clear = options.clear !== false;
    const sx = cw / this.logicalWidth;
    const sy = ch / this.logicalHeight;

    if (clear) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
    }
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;

    for (const record of this.images) {
      if (record.kind === 'label') {
        this.drawTextRecord(ctx, record);
        continue;
      }
      const img = record.image;
      if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) continue;
      if (record.kind === 'sprite') {
        this.drawSpriteRecord(ctx, record, img);
        continue;
      }
      this.drawImageRecord(ctx, record, img);
    }

    for (const record of this.choiceRecords) {
      this.drawChoiceRecord(ctx, record);
    }
  }

  drawImageRecord(ctx, record, img) {
    const w = record.width > 0 ? record.width : img.naturalWidth;
    const h = record.height > 0 ? record.height : img.naturalHeight;
    const opacity = Number.isFinite(record.opacity) ? record.opacity : 1;
    if (opacity <= 0) return;
    const scale = Number.isFinite(record.scale) ? record.scale : 1;
    const scaleX = Number.isFinite(record.scaleX) ? record.scaleX : 1;
    const scaleY = Number.isFinite(record.scaleY) ? record.scaleY : 1;
    const skewX = Number.isFinite(record.skewX) ? record.skewX : 0;
    const skewY = Number.isFinite(record.skewY) ? record.skewY : 0;
    const rotation = Number.isFinite(record.rotation) ? record.rotation : 0;
    const offsetX = Number.isFinite(record.offsetX) ? record.offsetX : 0;
    const offsetY = Number.isFinite(record.offsetY) ? record.offsetY : 0;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(record.x + w / 2 + offsetX, record.y + h / 2 + offsetY);
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    if (skewX || skewY) {
      ctx.transform(
        1,
        Math.tan((skewY * Math.PI) / 180),
        Math.tan((skewX * Math.PI) / 180),
        1,
        0,
        0,
      );
    }
    const finalScaleX = scale * scaleX;
    const finalScaleY = scale * scaleY;
    if (finalScaleX !== 1 || finalScaleY !== 1) ctx.scale(finalScaleX, finalScaleY);
    const filter = buildCanvasFilter(record);
    if (filter) ctx.filter = filter;
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    if (filter) ctx.filter = 'none';
    drawVignette(ctx, record, w, h);
    ctx.restore();
  }

  drawSpriteRecord(ctx, record, img) {
    const def = record.def;
    const frame = record.frames[record.frameIndex];
    if (!def || !frame) return;
    const opacity = Number.isFinite(record.opacity) ? record.opacity : 1;
    if (opacity <= 0) return;
    const scale = Number.isFinite(record.scale) ? record.scale : 1;
    const scaleX = Number.isFinite(record.scaleX) ? record.scaleX : 1;
    const scaleY = Number.isFinite(record.scaleY) ? record.scaleY : 1;
    const skewX = Number.isFinite(record.skewX) ? record.skewX : 0;
    const skewY = Number.isFinite(record.skewY) ? record.skewY : 0;
    const rotation = Number.isFinite(record.rotation) ? record.rotation : 0;
    const offsetX = Number.isFinite(record.offsetX) ? record.offsetX : 0;
    const offsetY = Number.isFinite(record.offsetY) ? record.offsetY : 0;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(record.x + offsetX, record.y + offsetY);
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    if (skewX || skewY) {
      ctx.transform(
        1,
        Math.tan((skewY * Math.PI) / 180),
        Math.tan((skewX * Math.PI) / 180),
        1,
        0,
        0,
      );
    }
    ctx.scale((record.flipX ? -1 : 1) * scale * scaleX, scale * scaleY);
    ctx.drawImage(
      img,
      frame.x, frame.y, frame.width, frame.height,
      -def.anchorX, -def.anchorY, frame.width, frame.height,
    );
    ctx.restore();
  }

  drawTextRecord(ctx, record) {
    const text = String(record.text || '');
    if (!text) return;
    const opacity = Number.isFinite(record.opacity) ? record.opacity : 1;
    if (opacity <= 0) return;
    const scale = Number.isFinite(record.scale) ? record.scale : 1;
    const scaleX = Number.isFinite(record.scaleX) ? record.scaleX : 1;
    const scaleY = Number.isFinite(record.scaleY) ? record.scaleY : 1;
    const skewX = Number.isFinite(record.skewX) ? record.skewX : 0;
    const skewY = Number.isFinite(record.skewY) ? record.skewY : 0;
    const rotation = Number.isFinite(record.rotation) ? record.rotation : 0;
    const offsetX = Number.isFinite(record.offsetX) ? record.offsetX : 0;
    const offsetY = Number.isFinite(record.offsetY) ? record.offsetY : 0;
    const x = Number.isFinite(record.x) ? record.x : 0;
    const y = Number.isFinite(record.y) ? record.y : 0;
    const size = Number.isFinite(record.size) && record.size > 0 ? record.size : DEFAULT_TEXT_SIZE;
    const align = normalizeTextAlign(record.align);
    const baseline = normalizeTextBaseline(record.baseline);
    const lineHeight = Number.isFinite(record.lineHeight) && record.lineHeight > 0
      ? record.lineHeight
      : size * 1.2;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(x + offsetX, y + offsetY);
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    if (skewX || skewY) {
      ctx.transform(
        1,
        Math.tan((skewY * Math.PI) / 180),
        Math.tan((skewX * Math.PI) / 180),
        1,
        0,
        0,
      );
    }
    const finalScaleX = scale * scaleX;
    const finalScaleY = scale * scaleY;
    if (finalScaleX !== 1 || finalScaleY !== 1) ctx.scale(finalScaleX, finalScaleY);
    ctx.font = buildTextFont(record);
    ctx.fillStyle = record.color || DEFAULT_TEXT_COLOR;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    const maxWidth = Number.isFinite(record.width) && record.width > 0 ? record.width : 0;
    const lines = maxWidth > 0
      ? wrapCanvasText(ctx, text, maxWidth)
      : text.split('\n');
    let startY = 0;
    if (baseline === 'middle') startY = -((lines.length - 1) * lineHeight) / 2;
    else if (baseline === 'bottom') startY = -(lines.length - 1) * lineHeight;
    const baseAlpha = ctx.globalAlpha;
    const strokeWidth = Number.isFinite(record.strokeWidth) ? record.strokeWidth : 0;
    const strokeOpacity = Number.isFinite(record.strokeOpacity) ? record.strokeOpacity : 1;
    const strokeColor = record.strokeColor || '#000000';
    if (strokeWidth > 0 && strokeOpacity > 0) {
      ctx.globalAlpha = baseAlpha * Math.max(0, Math.min(1, strokeOpacity));
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = 'round';
      for (let i = 0; i < lines.length; i++) {
        ctx.strokeText(lines[i], 0, startY + i * lineHeight);
      }
      ctx.globalAlpha = baseAlpha;
    }
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], 0, startY + i * lineHeight);
    }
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

  showChoice(optionsOrText, optionsArg, onSelect) {
    const options = typeof optionsOrText === 'object' && optionsOrText !== null
      ? { ...optionsOrText }
      : { text: optionsOrText, options: optionsArg, onSelect };
    const record = {
      kind: 'choice',
      id: options.id != null ? String(options.id) : '',
      action: options.action || null,
      owner: options.owner || null,
      text: options.text || '',
      options: (options.options || []).map((option) => ({ ...option })),
      onSelect: typeof options.onSelect === 'function' ? options.onSelect : null,
      opacity: Number.isFinite(options.opacity) ? options.opacity : 1,
      rotation: Number.isFinite(options.rotation) ? options.rotation : 0,
      scale: Number.isFinite(options.scale) ? options.scale : 1,
      offsetX: Number.isFinite(options.offsetX) ? options.offsetX : 0,
      offsetY: Number.isFinite(options.offsetY) ? options.offsetY : 0,
      hoverIndex: -1,
      layout: null,
    };
    this.choiceRecords.add(record);
    this.scheduleRender();
    return record;
  }

  hideChoice(record) {
    if (!record) return;
    if (this.choiceRecords.delete(record)) {
      if (this.choiceRecords.size === 0 && this.canvas) {
        this.canvas.style.cursor = '';
      }
      this.scheduleRender();
    }
  }

  findChoicesById(id) {
    const key = String(id || '');
    if (!key) return [];
    return [...this.choiceRecords].filter((record) => String(record.id) === key);
  }

  removeChoicesById(id) {
    const records = this.findChoicesById(id);
    for (const record of records) this.choiceRecords.delete(record);
    if (records.length > 0) this.scheduleRender();
    return records.length;
  }

  clearChoices() {
    if (this.choiceRecords.size > 0) {
      this.choiceRecords.clear();
      if (this.canvas) this.canvas.style.cursor = '';
      this.scheduleRender();
    }
  }

  layoutChoiceRecord(ctx, record) {
    if (!ctx || !record) return null;
    const padding = 20;
    const optionPaddingX = 16;
    const optionPaddingY = 10;
    const optionGap = 10;
    const titleGap = 14;
    const titleLineHeight = 24;
    const optionLineHeight = 20;
    const maxPanelWidth = Math.min(620, this.logicalWidth - 80);
    const maxInnerWidth = Math.max(120, maxPanelWidth - padding * 2);

    ctx.save();
    ctx.font = CHOICE_TITLE_FONT;
    const titleLines = record.text ? wrapCanvasText(ctx, record.text, maxInnerWidth) : [];
    let maxTextWidth = 0;
    for (const line of titleLines) maxTextWidth = Math.max(maxTextWidth, ctx.measureText(line).width);
    ctx.font = CHOICE_OPTION_FONT;
    const optionData = (record.options || []).map((option) => {
      const lines = wrapCanvasText(ctx, option.text || '', Math.max(80, maxInnerWidth - optionPaddingX * 2));
      let lineWidth = 0;
      for (const line of lines) lineWidth = Math.max(lineWidth, ctx.measureText(line).width);
      maxTextWidth = Math.max(maxTextWidth, lineWidth + optionPaddingX * 2);
      const height = Math.max(44, lines.length * optionLineHeight + optionPaddingY * 2);
      return { lines, height };
    });
    ctx.restore();

    const panelWidth = Math.max(320, Math.min(maxPanelWidth, Math.ceil(maxTextWidth + padding * 2)));
    const optionWidth = panelWidth - padding * 2;
    let panelHeight = padding * 2;
    if (titleLines.length) panelHeight += titleLines.length * titleLineHeight + titleGap;
    panelHeight += optionData.reduce((sum, item) => sum + item.height, 0)
      + Math.max(0, optionData.length - 1) * optionGap;
    const halfW = panelWidth / 2;
    const halfH = panelHeight / 2;
    let y = -halfH + padding;
    const titleStartY = y + titleLineHeight / 2;
    if (titleLines.length) y += titleLines.length * titleLineHeight + titleGap;
    const optionLayouts = [];
    for (const item of optionData) {
      const rect = { x: -halfW + padding, y, width: optionWidth, height: item.height };
      optionLayouts.push({ ...item, rect });
      y += item.height + optionGap;
    }
    const layout = {
      panelWidth,
      panelHeight,
      titleLines,
      titleLineHeight,
      titleStartY,
      optionLayouts,
      optionRects: optionLayouts.map((item) => item.rect),
      padding,
      optionPaddingX,
      optionPaddingY,
      optionLineHeight,
    };
    record.layout = layout;
    if (record.hoverIndex >= optionLayouts.length) record.hoverIndex = -1;
    return layout;
  }

  drawChoiceRecord(ctx, record) {
    if (!ctx || !record) return;
    const opacity = Number.isFinite(record.opacity) ? record.opacity : 1;
    if (opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = 0.55 * opacity;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
    ctx.restore();

    const layout = this.layoutChoiceRecord(ctx, record);
    if (!layout) return;
    const cx = this.logicalWidth / 2 + (Number.isFinite(record.offsetX) ? record.offsetX : 0);
    const cy = this.logicalHeight / 2 + (Number.isFinite(record.offsetY) ? record.offsetY : 0);
    const scale = Number.isFinite(record.scale) ? record.scale : 1;
    const rotation = Number.isFinite(record.rotation) ? record.rotation : 0;

    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(cx, cy);
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    if (scale !== 1) ctx.scale(scale, scale);

    roundedRectPath(ctx, -layout.panelWidth / 2, -layout.panelHeight / 2, layout.panelWidth, layout.panelHeight, 12);
    ctx.fillStyle = '#1c2028';
    ctx.fill();
    ctx.strokeStyle = '#3a4353';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (layout.titleLines.length) {
      ctx.fillStyle = '#e6e9ef';
      ctx.font = CHOICE_TITLE_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let ty = layout.titleStartY;
      for (const line of layout.titleLines) {
        ctx.fillText(line, 0, ty);
        ty += layout.titleLineHeight;
      }
    }

    ctx.font = CHOICE_OPTION_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    layout.optionLayouts.forEach((option, index) => {
      const rect = option.rect;
      const hover = index === record.hoverIndex;
      roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 8);
      ctx.fillStyle = hover ? '#2d6cdf' : '#252b36';
      ctx.fill();
      ctx.strokeStyle = hover ? '#2d6cdf' : '#3a4353';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#e6e9ef';
      let ty = rect.y + layout.optionPaddingY + layout.optionLineHeight / 2;
      for (const line of option.lines) {
        ctx.fillText(line, rect.x + layout.optionPaddingX, ty);
        ty += layout.optionLineHeight;
      }
    });
    ctx.restore();
  }

  clientToLogical(event) {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * this.logicalWidth,
      y: ((event.clientY - rect.top) / rect.height) * this.logicalHeight,
    };
  }

  getTopChoiceRecord() {
    let top = null;
    for (const record of this.choiceRecords) top = record;
    return top;
  }

  hitTestChoiceRecord(record, px, py) {
    const layout = record && record.layout;
    if (!layout) return -1;
    const scale = Number.isFinite(record.scale) && record.scale !== 0 ? record.scale : 1;
    const rotation = Number.isFinite(record.rotation) ? record.rotation : 0;
    const cx = this.logicalWidth / 2 + (Number.isFinite(record.offsetX) ? record.offsetX : 0);
    const cy = this.logicalHeight / 2 + (Number.isFinite(record.offsetY) ? record.offsetY : 0);
    const dx = px - cx;
    const dy = py - cy;
    const rad = (-rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    const lx = rx / scale;
    const ly = ry / scale;
    for (let i = layout.optionRects.length - 1; i >= 0; i--) {
      const rect = layout.optionRects[i];
      if (lx >= rect.x && lx <= rect.x + rect.width && ly >= rect.y && ly <= rect.y + rect.height) {
        return i;
      }
    }
    return -1;
  }

  handlePointerMove(event) {
    if (this.choiceRecords.size === 0) return;
    const point = this.clientToLogical(event);
    if (!point) return;
    const top = this.getTopChoiceRecord();
    let hover = -1;
    if (top) {
      if (!top.layout && this.ctx) this.layoutChoiceRecord(this.ctx, top);
      hover = this.hitTestChoiceRecord(top, point.x, point.y);
    }
    let changed = false;
    for (const record of this.choiceRecords) {
      const value = record === top ? hover : -1;
      if (record.hoverIndex !== value) {
        record.hoverIndex = value;
        changed = true;
      }
    }
    if (changed) this.scheduleRender();
    if (this.canvas) this.canvas.style.cursor = hover >= 0 ? 'pointer' : '';
  }

  handlePointerDown(event) {
    if (this.choiceRecords.size === 0) return;
    const point = this.clientToLogical(event);
    if (!point) return;
    const top = this.getTopChoiceRecord();
    if (!top) return;
    if (!top.layout && this.ctx) this.layoutChoiceRecord(this.ctx, top);
    const index = this.hitTestChoiceRecord(top, point.x, point.y);
    if (index < 0) return;
    event.preventDefault();
    const option = top.options[index];
    if (top.action && typeof top.action.selectOption === 'function') {
      top.action.selectOption(option, index);
    } else if (typeof top.onSelect === 'function') {
      top.onSelect(option, index);
    }
  }

  handlePointerLeave() {
    if (this.choiceRecords.size === 0) return;
    let changed = false;
    for (const record of this.choiceRecords) {
      if (record.hoverIndex !== -1) {
        record.hoverIndex = -1;
        changed = true;
      }
    }
    if (changed) this.scheduleRender();
    if (this.canvas) this.canvas.style.cursor = '';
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
  ensureAudioContext() {
    const ctx = this.clock.ensureAudioContext();
    this.audioContext = ctx || null;
    return ctx;
  }

  unlockAudio() {
    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
  }

  // 录制视频时把 Web Audio 输出同时路由到扬声器和 MediaStream 目标节点。
  setAudioCapture(audioContext, destination) {
    this.audioContext = audioContext || this.ensureAudioContext();
    this.audioDestination = destination || null;
  }

  clearAudioCapture() {
    this.audioDestination = null;
  }

  async loadAudioBuffer(src) {
    if (!src) return null;
    const key = this.resolve(src);
    if (!key) return null;
    if (this.audioBuffers.has(key)) return this.audioBuffers.get(key);
    if (this.audioBufferLoading.has(key)) return this.audioBufferLoading.get(key);
    const ctx = this.ensureAudioContext();
    if (!ctx) throw new Error('当前浏览器不支持 Web Audio');
    const task = fetch(key)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this.audioBuffers.set(key, buffer);
        this.audioBufferLoading.delete(key);
        return buffer;
      })
      .catch((err) => {
        this.audioBufferLoading.delete(key);
        throw err;
      });
    this.audioBufferLoading.set(key, task);
    return task;
  }

  preloadAudioBuffer(src) {
    return this.loadAudioBuffer(src);
  }

  createAudioRecord(kind, options = {}) {
    const src = options.src || '';
    if (!src) return null;
    const begin = Number.isFinite(options.begin) && options.begin > 0 ? options.begin : 0;
    const end = Number.isFinite(options.end) && options.end > 0 ? options.end : 0;
    if (end > 0 && begin >= end) return null;
    const record = {
      kind,
      id: options.id != null ? String(options.id) : '',
      action: options.action || null,
      src,
      owner: options.owner || null,
      begin,
      end,
      volume: Math.max(0, Math.min(MAX_AUDIO_VOLUME, Number.isFinite(options.volume) ? options.volume : 1)),
      loop: !!options.loop,
      crossfade: kind === 'music' ? Math.max(0, Number(options.crossfade) || 0) : 0,
      previousMusic: kind === 'music' && Array.isArray(options.previousMusic) ? options.previousMusic : [],
      ended: false,
      source: null,
      gain: null,
    };
    this.audioRecords.add(record);
    if (kind === 'music') this.music = record;

    const startWithBuffer = (buffer) => {
      if (!buffer || record.ended || !this.audioRecords.has(record)) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) {
        record.ended = true;
        this.removeAudioRecord(record);
        return;
      }
      if (ctx.state === 'suspended' && typeof this.onAudioBlocked === 'function') {
        this.onAudioBlocked();
      }
      const duration = buffer.duration;
      const startOffset = Math.max(0, Math.min(record.begin, duration));
      const endOffset = record.end > 0 ? Math.min(record.end, duration) : duration;
      if (!(endOffset > startOffset)) {
        console.warn('[MovieRuntime] 无效的音频区间:', record.src, record.begin, record.end);
        record.ended = true;
        this.removeAudioRecord(record);
        return;
      }
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      const crossfade = record.kind === 'music' ? record.crossfade : 0;
      const when = record.kind === 'music' ? ctx.currentTime + crossfade : 0;
      gain.gain.value = crossfade > 0 ? 0 : record.volume;
      if (crossfade > 0) {
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(record.volume, when + crossfade);
      }
      source.connect(gain);
      gain.connect(ctx.destination);
      if (this.audioDestination) gain.connect(this.audioDestination);
      if (record.loop) {
        source.loop = true;
        source.loopStart = startOffset;
        source.loopEnd = endOffset;
        source.start(when, startOffset);
      } else if (record.end > 0) {
        source.start(when, startOffset, endOffset - startOffset);
      } else {
        source.start(when, startOffset);
      }
      record.source = source;
      record.gain = gain;
      source.onended = () => {
        if (record.ended) return;
        if (record.loop) return;
        record.ended = true;
        this.removeAudioRecord(record);
      };
      if (record.kind === 'music') {
        for (const oldRecord of record.previousMusic) {
          if (!oldRecord || oldRecord === record || oldRecord.ended) continue;
          if (!this.audioRecords.has(oldRecord)) continue;
          this.scheduleMusicStop(oldRecord, when, crossfade);
        }
      }
    };

    const cached = this.audioBuffers.get(this.resolve(src));
    if (cached) {
      startWithBuffer(cached);
    } else {
      this.loadAudioBuffer(src)
        .then(startWithBuffer)
        .catch((err) => {
          if (record.ended) return;
          console.warn('[MovieRuntime] 音频加载/解码失败:', src, err);
          record.ended = true;
          this.removeAudioRecord(record);
        });
    }
    return record;
  }

  updateAudios() {
    // Web Audio AudioBufferSourceNode 原生支持 loopStart / loopEnd 区间循环。
  }

  stopAudioSource(record) {
    if (!record) return;
    if (record.source) {
      record.source.onended = null;
      try {
        record.source.stop();
      } catch (err) {
        // ignore
      }
      try {
        record.source.disconnect();
      } catch (err) {
        // ignore
      }
      record.source = null;
    }
    if (record.gain) {
      try {
        record.gain.disconnect();
      } catch (err) {
        // ignore
      }
      record.gain = null;
    }
  }

  playSound(srcOrOptions, maybeOptions = {}) {
    const options = typeof srcOrOptions === 'object' && srcOrOptions !== null
      ? { ...srcOrOptions }
      : { ...maybeOptions, src: srcOrOptions };
    return this.createAudioRecord('sound', options);
  }

  // 调度旧音乐停止：与新音乐 start 使用同一个 when；有 crossfade 时在 when 前完成 gain 淡出。
  scheduleMusicStop(record, when, crossfade = 0) {
    if (!record || record.ended) return;
    if (!record.source) {
      // 旧音乐还在加载，直接移除，避免稍后启动后与新音乐重叠。
      this.removeAudioRecord(record);
      return;
    }
    const fade = Math.max(0, crossfade || 0);
    const source = record.source;
    const gainNode = record.gain;
    if (fade > 0 && gainNode && gainNode.gain) {
      const param = gainNode.gain;
      const fadeStart = Math.max(0, when - fade);
      try {
        if (typeof param.cancelAndHoldAtTime === 'function') {
          param.cancelAndHoldAtTime(fadeStart);
        } else {
          const current = param.value;
          if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(fadeStart);
          param.setValueAtTime(current, fadeStart);
        }
        param.linearRampToValueAtTime(0, when);
      } catch (err) {
        // ignore
      }
    }
    source.onended = () => {
      this.removeAudioRecord(record);
    };
    try {
      source.stop(when);
    } catch (err) {
      this.removeAudioRecord(record);
    }
  }

  playMusic(srcOrOptions, loop = false) {
    const options = typeof srcOrOptions === 'object' && srcOrOptions !== null
      ? { ...srcOrOptions }
      : { src: srcOrOptions, loop };
    if (!options.src) {
      this.stopMusic();
      return null;
    }
    const previousMusic = [...this.audioRecords]
      .filter((record) => record.kind === 'music' && !record.ended);
    let crossfade = DEFAULT_MUSIC_CROSSFADE;
    if (options.crossfade !== undefined && options.crossfade !== null && options.crossfade !== '') {
      const value = Number(options.crossfade);
      crossfade = Number.isFinite(value) ? Math.max(0, value) : DEFAULT_MUSIC_CROSSFADE;
    }
    options.crossfade = crossfade;
    options.previousMusic = previousMusic;
    return this.createAudioRecord('music', options);
  }

  removeAudioRecord(record) {
    if (!record) return false;
    const removed = this.audioRecords.delete(record);
    if (this.music === record) this.music = null;
    record.ended = true;
    this.stopAudioSource(record);
    return removed;
  }

  hideAudio(record) {
    if (!record) return false;
    return this.removeAudioRecord(record);
  }

  findAudiosById(id) {
    const key = String(id || '');
    if (!key) return [];
    return [...this.audioRecords].filter((record) => String(record.id) === key);
  }

  removeAudiosById(id) {
    const records = this.findAudiosById(id);
    for (const record of records) {
      this.removeAudioRecord(record);
    }
    return records.length;
  }

  stopMusic() {
    for (const record of [...this.audioRecords]) {
      if (record.kind === 'music') this.removeAudioRecord(record);
    }
    this.music = null;
  }

  stopSounds() {
    for (const record of [...this.audioRecords]) {
      if (record.kind === 'sound') this.removeAudioRecord(record);
    }
  }

  clearAudios() {
    for (const record of [...this.audioRecords]) {
      this.removeAudioRecord(record);
    }
    this.audioRecords.clear();
    this.music = null;
  }

  pauseAudio() {
    this.audioPaused = true;
    this.clock.pause();
    const ctx = this.clock.audioContext;
    if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      ctx.suspend().catch(() => {});
    }
  }

  resumeAudio() {
    this.audioPaused = false;
    this.clock.resume();
    const ctx = this.clock.audioContext;
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
  }

  clearAudioPause() {
    this.audioPaused = false;
    this.clock.resume();
    const ctx = this.clock.audioContext;
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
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
    const task = fetch(key)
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

  createSpriteRecord(options, def, owner) {
    const record = {
      kind: 'sprite',
      id: options.id != null ? String(options.id) : '',
      action: options.action || null,
      src: options.src || def.src,
      def,
      image: this.loadImage(def.textureSrc),
      x: Number.isFinite(options.x) ? options.x : 0,
      y: Number.isFinite(options.y) ? options.y : 0,
      scale: Number.isFinite(options.scale) ? options.scale : 1,
      scaleX: Number.isFinite(options.scaleX) ? options.scaleX : 1,
      scaleY: Number.isFinite(options.scaleY) ? options.scaleY : 1,
      skewX: Number.isFinite(options.skewX) ? options.skewX : 0,
      skewY: Number.isFinite(options.skewY) ? options.skewY : 0,
      flipX: !!options.flipX,
      opacity: Number.isFinite(options.opacity) ? options.opacity : 1,
      rotation: Number.isFinite(options.rotation) ? options.rotation : 0,
      offsetX: Number.isFinite(options.offsetX) ? options.offsetX : 0,
      offsetY: Number.isFinite(options.offsetY) ? options.offsetY : 0,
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

  // 创建一个精灵记录；若同 id 元素已在场上，则按 mode 原地更新。
  // x/y 为锚点（脚底中心）在舞台上的逻辑坐标。
  showSprite(options = {}, owner = null) {
    const id = options.id != null ? String(options.id) : '';
    const provided = options.provided instanceof Set ? options.provided : null;
    const partial = options.mode === 'update' && !!provided;
    const def = options.def || this.getSpriteDef(options.src);
    if (id) {
      const existing = this.findImagesById(id);
      if (existing.length > 0) {
        const record = existing[0];
        for (let i = 1; i < existing.length; i++) this.images.delete(existing[i]);
        if (partial && record.kind === 'sprite') {
          return this.updateSpriteRecord(record, options, def || record.def, owner, true);
        }
        if (record.kind === 'sprite') {
          if (!def) return null;
          return this.updateSpriteRecord(record, options, def, owner, false);
        }
        for (const extra of this.findImagesById(id)) this.images.delete(extra);
      }
    }
    if (!def) return null;
    return this.createSpriteRecord(options, def, owner);
  }

  updateSpriteRecord(record, options, def, owner, partial = false) {
    const provided = options.provided instanceof Set ? options.provided : null;
    const has = (name) => !partial || !provided || provided.has(name);
    if (!record || !def) return null;
    record.kind = 'sprite';
    record.id = options.id != null ? String(options.id) : '';
    record.action = options.action || null;
    record.owner = owner;

    const srcProvided = has('src');
    const srcChanged = srcProvided && options.src && options.src !== record.src;
    if (srcProvided && options.src) {
      record.src = options.src;
      record.def = def;
      record.image = this.loadImage(def.textureSrc);
    } else if (!record.def) {
      record.def = def;
      record.image = this.loadImage(def.textureSrc);
    }
    def = record.def || def;

    if (has('x')) record.x = Number.isFinite(options.x) ? options.x : 0;
    if (has('y')) record.y = Number.isFinite(options.y) ? options.y : 0;
    if (has('scale')) record.scale = Number.isFinite(options.scale) ? options.scale : 1;
    if (has('scaleX')) record.scaleX = Number.isFinite(options.scaleX) ? options.scaleX : 1;
    if (has('scaleY')) record.scaleY = Number.isFinite(options.scaleY) ? options.scaleY : 1;
    if (has('skewX')) record.skewX = Number.isFinite(options.skewX) ? options.skewX : 0;
    if (has('skewY')) record.skewY = Number.isFinite(options.skewY) ? options.skewY : 0;
    if (has('facing')) record.flipX = !!options.flipX;
    if (has('opacity')) record.opacity = Number.isFinite(options.opacity) ? options.opacity : 1;
    if (has('rotation')) record.rotation = Number.isFinite(options.rotation) ? options.rotation : 0;
    if (has('offsetX')) record.offsetX = Number.isFinite(options.offsetX) ? options.offsetX : 0;
    if (has('offsetY')) record.offsetY = Number.isFinite(options.offsetY) ? options.offsetY : 0;

    const animationProvided = has('animation');
    if (!partial) {
      record.animation = '';
      record.frames = [];
      record.fps = 12;
      record.loop = false;
      record.frameIndex = 0;
      record.frameTime = 0;
      record.hitFrame = -1;
      record.hitFired = false;
      record.finished = false;
      delete record.width;
      delete record.height;
      this.setSpriteAnimation(record, options.animation || def.defaultAnimation, options);
    } else if (srcChanged || animationProvided) {
      const animName = (animationProvided && options.animation) || def.defaultAnimation;
      this.setSpriteAnimation(record, animName, options);
    } else if (provided && provided.has('loop') && typeof options.loop === 'boolean') {
      record.loop = options.loop;
    }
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
  createImageRecord(options, owner) {
    const record = {
      kind: 'image',
      id: options.id != null ? String(options.id) : '',
      action: options.action || null,
      src: options.src || '',
      image: this.loadImage(options.src),
      x: Number.isFinite(options.x) ? options.x : 0,
      y: Number.isFinite(options.y) ? options.y : 0,
      width: Number.isFinite(options.width) ? options.width : 0,
      height: Number.isFinite(options.height) ? options.height : 0,
      opacity: Number.isFinite(options.opacity) ? options.opacity : 1,
      rotation: Number.isFinite(options.rotation) ? options.rotation : 0,
      scale: Number.isFinite(options.scale) ? options.scale : 1,
      scaleX: Number.isFinite(options.scaleX) ? options.scaleX : 1,
      scaleY: Number.isFinite(options.scaleY) ? options.scaleY : 1,
      skewX: Number.isFinite(options.skewX) ? options.skewX : 0,
      skewY: Number.isFinite(options.skewY) ? options.skewY : 0,
      offsetX: Number.isFinite(options.offsetX) ? options.offsetX : 0,
      offsetY: Number.isFinite(options.offsetY) ? options.offsetY : 0,
      owner,
    };
    this.images.add(record);
    this.scheduleRender();
    return record;
  }

  // 返回图片记录对象，供 MovieActionImage 后续移除使用。
  // 若同 id 元素已在场上，则按 mode 原地更新。
  showImage(options, owner = null) {
    const id = options.id != null ? String(options.id) : '';
    const provided = options.provided instanceof Set ? options.provided : null;
    const partial = options.mode === 'update' && !!provided;
    if (id) {
      const existing = this.findImagesById(id);
      if (existing.length > 0) {
        const record = existing[0];
        for (let i = 1; i < existing.length; i++) this.images.delete(existing[i]);
        if (partial && record.kind === 'image') {
          return this.updateImageRecord(record, options, owner, true);
        }
        if (record.kind === 'image') {
          return this.updateImageRecord(record, options, owner, false);
        }
        for (const extra of this.findImagesById(id)) this.images.delete(extra);
      }
    }
    return this.createImageRecord(options, owner);
  }

  updateImageRecord(record, options, owner, partial = false) {
    const provided = options.provided instanceof Set ? options.provided : null;
    const has = (name) => !partial || !provided || provided.has(name);
    if (!record) return null;
    record.kind = 'image';
    record.id = options.id != null ? String(options.id) : '';
    record.action = options.action || null;
    record.owner = owner;
    if (has('src') && options.src) {
      record.src = options.src;
      record.image = this.loadImage(options.src);
    }
    if (has('x')) record.x = Number.isFinite(options.x) ? options.x : 0;
    if (has('y')) record.y = Number.isFinite(options.y) ? options.y : 0;
    if (has('width')) record.width = Number.isFinite(options.width) ? options.width : 0;
    if (has('height')) record.height = Number.isFinite(options.height) ? options.height : 0;
    if (has('opacity')) record.opacity = Number.isFinite(options.opacity) ? options.opacity : 1;
    if (has('rotation')) record.rotation = Number.isFinite(options.rotation) ? options.rotation : 0;
    if (has('scale')) record.scale = Number.isFinite(options.scale) ? options.scale : 1;
    if (has('scaleX')) record.scaleX = Number.isFinite(options.scaleX) ? options.scaleX : 1;
    if (has('scaleY')) record.scaleY = Number.isFinite(options.scaleY) ? options.scaleY : 1;
    if (has('skewX')) record.skewX = Number.isFinite(options.skewX) ? options.skewX : 0;
    if (has('skewY')) record.skewY = Number.isFinite(options.skewY) ? options.skewY : 0;
    if (has('offsetX')) record.offsetX = Number.isFinite(options.offsetX) ? options.offsetX : 0;
    if (has('offsetY')) record.offsetY = Number.isFinite(options.offsetY) ? options.offsetY : 0;
    if (!partial) {
      record.def = null;
      record.frames = [];
      record.animation = '';
      record.loop = false;
      record.finished = true;
      record.hitFired = false;
    }
    this.scheduleRender();
    return record;
  }

  // ---- 文本（Canvas 绘制） ----
  createTextRecord(options, owner) {
    const record = {
      kind: 'label',
      id: options.id != null ? String(options.id) : '',
      action: options.action || null,
      text: options.text != null ? String(options.text) : '',
      x: Number.isFinite(options.x) ? options.x : 0,
      y: Number.isFinite(options.y) ? options.y : 0,
      font: options.font || DEFAULT_TEXT_FONT,
      size: Number.isFinite(options.size) && options.size > 0 ? options.size : DEFAULT_TEXT_SIZE,
      color: options.color || DEFAULT_TEXT_COLOR,
      strokeColor: options.strokeColor || '#000000',
      strokeWidth: Number.isFinite(options.strokeWidth) ? options.strokeWidth : 0,
      strokeOpacity: Number.isFinite(options.strokeOpacity) ? options.strokeOpacity : 1,
      align: normalizeTextAlign(options.align),
      baseline: normalizeTextBaseline(options.baseline),
      width: Number.isFinite(options.width) ? options.width : 0,
      lineHeight: Number.isFinite(options.lineHeight) ? options.lineHeight : 0,
      bold: !!options.bold,
      italic: !!options.italic,
      opacity: Number.isFinite(options.opacity) ? options.opacity : 1,
      rotation: Number.isFinite(options.rotation) ? options.rotation : 0,
      scale: Number.isFinite(options.scale) ? options.scale : 1,
      scaleX: Number.isFinite(options.scaleX) ? options.scaleX : 1,
      scaleY: Number.isFinite(options.scaleY) ? options.scaleY : 1,
      skewX: Number.isFinite(options.skewX) ? options.skewX : 0,
      skewY: Number.isFinite(options.skewY) ? options.skewY : 0,
      offsetX: Number.isFinite(options.offsetX) ? options.offsetX : 0,
      offsetY: Number.isFinite(options.offsetY) ? options.offsetY : 0,
      owner,
    };
    this.images.add(record);
    this.scheduleRender();
    return record;
  }

  // 返回标签文本记录对象，供 MovieActionLabel 后续移除使用。
  // 若同 id 元素已在场上，则按 mode 原地更新。
  showText(options, owner = null) {
    const id = options.id != null ? String(options.id) : '';
    const provided = options.provided instanceof Set ? options.provided : null;
    const partial = options.mode === 'update' && !!provided;
    if (id) {
      const existing = this.findImagesById(id);
      if (existing.length > 0) {
        const record = existing[0];
        for (let i = 1; i < existing.length; i++) this.images.delete(existing[i]);
        if (partial && record.kind === 'label') {
          return this.updateTextRecord(record, options, owner, true);
        }
        if (record.kind === 'label') {
          return this.updateTextRecord(record, options, owner, false);
        }
        for (const extra of this.findImagesById(id)) this.images.delete(extra);
      }
    }
    return this.createTextRecord(options, owner);
  }

  updateTextRecord(record, options, owner, partial = false) {
    const provided = options.provided instanceof Set ? options.provided : null;
    const has = (name) => !partial || !provided || provided.has(name);
    if (!record) return null;
    record.kind = 'label';
    record.id = options.id != null ? String(options.id) : '';
    record.action = options.action || null;
    record.owner = owner;
    if (has('text')) record.text = options.text != null ? String(options.text) : '';
    if (has('font')) record.font = options.font || DEFAULT_TEXT_FONT;
    if (has('size')) {
      record.size = Number.isFinite(options.size) && options.size > 0 ? options.size : DEFAULT_TEXT_SIZE;
    }
    if (has('color')) record.color = options.color || DEFAULT_TEXT_COLOR;
    if (has('stroke-color')) record.strokeColor = options.strokeColor || '#000000';
    if (has('stroke-width')) record.strokeWidth = Number.isFinite(options.strokeWidth) ? options.strokeWidth : 0;
    if (has('stroke-opacity')) {
      record.strokeOpacity = Number.isFinite(options.strokeOpacity) ? options.strokeOpacity : 1;
    }
    if (has('align')) record.align = normalizeTextAlign(options.align);
    if (has('baseline')) record.baseline = normalizeTextBaseline(options.baseline);
    if (has('width')) record.width = Number.isFinite(options.width) ? options.width : 0;
    if (has('lineHeight')) record.lineHeight = Number.isFinite(options.lineHeight) ? options.lineHeight : 0;
    if (has('bold')) record.bold = !!options.bold;
    if (has('italic')) record.italic = !!options.italic;
    if (has('x')) record.x = Number.isFinite(options.x) ? options.x : 0;
    if (has('y')) record.y = Number.isFinite(options.y) ? options.y : 0;
    if (has('opacity')) record.opacity = Number.isFinite(options.opacity) ? options.opacity : 1;
    if (has('rotation')) record.rotation = Number.isFinite(options.rotation) ? options.rotation : 0;
    if (has('scale')) record.scale = Number.isFinite(options.scale) ? options.scale : 1;
    if (has('scaleX')) record.scaleX = Number.isFinite(options.scaleX) ? options.scaleX : 1;
    if (has('scaleY')) record.scaleY = Number.isFinite(options.scaleY) ? options.scaleY : 1;
    if (has('skewX')) record.skewX = Number.isFinite(options.skewX) ? options.skewX : 0;
    if (has('skewY')) record.skewY = Number.isFinite(options.skewY) ? options.skewY : 0;
    if (has('offsetX')) record.offsetX = Number.isFinite(options.offsetX) ? options.offsetX : 0;
    if (has('offsetY')) record.offsetY = Number.isFinite(options.offsetY) ? options.offsetY : 0;
    this.scheduleRender();
    return record;
  }

  setElementProperty(record, property, value) {
    if (!record || !Number.isFinite(value)) return false;
    const allowed = new Set([
      'x', 'y', 'width', 'height', 'size', 'strokeWidth', 'strokeOpacity', 'opacity',
      'rotation', 'scale', 'scaleX', 'scaleY', 'skewX', 'skewY',
      'grayscale', 'sepia', 'blur', 'brightness', 'contrast', 'vignette',
      'offsetX', 'offsetY',
    ]);
    if (!allowed.has(property)) return false;
    record[property] = value;
    this.scheduleRender();
    return true;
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

  removeElementsById(id) {
    const imageCount = this.removeImagesById(id);
    const audioCount = this.removeAudiosById(id);
    const choiceCount = this.removeChoicesById(id);
    return imageCount + audioCount + choiceCount;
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
    for (const record of [...this.choiceRecords]) {
      if (owner == null || record.owner === owner) {
        this.choiceRecords.delete(record);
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

  clearElements() {
    this.clearImages();
    this.clearChoices();
    this.clearAudios();
  }
}

export const movieRuntime = new MovieRuntime();
