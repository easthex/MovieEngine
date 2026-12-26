// MovieActionClear.js
// 清空舞台上所有图片 / 文本 / 精灵 / 音乐 / 音效对象。
// 属性：delay、id（id 由基类统一处理，未指定时自动生成）。

import { MovieAction } from './MovieAction.js?v=20261226131554';
import { movieRuntime } from './MovieRuntime.js?v=20261226131554';

export class MovieActionClear extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
  }

  nodeType() {
    return 'clear';
  }

  onClone() {
    return new MovieActionClear();
  }

  onStart() {
    movieRuntime.clearElements();
    this.complete();
  }

  toString() {
    return this.appendDelayText('clear');
  }
}
