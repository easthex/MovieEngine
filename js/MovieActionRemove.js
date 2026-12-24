// MovieActionRemove.js
// 删除指定 id 的场景元素（图片）。
// 属性：target（或直接用 id）、delay。

import { MovieAction } from './MovieAction.js?v=20261224143809';
import { readXmlString } from './MovieNode.js?v=20261224143809';
import { movieRuntime } from './MovieRuntime.js?v=20261224143809';

export class MovieActionRemove extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.targetId = '';
    if (xmlNode) {
      this.targetId = readXmlString(xmlNode, 'target', '') || this.id;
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
    movieRuntime.removeImagesById(this.targetId);
    this.complete();
  }

  toString() {
    let text = 'remove';
    if (this.targetId) text += ` target="${this.targetId}"`;
    return this.appendDelayText(text);
  }
}
