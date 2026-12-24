// MovieActionChoice.js
// 弹出选项让用户选择。
// option 支持 movie / clip：
// - movie 和 clip 同时存在时优先执行 movie
// - movie：中断当前 movie，直接执行新的 movie（资源在加载当前 movie 时已提前预加载）
// - clip：自动结束当前 clip，跳转到当前 movie 下指定 id 的 clip

import { MovieAction } from './MovieAction.js?v=20261224104515';
import { xmlChildren, xmlLocalName, readXmlString } from './MovieNode.js?v=20261224104515';
import { movieRuntime } from './MovieRuntime.js?v=20261224104515';

export class MovieActionChoice extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.text = '';
    this.options = [];
    this.ui = null;

    if (xmlNode) {
      this.text = readXmlString(xmlNode, 'text', '');
      for (const child of xmlChildren(xmlNode)) {
        if (xmlLocalName(child) !== 'option') continue;
        this.options.push({
          text: readXmlString(child, 'text', ''),
          movie: readXmlString(child, 'movie', ''),
          clip: readXmlString(child, 'clip', ''),
        });
      }
    }
  }

  nodeType() {
    return 'choice';
  }

  onClone() {
    const action = new MovieActionChoice();
    action.text = this.text;
    action.options = this.options.map((option) => ({ ...option }));
    return action;
  }

  onReady() {
    return this.options.length > 0;
  }

  onStart() {
    this.ui = movieRuntime.showChoice(this.text, this.options, (option) => {
      this.selectOption(option);
    });
  }

  onUpdate(elapse) {}

  onStop() {
    this.hideUi();
  }

  reset() {
    this.hideUi();
    super.reset();
  }

  hideUi() {
    if (this.ui) {
      movieRuntime.hideChoice(this.ui);
      this.ui = null;
    }
  }

  selectOption(option) {
    this.hideUi();
    const movie = option.movie || '';
    const clip = option.clip || '';
    // 先完成自身，避免 jumpToClip 重置当前 clip 后又被误标完成
    if (!this.isCompleted()) {
      this.complete();
      this.notifyStopped();
    }
    const handled = movieRuntime.requestJump({ movie, clip });
    if (!handled) {
      console.warn('[MovieActionChoice] 未处理的跳转:', option);
    }
  }

  toString() {
    let text = 'choice';
    if (this.text) text += ` text="${this.text}"`;
    for (const option of this.options) {
      text += ` option text="${option.text}"`;
      if (option.movie) text += ` movie="${option.movie}"`;
      if (option.clip) text += ` clip="${option.clip}"`;
    }
    return this.appendDelayText(text);
  }
}
