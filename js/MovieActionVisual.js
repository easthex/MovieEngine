// MovieActionVisual.js
// 可视化组件 action 公共基类：Canvas 对象属性、mode="replace|update"、子节点 <tween>。

import { MovieAction } from './MovieAction.js?v=20261229071502';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261229071502';
import { movieRuntime } from './MovieRuntime.js?v=20261229071502';
import {
  Tween,
  parseTweenDescriptors,
  cloneTweenDescriptor,
  expandTweenDescriptor,
  tweenDescriptorToXml,
} from './MovieTween.js?v=20261229071502';

export class MovieActionVisual extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.mode = 'replace';
    this.providedAttrs = new Set();
    this.opacity = 1;
    this.rotation = 0;
    this.scale = 1;
    this.scaleX = 1;
    this.scaleY = 1;
    this.skewX = 0;
    this.skewY = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.tweenDescriptors = [];
    this.tweens = [];
    this.element = null;

    if (xmlNode) {
      for (const attr of xmlNode.attributes) {
        this.providedAttrs.add(attr.name);
      }
      this.mode = readXmlString(xmlNode, 'mode', 'replace') === 'update' ? 'update' : 'replace';
      this.opacity = readXmlFloat(xmlNode, 'opacity', 1);
      this.rotation = readXmlFloat(xmlNode, 'rotation', 0);
      this.scale = readXmlFloat(xmlNode, 'scale', 1);
      this.scaleX = readXmlFloat(xmlNode, 'scaleX', 1);
      this.scaleY = readXmlFloat(xmlNode, 'scaleY', 1);
      this.skewX = readXmlFloat(xmlNode, 'skewX', 0);
      this.skewY = readXmlFloat(xmlNode, 'skewY', 0);
      this.offsetX = readXmlFloat(xmlNode, 'offsetX', 0);
      this.offsetY = readXmlFloat(xmlNode, 'offsetY', 0);
      this.tweenDescriptors = parseTweenDescriptors(xmlNode);
    }
  }

  hasProvidedAttr(name) {
    return this.providedAttrs.has(name);
  }

  copyVisualFrom(source) {
    this.mode = source.mode;
    this.providedAttrs = new Set(source.providedAttrs);
    this.opacity = source.opacity;
    this.rotation = source.rotation;
    this.scale = source.scale;
    this.scaleX = source.scaleX;
    this.scaleY = source.scaleY;
    this.skewX = source.skewX;
    this.skewY = source.skewY;
    this.offsetX = source.offsetX;
    this.offsetY = source.offsetY;
    this.tweenDescriptors = source.tweenDescriptors.map(cloneTweenDescriptor);
    this.tweens = [];
    this.element = null;
  }

  buildTweens(record) {
    this.tweens = [];
    for (const descriptor of this.tweenDescriptors) {
      const configs = expandTweenDescriptor(descriptor, record);
      for (const config of configs) {
        if (config) this.tweens.push(new Tween(config));
      }
    }
  }

  applyTweenInitial(record) {
    if (!record || this.tweens.length === 0) return;
    for (const tween of this.tweens) {
      movieRuntime.setElementProperty(record, tween.property, tween.valueAt(0));
    }
  }

  updateTweens(record, elapse) {
    if (!record || this.tweens.length === 0) return true;
    let allCompleted = true;
    for (const tween of this.tweens) {
      const value = tween.update(elapse);
      movieRuntime.setElementProperty(record, tween.property, value);
      if (!tween.isCompleted()) allCompleted = false;
    }
    return allCompleted;
  }

  resetTweens() {
    this.tweens = [];
  }

  isElementTakenOver() {
    return !this.element || this.element.action !== this;
  }

  appendVisualText(text) {
    if (this.mode === 'update') text += ' mode="update"';
    const add = (name, value, defaultValue) => {
      if (this.providedAttrs.has(name) || value !== defaultValue) {
        text += ` ${name}="${formatFloat(value)}"`;
      }
    };
    add('opacity', this.opacity, 1);
    add('rotation', this.rotation, 0);
    add('scale', this.scale, 1);
    add('scaleX', this.scaleX, 1);
    add('scaleY', this.scaleY, 1);
    add('skewX', this.skewX, 0);
    add('skewY', this.skewY, 0);
    add('offsetX', this.offsetX, 0);
    add('offsetY', this.offsetY, 0);
    return text;
  }

  toXml() {
    const text = this.toString();
    if (!this.tweenDescriptors.length) return `  <${text} />`;
    let xml = `  <${text}>`;
    for (const descriptor of this.tweenDescriptors) {
      xml += `\n    ${tweenDescriptorToXml(descriptor)}`;
    }
    xml += `\n  </${this.nodeType()}>`;
    return xml;
  }
}
