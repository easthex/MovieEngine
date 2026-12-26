// MovieActionRemove.js
// 删除指定 id 的场景元素（图片 / 文本 / 精灵 / 音乐 / 音效）。
// 属性：target（或直接用 id）、delay。

import { MovieAction } from './MovieAction.js?v=20261226122509';
import { readXmlString } from './MovieNode.js?v=20261226122509';
import { movieRuntime } from './MovieRuntime.js?v=20261226122509';

export class MovieActionRemove extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.targetId = '';
    if (xmlNode) {
      // 只把显式指定的 id 当作 target 回退值，自动生成的 id 不能作为目标元素。
      this.targetId = readXmlString(xmlNode, 'target', '') || readXmlString(xmlNode, 'id', '');
    }
  }

  nodeType() {
    return 'remove';
  }

  onClone() {
    const action = new MovieActionRemove();
    action.targetId = this.targetId;
    return action;
  }

  onStart() {
    movieRuntime.removeElementsById(this.targetId);
    this.complete();
  }

  toString() {
    let text = 'remove';
    if (this.targetId) text += ` target="${this.targetId}"`;
    return this.appendDelayText(text);
  }
}
