// sprite.js
// 序列帧精灵调试页面入口：预加载序列帧 XML 与贴图，逐个播放 / 调试全部动作。
// 支持 URL 参数：?src=assets/sprite_wuchang.xml&anim=attack

import { movieRuntime } from './MovieRuntime.js?v=20261226040438';
import { preloadResources } from './MoviePreloader.js?v=20261226040438';
import { fetchText } from './MovieLoader.js?v=20261226040438';

const els = {
  stage: document.getElementById('sprite-stage'),
  stageHint: document.getElementById('stage-hint'),
  canvas: document.getElementById('stage-canvas'),
  frameStrip: document.getElementById('frame-strip'),
  srcInput: document.getElementById('sprite-src'),
  loadBtn: document.getElementById('load-btn'),
  spriteSelect: document.getElementById('sprite-select'),
  refreshBtn: document.getElementById('refresh-btn'),
  progressBar: document.getElementById('progress-bar'),
  progressText: document.getElementById('progress-text'),
  spriteInfo: document.getElementById('sprite-info'),
  animList: document.getElementById('anim-list'),
  playBtn: document.getElementById('play-btn'),
  replayBtn: document.getElementById('replay-btn'),
  prevFrameBtn: document.getElementById('prev-frame-btn'),
  nextFrameBtn: document.getElementById('next-frame-btn'),
  loopCheck: document.getElementById('loop-check'),
  flipCheck: document.getElementById('flip-check'),
  bgSelect: document.getElementById('bg-select'),
  speedRange: document.getElementById('speed-range'),
  speedVal: document.getElementById('speed-val'),
  scaleRange: document.getElementById('scale-range'),
  scaleVal: document.getElementById('scale-val'),
  statusAnim: document.getElementById('status-anim'),
  statusFrame: document.getElementById('status-frame'),
  statusFps: document.getElementById('status-fps'),
  statusLoop: document.getElementById('status-loop'),
  statusHit: document.getElementById('status-hit'),
  statusState: document.getElementById('status-state'),
  hitFlag: document.getElementById('hit-flag'),
  log: document.getElementById('log'),
  status: document.getElementById('status'),
};

movieRuntime.setCanvas(els.canvas);
movieRuntime.addScene('main');

const STAGE_ANCHOR_X = 480;
const STAGE_ANCHOR_Y = 450;

const THUMB_W = 96;
const THUMB_H = 77;
const THUMB_GAP = 6;
const STRIP_PAD = 6;
const STRIP_LABEL_H = 14;

const state = {
  src: '',
  def: null,
  record: null,
  animation: '',
  paused: false,
  speed: 1,
  scale: 1.6,
  flip: false,
  loopOverride: null,
  hitCount: 0,
  lastHit: '',
  loading: false,
  manifest: [],
  lastStatusKey: '',
  lastStripKey: '',
  hitFlashTimer: 0,
};

function log(message, kind = '') {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const line = document.createElement('div');
  line.className = `log-line${kind ? ` ${kind}` : ''}`;
  line.textContent = `[${time}] ${message}`;
  els.log.appendChild(line);
  while (els.log.children.length > 200) els.log.removeChild(els.log.firstChild);
  els.log.scrollTop = els.log.scrollHeight;
}

function setProgress(percent, text) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  els.progressBar.style.width = `${value}%`;
  els.progressText.textContent = text || `${value}%`;
}

function setControlsEnabled(enabled) {
  for (const btn of [els.playBtn, els.replayBtn, els.prevFrameBtn, els.nextFrameBtn]) {
    btn.disabled = !enabled;
  }
  els.loopCheck.disabled = !enabled;
  els.flipCheck.disabled = !enabled;
  els.speedRange.disabled = !enabled;
  els.scaleRange.disabled = !enabled;
}

// ---- 精灵列表（与 edit.html 的 movie 列表一致：api -> 目录列表 -> json -> 内置） ----
async function fetchSpriteManifestFromApi() {
  const response = await fetch('api/sprites', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('返回格式不是数组');
  return data;
}

async function fetchSpriteManifestFromDirectory() {
  const html = await fetchText('assets/');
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
    const file = `assets/${name}`;
    try {
      const text = await fetchText(file);
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      const root = doc.documentElement;
      const spriteName = root && root.getAttribute ? (root.getAttribute('name') || '') : '';
      return { file, name: spriteName || name.replace(/\.xml$/i, '') };
    } catch (err) {
      return { file, name: name.replace(/\.xml$/i, '') };
    }
  }));
  return entries;
}

async function fetchSpriteManifestFromJson() {
  const text = await fetchText('assets/sprites.json');
  const data = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error('返回格式不是数组');
  return data;
}

function fillSpriteSelect() {
  els.spriteSelect.innerHTML = '';
  for (const entry of state.manifest) {
    const option = document.createElement('option');
    option.value = entry.file;
    option.textContent = entry.name && entry.name !== entry.file
      ? `${entry.name} - ${entry.file}`
      : entry.file;
    els.spriteSelect.appendChild(option);
  }
}

async function loadSpriteManifest() {
  const loaders = [
    ['api', fetchSpriteManifestFromApi],
    ['目录列表', fetchSpriteManifestFromDirectory],
    ['sprites.json', fetchSpriteManifestFromJson],
  ];
  let list = null;
  for (const [label, loader] of loaders) {
    try {
      list = await loader();
      if (label !== 'api') console.warn(`[sprite] 使用${label}方式加载精灵列表`);
      break;
    } catch (err) {
      console.warn(`[sprite] 通过${label}加载精灵列表失败:`, err.message);
    }
  }
  if (!list || list.length === 0) {
    console.warn('[sprite] 无法加载精灵列表，使用内置列表');
    list = [{ file: 'assets/sprite_wuchang.xml', name: '无常' }];
  }
  state.manifest = list
    .map((entry) => ({
      file: String(entry.file || entry.src || '').trim(),
      name: String(entry.name || ''),
    }))
    .filter((entry) => entry.file);

  // URL 指定的 src 不在列表时追加到下拉框
  const params = new URLSearchParams(location.search);
  const wanted = params.get('src');
  if (wanted && !state.manifest.some((entry) => entry.file === wanted)) {
    state.manifest.push({ file: wanted, name: wanted.split('/').pop() });
  }
  fillSpriteSelect();
  if (wanted) els.spriteSelect.value = wanted;
  if (!els.spriteSelect.value && state.manifest.length > 0) {
    els.spriteSelect.value = state.manifest[0].file;
  }
  log(`已加载 ${state.manifest.length} 个精灵`);
}

function escapeText(value) {
  return String(value);
}

function buildAnimList() {
  els.animList.innerHTML = '';
  const def = state.def;
  if (!def) return;
  for (const name of def.animationNames()) {
    const anim = def.animations.get(name);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anim-btn';
    btn.dataset.anim = name;

    const title = document.createElement('span');
    title.className = 'anim-name';
    title.textContent = escapeText(name);
    const meta = document.createElement('span');
    meta.className = 'anim-meta';
    const parts = [`${anim.frames.length}帧`, `${anim.fps}fps`];
    parts.push(anim.loop ? '循环' : '单次');
    if (anim.hitFrame >= 0) parts.push(`hit@${anim.hitFrame}`);
    meta.textContent = parts.join(' · ');

    btn.appendChild(title);
    btn.appendChild(meta);
    btn.addEventListener('click', () => playAnimation(name));
    els.animList.appendChild(btn);
  }
}

function updateAnimButtons() {
  for (const btn of els.animList.querySelectorAll('.anim-btn')) {
    btn.classList.toggle('active', btn.dataset.anim === state.animation);
  }
}

function playAnimation(name) {
  const def = state.def;
  if (!def) return;
  const anim = def.getAnimation(name);
  if (!anim) return;
  state.animation = anim.name;
  const loop = state.loopOverride === null ? anim.loop : state.loopOverride;

  if (!state.record) {
    state.record = movieRuntime.showSprite({
      id: 'preview',
      src: state.src,
      def,
      x: STAGE_ANCHOR_X,
      y: STAGE_ANCHOR_Y,
      animation: anim.name,
      scale: state.scale,
      flipX: state.flip,
      loop,
    }, null);
    if (!state.record) {
      log(`无法创建精灵记录: ${anim.name}`, 'error');
      return;
    }
  } else {
    state.record.x = STAGE_ANCHOR_X;
    state.record.y = STAGE_ANCHOR_Y;
    state.record.scale = state.scale;
    state.record.flipX = state.flip;
    movieRuntime.setSpriteAnimation(state.record, anim.name, { loop });
  }

  state.paused = false;
  state.hitCount = 0;
  state.lastHit = '';
  els.loopCheck.checked = loop;
  els.hitFlag.classList.remove('on');
  els.hitFlag.textContent = '命中帧未触发';
  els.stageHint.style.display = 'none';
  updatePlayBtn();
  updateAnimButtons();
  buildFrameStrip();
  updateStatus(true);
  movieRuntime.scheduleRender();
}

function updatePlayBtn() {
  els.playBtn.textContent = state.paused ? '继续' : '暂停';
}

function togglePlay() {
  if (!state.record) return;
  if (state.record.finished) {
    playAnimation(state.animation);
    return;
  }
  state.paused = !state.paused;
  updatePlayBtn();
  updateStatus(true);
}

function replay() {
  if (!state.record) return;
  playAnimation(state.animation);
}

function jumpToFrame(index) {
  const record = state.record;
  if (!record || !record.frames || record.frames.length === 0) return;
  const max = record.frames.length - 1;
  const target = Math.max(0, Math.min(max, index));
  record.frameIndex = target;
  record.frameTime = 0;
  record.finished = !record.loop && target >= max;
  movieRuntime.scheduleRender();
  updateStatus(true);
}

function stepFrame(delta) {
  if (!state.record) return;
  state.paused = true;
  updatePlayBtn();
  jumpToFrame(state.record.frameIndex + delta);
}

function stripMetrics(count) {
  return {
    width: STRIP_PAD * 2 + count * THUMB_W + Math.max(0, count - 1) * THUMB_GAP,
    height: STRIP_PAD + THUMB_H + STRIP_LABEL_H + STRIP_PAD,
  };
}

function buildFrameStrip() {
  const record = state.record;
  const strip = els.frameStrip;
  if (!record || !record.frames || record.frames.length === 0) {
    strip.width = 300;
    strip.height = 90;
    strip.getContext('2d').clearRect(0, 0, strip.width, strip.height);
    state.lastStripKey = '';
    return;
  }
  const { width, height } = stripMetrics(record.frames.length);
  strip.width = width;
  strip.height = height;
  strip.style.width = `${width}px`;
  strip.style.height = `${height}px`;
  state.lastStripKey = '';
  drawFrameStrip();
}

function drawFrameStrip() {
  const record = state.record;
  const def = state.def;
  if (!record || !def) return;
  const key = `${state.animation}:${record.frameIndex}:${record.loop ? 1 : 0}:${record.frames.length}`;
  if (key === state.lastStripKey) return;
  state.lastStripKey = key;

  const strip = els.frameStrip;
  const ctx = strip.getContext('2d');
  ctx.clearRect(0, 0, strip.width, strip.height);
  ctx.fillStyle = '#151920';
  ctx.fillRect(0, 0, strip.width, strip.height);

  const img = movieRuntime.loadImage(def.textureSrc);
  const drawable = img && img.complete && img.naturalWidth > 0;
  if (!drawable && img) {
    img.addEventListener('load', () => {
      state.lastStripKey = '';
      drawFrameStrip();
    }, { once: true });
  }

  record.frames.forEach((frame, i) => {
    const x = STRIP_PAD + i * (THUMB_W + THUMB_GAP);
    const y = STRIP_PAD;
    const active = i === record.frameIndex;
    ctx.fillStyle = '#0f1217';
    ctx.fillRect(x, y, THUMB_W, THUMB_H);
    if (drawable) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        img, frame.x, frame.y, frame.width, frame.height,
        x, y, THUMB_W, THUMB_H,
      );
    }
    ctx.strokeStyle = active ? '#4da3ff' : '#2a303b';
    ctx.lineWidth = active ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, THUMB_W - 1, THUMB_H - 1);

    ctx.fillStyle = active ? '#4da3ff' : '#8e99a8';
    ctx.font = '10px monospace';
    const label = `${i} ${frame.name || ''}`.trim();
    ctx.fillText(label.length > 15 ? `${label.slice(0, 15)}…` : label, x + 2, y + THUMB_H + 11);
  });
}

function frameNameAt(record, index) {
  const frame = record.frames[index];
  return frame && frame.name ? frame.name : `#${index}`;
}

function updateStatus(force = false) {
  const record = state.record;
  const def = state.def;
  if (!record || !def) return;
  const anim = def.getAnimation(record.animation);
  const loopText = record.loop ? '是' : '否';
  const stateText = record.finished
    ? '已结束（停在最后一帧）'
    : state.paused
      ? '暂停'
      : '播放中';
  const key = [
    record.animation, record.frameIndex, record.loop ? 1 : 0, record.finished ? 1 : 0,
    state.paused ? 1 : 0, state.hitCount, state.speed, state.scale, state.flip ? 1 : 0,
  ].join('|');
  if (!force && key === state.lastStatusKey) return;
  state.lastStatusKey = key;

  els.statusAnim.textContent = record.animation;
  els.statusFrame.textContent =
    `${record.frameIndex + 1}/${record.frames.length} (${frameNameAt(record, record.frameIndex)})`;
  els.statusFps.textContent = `${record.fps}`;
  els.statusLoop.textContent = loopText;
  els.statusHit.textContent =
    record.hitFrame >= 0 ? `第 ${record.hitFrame} 帧（${record.hitFrame + 1}）` : '无';
  els.statusState.textContent = stateText;
  els.status.textContent = `当前精灵: ${def.name || def.src} · 动作 ${record.animation}`;

  if (record.hitFrame >= 0) {
    els.hitFlag.textContent = record.hitFired
      ? `命中帧已触发 (${record.animation}@${record.hitFrame})`
      : '命中帧未触发';
    els.hitFlag.classList.toggle('on', !!record.hitFired);
  } else {
    els.hitFlag.textContent = '该动作无命中帧';
    els.hitFlag.classList.remove('on');
  }

  drawFrameStrip();
}

function flashHit(detail) {
  els.hitFlag.classList.add('on');
  els.hitFlag.textContent = `命中帧触发: ${detail.animation} frameIndex=${detail.frameIndex}`;
  if (state.hitFlashTimer) clearTimeout(state.hitFlashTimer);
  state.hitFlashTimer = setTimeout(() => {
    els.hitFlag.classList.remove('on');
    updateStatus(true);
  }, 600);
}

async function loadSprite(src) {
  const path = String(src || '').trim();
  if (!path || state.loading) return;
  state.loading = true;
  els.spriteSelect.disabled = true;
  els.refreshBtn.disabled = true;
  state.lastStatusKey = '';
  setProgress(0, '0%');

  if (state.record) {
    movieRuntime.hideImage(state.record);
    state.record = null;
  }
  state.def = null;
  state.animation = '';
  state.loopOverride = null;
  els.animList.innerHTML = '';
  els.stageHint.style.display = '';
  els.stageHint.textContent = '正在加载序列帧...';
  els.spriteInfo.textContent = `正在加载 ${path} ...`;
  log(`开始加载序列帧: ${path}`);

  try {
    const result = await preloadResources([{ src: path, type: 'sprite' }], (info) => {
      setProgress(info.percent, `${info.percent}%`);
    });
    if (result.failed.length > 0) {
      throw new Error(`资源预加载失败: ${path}`);
    }
    const def = movieRuntime.getSpriteDef(path);
    if (!def) throw new Error(`未解析到序列帧描述: ${path}`);
    if (def.animations.size === 0) throw new Error(`序列帧没有可用动作: ${path}`);

    state.src = path;
    state.def = def;
    state.scale = parseFloat(els.scaleRange.value) || 1.6;
    state.flip = els.flipCheck.checked;

    let totalFrames = 0;
    for (const anim of def.animations.values()) totalFrames += anim.frames.length;
    els.spriteInfo.textContent =
      `${def.name || path} · 贴图 ${def.textureSrc} · 单帧 ${def.frameWidth}×${def.frameHeight} · ` +
      `锚点 (${def.anchorX}, ${def.anchorY}) · ${def.animations.size} 个动作 / ${totalFrames} 帧`;
    setProgress(100, '100%');

    buildAnimList();
    setControlsEnabled(true);

    const params = new URLSearchParams(location.search);
    const wanted = params.get('anim');
    const initial = wanted && def.animations.has(wanted) ? wanted : def.defaultAnimation;
    playAnimation(initial);
    log(`加载完成: ${def.animationNames().join(' / ')}`, 'ok');
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    els.spriteInfo.textContent = `加载失败: ${message}`;
    els.stageHint.textContent = '加载失败';
    log(`加载失败: ${message}`, 'error');
    setControlsEnabled(false);
    console.error(err);
  } finally {
    state.loading = false;
    els.spriteSelect.disabled = false;
    els.refreshBtn.disabled = false;
  }
}

async function refreshManifest() {
  if (state.loading) return;
  els.refreshBtn.disabled = true;
  const previous = els.spriteSelect.value;
  await loadSpriteManifest();
  if (previous && state.manifest.some((entry) => entry.file === previous)) {
    els.spriteSelect.value = previous;
  }
  els.refreshBtn.disabled = false;
  const target = els.spriteSelect.value;
  if (target && target !== state.src) loadSprite(target);
}

// ---- 事件绑定 ----
els.spriteSelect.addEventListener('change', () => loadSprite(els.spriteSelect.value));
els.refreshBtn.addEventListener('click', refreshManifest);
els.playBtn.addEventListener('click', togglePlay);
els.replayBtn.addEventListener('click', replay);
els.prevFrameBtn.addEventListener('click', () => stepFrame(-1));
els.nextFrameBtn.addEventListener('click', () => stepFrame(1));

els.loopCheck.addEventListener('change', () => {
  state.loopOverride = els.loopCheck.checked;
  const record = state.record;
  if (record) {
    record.loop = state.loopOverride;
    if (record.loop) record.finished = false;
    updateStatus(true);
    movieRuntime.scheduleRender();
  }
});

els.flipCheck.addEventListener('change', () => {
  state.flip = els.flipCheck.checked;
  if (state.record) {
    state.record.flipX = state.flip;
    movieRuntime.scheduleRender();
  }
  updateStatus(true);
});

els.bgSelect.addEventListener('change', () => {
  els.stage.dataset.bg = els.bgSelect.value;
});

els.speedRange.addEventListener('input', () => {
  state.speed = parseFloat(els.speedRange.value) || 1;
  els.speedVal.textContent = `${state.speed.toFixed(2)}x`;
});

els.scaleRange.addEventListener('input', () => {
  state.scale = parseFloat(els.scaleRange.value) || 1;
  els.scaleVal.textContent = `${state.scale.toFixed(1)}`;
  if (state.record) {
    state.record.scale = state.scale;
    movieRuntime.scheduleRender();
  }
  updateStatus(true);
});

els.frameStrip.addEventListener('click', (event) => {
  const record = state.record;
  if (!record || !record.frames || record.frames.length === 0) return;
  const rect = els.frameStrip.getBoundingClientRect();
  if (rect.width <= 0) return;
  const x = (event.clientX - rect.left) * (els.frameStrip.width / rect.width);
  const index = Math.floor((x - STRIP_PAD) / (THUMB_W + THUMB_GAP));
  jumpToFrame(index);
});

els.canvas.addEventListener('sprite-hit', (event) => {
  const detail = event.detail || {};
  state.hitCount++;
  state.lastHit = `${detail.animation}@${detail.frameIndex}`;
  flashHit(detail);
  log(`命中帧触发: ${detail.animation} frameIndex=${detail.frameIndex}（第 ${detail.frameIndex + 1} 帧）`, 'hit');
});

// ---- 播放循环 ----
let lastTime = performance.now();
function tick(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (!state.paused && state.record) {
    movieRuntime.updateSprites(dt * state.speed);
  }
  updateStatus();
  requestAnimationFrame(tick);
}

// ---- 初始化 ----
els.speedVal.textContent = `${state.speed.toFixed(2)}x`;
els.scaleVal.textContent = `${state.scale.toFixed(1)}`;
setControlsEnabled(false);
requestAnimationFrame(tick);
(async () => {
  await loadSpriteManifest();
  const target = els.spriteSelect.value;
  if (target) loadSprite(target);
  else els.spriteInfo.textContent = '没有可用的序列帧 XML。';
})();
