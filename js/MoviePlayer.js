// MoviePlayer.js
// 对应 C++ EntityMovie.cpp 中的 CEntityMovie：
// - 当前 movie 顺序执行
// - 非 concurrent 的 movie 进入等待队列
// - concurrent 的 movie 与当前 movie 并发执行
// - movie 完成后触发回调，并继续执行下一个等待的 movie

import { movieRuntime } from './MovieRuntime.js?v=20261224032019';

export class MoviePlayer {
  constructor(runtime = movieRuntime) {
    this.runtime = runtime;
    this.currentMovie = null;
    this.waitingMovies = [];
    this.concurrentMovies = [];
    this.paused = false;
    this.completedCallback = null;

    this.running = false;
    this.rafId = 0;
    this.lastTime = 0;
    this.tick = this.tick.bind(this);
  }

  setCompletedCallback(callback) {
    this.completedCallback = callback;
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
    // 并发 movie
    for (let i = 0; i < this.concurrentMovies.length;) {
      const movie = this.concurrentMovies[i];
      if (!movie.isCompleted()) {
        movie.update(elapse);
        i++;
      } else {
        this.concurrentMovies.splice(i, 1);
        this.runtime.clearImagesFor(movie);
      }
    }

    if (this.paused) return;

    if (this.currentMovie && !this.currentMovie.isCompleted() && !this.currentMovie.isSkipped()) {
      this.currentMovie.update(elapse);
      return;
    }

    if (this.currentMovie) {
      const movie = this.currentMovie;
      this.runtime.clearImagesFor(movie);
      if (this.completedCallback) {
        this.completedCallback(movie);
      }
      this.currentMovie = null;
    }

    if (this.waitingMovies.length > 0) {
      this.currentMovie = this.waitingMovies.shift();
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stopLoop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  tick(now) {
    if (!this.running) return;
    let elapse = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!Number.isFinite(elapse) || elapse < 0) elapse = 0;
    // 切后台或卡顿时限制单帧步长，避免瞬间跳过大量内容
    if (elapse > 0.25) elapse = 0.25;
    this.update(elapse);
    this.rafId = requestAnimationFrame(this.tick);
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
    this.lastTime = performance.now();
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
  }

  // 对应 CEntityMovie::Reset
  reset() {
    this.stop();
    this.paused = false;
    this.runtime.clearImages();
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
