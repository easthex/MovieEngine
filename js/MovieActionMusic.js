// MovieActionMusic.js
// 对应 C++ CMovieActionMusic：播放背景音乐，会停止上一首音乐。

import { MovieAction } from './MovieAction.js?v=20261224143809';
import { readXmlString, readXmlBool } from './MovieNode.js?v=20261224143809';
import { movieRuntime } from './MovieRuntime.js?v=20261224143809';

export class MovieActionMusic extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.src = '';
    this.loop = false;
    if (xmlNode) {
      this.src = readXmlString(xmlNode, 'src', '');
      this.loop = readXmlBool(xmlNode, 'loop', false);
    }
  }

  nodeType() {
    return 'music';
  }

  onClone() {
    const action = new MovieActionMusic();
    action.src = this.src;
    action.loop = this.loop;
    return action;
  }

  onStart() {
    movieRuntime.playMusic(this.src, this.loop);
    this.complete();
  }

  toString() {
    let text = `music src="${this.src}" loop="${this.loop ? 'true' : 'false'}"`;
    return this.appendDelayText(text);
  }
}
