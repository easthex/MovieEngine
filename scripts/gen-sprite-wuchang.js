// scripts/gen-sprite-wuchang.js
// 生成 assets/sprite_wuchang.png（序列帧贴图）和 assets/sprite_wuchang.xml（序列帧描述）。
// 角色由脚本内的矢量绘制函数程序化绘制，输出 8 列网格贴图（单帧 320x256，锚点在脚底中心）。
// 用法: node scripts/gen-sprite-wuchang.js
// 依赖：本机有 Edge / Chrome（无头模式截图 SVG 得到透明背景 PNG）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FRAME_W = 320;
const FRAME_H = 256;
const COLS = 8;
const ANCHOR_X = 160;
const ANCHOR_Y = 240;
const OUT_PNG = path.join(ROOT, 'assets', 'sprite_wuchang.png');
const OUT_XML = path.join(ROOT, 'assets', 'sprite_wuchang.xml');

// ---------------------------------------------------------------- 颜色
const C = {
  skin: '#ffe4d4',
  skinShade: '#f0c3b0',
  hair: '#1c1c22',
  hairHi: '#34343f',
  red: '#b3262e',
  redDark: '#7c151c',
  armor: '#26262e',
  armorLight: '#3c3c48',
  gold: '#d9b45c',
  goldDark: '#8a6c2a',
  blade: '#cfd4de',
  bladeEdge: '#8f96a4',
  boot: '#1a1a20',
  eye: '#2a1418',
  iris: '#8e2f33',
  outline: '#141418',
  mouth: '#7a2b2b',
};

// ---------------------------------------------------------------- 姿态
function basePose() {
  return {
    rootX: 0,
    rootY: 0,
    bodyRot: 0, // 以髋部 (160,192) 为中心的整体旋转
    lean: 0, // 躯干前倾（顺时针为正）
    headTilt: 0,
    armBack: { a1: -10, a2: 18 },
    armFront: { a1: 25, a2: 45 },
    legBack: { a1: -8, a2: 4 },
    legFront: { a1: 8, a2: -4 },
    sword: 55, // 剑的绝对角度：0=向右，90=向上，-90=向下
    ponytail: 0,
    eyes: 'open', // open | half | closed
    mouth: 'normal', // normal | open | pain
  };
}

function makePose(over = {}) {
  const base = basePose();
  const pose = { ...base, ...over };
  for (const key of ['armBack', 'armFront', 'legBack', 'legFront']) {
    pose[key] = { ...base[key], ...(over[key] || {}) };
  }
  return pose;
}

function deg2rad(d) {
  return (d * Math.PI) / 180;
}

// 角度定义：0=向下，正=向 +x（角色面朝右）
function joint(x, y, angleDeg, len) {
  const a = deg2rad(angleDeg);
  return { x: x + Math.sin(a) * len, y: y + Math.cos(a) * len };
}

function n(v) {
  return Number(v.toFixed(2));
}

// ---------------------------------------------------------------- 绘制部件
function drawLeg(parts, hipX, hipY, leg) {
  const knee = joint(hipX, hipY, leg.a1, 23);
  const ankle = joint(knee.x, knee.y, leg.a1 + leg.a2, 21);
  const cuff = {
    x: knee.x + (ankle.x - knee.x) * 0.66,
    y: knee.y + (ankle.y - knee.y) * 0.66,
  };
  parts.push(
    `<polyline points="${n(hipX)},${n(hipY)} ${n(knee.x)},${n(knee.y)} ${n(ankle.x)},${n(ankle.y)}" ` +
      `fill="none" stroke="${C.armor}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  parts.push(
    `<line x1="${n(knee.x)}" y1="${n(knee.y)}" x2="${n(cuff.x)}" y2="${n(cuff.y)}" ` +
      `stroke="${C.red}" stroke-width="12" stroke-linecap="round"/>`,
  );
  parts.push(
    `<ellipse cx="${n(knee.x)}" cy="${n(knee.y)}" rx="8" ry="7" fill="${C.armorLight}" ` +
      `stroke="${C.outline}" stroke-width="1.5"/>`,
  );
  // 靴子（脚尖朝右）
  parts.push(
    `<ellipse cx="${n(ankle.x + 2)}" cy="${n(ankle.y + 5)}" rx="10.5" ry="6.5" fill="${C.boot}" ` +
      `stroke="${C.outline}" stroke-width="1.5"/>`,
  );
  parts.push(
    `<path d="M ${n(ankle.x - 6)} ${n(ankle.y - 1)} q -1 7 5 8 l 11 0 l 0 -8 z" fill="${C.boot}" ` +
      `stroke="${C.outline}" stroke-width="1.2"/>`,
  );
}

function drawArm(parts, shoulder, arm, behind) {
  const elbow = joint(shoulder.x, shoulder.y, arm.a1, 22);
  const hand = joint(elbow.x, elbow.y, arm.a1 + arm.a2, 20);
  const sleeve = behind ? C.redDark : C.red;
  parts.push(
    `<line x1="${n(shoulder.x)}" y1="${n(shoulder.y)}" x2="${n(elbow.x)}" y2="${n(elbow.y)}" ` +
      `stroke="${sleeve}" stroke-width="13" stroke-linecap="round"/>`,
  );
  parts.push(
    `<line x1="${n(elbow.x)}" y1="${n(elbow.y)}" x2="${n(hand.x)}" y2="${n(hand.y)}" ` +
      `stroke="${C.armor}" stroke-width="11" stroke-linecap="round"/>`,
  );
  parts.push(
    `<circle cx="${n(hand.x)}" cy="${n(hand.y)}" r="5.5" fill="${C.skin}" ` +
      `stroke="${C.outline}" stroke-width="1.4"/>`,
  );
  return hand;
}

function drawSword(parts, grip, angleDeg) {
  const a = deg2rad(angleDeg);
  const dx = Math.cos(a);
  const dy = -Math.sin(a);
  const nx = -dy;
  const ny = dx;
  const at = (along, side = 0) => ({
    x: grip.x + dx * along + nx * side,
    y: grip.y + dy * along + ny * side,
  });
  const pommel = at(-15);
  const guard = at(7);
  const tip = at(7 + 80);
  const shoulderA = at(7 + 62, 4.6);
  const shoulderB = at(7 + 62, -4.6);
  const baseA = at(7, 5);
  const baseB = at(7, -5);

  parts.push(
    `<line x1="${n(pommel.x)}" y1="${n(pommel.y)}" x2="${n(guard.x)}" y2="${n(guard.y)}" ` +
      `stroke="${C.armor}" stroke-width="6.5" stroke-linecap="round"/>`,
  );
  parts.push(
    `<circle cx="${n(pommel.x)}" cy="${n(pommel.y)}" r="4" fill="${C.gold}" ` +
      `stroke="${C.goldDark}" stroke-width="1.2"/>`,
  );
  const ga = at(7, 11);
  const gb = at(7, -11);
  parts.push(
    `<line x1="${n(ga.x)}" y1="${n(ga.y)}" x2="${n(gb.x)}" y2="${n(gb.y)}" ` +
      `stroke="${C.bladeEdge}" stroke-width="4" stroke-linecap="round"/>`,
  );
  parts.push(
    `<polygon points="${n(baseA.x)},${n(baseA.y)} ${n(shoulderA.x)},${n(shoulderA.y)} ` +
      `${n(tip.x)},${n(tip.y)} ${n(shoulderB.x)},${n(shoulderB.y)} ${n(baseB.x)},${n(baseB.y)}" ` +
      `fill="${C.blade}" stroke="${C.bladeEdge}" stroke-width="1.6" stroke-linejoin="round"/>`,
  );
  parts.push(
    `<line x1="${n(baseA.x)}" y1="${n(baseA.y)}" x2="${n(tip.x)}" y2="${n(tip.y)}" ` +
      `stroke="#f2f4f8" stroke-width="1.4" opacity="0.9"/>`,
  );
}

function drawHead(parts, pose) {
  parts.push(`<g transform="rotate(${n(pose.headTilt)} 160 134)">`);

  // 马尾（在头后方，可摆动）
  parts.push(`<g transform="rotate(${n(pose.ponytail)} 136 48)">`);
  parts.push(
    `<path d="M 140 48 C 132 14 118 4 108 26 C 99 48 99 92 92 152 ` +
      `C 110 142 126 110 129 76 C 131 62 135 54 142 50 Z" fill="${C.hair}"/>`,
  );
  parts.push(
    `<path d="M 132 40 C 124 22 116 18 111 34 C 106 52 105 82 101 118" ` +
      `fill="none" stroke="${C.hairHi}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>`,
  );
  parts.push(
    `<ellipse cx="134" cy="44" rx="14" ry="7" transform="rotate(-28 134 44)" ` +
      `fill="${C.gold}" stroke="${C.goldDark}" stroke-width="1.5"/>`,
  );
  parts.push('</g>');

  // 后发
  parts.push(`<ellipse cx="157" cy="84" rx="49" ry="46" fill="${C.hair}"/>`);
  parts.push(
    `<path d="M 120 84 C 112 112 116 132 126 144 C 133 128 133 106 133 90 Z" fill="${C.hair}"/>`,
  );

  // 脸
  parts.push(
    `<ellipse cx="163" cy="90" rx="40" ry="38" fill="${C.skin}" stroke="${C.outline}" stroke-width="1.6"/>`,
  );
  parts.push(
    `<ellipse cx="128" cy="98" rx="7" ry="9" fill="${C.skin}" stroke="${C.outline}" stroke-width="1.4"/>`,
  );

  // 眼睛
  const eyes = [
    { x: 150, y: 96, rx: 7.4, ry: 9 },
    { x: 183, y: 96, rx: 6.6, ry: 8.4 },
  ];
  for (const e of eyes) {
    if (pose.eyes === 'closed') {
      parts.push(
        `<path d="M ${e.x - e.rx} ${e.y} q ${e.rx} ${e.ry * 0.7} ${e.rx * 2} 0" fill="none" ` +
          `stroke="${C.outline}" stroke-width="2.6" stroke-linecap="round"/>`,
      );
    } else if (pose.eyes === 'half') {
      parts.push(
        `<ellipse cx="${e.x}" cy="${e.y + 1}" rx="${e.rx}" ry="${e.ry * 0.55}" fill="${C.eye}"/>`,
      );
      parts.push(
        `<ellipse cx="${e.x}" cy="${e.y + 2.5}" rx="${e.rx * 0.7}" ry="${e.ry * 0.38}" fill="${C.iris}"/>`,
      );
      parts.push(
        `<line x1="${e.x - e.rx - 1}" y1="${e.y - e.ry * 0.35}" x2="${e.x + e.rx + 1}" ` +
          `y2="${e.y - e.ry * 0.35}" stroke="${C.outline}" stroke-width="2.4" stroke-linecap="round"/>`,
      );
    } else {
      parts.push(
        `<ellipse cx="${e.x}" cy="${e.y}" rx="${e.rx}" ry="${e.ry}" fill="${C.eye}"/>`,
      );
      parts.push(
        `<ellipse cx="${e.x}" cy="${e.y + 2.6}" rx="${e.rx * 0.7}" ry="${e.ry * 0.55}" fill="${C.iris}"/>`,
      );
      parts.push(
        `<circle cx="${e.x - 2.4}" cy="${e.y - 3.4}" r="2.4" fill="#ffffff"/>`,
      );
    }
  }

  // 眉毛
  if (pose.mouth === 'pain') {
    parts.push(
      `<line x1="140" y1="77" x2="158" y2="81" stroke="${C.hair}" stroke-width="3" stroke-linecap="round"/>`,
    );
    parts.push(
      `<line x1="175" y1="81" x2="193" y2="77" stroke="${C.hair}" stroke-width="3" stroke-linecap="round"/>`,
    );
  } else {
    parts.push(
      `<line x1="140" y1="79" x2="159" y2="76" stroke="${C.hair}" stroke-width="3" stroke-linecap="round"/>`,
    );
    parts.push(
      `<line x1="175" y1="76" x2="193" y2="80" stroke="${C.hair}" stroke-width="3" stroke-linecap="round"/>`,
    );
  }

  // 嘴
  if (pose.mouth === 'open') {
    parts.push(
      `<ellipse cx="173" cy="117" rx="4.6" ry="5.6" fill="${C.mouth}" stroke="${C.outline}" stroke-width="1.5"/>`,
    );
  } else if (pose.mouth === 'pain') {
    parts.push(
      `<path d="M 166 117 Q 173 112 180 117" fill="none" stroke="${C.outline}" stroke-width="2.2" stroke-linecap="round"/>`,
    );
  } else {
    parts.push(
      `<path d="M 168 115 Q 173 118 178 115" fill="none" stroke="${C.outline}" stroke-width="2" stroke-linecap="round"/>`,
    );
  }

  // 刘海
  parts.push(
    `<path d="M 123 86 C 125 50 147 42 166 42 C 190 42 205 60 204 90 ` +
      `C 197 74 189 67 181 71 C 177 79 171 86 165 91 C 163 77 155 69 147 71 ` +
      `C 139 77 131 86 123 94 Z" fill="${C.hair}"/>`,
  );
  parts.push(
    `<path d="M 198 74 C 208 90 208 108 200 122 C 198 108 196 92 194 80 Z" fill="${C.hair}"/>`,
  );
  parts.push(
    `<path d="M 140 56 C 152 48 170 46 184 52" fill="none" stroke="${C.hairHi}" ` +
      `stroke-width="3.5" stroke-linecap="round" opacity="0.8"/>`,
  );

  parts.push('</g>');
}

function drawTorso(parts) {
  // 脖子
  parts.push(
    `<rect x="152" y="120" width="16" height="20" rx="4" fill="${C.skinShade}" ` +
      `stroke="${C.outline}" stroke-width="1.4"/>`,
  );
  // 躯干（红甲）
  parts.push(
    `<path d="M 137 136 Q 160 125 183 136 L 186 172 Q 160 183 134 172 Z" ` +
      `fill="${C.red}" stroke="${C.redDark}" stroke-width="2" stroke-linejoin="round"/>`,
  );
  // 金色纹章
  parts.push(
    `<circle cx="161" cy="157" r="8" fill="${C.gold}" stroke="${C.goldDark}" stroke-width="1.4"/>`,
  );
  parts.push(
    `<path d="M 157 160 Q 161 151 165 160 Q 161 164 157 160 Z" fill="${C.redDark}" opacity="0.85"/>`,
  );
  // 护肩（后肩）
  parts.push(
    `<path d="M 128 133 Q 139 124 152 130 L 151 147 Q 138 152 128 143 Z" ` +
      `fill="${C.armor}" stroke="${C.outline}" stroke-width="1.6"/>`,
  );
  parts.push(
    `<path d="M 132 136 Q 140 131 148 134" fill="none" stroke="${C.gold}" stroke-width="2"/>`,
  );
  // 腰带
  parts.push(
    `<rect x="136" y="170" width="50" height="11" rx="3" fill="${C.armor}" ` +
      `stroke="${C.outline}" stroke-width="1.6"/>`,
  );
  parts.push(
    `<circle cx="161" cy="175.5" r="4.2" fill="${C.gold}" stroke="${C.goldDark}" stroke-width="1.2"/>`,
  );
  // 战裙
  parts.push(
    `<path d="M 136 179 L 186 179 L 195 208 L 127 208 Z" fill="${C.red}" ` +
      `stroke="${C.redDark}" stroke-width="2" stroke-linejoin="round"/>`,
  );
  parts.push(
    `<path d="M 130 201 L 192 201" fill="none" stroke="${C.gold}" stroke-width="2.2"/>`,
  );
  parts.push(
    `<path d="M 160 181 L 160 207" fill="none" stroke="${C.redDark}" stroke-width="1.4" opacity="0.8"/>`,
  );
}

// 返回一个角色 SVG 片段（局部坐标 320x256，脚底中心在 (160,240)）
const GROUND_SHIFT_Y = -9.5; // 让靴底落在锚点 ANCHOR_Y=240
const CHAR_SCALE = 0.88; // 整体缩放，留出挥刀 / 倒地 / 马尾摆动的边距

function drawCharacter(pose) {
  const parts = [];
  parts.push(
    `<g transform="translate(${ANCHOR_X} ${ANCHOR_Y}) scale(${CHAR_SCALE}) translate(${-ANCHOR_X} ${-ANCHOR_Y})">`,
  );
  parts.push(`<g transform="translate(0 ${GROUND_SHIFT_Y})">`);
  parts.push(
    `<g transform="translate(${n(pose.rootX)} ${n(pose.rootY)}) rotate(${n(pose.bodyRot)} 160 192)">`,
  );

  // 腿（不随躯干前倾）
  drawLeg(parts, 153, 194, pose.legBack);
  drawLeg(parts, 169, 194, pose.legFront);

  // 躯干 + 手臂 + 头（随 lean 绕髋部旋转）
  parts.push(`<g transform="rotate(${n(pose.lean)} 160 192)">`);

  drawArm(parts, { x: 148, y: 141 }, pose.armBack, true);
  drawTorso(parts);
  drawHead(parts, pose);
  const hand = drawArm(parts, { x: 176, y: 142 }, pose.armFront, false);
  drawSword(parts, hand, pose.sword);

  parts.push('</g>');
  parts.push('</g>');
  parts.push('</g>');
  parts.push('</g>');
  return parts.join('');
}

// ---------------------------------------------------------------- 动作帧
function buildActions() {
  const actions = [];

  // wait: 呼吸，4 帧循环
  {
    const frames = [];
    for (let i = 0; i < 4; i++) {
      const ph = (i / 4) * Math.PI * 2;
      frames.push(
        makePose({
          rootY: -2 * (0.5 - 0.5 * Math.cos(ph)),
          headTilt: -1.6 * Math.sin(ph),
          ponytail: 4 * Math.sin(ph),
          armFront: { a1: 25 + 2 * Math.sin(ph) },
          armBack: { a1: -10 - 2 * Math.sin(ph) },
          sword: 55 + 2 * Math.sin(ph),
        }),
      );
    }
    actions.push({ name: 'wait', fps: 6, loop: true, frames });
  }

  // walk: 6 帧循环
  {
    const frames = [];
    for (let i = 0; i < 6; i++) {
      const ph = (i / 6) * Math.PI * 2;
      frames.push(
        makePose({
          rootY: -3 * (0.5 - 0.5 * Math.cos(2 * ph)),
          lean: 5,
          headTilt: 1.5 * Math.sin(2 * ph),
          legFront: {
            a1: 26 * Math.sin(ph),
            a2: -24 * Math.max(0, Math.cos(ph)),
          },
          legBack: {
            a1: -26 * Math.sin(ph),
            a2: -24 * Math.max(0, -Math.cos(ph)),
          },
          armFront: { a1: 25 - 10 * Math.sin(ph), a2: 42 },
          armBack: { a1: -10 + 22 * Math.sin(ph), a2: 20 },
          sword: 55 + 6 * Math.sin(ph),
          ponytail: 10 * Math.sin(ph + 0.5),
        }),
      );
    }
    actions.push({ name: 'walk', fps: 10, loop: true, frames });
  }

  // run: 6 帧循环
  {
    const frames = [];
    for (let i = 0; i < 6; i++) {
      const ph = (i / 6) * Math.PI * 2;
      frames.push(
        makePose({
          rootY: -6 * (0.5 - 0.5 * Math.cos(2 * ph)) - 1,
          lean: 14,
          headTilt: 2 * Math.sin(2 * ph) - 2,
          legFront: {
            a1: 42 * Math.sin(ph),
            a2: -46 * Math.max(0, Math.cos(ph)) - 8,
          },
          legBack: {
            a1: -42 * Math.sin(ph),
            a2: -46 * Math.max(0, -Math.cos(ph)) - 8,
          },
          armFront: { a1: 35 - 22 * Math.sin(ph), a2: 55 },
          armBack: { a1: -20 + 40 * Math.sin(ph), a2: 45 },
          sword: 28 + 8 * Math.sin(ph),
          ponytail: 16 * Math.sin(ph + 0.6) + 8,
        }),
      );
    }
    actions.push({ name: 'run', fps: 15, loop: true, frames });
  }

  // attack: 8 帧，hitFrame=3（第 4 帧命中）
  {
    const frames = [
      makePose({
        rootX: -4,
        lean: -6,
        headTilt: -3,
        armFront: { a1: -60, a2: -40 },
        armBack: { a1: 20, a2: 30 },
        sword: 112,
        legFront: { a1: 16, a2: -6 },
        legBack: { a1: -14, a2: 6 },
        eyes: 'open',
      }),
      makePose({
        rootX: -8,
        lean: -12,
        headTilt: -5,
        armFront: { a1: -88, a2: -42 },
        armBack: { a1: 30, a2: 35 },
        sword: 148,
        legFront: { a1: 20, a2: -10 },
        legBack: { a1: -18, a2: 8 },
        ponytail: -10,
        eyes: 'open',
      }),
      makePose({
        rootX: 2,
        lean: 8,
        headTilt: 2,
        armFront: { a1: 15, a2: 18 },
        armBack: { a1: 0, a2: 30 },
        sword: 62,
        legFront: { a1: 26, a2: -14 },
        legBack: { a1: -20, a2: 10 },
        ponytail: 14,
        mouth: 'open',
      }),
      makePose({
        rootX: 8,
        lean: 14,
        headTilt: 4,
        armFront: { a1: 55, a2: 10 },
        armBack: { a1: -25, a2: 30 },
        sword: -12,
        legFront: { a1: 32, a2: -16 },
        legBack: { a1: -24, a2: 12 },
        ponytail: 20,
        eyes: 'open',
        mouth: 'open',
      }),
      makePose({
        rootX: 10,
        lean: 20,
        headTilt: 6,
        armFront: { a1: 82, a2: 22 },
        armBack: { a1: -35, a2: 35 },
        sword: -40,
        legFront: { a1: 30, a2: -14 },
        legBack: { a1: -22, a2: 12 },
        ponytail: 16,
        mouth: 'open',
      }),
      makePose({
        rootX: 8,
        lean: 12,
        headTilt: 3,
        armFront: { a1: 58, a2: 26 },
        armBack: { a1: -18, a2: 28 },
        sword: -10,
        legFront: { a1: 22, a2: -10 },
        legBack: { a1: -16, a2: 8 },
        ponytail: 8,
      }),
      makePose({
        rootX: 4,
        lean: 4,
        headTilt: 1,
        armFront: { a1: 40, a2: 38 },
        armBack: { a1: -12, a2: 22 },
        sword: 30,
        legFront: { a1: 12, a2: -6 },
        legBack: { a1: -10, a2: 5 },
        ponytail: 3,
      }),
      makePose({}),
    ];
    actions.push({ name: 'attack', fps: 14, loop: false, hitFrame: 3, frames });
  }

  // hurt: 3 帧
  {
    const frames = [
      makePose({
        rootX: -8,
        lean: -16,
        headTilt: -8,
        armFront: { a1: -30, a2: 20 },
        armBack: { a1: -50, a2: 30 },
        sword: 40,
        legFront: { a1: 14, a2: -8 },
        legBack: { a1: -16, a2: 10 },
        ponytail: -14,
        eyes: 'closed',
        mouth: 'pain',
      }),
      makePose({
        rootX: -12,
        lean: -10,
        headTilt: -5,
        armFront: { a1: -12, a2: 30 },
        armBack: { a1: -34, a2: 26 },
        sword: 46,
        legFront: { a1: 10, a2: -6 },
        legBack: { a1: -12, a2: 8 },
        ponytail: -8,
        eyes: 'closed',
        mouth: 'pain',
      }),
      makePose({
        rootX: -4,
        lean: -3,
        headTilt: -2,
        armFront: { a1: 12, a2: 40 },
        armBack: { a1: -16, a2: 22 },
        sword: 52,
        legFront: { a1: 8, a2: -5 },
        legBack: { a1: -9, a2: 5 },
        ponytail: -3,
        eyes: 'half',
        mouth: 'pain',
      }),
    ];
    actions.push({ name: 'hurt', fps: 12, loop: false, frames });
  }

  // weak: 虚弱循环，4 帧
  {
    const frames = [];
    for (let i = 0; i < 4; i++) {
      const ph = (i / 4) * Math.PI * 2;
      frames.push(
        makePose({
          rootY: 4 + 1.5 * Math.sin(ph),
          lean: 13 + 1.5 * Math.sin(ph),
          headTilt: 14 + 2 * Math.sin(ph),
          armFront: { a1: 8 + 2 * Math.sin(ph), a2: 8 },
          armBack: { a1: -4, a2: 10 },
          sword: -38 + 3 * Math.sin(ph),
          legFront: { a1: 14, a2: -22 },
          legBack: { a1: -12, a2: 14 },
          ponytail: 6 + 4 * Math.sin(ph),
          eyes: 'half',
          mouth: 'normal',
        }),
      );
    }
    actions.push({ name: 'weak', fps: 5, loop: true, frames });
  }

  // dead: 8 帧，末帧为倒地定格
  {
    const frames = [
      // 0 踉跄
      makePose({
        rootX: -6,
        lean: -14,
        headTilt: -8,
        armFront: { a1: -30, a2: 20 },
        armBack: { a1: -48, a2: 26 },
        sword: 42,
        legFront: { a1: 12, a2: -10 },
        legBack: { a1: -14, a2: 8 },
        ponytail: -12,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 1 膝盖发软
      makePose({
        rootX: -12,
        rootY: 6,
        lean: 8,
        headTilt: 8,
        armFront: { a1: 6, a2: 20 },
        armBack: { a1: -8, a2: 20 },
        sword: -30,
        legFront: { a1: 26, a2: -46 },
        legBack: { a1: -22, a2: 30 },
        ponytail: 4,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 2 前倾倒下
      makePose({
        rootX: -26,
        rootY: 4,
        bodyRot: 34,
        lean: 10,
        headTilt: 8,
        armFront: { a1: 30, a2: 30 },
        armBack: { a1: -20, a2: 30 },
        sword: 10,
        legFront: { a1: 22, a2: -36 },
        legBack: { a1: -18, a2: 24 },
        ponytail: 10,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 3 继续倒下
      makePose({
        rootX: -36,
        rootY: 4,
        bodyRot: 62,
        lean: 6,
        headTilt: 4,
        armFront: { a1: 46, a2: 26 },
        armBack: { a1: -30, a2: 26 },
        sword: 87,
        legFront: { a1: 14, a2: -24 },
        legBack: { a1: -12, a2: 16 },
        ponytail: 14,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 4 落地
      makePose({
        rootX: -44,
        rootY: 2,
        bodyRot: 82,
        lean: 2,
        headTilt: 0,
        armFront: { a1: 62, a2: 22 },
        armBack: { a1: -42, a2: 20 },
        sword: -90,
        legFront: { a1: 8, a2: -12 },
        legBack: { a1: -6, a2: 8 },
        ponytail: 6,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 5 落地回弹
      makePose({
        rootX: -44,
        rootY: 0,
        bodyRot: 79,
        lean: 2,
        headTilt: 1,
        armFront: { a1: 58, a2: 22 },
        armBack: { a1: -38, a2: 20 },
        sword: -88,
        legFront: { a1: 8, a2: -12 },
        legBack: { a1: -6, a2: 8 },
        ponytail: 2,
        eyes: 'closed',
        mouth: 'pain',
      }),
      // 6 静止
      makePose({
        rootX: -44,
        rootY: 2,
        bodyRot: 82,
        lean: 2,
        headTilt: 0,
        armFront: { a1: 64, a2: 18 },
        armBack: { a1: -44, a2: 18 },
        sword: -93,
        legFront: { a1: 6, a2: -10 },
        legBack: { a1: -4, a2: 6 },
        ponytail: 0,
        eyes: 'closed',
        mouth: 'normal',
      }),
      // 7 躺尸定格（单独一张尸体姿态）
      makePose({
        rootX: -44,
        rootY: 2,
        bodyRot: 82,
        lean: 2,
        headTilt: 0,
        armFront: { a1: 66, a2: 16 },
        armBack: { a1: -46, a2: 16 },
        sword: -95,
        legFront: { a1: 5, a2: -8 },
        legBack: { a1: -3, a2: 5 },
        ponytail: -2,
        eyes: 'closed',
        mouth: 'normal',
      }),
    ];
    actions.push({ name: 'dead', fps: 10, loop: false, frames });
  }

  // cast: 6 帧，hitFrame=2（第 3 帧释放）
  {
    const frames = [
      makePose({
        lean: -3,
        headTilt: -2,
        armFront: { a1: 112, a2: 20 },
        armBack: { a1: -20, a2: 25 },
        sword: 80,
        legFront: { a1: 10, a2: -6 },
        legBack: { a1: -10, a2: 6 },
      }),
      makePose({
        rootY: -2,
        lean: -6,
        headTilt: -4,
        armFront: { a1: 132, a2: 18 },
        armBack: { a1: -30, a2: 30 },
        sword: 82,
        legFront: { a1: 10, a2: -6 },
        legBack: { a1: -10, a2: 6 },
        ponytail: -8,
        eyes: 'closed',
      }),
      makePose({
        rootX: 8,
        lean: 8,
        headTilt: 2,
        armFront: { a1: 100, a2: 8 },
        armBack: { a1: -36, a2: 32 },
        sword: 82,
        legFront: { a1: 16, a2: -10 },
        legBack: { a1: -14, a2: 8 },
        ponytail: 14,
        eyes: 'open',
        mouth: 'open',
      }),
      makePose({
        rootX: 6,
        lean: 4,
        headTilt: 1,
        armFront: { a1: 80, a2: 14 },
        armBack: { a1: -24, a2: 26 },
        sword: 70,
        legFront: { a1: 14, a2: -8 },
        legBack: { a1: -12, a2: 7 },
        ponytail: 8,
      }),
      makePose({
        rootX: 2,
        lean: 1,
        armFront: { a1: 50, a2: 32 },
        armBack: { a1: -14, a2: 20 },
        sword: 60,
        ponytail: 3,
      }),
      makePose({}),
    ];
    actions.push({ name: 'cast', fps: 12, loop: false, hitFrame: 2, frames });
  }

  return actions;
}

// ---------------------------------------------------------------- 贴图输出
function buildSheetSvg(actions) {
  const all = [];
  for (const action of actions) {
    for (const pose of action.frames) {
      all.push({ action, pose });
    }
  }
  const rows = Math.ceil(all.length / COLS);
  const sheetW = COLS * FRAME_W;
  const sheetH = rows * FRAME_H;

  let body = '';
  let index = 0;
  for (const action of actions) {
    for (const pose of action.frames) {
      const col = index % COLS;
      const row = Math.floor(index / COLS);
      body += `<g transform="translate(${col * FRAME_W} ${row * FRAME_H})">${drawCharacter(pose)}</g>`;
      index++;
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}" ` +
    `viewBox="0 0 ${sheetW} ${sheetH}">${body}</svg>`;
  return { svg, sheetW, sheetH, rows, total: all.length };
}

function findBrowser() {
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function renderPng(svg, sheetW, sheetH) {
  const browser = findBrowser();
  if (!browser) {
    throw new Error('找不到 Edge / Chrome，无法把 SVG 栅格化为 PNG');
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'movieengine-sprite-'));
  const htmlFile = path.join(tmpDir, 'sheet.html');
  const pngFile = path.join(tmpDir, 'sheet.png');
  const profileDir = path.join(tmpDir, 'profile');
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block}' +
    `</style></head><body>${svg}</body></html>`;
  fs.writeFileSync(htmlFile, html, 'utf8');

  const fileUrl = 'file:///' + htmlFile.replace(/\\/g, '/').replace(/^\//, '');
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    `--window-size=${sheetW},${sheetH}`,
    `--user-data-dir=${profileDir}`,
    `--screenshot=${pngFile}`,
    fileUrl,
  ];
  execFileSync(browser, args, { stdio: 'ignore', timeout: 120000 });
  if (!fs.existsSync(pngFile)) {
    throw new Error('无头浏览器未输出 PNG');
  }
  fs.copyFileSync(pngFile, OUT_PNG);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// ---------------------------------------------------------------- XML 输出
function buildXml(actions, sheetW, sheetH) {
  const lines = [];
  lines.push('<?xml version="1.0" encoding="utf-8"?>');
  lines.push(
    `<sprite name="wuchang" texture="sprite_wuchang.png" width="${sheetW}" height="${sheetH}" ` +
      `frameWidth="${FRAME_W}" frameHeight="${FRAME_H}" anchorX="${ANCHOR_X}" anchorY="${ANCHOR_Y}" ` +
      'defaultAnimation="wait" flipX="true">',
  );
  lines.push(
    '  <!-- 帧坐标 x/y 为贴图像素；锚点 anchorX/anchorY 为单帧内脚底中心像素坐标；' +
      'hitFrame 为动作内 0 起始的帧序号；默认面朝右，面朝左由程序水平翻转。 -->',
  );
  let index = 0;
  for (const action of actions) {
    let attrs = `name="${action.name}" fps="${action.fps}" loop="${action.loop ? 'true' : 'false'}"`;
    if (Number.isInteger(action.hitFrame)) attrs += ` hitFrame="${action.hitFrame}"`;
    attrs += ` frameCount="${action.frames.length}"`;
    lines.push(`  <animation ${attrs}>`);
    for (let i = 0; i < action.frames.length; i++) {
      const col = index % COLS;
      const row = Math.floor(index / COLS);
      lines.push(
        `    <frame name="${action.name}_${i}" x="${col * FRAME_W}" y="${row * FRAME_H}" ` +
          `width="${FRAME_W}" height="${FRAME_H}"/>`,
      );
      index++;
    }
    lines.push('  </animation>');
  }
  lines.push('</sprite>');
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- 校验
function decodePng(file) {
  const buf = fs.readFileSync(file);
  let off = 8;
  let w = 0;
  let h = 0;
  let colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString('ascii');
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = w * bpp + 1;
  const pixels = Buffer.alloc(w * h * bpp);
  let prev = Buffer.alloc(w * bpp);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * stride];
    const line = raw.slice(y * stride + 1, y * stride + 1 + w * bpp);
    const cur = Buffer.alloc(w * bpp);
    for (let x = 0; x < w * bpp; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    cur.copy(pixels, y * w * bpp);
    prev = cur;
  }
  return {
    width: w,
    height: h,
    alphaAt: (x, y) => (bpp === 4 ? pixels[(y * w + x) * 4 + 3] : 255),
  };
}

function verifySheet(file, actions) {
  const png = decodePng(file);
  const problems = [];
  if (png.width !== COLS * FRAME_W) problems.push(`贴图宽度 ${png.width} != ${COLS * FRAME_W}`);
  const rows = Math.ceil(actions.reduce((s, a) => s + a.frames.length, 0) / COLS);
  if (png.height !== rows * FRAME_H) problems.push(`贴图高度 ${png.height} != ${rows * FRAME_H}`);

  let index = 0;
  for (const action of actions) {
    for (let i = 0; i < action.frames.length; i++) {
      const col = index % COLS;
      const row = Math.floor(index / COLS);
      let minX = FRAME_W;
      let maxX = -1;
      let minY = FRAME_H;
      let maxY = -1;
      let count = 0;
      for (let y = 0; y < FRAME_H; y++) {
        for (let x = 0; x < FRAME_W; x++) {
          if (png.alphaAt(col * FRAME_W + x, row * FRAME_H + y) > 8) {
            count++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (count === 0) {
        problems.push(`帧 ${action.name}_${i} 为空`);
      } else if (minX <= 1 || maxX >= FRAME_W - 2 || minY <= 1 || maxY >= FRAME_H - 2) {
        problems.push(
          `帧 ${action.name}_${i} 可能被裁切：bbox=(${minX},${minY})-(${maxX},${maxY})`,
        );
      }
      index++;
    }
  }
  return problems;
}

function main() {
  if (fs.existsSync(OUT_PNG) && !process.argv.includes('--force')) {
    console.error('assets/sprite_wuchang.png 已存在（可能是手工修复/替换过的美术资源）。');
    console.error('如需用程序化绘制的占位图覆盖，请加参数：node scripts/gen-sprite-wuchang.js --force');
    process.exitCode = 1;
    return;
  }
  const actions = buildActions();
  const { svg, sheetW, sheetH, rows, total } = buildSheetSvg(actions);
  fs.mkdirSync(path.dirname(OUT_PNG), { recursive: true });
  renderPng(svg, sheetW, sheetH);
  fs.writeFileSync(OUT_XML, buildXml(actions, sheetW, sheetH), 'utf8');

  console.log(`已生成 ${path.relative(ROOT, OUT_PNG)}：${sheetW}x${sheetH}（${COLS} 列 x ${rows} 行，共 ${total} 帧）`);
  console.log(`已生成 ${path.relative(ROOT, OUT_XML)}：${actions.map((a) => `${a.name}(${a.frames.length})`).join(' ')}`);

  const problems = verifySheet(OUT_PNG, actions);
  if (problems.length > 0) {
    for (const problem of problems) console.warn(`[校验] ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('[校验] 45 帧均非空且未触及帧边界');
  }
}

if (require.main === module) {
  main();
}

module.exports = { buildActions, buildSheetSvg, drawCharacter };
