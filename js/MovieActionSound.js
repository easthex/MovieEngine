// MovieActionSound.js
// 对应 C++ CMovieActionSound：播放一次音效。
// 属性：src、volume、begin、end、duration、delay、id。
// begin / end：音频播放区间，begin 为起始秒数，end 为绝对结束秒数（不是持续时长）；
// duration：action 生命周期（与图片/精灵一致），> 0 时等待 duration 后移除并完成，
//           缺省或为 0 时播放后立即完成，不阻塞 clip；
// 音频会在 end、duration 到期、自然结束、clear / remove / stop 中最先发生的时刻停止。

import { MovieAction } from './MovieAction.js?v=20261230020813';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261230020813';
import { movieRuntime } from './MovieRuntime.js?v=20261230020813';

export class MovieActionSound extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.volume = 1;
    this.begin = 0;
    this.end = 0;
    this.duration = 0;
    this.elapsed = 0;
    this.element = null;
    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.volume = readXmlFloat(xmlNode, 'volume', 1);
      this.begin = readXmlFloat(xmlNode, 'begin', 0);
      this.end = readXmlFloat(xmlNode, 'end', 0);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'sound';
  }

  onClone() {
    const action = new MovieActionSound();
    action.src = this.src;
    action.volume = this.volume;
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
    this.element = movieRuntime.playSound({
      id: this.id,
      action: this,
      src: this.src,
      volume: this.volume,
      begin: this.begin,
      end: this.end,
      owner,
    });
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
    // duration=0 的持久音效由 MoviePlayer 在 movie 结束时统一清除。
    if (this.duration > 0) {
      this.removeElement();
    }
  }

  removeElement() {
    if (this.element) {
      if (this.element.action === this) {
        movieRuntime.hideAudio(this.element);
      }
      this.element = null;
    }
  }

  toString() {
    let text = `sound src="${this.src}"`;
    if (this.volume !== 1) text += ` volume="${formatFloat(this.volume)}"`;
    if (this.begin) text += ` begin="${formatFloat(this.begin)}"`;
    if (this.end) text += ` end="${formatFloat(this.end)}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    return this.appendDelayText(text);
  }
}
