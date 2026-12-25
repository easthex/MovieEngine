// MovieActionImage.js
// 显示一张图片。
// 属性：src、x、y、width、height、duration、delay。
// duration > 0 时显示指定秒数后移除并完成；
// duration 缺省或为 0 时图片保持显示，action 立即完成，直到 movie 结束或停止时清除。

import { MovieAction } from './MovieAction.js?v=20261225102944';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261225102944';
import { movieRuntime } from './MovieRuntime.js?v=20261225102944';

export class MovieActionImage extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.x = 0;
    this.y = 0;
    this.width = 0;
    this.height = 0;
    this.duration = 0;
    this.elapsed = 0;
    this.element = null;

    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.x = readXmlFloat(xmlNode, 'x', 0);
      this.y = readXmlFloat(xmlNode, 'y', 0);
      this.width = readXmlFloat(xmlNode, 'width', 0);
      this.height = readXmlFloat(xmlNode, 'height', 0);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'image';
  }

  onClone() {
    const action = new MovieActionImage();
    action.src = this.src;
    action.x = this.x;
    action.y = this.y;
    action.width = this.width;
    action.height = this.height;
    action.duration = this.duration;
    return action;
  }

  reset() {
    this.removeElement();
    this.elapsed = 0;
    super.reset();
  }

  onStart() {
    this.elapsed = 0;
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    this.element = movieRuntime.showImage({
      id: this.id,
      action: this,
      src: this.src,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
    }, owner);
    if (!(this.duration > 0)) {
      this.complete();
    }
  }

  onUpdate(elapse) {
    this.elapsed += elapse;
    if (this.elapsed >= this.duration) {
      this.removeElement();
      this.complete();
    }
  }

  onStop() {
    // duration=0 的持久图片由 MoviePlayer 在 movie 结束时统一清除。
    if (this.duration > 0) {
      this.removeElement();
    }
  }

  removeElement() {
    if (this.element) {
      // 同 id 已被后续 action 替换时，不能误删新的元素记录。
      if (this.element.action === this) {
        movieRuntime.hideImage(this.element);
      }
      this.element = null;
    }
  }

  toString() {
    let text = `image src="${this.src}"`;
    if (this.x) text += ` x="${formatFloat(this.x)}"`;
    if (this.y) text += ` y="${formatFloat(this.y)}"`;
    if (this.width) text += ` width="${formatFloat(this.width)}"`;
    if (this.height) text += ` height="${formatFloat(this.height)}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    return this.appendDelayText(text);
  }
}
