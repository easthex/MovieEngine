// MovieActionSound.js
// 对应 C++ CMovieActionSound：播放一次音效，播放后立即完成。

import { MovieAction } from './MovieAction.js?v=20261224143809';
import { readXmlString } from './MovieNode.js?v=20261224143809';
import { movieRuntime } from './MovieRuntime.js?v=20261224143809';

export class MovieActionSound extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
    }
  }

  nodeType() {
    return 'sound';
  }

  onClone() {
    const action = new MovieActionSound();
    action.src = this.src;
    return action;
  }

  onStart() {
    if (this.src) {
      movieRuntime.playSound(this.src);
    }
    this.complete();
  }

  toString() {
    let text = `sound src="${this.src}"`;
    return this.appendDelayText(text);
  }
}
