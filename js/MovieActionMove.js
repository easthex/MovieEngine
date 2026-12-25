// MovieActionMove.js
// 移动指定 id 的场景元素（图片）。
// 属性：target（或直接用 id）、x、y、duration、delay。
// duration > 0 时在指定时间内线性移动到目标位置；duration 缺省或为 0 时立即移动。

import { MovieAction } from './MovieAction.js?v=20261225102944';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261225102944';
import { movieRuntime } from './MovieRuntime.js?v=20261225102944';

export class MovieActionMove extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.targetId = '';
    this.x = NaN;
    this.y = NaN;
    this.duration = 0;
    this.elapsed = 0;
    this.moves = [];

    if (xmlNode) {
      // 只把显式指定的 id 当作 target 回退值，自动生成的 id 不能作为目标元素。
      this.targetId = readXmlString(xmlNode, 'target', '') || readXmlString(xmlNode, 'id', '');
      this.x = readXmlFloat(xmlNode, 'x', NaN);
      this.y = readXmlFloat(xmlNode, 'y', NaN);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
    }
  }

  nodeType() {
    return 'move';
  }

  onClone() {
    const action = new MovieActionMove();
    action.targetId = this.targetId;
    action.x = this.x;
    action.y = this.y;
    action.duration = this.duration;
    return action;
  }

  reset() {
    this.elapsed = 0;
    this.moves = [];
    super.reset();
  }

  onReady() {
    const records = movieRuntime.findImagesById(this.targetId);
    if (records.length === 0) {
      console.warn(`[MovieActionMove] 找不到目标元素 id: ${this.targetId}`);
      return false;
    }
    return true;
  }

  onStart() {
    const records = movieRuntime.findImagesById(this.targetId);
    if (records.length === 0) {
      this.complete();
      return;
    }
    this.elapsed = 0;
    this.moves = records.map((record) => ({
      record,
      startX: record.x,
      startY: record.y,
      targetX: Number.isFinite(this.x) ? this.x : record.x,
      targetY: Number.isFinite(this.y) ? this.y : record.y,
    }));

    if (!(this.duration > 0)) {
      for (const move of this.moves) {
        movieRuntime.setImagePosition(move.record, move.targetX, move.targetY);
      }
      this.complete();
    }
  }

  onUpdate(elapse) {
    this.elapsed += elapse;
    const t = this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 1;
    for (const move of this.moves) {
      if (!move.record) continue;
      const x = move.startX + (move.targetX - move.startX) * t;
      const y = move.startY + (move.targetY - move.startY) * t;
      movieRuntime.setImagePosition(move.record, x, y);
    }
    if (t >= 1) this.complete();
  }

  toString() {
    let text = 'move';
    if (this.targetId) text += ` target="${this.targetId}"`;
    if (Number.isFinite(this.x)) text += ` x="${formatFloat(this.x)}"`;
    if (Number.isFinite(this.y)) text += ` y="${formatFloat(this.y)}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    return this.appendDelayText(text);
  }
}
