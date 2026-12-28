// MovieActionSprite.js
// 播放序列帧精灵动画。
// 属性：src、x、y、animation、facing、scale、loop、duration、delay、id、
//       mode、opacity、rotation、scaleX、scaleY、skewX、skewY、offsetX、offsetY。
// 子节点：<tween>。
// duration > 0 时播放指定秒数后移除并完成；
// duration 缺省或为 0 时：循环动画持续播放（有子 tween 时等待 tween 完成），
// 非循环动画播放一遍后停在最后一帧并完成（有子 tween 时同时等待 tween）。

import { MovieActionVisual } from './MovieActionVisual.js?v=20261228104029';
import { readXmlString, readXmlFloat, readXmlBool, formatFloat } from './MovieNode.js?v=20261228104029';
import { movieRuntime } from './MovieRuntime.js?v=20261228104029';

export class MovieActionSprite extends MovieActionVisual {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.x = 0;
    this.y = 0;
    this.animation = '';
    this.facing = 'right';
    this.loopOverride = null;
    this.duration = 0;
    this.elapsed = 0;
    this.loading = false;
    this.loadToken = 0;

    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.x = readXmlFloat(xmlNode, 'x', 0);
      this.y = readXmlFloat(xmlNode, 'y', 0);
      this.animation = readXmlString(xmlNode, 'animation', '');
      this.facing = readXmlString(xmlNode, 'facing', 'right') === 'left' ? 'left' : 'right';
      if (xmlNode.hasAttribute('loop')) {
        this.loopOverride = readXmlBool(xmlNode, 'loop', false);
      }
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'sprite';
  }

  onClone() {
    const action = new MovieActionSprite();
    action.src = this.src;
    action.x = this.x;
    action.y = this.y;
    action.animation = this.animation;
    action.facing = this.facing;
    action.loopOverride = this.loopOverride;
    action.duration = this.duration;
    action.copyVisualFrom(this);
    return action;
  }

  reset() {
    this.removeElement();
    this.resetTweens();
    this.elapsed = 0;
    this.loading = false;
    this.loadToken++;
    super.reset();
  }

  onReady() {
    if (this.mode === 'update' && this.id) {
      const existing = movieRuntime.findImagesById(this.id).find((record) => record.kind === 'sprite');
      if (existing) return true;
    }
    return !!this.src;
  }

  onStart() {
    this.elapsed = 0;
    this.tweens = [];
    this.loading = false;
    const existing = this.mode === 'update' && this.id
      ? movieRuntime.findImagesById(this.id).find((record) => record.kind === 'sprite')
      : null;
    if (existing && !this.hasProvidedAttr('src')) {
      this.createElement(existing.def, existing.src);
      return;
    }
    if (!this.src) {
      this.complete();
      return;
    }
    const def = movieRuntime.getSpriteDef(this.src);
    if (def) {
      this.createElement(def, this.src);
      return;
    }
    this.loading = true;
    const token = ++this.loadToken;
    movieRuntime
      .loadSpriteDef(this.src)
      .then((loaded) => {
        if (token !== this.loadToken) return;
        this.loading = false;
        if (this.isCompleted()) return;
        this.createElement(loaded, this.src);
      })
      .catch((err) => {
        if (token !== this.loadToken) return;
        this.loading = false;
        console.warn('[MovieActionSprite] 加载序列帧失败:', this.src, err);
        this.complete();
      });
  }

  createElement(def, src) {
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    const options = {
      id: this.id,
      action: this,
      mode: this.mode,
      provided: this.providedAttrs,
      src: src || this.src,
      def,
      x: this.x,
      y: this.y,
      animation: this.animation,
      scale: this.scale,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      skewX: this.skewX,
      skewY: this.skewY,
      flipX: this.facing === 'left',
      opacity: this.opacity,
      rotation: this.rotation,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
    };
    if (this.loopOverride !== null) options.loop = this.loopOverride;
    this.element = movieRuntime.showSprite(options, owner);
    if (!this.element) {
      this.complete();
      return;
    }
    this.buildTweens(this.element);
    this.applyTweenInitial(this.element);
    if (!(this.duration > 0)) {
      if (this.tweens.length === 0) {
        if (this.element.loop || this.element.finished) this.complete();
      } else if (this.tweens.every((tween) => tween.getTotalDuration() <= 0)) {
        this.updateTweens(this.element, 0);
        if (this.element.loop || this.element.finished) this.complete();
      }
    }
  }

  onUpdate(elapse) {
    if (this.isElementTakenOver()) {
      this.resetTweens();
      this.complete();
      return;
    }
    const record = this.element;
    if (!record) return;
    this.elapsed += elapse;
    let tweensDone = true;
    if (this.tweens.length) {
      tweensDone = this.updateTweens(record, elapse);
    }
    if (this.duration > 0) {
      if (this.elapsed >= this.duration) {
        this.removeElement();
        this.complete();
      }
      return;
    }
    if (!record.loop && record.finished && tweensDone) {
      this.complete();
    } else if (record.loop && this.tweens.length && tweensDone) {
      this.complete();
    }
  }

  onStop() {
    // duration=0 的持久精灵由 MoviePlayer 在 movie 结束时统一清除。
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
    let text = 'sprite';
    if (this.src) text += ` src="${this.src}"`;
    if (this.animation) text += ` animation="${this.animation}"`;
    const add = (name, value, defaultValue) => {
      if (this.providedAttrs.has(name) || value !== defaultValue) {
        text += ` ${name}="${formatFloat(value)}"`;
      }
    };
    add('x', this.x, 0);
    add('y', this.y, 0);
    if (this.facing === 'left') text += ' facing="left"';
    if (this.loopOverride !== null) text += ` loop="${this.loopOverride ? 'true' : 'false'}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    text = this.appendVisualText(text);
    return this.appendDelayText(text);
  }
}
