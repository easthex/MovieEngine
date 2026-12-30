// MovieRecorder.js
// 将舞台 Canvas 画面与 movie 音频实时录制为视频文件（WebM / MP4，取决于浏览器支持）。
// 录制分辨率固定为舞台逻辑分辨率（默认 960×540），与页面缩放无关。

export function isRecordingSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

function pickMimeType(hasAudio) {
  const withAudio = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=h264,aac',
    'video/mp4',
  ];
  const withoutAudio = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=h264',
    'video/mp4',
  ];
  const candidates = hasAudio ? withAudio : withoutAudio;
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class MovieRecorder {
  constructor(runtime, stageCanvas, options = {}) {
    this.runtime = runtime;
    this.stageCanvas = stageCanvas;
    this.width = Math.max(1, Math.round(options.width || (runtime && runtime.logicalWidth) || 960));
    this.height = Math.max(1, Math.round(options.height || (runtime && runtime.logicalHeight) || 540));
    this.fps = options.fps > 0 ? options.fps : 30;
    this.bitrate = options.bitrate > 0 ? options.bitrate : 12000000;

    this.exportCanvas = null;
    this.exportCtx = null;
    this.drawRaf = 0;
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.mimeType = '';
    this.audioContext = null;
    this.audioDestination = null;
    this.audioSilence = null;
    this.recording = false;
    this.cancelled = false;
    this.error = null;
    this._stopPromise = null;
    this._finishResolve = null;
  }

  async start() {
    if (this.recording) return;
    if (!isRecordingSupported()) {
      throw new Error('当前浏览器不支持 MediaRecorder 或 canvas.captureStream');
    }

    this.cancelled = false;
    this.error = null;
    this.chunks = [];

    this.exportCanvas = document.createElement('canvas');
    this.exportCanvas.width = this.width;
    this.exportCanvas.height = this.height;
    this.exportCtx = this.exportCanvas.getContext('2d');
    this.drawFrame();

    const hasAudio = await this.setupAudio();
    if (this.cancelled) {
      this.teardown();
      return;
    }
    const stream = this.exportCanvas.captureStream(this.fps);
    if (hasAudio && this.audioDestination) {
      const audioTrack = this.audioDestination.stream.getAudioTracks()[0];
      if (audioTrack) stream.addTrack(audioTrack);
    }
    this.stream = stream;

    const mimeType = pickMimeType(hasAudio);
    let recorder = null;
    try {
      const options = { videoBitsPerSecond: this.bitrate, audioBitsPerSecond: 128000 };
      if (mimeType) options.mimeType = mimeType;
      recorder = new MediaRecorder(stream, options);
    } catch (err) {
      try {
        recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      } catch (fallbackErr) {
        this.teardown();
        throw fallbackErr;
      }
    }

    this.mediaRecorder = recorder;
    this.mimeType = recorder.mimeType || mimeType || 'video/webm';

    recorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    });
    recorder.addEventListener('error', (event) => {
      this.error = (event && event.error) || new Error('MediaRecorder 录制出错');
      this.cancelled = true;
      this.recording = false;
      this.stopDrawLoop();
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch (err) {
        // ignore
      }
    });
    recorder.addEventListener('stop', () => this.handleStop());

    recorder.start(200);
    this.recording = true;
    this.startDrawLoop();
  }

  stop() {
    if (this._stopPromise) return this._stopPromise;
    if (!this.mediaRecorder) {
      this.teardown();
      return Promise.resolve(null);
    }
    this.recording = false;
    this.stopDrawLoop();
    this._stopPromise = new Promise((resolve) => {
      this._finishResolve = resolve;
    });
    try {
      if (this.mediaRecorder.state === 'inactive') {
        this.handleStop();
      } else {
        this.mediaRecorder.stop();
      }
    } catch (err) {
      this.handleStop();
    }
    return this._stopPromise;
  }

  cancel() {
    this.cancelled = true;
    return this.stop();
  }

  handleStop() {
    const resolve = this._finishResolve;
    this._finishResolve = null;
    const blob = this.cancelled
      ? null
      : new Blob(this.chunks, { type: this.mimeType || 'video/webm' });
    this.teardown();
    this._stopPromise = null;
    if (resolve) resolve(blob);
  }

  teardown() {
    this.stopDrawLoop();
    this.teardownAudio();
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch (err) {
          // ignore
        }
      }
    }
    this.stream = null;
    this.mediaRecorder = null;
    this.exportCanvas = null;
    this.exportCtx = null;
  }

  async setupAudio() {
    if (!this.runtime || typeof this.runtime.setAudioCapture !== 'function') {
      return false;
    }
    try {
      const ctx = typeof this.runtime.ensureAudioContext === 'function'
        ? this.runtime.ensureAudioContext()
        : null;
      if (!ctx) return false;
      this.audioContext = ctx;
      if (this.audioContext.state === 'suspended' && typeof this.audioContext.resume === 'function') {
        await this.audioContext.resume();
      }
      this.audioDestination = this.audioContext.createMediaStreamDestination();
      // 接入一个静音源，保证没有任何音频的 movie 也能持续产生音频帧，
      // 否则 Chromium 的 MediaRecorder 可能因音频轨无数据而无法写出视频分片。
      if (typeof this.audioContext.createConstantSource === 'function') {
        const silence = this.audioContext.createConstantSource();
        silence.offset.value = 0;
        silence.connect(this.audioDestination);
        silence.start();
        this.audioSilence = silence;
      } else {
        const silence = this.audioContext.createOscillator();
        const gain = this.audioContext.createGain();
        gain.gain.value = 0;
        silence.connect(gain);
        gain.connect(this.audioDestination);
        silence.start();
        this.audioSilence = silence;
      }
      this.runtime.setAudioCapture(this.audioContext, this.audioDestination);
      return true;
    } catch (err) {
      console.warn('[MovieRecorder] 初始化音频录制失败，将仅录制画面:', err);
      this.teardownAudio();
      return false;
    }
  }

  teardownAudio() {
    if (this.runtime && typeof this.runtime.clearAudioCapture === 'function') {
      this.runtime.clearAudioCapture();
    }
    if (this.audioSilence) {
      try {
        this.audioSilence.stop();
      } catch (err) {
        // ignore
      }
      try {
        this.audioSilence.disconnect();
      } catch (err) {
        // ignore
      }
      this.audioSilence = null;
    }
    // AudioContext 由 MovieRuntime / MovieClock 共享，录制结束时不能 close。
    this.audioContext = null;
    this.audioDestination = null;
  }

  startDrawLoop() {
    if (this.drawRaf) return;
    const loop = () => {
      this.drawRaf = 0;
      if (!this.recording) return;
      this.drawFrame();
      this.drawRaf = requestAnimationFrame(loop);
    };
    this.drawRaf = requestAnimationFrame(loop);
  }

  stopDrawLoop() {
    if (this.drawRaf) {
      cancelAnimationFrame(this.drawRaf);
      this.drawRaf = 0;
    }
  }

  drawFrame() {
    const ctx = this.exportCtx;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';

    // 与舞台 CSS 背景近似的渐变，保证导出的视频不是透明/黑底
    const cx = w * 0.5;
    const cy = h * 0.4;
    const radius = Math.max(w, h) * 0.75;
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, '#2b3444');
    gradient.addColorStop(0.7, '#10131a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    // 直接按导出分辨率重绘场景，避免放大低分辨率的页面 Canvas。
    if (this.runtime && typeof this.runtime.renderScene === 'function') {
      this.runtime.renderScene(ctx, w, h, { clear: false });
      return;
    }
    if (this.stageCanvas && this.stageCanvas.width > 0 && this.stageCanvas.height > 0) {
      ctx.drawImage(this.stageCanvas, 0, 0, w, h);
    }
  }
}
