// MovieActionMove.js
// 移动指定 id 的场景元素（图片 / 文本 / 精灵）。
// 属性：target（或直接用 id）、x、y、duration、delay、easing。
// duration > 0 时在指定时间内按 easing 移动到目标位置；duration 缺省或为 0 时立即移动。

import { MovieAction } from './MovieAction.js?v=20261226131659';
import { readXmlString, readXmlFloat, formatFloat } from './MovieNode.js?v=20261226131659';
import { Tween } from './MovieTween.js?v=20261226131659';
import { movieRuntime } from './MovieRuntime.js?v=20261226131659';

export class MovieActionMove extends MovieAction {
  constructor(xmlNode = null) {
    super(xmlNode);
    this.targetId = '';
    this.x = NaN;
    this.y = NaN;
    this.duration = 0;
    this.elapsed = 0;
    this.easing = 'linear';
    this.moves = [];
    this.progressTween = null;

    if (xmlNode) {
      // 只把显式指定的 id 当作 target 回退值，自动生成的 id 不能作为目标元素。
      this.targetId = readXmlString(xmlNode, 'target', '') || readXmlString(xmlNode, 'id', '');
      this.x = readXmlFloat(xmlNode, 'x', NaN);
      this.y = readXmlFloat(xmlNode, 'y', NaN);
      this.duration = readXmlFloat(xmlNode, 'duration', 0);
      this.easing = readXmlString(xmlNode, 'easing', 'linear');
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
    action.easing = this.easing;
    return action;
  }

  reset() {
    this.elapsed = 0;
    this.moves = [];
    this.progressTween = null;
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
    this.progressTween = null;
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
      return;
    }
    this.progressTween = new Tween({
      property: 'progress',
      from: 0,
      to: 1,
      duration: this.duration,
      easing: this.easing,
    });
  }

  onUpdate(elapse) {
    if (this.isCompleted()) return;
    this.elapsed += elapse;
    const t = this.progressTween ? this.progressTween.update(elapse) : 1;
    for (const move of this.moves) {
      if (!move.record) continue;
      const x = move.startX + (move.targetX - move.startX) * t;
      const y = move.startY + (move.targetY - move.startY) * t;
      movieRuntime.setImagePosition(move.record, x, y);
    }
    if ((this.progressTween && this.progressTween.isCompleted()) || t >= 1) {
      this.complete();
    }
  }

  toString() {
    let text = 'move';
    if (this.targetId) text += ` target="${this.targetId}"`;
    if (Number.isFinite(this.x)) text += ` x="${formatFloat(this.x)}"`;
    if (Number.isFinite(this.y)) text += ` y="${formatFloat(this.y)}"`;
    if (this.duration) text += ` duration="${formatFloat(this.duration)}"`;
    if (this.easing && this.easing !== 'linear') text += ` easing="${this.easing}"`;
    return this.appendDelayText(text);
  }
}
