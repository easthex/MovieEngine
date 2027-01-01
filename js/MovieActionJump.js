// MovieActionJump.js
// 立即跳转到指定 movie 或 clip（无 UI，不阻塞 clip）。
// 属性：movie / clip（同时存在时优先执行 movie）、delay、id。
// clip 仅在未指定 movie 时有效，表示当前 movie 内的目标 clip。

import { MovieAction } from './MovieAction.js?v=20270101015127';
import { readXmlString } from './MovieNode.js?v=20270101015127';
import { movieRuntime } from './MovieRuntime.js?v=20270101015127';

export class MovieActionJump extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.movie = '';
    this.clip = '';

    if (xmlNode) {
      this.movie = readXmlString(xmlNode, 'movie', '');
      this.clip = readXmlString(xmlNode, 'clip', '');
    }
  }

  nodeType() {
    return 'jump';
  }

  onClone() {
    const action = new MovieActionJump();
    action.movie = this.movie;
    action.clip = this.clip;
    return action;
  }

  onReady() {
    return !!(this.movie || this.clip);
  }

  onStart() {
    const movie = this.movie || '';
    const clip = this.clip || '';
    // 先完成自身，避免 jumpToClip 重置当前 clip 后又被误标完成
    if (!this.isCompleted()) {
      this.complete();
      this.notifyStopped();
    }
    const handled = movieRuntime.requestJump({ movie, clip });
    if (!handled) {
      console.warn('[MovieActionJump] 未处理的跳转:', { movie, clip });
    }
  }

  toString() {
    let text = 'jump';
    if (this.movie) text += ` movie="${this.movie}"`;
    if (this.clip) text += ` clip="${this.clip}"`;
    return this.appendDelayText(text);
  }
}
