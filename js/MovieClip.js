// MovieClip.js
// 对应 C++ MovieClip.h / MovieClip.cpp 中的 CMovieClip。
// clip 由并发执行的多个 action 组成，所有 action 完成后 clip 完成。

import {
  MovieItem,
  xmlChildren,
  xmlLocalName,
  readXmlFloat,
  readXmlString,
  readXmlInt,
  readXmlBool,
  formatFloat,
} from './MovieNode.js?v=20261230100810';
import { movieRuntime } from './MovieRuntime.js?v=20261230100810';
import { MovieActionSound } from './MovieActionSound.js?v=20261230100810';
import { MovieActionMusic } from './MovieActionMusic.js?v=20261230100810';
import { MovieActionImage } from './MovieActionImage.js?v=20261230100810';
import { MovieActionLabel } from './MovieActionLabel.js?v=20261230100810';
import { MovieActionChoice } from './MovieActionChoice.js?v=20261230100810';
import { MovieActionJump } from './MovieActionJump.js?v=20261230100810';
import { MovieActionMove } from './MovieActionMove.js?v=20261230100810';
import { MovieActionRemove } from './MovieActionRemove.js?v=20261230100810';
import { MovieActionClear } from './MovieActionClear.js?v=20261230100810';
import { MovieActionSprite } from './MovieActionSprite.js?v=20261230100810';

export class MovieClip extends MovieItem {
  constructor() {
    super();
    this.movie = null;
    this.id = '';
    this.sceneId = '';
    this.continuous = false;
    this.index = 0;
    this.actions = [];
    this.sourceLine = 0;
    this.sourceXml = null;
  }

  static fromXml(xmlNode, movie = null) {
    const clip = new MovieClip();
    clip.movie = movie;
    clip.delay = readXmlFloat(xmlNode, 'delay', 0);
    clip.id = readXmlString(xmlNode, 'id', '');
    clip.sceneId = readXmlString(xmlNode, 'scene', '');
    clip.index = readXmlInt(xmlNode, 'index', 0);
    clip.continuous = readXmlBool(xmlNode, 'continuous', false);
    clip.sourceLine = xmlNode.__sourceLine || 0;
    clip.sourceXml = xmlNode.__sourceXml || null;
    for (const child of xmlChildren(xmlNode)) {
      const action = MovieClip.createAction(child);
      if (action) clip.appendAction(action);
    }
    return clip;
  }

  static createAction(xmlNode) {
    const nodeName = xmlLocalName(xmlNode);
    switch (nodeName) {
      case 'sound':
        return new MovieActionSound(xmlNode);
      case 'music':
        return new MovieActionMusic(xmlNode);
      case 'image':
        return new MovieActionImage(xmlNode);
      case 'label':
        return new MovieActionLabel(xmlNode);
      case 'text':
        return new MovieActionLabel(xmlNode);
      case 'choice':
        return new MovieActionChoice(xmlNode);
      case 'jump':
        return new MovieActionJump(xmlNode);
      case 'move':
        return new MovieActionMove(xmlNode);
      case 'remove':
        return new MovieActionRemove(xmlNode);
      case 'clear':
        return new MovieActionClear(xmlNode);
      case 'sprite':
        return new MovieActionSprite(xmlNode);
      default:
        console.warn(`[MovieClip] 未支持的 action 节点: <${nodeName}>`);
        return null;
    }
  }

  nodeType() {
    return 'clip';
  }

  setId(id) {
    this.id = id;
    return this;
  }

  setScene(sceneId) {
    this.sceneId = sceneId;
    return this;
  }

  setDelay(delay) {
    this.delay = delay;
    return this;
  }

  setContinuous(continuous) {
    this.continuous = continuous;
    return this;
  }

  setIndex(index) {
    this.index = index;
    return this;
  }

  clone() {
    const clip = new MovieClip();
    clip.delay = this.delay;
    clip.id = this.id;
    clip.continuous = this.continuous;
    clip.sceneId = this.sceneId;
    clip.index = this.index;
    clip.sourceLine = this.sourceLine;
    clip.sourceXml = this.sourceXml;
    for (const action of this.actions) {
      clip.appendAction(action.clone());
    }
    return clip;
  }

  reset() {
    super.reset();
    for (const action of this.actions) action.reset();
  }

  appendAction(action, delay = 0) {
    if (action) {
      this.actions.push(action);
      action.clip = this;
      if (delay > 0) action.setDelay(delay);
    }
    return this;
  }

  update(elapse) {
    if (this.sceneId && !movieRuntime.hasScene(this.sceneId)) {
      this.complete();
      return;
    }
    if (this.isCompleted()) return;
    this.sumElapse += elapse;
    if (this.sumElapse >= this.delay) {
      this.start();
      let completed = true;
      for (const action of this.actions) {
        action.update(elapse);
        if (!action.isCompleted()) completed = false;
      }
      if (completed) this.complete();
    }
  }

  stop() {
    if (this.isCompleted()) return;
    for (const action of this.actions) action.stop();
    this.complete();
  }

  distinctActions() {
    const seen = new Set();
    this.actions = this.actions.filter((action) => {
      const text = typeof action.toXml === 'function' ? action.toXml() : action.toString();
      if (!text) return true;
      if (seen.has(text)) return false;
      seen.add(text);
      return true;
    });
  }

  toString() {
    let text = 'clip';
    if (this.id) text += ` id="${this.id}"`;
    if (this.delay) text += ` delay="${formatFloat(this.delay)}"`;
    if (this.continuous) text += ' continuous="true"';
    if (this.sceneId) text += ` scene="${this.sceneId}"`;
    return text;
  }

  toXml() {
    let text = ' <clip';
    if (this.id) text += ` id="${this.id}"`;
    if (this.delay) text += ` delay="${formatFloat(this.delay)}"`;
    if (this.continuous) text += ' continuous="true"';
    if (this.sceneId) text += ` scene="${this.sceneId}"`;
    if (this.index) text += ` index="${this.index}"`;
    text += '>';
    for (const action of this.actions) {
      const actionXml = action.toXml();
      if (actionXml) text += `\n${actionXml}`;
    }
    text += '\n </clip>';
    return text;
  }
}
