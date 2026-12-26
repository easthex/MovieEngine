// MovieAction.js
// 对应 C++ MovieAction.h / MovieAction.cpp 中的 CMovieAction。

import { MovieItem, readXmlFloat, readXmlString, formatFloat } from './MovieNode.js?v=20261226131659';

export const MatchHost = {
  None: 0,
  Source: 1,
  Target: 2,
};

// 自动生成的 action id：随机后缀 + 递增序号，保证本次会话内不重复。
let autoIdSeq = 0;
const issuedActionIds = new Set();

export function generateActionId(prefix = 'action') {
  let id = '';
  do {
    autoIdSeq += 1;
    const rand = Math.random().toString(36).slice(2, 8);
    id = `${prefix || 'action'}_${rand}_${autoIdSeq.toString(36)}`;
  } while (issuedActionIds.has(id));
  issuedActionIds.add(id);
  return id;
}

export class MovieAction extends MovieItem {
  constructor(xmlNode = null) {
    super();
    this.id = '';
    this.autoId = false;
    this.matchHost = MatchHost.None;
    this.matchVar = '';
    this.clip = null;
    this.stopped = false;
    this.sourceLine = 0;
    this.sourceXml = null;

    if (xmlNode) {
      this.sourceLine = xmlNode.__sourceLine || 0;
      this.sourceXml = xmlNode.__sourceXml || null;
      this.id = readXmlString(xmlNode, 'id', '');
      this.delay = readXmlFloat(xmlNode, 'delay', 0);
      const matchHostName = readXmlString(xmlNode, 'match-host', '');
      if (matchHostName === 'Source') this.matchHost = MatchHost.Source;
      else if (matchHostName === 'Target') this.matchHost = MatchHost.Target;
      else this.matchHost = MatchHost.None;
      this.matchVar = readXmlString(xmlNode, 'match-var', '');
    }
    if (!this.id) {
      this.id = generateActionId(this.nodeType());
      this.autoId = true;
    } else {
      issuedActionIds.add(this.id);
    }
  }

  nodeType() {
    return 'action';
  }

  setDelay(delay) {
    this.delay = delay;
    return this;
  }

  reset() {
    super.reset();
    this.stopped = false;
  }

  clone() {
    const action = this.onClone();
    if (action) {
      if (this.autoId) {
        action.id = generateActionId(action.nodeType());
      } else {
        action.id = this.id;
      }
      action.autoId = this.autoId;
      action.delay = this.delay;
      action.matchHost = this.matchHost;
      action.matchVar = this.matchVar;
      action.sourceLine = this.sourceLine;
      action.sourceXml = this.sourceXml;
    }
    return action;
  }

  update(elapse) {
    if (this.isCompleted()) return;
    this.sumElapse += elapse;
    if (this.sumElapse >= this.delay) {
      if (!this.isStarted()) {
        if (this.onReady()) {
          this.start();
          this.onStart();
        } else {
          this.complete();
          return;
        }
      } else {
        this.onUpdate(elapse);
      }
      if (this.isCompleted()) {
        this.notifyStopped();
      }
    }
  }

  stop() {
    if (this.isCompleted()) return;
    const started = this.isStarted();
    this.complete();
    if (started) this.notifyStopped();
  }

  notifyStopped() {
    if (this.stopped) return;
    this.stopped = true;
    this.onStop();
  }

  // 子类需要覆盖的钩子
  onClone() {
    return null;
  }

  onReady() {
    return true;
  }

  onStart() {}

  onUpdate(elapse) {}

  onStop() {}

  toString() {
    return '';
  }

  toXml() {
    const text = this.toString();
    return text ? `  <${text} />` : '';
  }

  appendDelayText(text) {
    if (this.id && !this.autoId) text += ` id="${this.id}"`;
    if (this.delay) text += ` delay="${formatFloat(this.delay)}"`;
    return text;
  }
}
