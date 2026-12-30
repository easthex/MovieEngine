// MovieActionMusic.js
// 对应 C++ CMovieActionMusic：播放背景音乐，会停止上一首音乐。
// 属性：src、loop、volume、crossfade、begin、end、duration、delay、id。
// begin / end：音频播放区间，begin 为起始秒数，end 为绝对结束秒数（不是持续时长）；
// duration：action 生命周期（与图片/精灵一致），> 0 时等待 duration 后移除并完成，
//           缺省或为 0 时启动后立即完成，不阻塞 clip；
// 音频会在 end、duration 到期、自然结束、clear / remove / stop 中最先发生的时刻停止。

import { MovieAction } from './MovieAction.js?v=20261230060627';
import { readXmlString, readXmlFloat, readXmlBool, formatFloat } from './MovieNode.js?v=20261230060627';
import { movieRuntime } from './MovieRuntime.js?v=20261230060627';

export class MovieActionMusic extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.loop = false;
    this.volume = 1;
    this.crossfade = null;
    this.begin = 0;
    this.end = 0;
    this.duration = 0;
    this.elapsed = 0;
    this.element = null;
    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.loop = readXmlBool(xmlNode, 'loop', false);
      this.volume = readXmlFloat(xmlNode, 'volume', 1);
      if (xmlNode.hasAttribute('crossfade')) {
        this.crossfade = readXmlFloat(xmlNode, 'crossfade', 0);
      }
      this.begin = readXmlFloat(xmlNode, 'begin', 0);
      this.end = readXmlFloat(xmlNode, 'end', 0);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'music';
  }

  onClone() {
    const action = new MovieActionMusic();
    action.src = this.src;
    action.loop = this.loop;
    action.volume = this.volume;
    action.crossfade = this.crossfade;
    action.begin = this.begin;
    action.end = this.end;
    action.duration = this.duration;
    return action;
  }

  reset() {
    this.removeElement();
    this.elapsed = 0;
    super.reset();
  }

  onReady() {
    if (!this.src) return false;
    if (this.end > 0 && this.begin >= this.end) return false;
    return true;
  }

  onStart() {
    this.elapsed = 0;
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    const options = {
      id: this.id,
      action: this,
      src: this.src,
      loop: this.loop,
      volume: this.volume,
      begin: this.begin,
      end: this.end,
      owner,
    };
    if (this.crossfade !== null) options.crossfade = this.crossfade;
    this.element = movieRuntime.playMusic(options);
    if (!(this.duration > 0)) {
      this.complete();
    }
  }

  onUpdate(elapse) {
    if (!(this.duration > 0)) return;
    this.elapsed += elapse;
    if (this.elapsed >= this.duration) {
      this.removeElement();
      this.complete();
    }
  }

  onStop() {
    // duration=0 的持久音乐由 MoviePlayer 在 movie 结束时统一清除。
    if (this.duration > 0) {
      this.removeElement();
    }
  }

  removeElement() {
    if (this.element) {
      // 同 id / 新音乐已替换时，不能误删新的音频记录。
      if (this.element.action === this) {
        movieRuntime.hideAudio(this.element);
      }
      this.element = null;
    }
  }

  toString() {
    let text = `music src="${this.src}" loop="${this.loop ? 'true' : 'false'}"`;
    if (this.volume !== 1) text += ` volume="${formatFloat(this.volume)}"`;
    if (this.crossfade !== null) text += ` crossfade="${formatFloat(this.crossfade)}"`;
    if (this.begin) text += ` begin="${formatFloat(this.begin)}"`;
    if (this.end) text += ` end="${formatFloat(this.end)}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    return this.appendDelayText(text);
  }
}
