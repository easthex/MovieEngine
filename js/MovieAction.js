// MovieAction.js
// 对应 C++ MovieAction.h / MovieAction.cpp 中的 CMovieAction。

import { MovieItem, readXmlFloat, readXmlString, formatFloat } from './MovieNode.js?v=20261224104515';

export const MatchHost = {
  None: 0,
  Source: 1,
  Target: 2,
};

export class MovieAction extends MovieItem {
  constructor(xmlNode = null) {
    super();
    this.id = '';
    this.matchHost = MatchHost.None;
    this.matchVar = '';
    this.clip = null;
    this.stopped = false;

    if (xmlNode) {
      this.id = readXmlString(xmlNode, 'id', '');
      this.delay = readXmlFloat(xmlNode, 'delay', 0);
      const matchHostName = readXmlString(xmlNode, 'match-host', '');
      if (matchHostName === 'Source') this.matchHost = MatchHost.Source;
      else if (matchHostName === 'Target') this.matchHost = MatchHost.Target;
      else this.matchHost = MatchHost.None;
      this.matchVar = readXmlString(xmlNode, 'match-var', '');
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
      action.id = this.id;
      action.delay = this.delay;
      action.matchHost = this.matchHost;
      action.matchVar = this.matchVar;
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
    if (this.id) text += ` id="${this.id}"`;
    if (this.delay) text += ` delay="${formatFloat(this.delay)}"`;
    return text;
  }
}
