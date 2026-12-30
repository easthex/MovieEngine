// MovieActionLabel.js
// Canvas 文本显示。
// 属性：text、x、y、font、size、color、stroke-color、stroke-width、stroke-opacity、
//       align、baseline、width、lineHeight、bold、italic、
//       duration、delay、id、mode、opacity、rotation、scale、scaleX、scaleY、skewX、skewY、offsetX、offsetY。
// 子节点：<tween>。
// duration > 0 时显示指定秒数后移除并完成；
// duration 缺省或为 0 时文本保持显示，有子 tween 时等待 tween 完成，否则立即完成。

import { MovieActionVisual } from './MovieActionVisual.js?v=20261230060627';
import { readXmlString, readXmlFloat, readXmlBool, formatFloat } from './MovieNode.js?v=20261230060627';
import { movieRuntime } from './MovieRuntime.js?v=20261230060627';

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class MovieActionLabel extends MovieActionVisual {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.text = '';
    this.x = 0;
    this.y = 0;
    this.font = '';
    this.size = 24;
    this.color = '#ffffff';
    this.strokeColor = '#000000';
    this.strokeWidth = 0;
    this.strokeOpacity = 1;
    this.align = 'left';
    this.baseline = 'top';
    this.width = 0;
    this.lineHeight = 0;
    this.bold = false;
    this.italic = false;
    this.duration = 0;
    this.elapsed = 0;

    if (xmlNode) {
      this.text = readXmlString(xmlNode, 'text', '');
      this.x = readXmlFloat(xmlNode, 'x', 0);
      this.y = readXmlFloat(xmlNode, 'y', 0);
      this.font = readXmlString(xmlNode, 'font', '');
      this.size = readXmlFloat(xmlNode, 'size', 24);
      this.color = readXmlString(xmlNode, 'color', '#ffffff');
      this.strokeColor = readXmlString(xmlNode, 'stroke-color', '#000000');
      this.strokeWidth = readXmlFloat(xmlNode, 'stroke-width', 0);
      this.strokeOpacity = readXmlFloat(xmlNode, 'stroke-opacity', 1);
      const align = readXmlString(xmlNode, 'align', 'left');
      this.align = align === 'center' || align === 'right' ? align : 'left';
      const baseline = readXmlString(xmlNode, 'baseline', 'top');
      this.baseline = baseline === 'middle' || baseline === 'bottom' ? baseline : 'top';
      this.width = readXmlFloat(xmlNode, 'width', 0);
      this.lineHeight = readXmlFloat(xmlNode, 'lineHeight', 0);
      this.bold = readXmlBool(xmlNode, 'bold', false);
      this.italic = readXmlBool(xmlNode, 'italic', false);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'label';
  }

  onClone() {
    const action = new MovieActionLabel();
    action.text = this.text;
    action.x = this.x;
    action.y = this.y;
    action.font = this.font;
    action.size = this.size;
    action.color = this.color;
    action.strokeColor = this.strokeColor;
    action.strokeWidth = this.strokeWidth;
    action.strokeOpacity = this.strokeOpacity;
    action.align = this.align;
    action.baseline = this.baseline;
    action.width = this.width;
    action.lineHeight = this.lineHeight;
    action.bold = this.bold;
    action.italic = this.italic;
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
      const existing = movieRuntime.findImagesById(this.id).find((record) => record.kind === 'label');
      if (existing) return true;
    }
    return !!this.text;
  }

  onStart() {
    this.elapsed = 0;
    this.tweens = [];
    const owner = this.clip && this.clip.movie ? this.clip.movie : null;
    this.element = movieRuntime.showText({
      id: this.id,
      action: this,
      mode: this.mode,
      provided: this.providedAttrs,
      text: this.text,
      x: this.x,
      y: this.y,
      font: this.font,
      size: this.size,
      color: this.color,
      strokeColor: this.strokeColor,
      strokeWidth: this.strokeWidth,
      strokeOpacity: this.strokeOpacity,
      align: this.align,
      baseline: this.baseline,
      width: this.width,
      lineHeight: this.lineHeight,
      bold: this.bold,
      italic: this.italic,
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
    // duration=0 的持久文本由 MoviePlayer 在 movie 结束时统一清除。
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
    let text = 'label';
    if (this.text) text += ` text="${escapeXmlAttr(this.text)}"`;
    const addNumber = (name, value, defaultValue) => {
      if (this.providedAttrs.has(name) || value !== defaultValue) {
        text += ` ${name}="${formatFloat(value)}"`;
      }
    };
    const addString = (name, value, defaultValue) => {
      if (value && (this.providedAttrs.has(name) || value !== defaultValue)) {
        text += ` ${name}="${escapeXmlAttr(value)}"`;
      }
    };
    const addBool = (name, value) => {
      if (value || this.providedAttrs.has(name)) {
        text += ` ${name}="${value ? 'true' : 'false'}"`;
      }
    };
    addNumber('x', this.x, 0);
    addNumber('y', this.y, 0);
    addString('font', this.font, '');
    addNumber('size', this.size, 24);
    addString('color', this.color, '#ffffff');
    addString('stroke-color', this.strokeColor, '#000000');
    addNumber('stroke-width', this.strokeWidth, 0);
    addNumber('stroke-opacity', this.strokeOpacity, 1);
    addString('align', this.align, 'left');
    addString('baseline', this.baseline, 'top');
    addNumber('width', this.width, 0);
    addNumber('lineHeight', this.lineHeight, 0);
    addBool('bold', this.bold);
    addBool('italic', this.italic);
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    text = this.appendVisualText(text);
    return this.appendDelayText(text);
  }
}
