// SpriteDef.js
// 解析序列帧描述 XML（<sprite>），供 MovieRuntime / MovieActionSprite / MoviePreloader 使用。
// 描述文件示例：
// <sprite name="wuchang" texture="sprite_wuchang.png" width="2560" height="1536"
//         frameWidth="320" frameHeight="256" anchorX="160" anchorY="240"
//         defaultAnimation="wait" flipX="true">
//   <animation name="wait" fps="6" loop="true">
//     <frame name="wait_0" x="0" y="0" width="320" height="256"/>
//   </animation>
// </sprite>

import {
  xmlChildren,
  xmlLocalName,
  readXmlString,
  readXmlFloat,
  readXmlInt,
  readXmlBool,
} from './MovieNode.js?v=20261226131554';

// 把相对 sprite XML 的路径解析成相对 movie 根目录的路径（如 assets/sprite_wuchang.xml + sprite_wuchang.png）
export function resolveRelativePath(baseSrc, rel) {
  if (!rel) return '';
  if (/^(https?:|data:|blob:|\/)/i.test(rel)) return rel;
  const cleanBase = String(baseSrc || '').split('?')[0].split('#')[0];
  const slash = cleanBase.lastIndexOf('/');
  const dir = slash >= 0 ? cleanBase.slice(0, slash + 1) : '';
  if (!dir) return rel;
  const parts = (dir + rel).split('/');
  const out = [];
  for (const part of parts) {
    if (part === '.' || part === '') continue;
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join('/');
}

export class SpriteAnimation {
  constructor(name = '') {
    this.name = name;
    this.fps = 12;
    this.loop = false;
    this.hitFrame = -1; // 0 起始的帧序号，-1 表示无命中帧
    this.frames = [];
  }

  frameDuration() {
    return this.fps > 0 ? 1 / this.fps : 0;
  }

  duration() {
    return this.frames.length * this.frameDuration();
  }
}

export class SpriteDef {
  constructor() {
    this.src = '';
    this.name = '';
    this.texture = '';
    this.textureSrc = '';
    this.width = 0;
    this.height = 0;
    this.frameWidth = 0;
    this.frameHeight = 0;
    this.anchorX = 0;
    this.anchorY = 0;
    this.defaultAnimation = '';
    this.flipX = false;
    this.animations = new Map();
  }

  animationNames() {
    return [...this.animations.keys()];
  }

  getAnimation(name) {
    if (name && this.animations.has(name)) return this.animations.get(name);
    if (this.defaultAnimation && this.animations.has(this.defaultAnimation)) {
      return this.animations.get(this.defaultAnimation);
    }
    const first = this.animations.values().next();
    return first.done ? null : first.value;
  }
}

export function parseSpriteXml(xmlText, src = '') {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error(`序列帧 XML 解析失败: ${src}`);
  }
  const root = doc.documentElement;
  const def = new SpriteDef();
  def.src = src;
  def.name = readXmlString(root, 'name', '');
  def.texture = readXmlString(root, 'texture', '');
  def.textureSrc = resolveRelativePath(src, def.texture);
  def.width = readXmlInt(root, 'width', 0);
  def.height = readXmlInt(root, 'height', 0);
  def.frameWidth = readXmlInt(root, 'frameWidth', 0);
  def.frameHeight = readXmlInt(root, 'frameHeight', 0);
  def.anchorX = readXmlFloat(root, 'anchorX', def.frameWidth / 2);
  def.anchorY = readXmlFloat(root, 'anchorY', def.frameHeight);
  def.defaultAnimation = readXmlString(root, 'defaultAnimation', '');
  def.flipX = readXmlBool(root, 'flipX', false);

  for (const node of xmlChildren(root)) {
    if (xmlLocalName(node) !== 'animation') continue;
    const anim = new SpriteAnimation(readXmlString(node, 'name', ''));
    anim.fps = readXmlFloat(node, 'fps', 12);
    anim.loop = readXmlBool(node, 'loop', false);
    anim.hitFrame = readXmlInt(node, 'hitFrame', -1);
    for (const frameNode of xmlChildren(node, 'frame')) {
      anim.frames.push({
        name: readXmlString(frameNode, 'name', ''),
        x: readXmlFloat(frameNode, 'x', 0),
        y: readXmlFloat(frameNode, 'y', 0),
        width: readXmlFloat(frameNode, 'width', def.frameWidth),
        height: readXmlFloat(frameNode, 'height', def.frameHeight),
      });
    }
    if (anim.name && anim.frames.length > 0) {
      def.animations.set(anim.name, anim);
    }
  }

  if (def.animations.size === 0) {
    throw new Error(`序列帧 XML 没有可用的 animation: ${src}`);
  }
  if (!def.defaultAnimation || !def.animations.has(def.defaultAnimation)) {
    def.defaultAnimation = def.animations.keys().next().value;
  }
  return def;
}
