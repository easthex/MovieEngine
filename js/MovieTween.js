// MovieTween.js
// Tween 是可视化 action 的成员对象，不是独立 action。
// 负责单个属性的时间插值，具体属性写入由外层 action 完成。

import { applyEasing } from './MovieEasing.js?v=20261229094347';
import {
  xmlChildren,
  xmlLocalName,
  readXmlString,
  readXmlFloat,
  readXmlInt,
  readXmlBool,
} from './MovieNode.js?v=20261229094347';

const PROPERTY_DEFAULTS = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  size: 24,
  strokeWidth: 0,
  strokeOpacity: 1,
  opacity: 1,
  rotation: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  skewX: 0,
  skewY: 0,
  grayscale: 0,
  sepia: 0,
  blur: 0,
  brightness: 1,
  contrast: 1,
  vignette: 0,
  offsetX: 0,
  offsetY: 0,
};

export const TWEEN_PROPERTIES = new Set(Object.keys(PROPERTY_DEFAULTS));

export function getRecordProperty(record, property) {
  if (record && Number.isFinite(record[property])) return record[property];
  return Object.prototype.hasOwnProperty.call(PROPERTY_DEFAULTS, property)
    ? PROPERTY_DEFAULTS[property]
    : 0;
}

export class Tween {
  constructor(options = {}) {
    this.property = options.property || '';
    this.from = Number.isFinite(options.from) ? options.from : 0;
    this.to = Number.isFinite(options.to) ? options.to : 0;
    this.duration = Number.isFinite(options.duration) && options.duration > 0 ? options.duration : 0;
    this.delay = Number.isFinite(options.delay) && options.delay > 0 ? options.delay : 0;
    this.easing = options.easing || 'linear';
    this.repeat = Number.isFinite(options.repeat) && options.repeat > 0 ? Math.max(1, Math.floor(options.repeat)) : 1;
    this.yoyo = !!options.yoyo;
    this.elapsed = 0;
    this.completed = false;
  }

  reset() {
    this.elapsed = 0;
    this.completed = false;
  }

  getTotalDuration() {
    return this.delay + this.duration * this.repeat;
  }

  valueAt(elapsed) {
    if (elapsed < this.delay) return this.from;
    if (!(this.duration > 0)) return this.to;
    const activeElapsed = elapsed - this.delay;
    const totalDuration = this.duration * this.repeat;
    if (activeElapsed >= totalDuration) {
      const lastCycle = this.repeat - 1;
      const reversed = this.yoyo && lastCycle % 2 === 1;
      return reversed ? this.from : this.to;
    }
    const cycle = Math.min(this.repeat - 1, Math.floor(activeElapsed / this.duration));
    let t = (activeElapsed - cycle * this.duration) / this.duration;
    if (this.yoyo && cycle % 2 === 1) t = 1 - t;
    const eased = applyEasing(this.easing, t);
    return this.from + (this.to - this.from) * eased;
  }

  update(elapse) {
    if (this.completed) return this.valueAt(this.getTotalDuration());
    this.elapsed += elapse;
    const value = this.valueAt(this.elapsed);
    if (this.elapsed >= this.getTotalDuration()) {
      this.completed = true;
    }
    return value;
  }

  isCompleted() {
    return this.completed;
  }
}

export function parseTweenDescriptors(xmlNode) {
  const descriptors = [];
  if (!xmlNode) return descriptors;
  for (const child of xmlChildren(xmlNode)) {
    if (xmlLocalName(child) !== 'tween') continue;
    descriptors.push({
      property: readXmlString(child, 'property', ''),
      hasFrom: child.hasAttribute('from'),
      from: readXmlFloat(child, 'from', 0),
      hasTo: child.hasAttribute('to'),
      to: readXmlFloat(child, 'to', 0),
      duration: readXmlFloat(child, 'duration', 0),
      delay: readXmlFloat(child, 'delay', 0),
      easing: readXmlString(child, 'easing', 'linear'),
      effect: readXmlString(child, 'effect', ''),
      direction: readXmlString(child, 'direction', 'left'),
      hasDistance: child.hasAttribute('distance'),
      distance: readXmlFloat(child, 'distance', 100),
      scaleFrom: readXmlFloat(child, 'scaleFrom', 0.5),
      rotateFrom: readXmlFloat(child, 'rotateFrom', -180),
      skewFrom: readXmlFloat(child, 'skewFrom', 8),
      repeat: Math.max(1, readXmlInt(child, 'repeat', 1)),
      yoyo: readXmlBool(child, 'yoyo', false),
    });
  }
  return descriptors;
}

export function cloneTweenDescriptor(descriptor) {
  return { ...descriptor };
}

export function createTweenDescriptorFromAttrs(xmlNode, defaults = {}) {
  if (!xmlNode || !xmlNode.hasAttribute('effect')) return null;
  return {
    property: '',
    hasFrom: false,
    from: 0,
    hasTo: false,
    to: 0,
    duration: readXmlFloat(xmlNode, 'duration', defaults.duration || 0),
    delay: 0,
    easing: readXmlString(xmlNode, 'easing', defaults.easing || 'linear'),
    effect: readXmlString(xmlNode, 'effect', ''),
    direction: readXmlString(xmlNode, 'direction', 'left'),
    hasDistance: xmlNode.hasAttribute('distance'),
    distance: readXmlFloat(xmlNode, 'distance', 100),
    scaleFrom: readXmlFloat(xmlNode, 'scaleFrom', 0.5),
    rotateFrom: readXmlFloat(xmlNode, 'rotateFrom', -180),
    skewFrom: readXmlFloat(xmlNode, 'skewFrom', 8),
    repeat: Math.max(1, readXmlInt(xmlNode, 'repeat', 1)),
    yoyo: readXmlBool(xmlNode, 'yoyo', false),
  };
}

export function expandTweenDescriptor(descriptor, record) {
  if (!descriptor) return [];
  const duration = Number.isFinite(descriptor.duration) && descriptor.duration > 0 ? descriptor.duration : 0;
  const delay = Number.isFinite(descriptor.delay) && descriptor.delay > 0 ? descriptor.delay : 0;
  const easing = descriptor.easing || 'linear';
  const repeat = Number.isFinite(descriptor.repeat) && descriptor.repeat > 0
    ? Math.max(1, Math.floor(descriptor.repeat))
    : 1;
  const yoyo = !!descriptor.yoyo;
  const make = (property, from, to) => ({
    property,
    from: Number.isFinite(from) ? from : getRecordProperty(record, property),
    to: Number.isFinite(to) ? to : getRecordProperty(record, property),
    duration,
    delay,
    easing,
    repeat,
    yoyo,
  });

  const effect = descriptor.effect || '';
  if (effect) {
    if (effect === 'fadeIn') {
      return [make('opacity', 0, 1)];
    }
    if (effect === 'flyIn') {
      const distance = Number.isFinite(descriptor.distance) ? descriptor.distance : 100;
      const direction = descriptor.direction || 'left';
      const result = [make('opacity', 0, 1)];
      if (direction === 'left') result.push(make('offsetX', -distance, 0));
      else if (direction === 'right') result.push(make('offsetX', distance, 0));
      else if (direction === 'top' || direction === 'up') result.push(make('offsetY', -distance, 0));
      else if (direction === 'bottom' || direction === 'down') result.push(make('offsetY', distance, 0));
      return result;
    }
    if (effect === 'zoomIn') {
      const scaleFrom = Number.isFinite(descriptor.scaleFrom) ? descriptor.scaleFrom : 0.5;
      return [make('opacity', 0, 1), make('scale', scaleFrom, 1)];
    }
    if (effect === 'spinIn') {
      const rotateFrom = Number.isFinite(descriptor.rotateFrom) ? descriptor.rotateFrom : -180;
      return [make('opacity', 0, 1), make('rotation', rotateFrom, 0)];
    }
    if (effect === 'flipInX') {
      return [make('opacity', 0, 1), make('scaleX', 0, 1)];
    }
    if (effect === 'flipInY') {
      return [make('opacity', 0, 1), make('scaleY', 0, 1)];
    }
    if (effect === 'shake') {
      const distance = descriptor.hasDistance && Number.isFinite(descriptor.distance)
        ? descriptor.distance
        : 10;
      return [
        make('offsetX', 0, distance),
        make('offsetY', 0, distance * 0.5),
      ];
    }
    if (effect === 'wobble') {
      const skewFrom = Number.isFinite(descriptor.skewFrom) ? descriptor.skewFrom : 8;
      return [make('skewX', 0, skewFrom)];
    }
    if (effect === 'flashbackIn') {
      return [
        make('opacity', 0, 1),
        make('grayscale', 1, 0),
        make('sepia', 0.85, 0),
        make('blur', 6, 0),
        make('brightness', 0.85, 1),
        make('contrast', 0.85, 1),
        make('scale', 1.08, 1),
        make('vignette', 0.8, 0),
      ];
    }
    console.warn(`[MovieTween] 未知的入场效果: ${effect}`);
    return [];
  }

  const property = descriptor.property || '';
  if (!TWEEN_PROPERTIES.has(property)) {
    console.warn(`[MovieTween] 不支持的 tween 属性: ${property}`);
    return [];
  }
  if (!descriptor.hasTo) {
    console.warn(`[MovieTween] tween 缺少 to 属性: ${property}`);
    return [];
  }
  const from = descriptor.hasFrom ? descriptor.from : getRecordProperty(record, property);
  return [make(property, from, descriptor.to)];
}

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function tweenDescriptorToXml(descriptor) {
  if (!descriptor) return '';
  const attrs = [];
  const add = (name, value) => {
    if (value === undefined || value === null || value === '') return;
    attrs.push(`${name}="${escapeXmlAttr(value)}"`);
  };
  if (descriptor.effect) {
    add('effect', descriptor.effect);
    if (descriptor.direction && descriptor.direction !== 'left') add('direction', descriptor.direction);
    if (descriptor.hasDistance || (Number.isFinite(descriptor.distance) && descriptor.distance !== 100)) {
      add('distance', descriptor.distance);
    }
    if (Number.isFinite(descriptor.scaleFrom) && descriptor.scaleFrom !== 0.5) add('scaleFrom', descriptor.scaleFrom);
    if (Number.isFinite(descriptor.rotateFrom) && descriptor.rotateFrom !== -180) add('rotateFrom', descriptor.rotateFrom);
    if (Number.isFinite(descriptor.skewFrom) && descriptor.skewFrom !== 8) add('skewFrom', descriptor.skewFrom);
  } else {
    add('property', descriptor.property);
    if (descriptor.hasFrom) add('from', descriptor.from);
    if (descriptor.hasTo) add('to', descriptor.to);
  }
  if (descriptor.duration) add('duration', descriptor.duration);
  if (descriptor.delay) add('delay', descriptor.delay);
  if (descriptor.easing && descriptor.easing !== 'linear') add('easing', descriptor.easing);
  if (Number.isFinite(descriptor.repeat) && descriptor.repeat > 1) add('repeat', descriptor.repeat);
  if (descriptor.yoyo) add('yoyo', 'true');
  return `<tween${attrs.length ? ` ${attrs.join(' ')}` : ''} />`;
}
