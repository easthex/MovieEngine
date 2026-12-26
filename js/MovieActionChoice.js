// MovieActionChoice.js
// Canvas 内绘制选项弹层让用户选择。
// option 支持 movie / clip：movie 和 clip 同时存在时优先执行 movie。
// 支持子节点 <tween> 或 effect 属性做入场缓动。

import { MovieActionVisual } from './MovieActionVisual.js?v=20261226122509';
import { xmlChildren, xmlLocalName, readXmlString, formatFloat } from './MovieNode.js?v=20261226122509';
import {
  createTweenDescriptorFromAttrs,
  tweenDescriptorToXml,
} from './MovieTween.js?v=20261226122509';
import { movieRuntime } from './MovieRuntime.js?v=20261226122509';

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class MovieActionChoice extends MovieActionVisual {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.text = '';
    this.options = [];

    if (xmlNode) {
      this.text = readXmlString(xmlNode, 'text', '');
      for (const child of xmlChildren(xmlNode)) {
        if (xmlLocalName(child) !== 'option') continue;
        this.options.push({
          text: readXmlString(child, 'text', ''),
          movie: readXmlString(child, 'movie', ''),
          clip: readXmlString(child, 'clip', ''),
        });
      }
      const attrEffect = createTweenDescriptorFromAttrs(xmlNode);
      if (attrEffect) this.tweenDescriptors.push(attrEffect);
    }
  }

  nodeType() {
    return 'choice';
  }

  onClone() {
    const action = new MovieActionChoice();
    action.text = this.text;
    action.options = this.options.map((option) => ({ ...option }));
    action.copyVisualFrom(this);
    return action;
  }

  onReady() {
    return this.options.length > 0;
  }

  onStart() {
    this.tweens = [];
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    this.element = movieRuntime.showChoice({
      id: this.id,
      action: this,
      owner,
      text: this.text,
      options: this.options,
      opacity: this.opacity,
      rotation: this.rotation,
      scale: this.scale,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
    });
    if (!this.element) {
      this.complete();
      return;
    }
    this.buildTweens(this.element);
    this.applyTweenInitial(this.element);
  }

  onUpdate(elapse) {
    if (!this.element) return;
    if (!movieRuntime.choiceRecords.has(this.element) || this.element.action !== this) {
      this.element = null;
      this.resetTweens();
      if (!this.isCompleted()) this.complete();
      return;
    }
    if (this.tweens.length) {
      this.updateTweens(this.element, elapse);
    }
  }

  onStop() {
    this.hideUi();
  }

  reset() {
    this.hideUi();
    this.resetTweens();
    super.reset();
  }

  hideUi() {
    if (this.element) {
      movieRuntime.hideChoice(this.element);
      this.element = null;
    }
    this.resetTweens();
  }

  selectOption(option, index) {
    this.hideUi();
    const movie = option.movie || '';
    const clip = option.clip || '';
    // 先完成自身，避免 jumpToClip 重置当前 clip 后又被误标完成
    if (!this.isCompleted()) {
      this.complete();
      this.notifyStopped();
    }
    const handled = movieRuntime.requestJump({ movie, clip });
    if (!handled) {
      console.warn('[MovieActionChoice] 未处理的跳转:', option);
    }
  }

  toString() {
    let text = 'choice';
    if (this.text) text += ` text="${this.text}"`;
    for (const option of this.options) {
      text += ` option text="${option.text}"`;
      if (option.movie) text += ` movie="${option.movie}"`;
      if (option.clip) text += ` clip="${option.clip}"`;
    }
    text = this.appendVisualText(text);
    return this.appendDelayText(text);
  }

  toXml() {
    let text = '  <choice';
    if (this.id && !this.autoId) text += ` id="${escapeXmlAttr(this.id)}"`;
    if (this.text) text += ` text="${escapeXmlAttr(this.text)}"`;
    if (this.delay) text += ` delay="${formatFloat(this.delay)}"`;
    const addVisual = (name, value, defaultValue) => {
      if (this.providedAttrs.has(name) || value !== defaultValue) {
        text += ` ${name}="${formatFloat(value)}"`;
      }
    };
    addVisual('opacity', this.opacity, 1);
    addVisual('rotation', this.rotation, 0);
    addVisual('scale', this.scale, 1);
    addVisual('offsetX', this.offsetX, 0);
    addVisual('offsetY', this.offsetY, 0);
    text += '>';
    for (const option of this.options) {
      text += `\n    <option text="${escapeXmlAttr(option.text)}"`;
      if (option.movie) text += ` movie="${escapeXmlAttr(option.movie)}"`;
      if (option.clip) text += ` clip="${escapeXmlAttr(option.clip)}"`;
      text += ' />';
    }
    for (const descriptor of this.tweenDescriptors) {
      text += `\n    ${tweenDescriptorToXml(descriptor)}`;
    }
    text += '\n  </choice>';
    return text;
  }
}
