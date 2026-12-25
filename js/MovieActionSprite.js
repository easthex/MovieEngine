// MovieActionSprite.js
// 播放序列帧精灵动画。
// 属性：src（序列帧 XML，如 assets/sprite_wuchang.xml）、x、y（锚点：脚底中心，逻辑坐标）、
//       animation（动画名，缺省用 XML 的 defaultAnimation）、facing（right/left，缺省 right）、
//       scale（缩放，缺省 1）、loop（覆盖 XML 的循环设置）、duration、delay、id。
// duration > 0 时播放指定秒数后移除并完成；
// duration 缺省或为 0 时：循环动画持续播放（action 立即完成，元素保留到 movie 结束）；
// 非循环动画播放一遍后停在最后一帧并完成（元素保留到 movie 结束或被 remove 删除）。
// 命中帧：动画 XML 中 hitFrame（0 起始）触发 movieRuntime.onSpriteHit 与 canvas 的 sprite-hit 事件。

import { MovieAction } from './MovieAction.js?v=20261224143809';
import { readXmlString, readXmlFloat, readXmlBool, formatFloat } from './MovieNode.js?v=20261224143809';
import { movieRuntime } from './MovieRuntime.js?v=20261224143809';

export class MovieActionSprite extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.x = 0;
    this.y = 0;
    this.animation = '';
    this.facing = 'right';
    this.scale = 1;
    this.loopOverride = null;
    this.duration = 0;
    this.elapsed = 0;
    this.element = null;
    this.loading = false;
    this.loadToken = 0;

    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.x = readXmlFloat(xmlNode, 'x', 0);
      this.y = readXmlFloat(xmlNode, 'y', 0);
      this.animation = readXmlString(xmlNode, 'animation', '');
      this.facing = readXmlString(xmlNode, 'facing', 'right') === 'left' ? 'left' : 'right';
      this.scale = readXmlFloat(xmlNode, 'scale', 1);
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
    action.scale = this.scale;
    action.loopOverride = this.loopOverride;
    action.duration = this.duration;
    return action;
  }

  reset() {
    this.removeElement();
    this.elapsed = 0;
    this.loading = false;
    this.loadToken++;
    super.reset();
  }

  onReady() {
    return !!this.src;
  }

  onStart() {
    this.elapsed = 0;
    const def = movieRuntime.getSpriteDef(this.src);
    if (def) {
      this.createElement(def);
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
        this.createElement(loaded);
      })
      .catch((err) => {
        if (token !== this.loadToken) return;
        this.loading = false;
        console.warn('[MovieActionSprite] 加载序列帧失败:', this.src, err);
        this.complete();
      });
  }

  createElement(def) {
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    const options = {
      id: this.id,
      action: this,
      src: this.src,
      def,
      x: this.x,
      y: this.y,
      animation: this.animation,
      scale: this.scale,
      flipX: this.facing === 'left',
    };
    if (this.loopOverride !== null) options.loop = this.loopOverride;
    this.element = movieRuntime.showSprite(options, owner);
    if (!this.element) {
      this.complete();
      return;
    }
    // 循环动画且没有指定 duration：元素保留并持续播放，action 立即完成
    if (!(this.duration > 0) && this.element.loop) {
      this.complete();
    }
  }

  onUpdate(elapse) {
    const record = this.element;
    if (!record) return;
    this.elapsed += elapse;
    if (this.duration > 0) {
      if (this.elapsed >= this.duration) {
        this.removeElement();
        this.complete();
      }
      return;
    }
    // duration 缺省：非循环动画播完一遍后停在最后一帧并完成
    if (!record.loop && record.finished) {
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
    let text = `sprite src="${this.src}"`;
    if (this.animation) text += ` animation="${this.animation}"`;
    if (this.x) text += ` x="${formatFloat(this.x)}"`;
    if (this.y) text += ` y="${formatFloat(this.y)}"`;
    if (this.facing === 'left') text += ' facing="left"';
    if (this.scale !== 1) text += ` scale="${formatFloat(this.scale)}"`;
    if (this.loopOverride !== null) text += ` loop="${this.loopOverride ? 'true' : 'false'}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    return this.appendDelayText(text);
  }
}
