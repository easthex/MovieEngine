// MoviePlayer.js
// 对应 C++ EntityMovie.cpp 中的 CEntityMovie：
// - 当前 movie 顺序执行
// - 非 concurrent 的 movie 进入等待队列
// - concurrent 的 movie 与当前 movie 并发执行
// - movie 完成后触发回调，并继续执行下一个等待的 movie

import { movieRuntime } from './MovieRuntime.js?v=20270101015127';

export class MoviePlayer {
  constructor(runtime = movieRuntime) {
    this.runtime = runtime;
    this.currentMovie = null;
    this.waitingMovies = [];
    this.concurrentMovies = [];
    this.paused = false;
    this.completedCallback = null;
    this.movieResolver = null;

    this.running = false;
    this.rafId = 0;
    this.lastTime = 0;
    this.tick = this.tick.bind(this);

    // 接收 MovieActionChoice / MovieActionJump 的跳转请求
    if (this.runtime && typeof this.runtime.setJumpHandler === 'function') {
      this.runtime.setJumpHandler((payload) => this.handleJump(payload));
    }
  }

  setCompletedCallback(callback) {
    this.completedCallback = callback;
  }

  // 解析跳转目标 movie：ref -> MovieInfo（由页面提供的已加载缓存）
  setMovieResolver(resolver) {
    this.movieResolver = typeof resolver === 'function' ? resolver : null;
  }

  handleJump(payload) {
    if (!payload) return false;
    const movie = payload.movie || '';
    const clip = payload.clip || '';
    // movie 和 clip 同时存在时优先执行 movie
    if (movie) return this.jumpToMovie(movie);
    if (clip) return this.jumpToClip(clip);
    return false;
  }

  // 中断当前 movie，直接执行新的 movie
  jumpToMovie(movieRef) {
    const ref = String(movieRef || '');
    if (!ref) return false;
    const source = this.movieResolver ? this.movieResolver(ref) : null;
    if (!source) {
      console.warn(`[MoviePlayer] 找不到跳转目标 movie: ${ref}`);
      return false;
    }

    // 停止当前 movie；场景元素保留，由 MovieActionRemove 显式删除
    if (this.currentMovie) {
      const oldMovie = this.currentMovie;
      oldMovie.stop();
      this.currentMovie = null;
    }
    for (const waiting of this.waitingMovies) {
      waiting.stop();
    }
    this.waitingMovies = [];

    const movie = source.clone();
    if (movie.isConcurrent()) {
      this.concurrentMovies.push(movie);
    } else {
      this.currentMovie = movie;
    }
    if (this.paused && this.runtime && typeof this.runtime.resumeAudio === 'function') {
      this.runtime.resumeAudio();
    }
    this.paused = false;
    if (!this.running) this.start();
    return true;
  }

  // 在 movie 启动前定位起始 clip：优先按 clip id，其次按 1 开始的序号（0 也表示第一个）。
  applyStartClip(movie, clipRef) {
    if (!movie || !Array.isArray(movie.clips) || movie.clips.length === 0) return false;
    const key = String(clipRef || '').trim();
    if (!key) return false;
    let index = movie.clips.findIndex((clip) => String(clip.id) === key);
    if (index < 0 && /^\d+$/.test(key)) {
      const num = parseInt(key, 10);
      if (num === 0) index = 0;
      else if (num >= 1 && num <= movie.clips.length) index = num - 1;
    }
    if (index < 0) {
      console.warn(`[MoviePlayer] movie ${movie.id} 中找不到起始 clip: ${key}`);
      return false;
    }
    movie.clipIdx = index;
    movie.started = false;
    movie.completed = false;
    movie.skipped = false;
    return true;
  }

  // 自动结束当前 clip，跳转到当前 movie 下指定 id 的 clip
  jumpToClip(clipId) {
    const id = String(clipId || '');
    const movie = this.currentMovie;
    if (!id || !movie) {
      console.warn(`[MoviePlayer] 无法跳转 clip: ${id}`);
      return false;
    }
    const targetIndex = movie.clips.findIndex((clip) => String(clip.id) === id);
    if (targetIndex < 0) {
      console.warn(`[MoviePlayer] movie ${movie.id} 中找不到 clip id: ${id}`);
      return false;
    }

    const currentClip = movie.clips[movie.clipIdx];
    if (currentClip && !currentClip.isCompleted()) {
      currentClip.stop();
    }

    // 从目标 clip 开始重置，保证跳回已经执行过的 clip 时能重新播放
    for (let i = targetIndex; i < movie.clips.length; i++) {
      movie.clips[i].reset();
    }
    movie.clipIdx = targetIndex;
    movie.started = true;
    movie.completed = false;
    movie.skipped = false;
    return true;
  }

  currentMovieRef() {
    return this.currentMovie;
  }

  waitingMoviesRef() {
    return this.waitingMovies;
  }

  concurrentMoviesRef() {
    return this.concurrentMovies;
  }

  pushMovie(movie) {
    if (!movie) return;
    for (const clip of movie.clips) {
      clip.distinctActions();
    }
    if (movie.isConcurrent()) {
      this.concurrentMovies.push(movie);
    } else if (!this.currentMovie) {
      this.currentMovie = movie;
    } else {
      this.waitingMovies.push(movie);
    }
  }

  update(elapse) {
    if (this.paused) return;

    // 并发 movie
    for (let i = 0; i < this.concurrentMovies.length;) {
      const movie = this.concurrentMovies[i];
      if (!movie.isCompleted()) {
        movie.update(elapse);
        i++;
      } else {
        this.concurrentMovies.splice(i, 1);
      }
    }

    // 推进序列帧精灵动画（与 action 是否已完成无关，停在最后一帧的非循环精灵会自动停下）
    if (this.runtime && typeof this.runtime.updateSprites === 'function') {
      this.runtime.updateSprites(elapse);
    }

    if (this.currentMovie && !this.currentMovie.isCompleted() && !this.currentMovie.isSkipped()) {
      this.currentMovie.update(elapse);
      return;
    }

    if (this.currentMovie) {
      const movie = this.currentMovie;
      // movie 正常结束后保留场景元素，不自动清除图片
      if (this.completedCallback) {
        this.completedCallback(movie);
      }
      this.currentMovie = null;
    }

    if (this.waitingMovies.length > 0) {
      this.currentMovie = this.waitingMovies.shift();
    }
  }

  clockTime() {
    const clock = this.runtime && this.runtime.clock;
    if (clock && typeof clock.now === 'function') return clock.now();
    return performance.now() / 1000;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = this.clockTime();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stopLoop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  tick() {
    if (!this.running) return;
    const now = this.clockTime();
    let elapse = now - this.lastTime;
    this.lastTime = now;
    if (!Number.isFinite(elapse) || elapse < 0) elapse = 0;
    this.update(elapse);
    this.rafId = requestAnimationFrame(this.tick);
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    if (this.runtime && typeof this.runtime.pauseAudio === 'function') {
      this.runtime.pauseAudio();
    }
  }

  resume() {
    this.paused = false;
    if (this.runtime && typeof this.runtime.resumeAudio === 'function') {
      this.runtime.resumeAudio();
    }
    this.lastTime = this.clockTime();
  }

  togglePause() {
    if (this.paused) this.resume();
    else this.pause();
    return this.paused;
  }

  // 对应 CEntityMovie::Stop：停止当前和并发 movie，清空等待队列
  stop() {
    this.paused = false;
    if (this.currentMovie) {
      this.currentMovie.stop();
      this.runtime.clearImagesFor(this.currentMovie);
      this.currentMovie = null;
    }
    for (const movie of this.concurrentMovies) {
      movie.stop();
      this.runtime.clearImagesFor(movie);
    }
    this.concurrentMovies = [];
    this.waitingMovies = [];
    this.runtime.stopMusic();
    this.runtime.stopSounds();
    if (typeof this.runtime.clearAudioPause === 'function') {
      this.runtime.clearAudioPause();
    }
  }

  // 对应 CEntityMovie::Reset
  reset() {
    this.stop();
    this.paused = false;
    if (typeof this.runtime.clearElements === 'function') {
      this.runtime.clearElements();
    } else {
      this.runtime.clearImages();
    }
  }

  // 跳过当前 movie（下一个 update 时进入等待队列的下一个）
  skip() {
    if (this.currentMovie && !this.currentMovie.isCompleted()) {
      this.currentMovie.skip();
    }
  }

  isBusy() {
    return !!this.currentMovie || this.waitingMovies.length > 0;
  }
}
