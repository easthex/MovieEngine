// MovieActionImage.js
// 显示图片。
// 属性：src、x、y、width、height、duration、delay、id、mode、opacity、rotation、
//       scale、scaleX、scaleY、skewX、skewY、offsetX、offsetY。
// 子节点：<tween>。
// duration > 0 时显示指定秒数后移除并完成；
// duration 缺省或为 0 时图片保持显示，有子 tween 时等待 tween 完成，否则立即完成。

import { MovieActionVisual } from './MovieActionVisual.js?v=20261230020813';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261230020813';
import { movieRuntime } from './MovieRuntime.js?v=20261230020813';

export class MovieActionImage extends MovieActionVisual {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.x = 0;
    this.y = 0;
    this.width = 0;
    this.height = 0;
    this.duration = 0;
    this.elapsed = 0;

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
    action.copyVisualFrom(this);
    return action;
  }

  reset() {
    this.removeElement();
    this.resetTweens();
    this.elapsed = 0;
    super.reset();
  }

  onReady() {
    if (this.mode === 'update' && this.id) {
      const existing = movieRuntime.findImagesById(this.id).find((record) => record.kind === 'image');
      if (existing) return true;
    }
    return !!this.src;
  }

  onStart() {
    this.elapsed = 0;
    this.tweens = [];
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    this.element = movieRuntime.showImage({
      id: this.id,
      action: this,
      mode: this.mode,
      provided: this.providedAttrs,
      src: this.src,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      opacity: this.opacity,
      rotation: this.rotation,
      scale: this.scale,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      skewX: this.skewX,
      skewY: this.skewY,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
    }, owner);
    if (!this.element) {
      this.complete();
      return;
    }
    this.buildTweens(this.element);
    this.applyTweenInitial(this.element);
    if (!(this.duration > 0)) {
      if (this.tweens.length === 0) {
        this.complete();
        return;
      }
      if (this.tweens.every((tween) => tween.getTotalDuration() <= 0)) {
        this.updateTweens(this.element, 0);
        this.complete();
      }
    }
  }

  onUpdate(elapse) {
    if (this.isElementTakenOver()) {
      this.resetTweens();
      this.complete();
      return;
    }
    if (!this.element) {
      this.complete();
      return;
    }
    if (this.tweens.length) {
      this.updateTweens(this.element, elapse);
    }
    if (this.duration > 0) {
      this.elapsed += elapse;
      if (this.elapsed >= this.duration) {
        this.removeElement();
        this.complete();
      }
      return;
    }
    if (this.tweens.length && this.tweens.every((tween) => tween.isCompleted())) {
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
    let text = 'image';
    if (this.src) text += ` src="${this.src}"`;
    const add = (name, value, defaultValue) => {
      if (this.providedAttrs.has(name) || value !== defaultValue) {
        text += ` ${name}="${formatFloat(value)}"`;
      }
    };
    add('x', this.x, 0);
    add('y', this.y, 0);
    add('width', this.width, 0);
    add('height', this.height, 0);
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    text = this.appendVisualText(text);
    return this.appendDelayText(text);
  }
}
