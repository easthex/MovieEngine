// MovieNode.js
// 对应 C++ MovieHelper.h 中的 CMovieNode / CMovieItem
// 以及 XML 读取辅助函数。

export function xmlLocalName(node) {
  if (!node) return '';
  return node.localName || (node.nodeName ? node.nodeName.split(':').pop() : '');
}

export function xmlChildren(node, name = null) {
  const result = [];
  if (!node) return result;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType !== 1) continue;
    if (name !== null && xmlLocalName(child) !== name) continue;
    result.push(child);
  }
  return result;
}

export function readXmlString(node, name, defaultValue = '') {
  if (!node) return defaultValue;
  const value = node.getAttribute(name);
  return value === null ? defaultValue : value;
}

export function readXmlFloat(node, name, defaultValue = 0) {
  if (!node) return defaultValue;
  const raw = node.getAttribute(name);
  if (raw === null || raw === '') return defaultValue;
  const value = parseFloat(raw);
  return Number.isFinite(value) ? value : defaultValue;
}

export function readXmlInt(node, name, defaultValue = 0) {
  if (!node) return defaultValue;
  const raw = node.getAttribute(name);
  if (raw === null || raw === '') return defaultValue;
  const value = parseInt(raw, 10);
  return Number.isFinite(value) ? value : defaultValue;
}

export function readXmlBool(node, name, defaultValue = false) {
  if (!node) return defaultValue;
  const raw = node.getAttribute(name);
  if (raw === null || raw === '') return defaultValue;
  return raw === 'true' || raw === '1';
}

export function formatFloat(value) {
  if (!Number.isFinite(value)) return '0';
  return String(parseFloat(value.toFixed(6)));
}

export class MovieNode {
  constructor() {
    this.started = false;
    this.completed = false;
  }

  isStarted() {
    return this.started;
  }

  start() {
    this.started = true;
  }

  isCompleted() {
    return this.completed;
  }

  complete() {
    this.completed = true;
  }

  reset() {
    this.started = false;
    this.completed = false;
  }

  nodeType() {
    return 'node';
  }

  toString() {
    return '';
  }

  toXml() {
    return '';
  }
}

export class MovieItem extends MovieNode {
  constructor() {
    super();
    this.delay = 0;
    this.sumElapse = 0;
  }

  reset() {
    super.reset();
    this.sumElapse = 0;
  }
}
