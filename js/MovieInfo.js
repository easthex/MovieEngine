// MovieInfo.js
// 对应 C++ MovieInfo.h / MovieInfo.cpp 中的 CMovieInfo。
// movie 由顺序执行的多个 clip 组成，所有 clip 完成后 movie 完成。

import {
  MovieNode,
  xmlChildren,
  xmlLocalName,
  readXmlString,
  readXmlInt,
  readXmlBool,
  annotateXmlLines,
} from './MovieNode.js?v=20261226125406';
import { MovieClip } from './MovieClip.js?v=20261226125406';

export class MovieInfo extends MovieNode {
  constructor(id = '', concurrent = false) {
    super();
    this.id = id;
    this.tag = 0;
    this.template = '';
    this.concurrent = concurrent;
    this.scenes = '';
    this.desc = '';
    this.clips = [];
    this.clipIdx = 0;
    this.skipped = false;
    this.xmlText = '';
    this.sourceLine = 1;
  }

  // 解析一个 XML 字符串，根节点必须是 <movie>。
  // options.templates: Map<string, MovieInfo>，用于 template 属性。
  static parse(xmlString, options = {}) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, 'application/xml');
    const parseError = doc.getElementsByTagName('parsererror')[0];
    if (parseError) {
      throw new Error(`XML 解析失败: ${parseError.textContent}`);
    }
    const root = doc.documentElement;
    if (!root) {
      throw new Error('XML 内容为空');
    }
    const rootName = xmlLocalName(root);
    if (rootName !== 'movie') {
      throw new Error(`movie.xsd 根节点必须是 <movie>，实际为 <${rootName}>`);
    }
    annotateXmlLines(root, xmlString);
    const movie = MovieInfo.fromXml(root, options);
    movie.xmlText = xmlString;
    return movie;
  }

  static fromXml(root, options = {}) {
    const id = readXmlString(root, 'id', '');
    const templateId = readXmlString(root, 'template', '');

    let movie = null;
    if (templateId && options.templates && options.templates.has(templateId)) {
      movie = options.templates.get(templateId).clone();
      movie.id = id;
    }
    if (!movie) {
      movie = new MovieInfo(id);
    }
    movie.template = templateId;
    movie.tag = readXmlInt(root, 'tag', 0);
    movie.concurrent = readXmlBool(root, 'concurrent', false);
    movie.scenes = readXmlString(root, 'scenes', '');
    movie.desc = readXmlString(root, 'desc', '');
    movie.sourceLine = root.__sourceLine || 1;

    for (const child of xmlChildren(root)) {
      const nodeName = xmlLocalName(child);
      if (nodeName === 'clip') {
        movie.appendClip(MovieClip.fromXml(child, movie));
      } else if (nodeName === 'loop') {
        const repeat = readXmlInt(child, 'repeat', 1);
        for (let i = 0; i < repeat; i++) {
          for (const clipNode of xmlChildren(child, 'clip')) {
            movie.appendClip(MovieClip.fromXml(clipNode, movie));
          }
        }
      } else {
        console.warn(`[MovieInfo] 未知的 movie 子节点: <${nodeName}>`);
      }
    }

    if (templateId) {
      movie.sortClips();
    }
    return movie;
  }

  static async load(url, options = {}) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`加载 ${url} 失败: HTTP ${response.status}`);
    }
    return MovieInfo.parse(await response.text(), options);
  }

  nodeType() {
    return 'movie';
  }

  setId(id) {
    this.id = id;
    return this;
  }

  setTag(tag) {
    this.tag = tag;
    return this;
  }

  hasTag(tag) {
    return (this.tag & tag) === tag;
  }

  addTag(tag) {
    this.tag |= tag;
    return this;
  }

  setConcurrent(concurrent) {
    this.concurrent = concurrent;
    return this;
  }

  isConcurrent() {
    return this.concurrent;
  }

  setScenes(scenes) {
    this.scenes = scenes;
    return this;
  }

  hasScene(scene) {
    if (!scene) return true;
    return this.scenes
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .includes(scene);
  }

  isSkipped() {
    return this.skipped;
  }

  skip() {
    this.skipped = true;
    this.stop();
  }

  clipIndex() {
    return this.clipIdx;
  }

  appendClip(clip) {
    this.clips.push(clip);
    clip.movie = this;
    return this;
  }

  createClip() {
    const clip = new MovieClip();
    this.appendClip(clip);
    return clip;
  }

  sortClips() {
    this.clips.sort((a, b) => a.index - b.index);
  }

  clone() {
    const movie = new MovieInfo(this.id, this.concurrent);
    movie.tag = this.tag;
    movie.template = this.template;
    movie.scenes = this.scenes;
    movie.desc = this.desc;
    movie.xmlText = this.xmlText;
    movie.sourceLine = this.sourceLine;
    for (const clip of this.clips) {
      movie.appendClip(clip.clone());
    }
    return movie;
  }

  update(elapse) {
    if (this.isCompleted()) return;
    if (!this.isStarted()) this.start();
    if (this.clipIdx < this.clips.length) {
      const clip = this.clips[this.clipIdx];
      clip.update(elapse);
      if (clip.isCompleted()) {
        this.clipIdx++;
        if (clip.continuous) {
          this.update(elapse);
        }
      }
    } else {
      this.complete();
    }
  }

  stop() {
    if (this.isCompleted()) return;
    for (const clip of this.clips) clip.stop();
    this.complete();
  }

  toString() {
    let text = 'movie';
    if (this.id) text += ` id="${this.id}"`;
    if (this.concurrent) text += ' concurrent="true"';
    if (this.scenes) text += ` scenes="${this.scenes}"`;
    return text;
  }

  toXml() {
    let text = '<movie';
    if (this.id) text += ` id="${this.id}"`;
    if (this.tag) text += ` tag="${this.tag}"`;
    if (this.template) text += ` template="${this.template}"`;
    if (this.concurrent) text += ' concurrent="true"';
    if (this.scenes) text += ` scenes="${this.scenes}"`;
    if (this.desc) text += ` desc="${this.desc}"`;
    text += '>';
    for (const clip of this.clips) {
      text += `\n${clip.toXml()}`;
    }
    text += '\n</movie>';
    return text;
  }
}
