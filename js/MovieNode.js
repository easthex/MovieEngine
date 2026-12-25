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

// 给 XML DOM 元素标注其在原始 XML 文本中的起始行号，供运行时窗口高亮使用。
export function annotateXmlLines(root, xmlText) {
  if (!root) return;
  const source = String(xmlText || '');
  const elements = [];
  const collect = (node) => {
    if (!node || node.nodeType !== 1) return;
    elements.push(node);
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) collect(child);
    }
  };
  collect(root);
  if (elements.length === 0) return;

  const tagLines = [];
  let line = 1;
  let cursor = 0;
  const lineAt = (index) => {
    for (let i = cursor; i < index; i++) {
      if (source.charCodeAt(i) === 10) line++;
    }
    cursor = index;
    return line;
  };
  const findTagEnd = (start) => {
    let quote = '';
    for (let i = start; i < source.length; i++) {
      const ch = source[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        return i;
      }
    }
    return -1;
  };

  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end < 0 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      i = end < 0 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (source.startsWith('<!', lt)) {
      const end = findTagEnd(lt + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith('</', lt)) {
      const end = findTagEnd(lt + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    const end = findTagEnd(lt + 1);
    if (end < 0) break;
    tagLines.push(lineAt(lt));
    i = end + 1;
  }

  for (let index = 0; index < elements.length; index++) {
    const element = elements[index];
    element.__sourceLine = tagLines[index] || 1;
    element.__sourceXml = source;
  }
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
