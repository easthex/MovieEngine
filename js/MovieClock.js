// MovieClock.js
// 统一主时钟：优先使用 AudioContext.currentTime（与 Web Audio 音频共用同一时钟），
// 没有 AudioContext 或尚未被用户手势唤醒时回退到 performance.now()，并保持切换时连续。

export class MovieClock {
  constructor() {
    this.audioContext = null;
    this.paused = false;
    this.pausedClock = 0;
    this.anchored = false;
    this.anchorSource = 0;
    this.anchorClock = 0;
    this.lastSourceKind = '';
    this.lastClock = 0;
  }

  ensureAudioContext() {
    if (this.audioContext) return this.audioContext;
    if (typeof window === 'undefined') return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      this.audioContext = new AudioContextClass();
    } catch (err) {
      console.warn('[MovieClock] 创建 AudioContext 失败:', err);
      this.audioContext = null;
    }
    return this.audioContext;
  }

  sourceTime() {
    const ctx = this.audioContext;
    if (ctx && ctx.state === 'running') {
      return { kind: 'audio', time: ctx.currentTime };
    }
    return { kind: 'performance', time: performance.now() / 1000 };
  }

  now() {
    if (this.paused) return this.pausedClock;
    const source = this.sourceTime();
    if (!this.anchored || source.kind !== this.lastSourceKind) {
      this.anchorSource = source.time;
      this.anchorClock = this.lastClock;
      this.lastSourceKind = source.kind;
      this.anchored = true;
    }
    const value = this.anchorClock + (source.time - this.anchorSource);
    this.lastClock = value;
    return value;
  }

  pause() {
    if (this.paused) return;
    this.pausedClock = this.now();
    this.paused = true;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    const source = this.sourceTime();
    this.anchorSource = source.time;
    this.anchorClock = this.pausedClock;
    this.lastSourceKind = source.kind;
    this.anchored = true;
    this.lastClock = this.pausedClock;
  }
}
