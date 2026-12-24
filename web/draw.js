'use strict';
// Joints are numbered as InstantHMR's 70 (MHR-70): body 0-20, right hand 21-41, left hand 42-62, each finger from its tip in.
const WRIST = { left: 62, right: 41 }, HAND = { left: 42, right: 21 };
const BODY = [
  [0, 1, 'mid'], [1, 3, 'mid'], [0, 2, 'mid'], [2, 4, 'mid'], [0, 69, 'mid'], [69, 5, 'left'], [69, 6, 'right'], [5, 9, 'left'], [6, 10, 'right'], [9, 10, 'mid'],
  [5, 7, 'left'], [7, 62, 'left'], [6, 8, 'right'], [8, 41, 'right'],
  [9, 11, 'left'], [11, 13, 'left'], [13, 17, 'left'], [17, 15, 'left'], [15, 16, 'left'], [13, 15, 'left'],
  [10, 12, 'right'], [12, 14, 'right'], [14, 20, 'right'], [20, 18, 'right'], [18, 19, 'right'], [14, 18, 'right'],
];
const fingers = side => [0, 1, 2, 3, 4].flatMap(digit => {
  const tip = HAND[side] + 4 * digit;
  return [[WRIST[side], tip + 3, side], [tip + 3, tip + 2, side], [tip + 2, tip + 1, side], [tip + 1, tip, side]];
});
const FINGERS = { left: fingers('left'), right: fingers('right') };

function colors() {
  const css = getComputedStyle(document.documentElement), get = name => css.getPropertyValue(name).trim();
  return { left: get('--red'), right: get('--blue'), mid: get('--ink'), line: get('--line'), soft: get('--soft'), paper: get('--paper'), stage: get('--stage') };
}

/** The canvas's context, its pixels matched to the screen's and its units to CSS pixels. */
function begin(canvas) {
  const ratio = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineCap = g.lineJoin = 'round';
  return { g, w, h };
}

function stroke(g, a, b, color, width) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();
}

/** The box [left, top, right, bottom] around joints in the picture, all in fractions of it. */
function boxOf(joints) {
  const xs = joints.map(p => p[0]), ys = joints.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Where a picture of this width / height lies in the canvas, whole and centred: [x, y, width, height] in CSS pixels. */
function placed(canvas, aspect) {
  const w = canvas.clientWidth, h = canvas.clientHeight, width = Math.min(w, h * aspect), height = width / aspect;
  return [(w - width) / 2, (h - height) / 2, width, height];
}

/** Draws the picture (null for none) and over it the followed person's joints (null for none). */
function drawPicture(canvas, picture, aspect, joints) {
  const { g } = begin(canvas), c = colors(), [x, y, w, h] = placed(canvas, aspect);
  if (picture) g.drawImage(picture, x, y, w, h);
  else {
    g.strokeStyle = c.line;
    g.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }
  if (!joints) return;
  const at = joints.map(p => [x + p[0] * w, y + p[1] * h]);
  const [left, top, right, bottom] = boxOf(at), size = Math.max(right - left, bottom - top), pad = size * .06;
  const thick = Math.max(2, size / 75), edges = [...BODY.map(e => [...e, thick]), ...FINGERS.left.map(e => [...e, thick / 2.4]), ...FINGERS.right.map(e => [...e, thick / 2.4])];
  if (picture) for (const [a, b, , width] of edges) stroke(g, at[a], at[b], 'rgb(255 255 255 / .85)', width + 2.5);
  for (const [a, b, side, width] of edges) stroke(g, at[a], at[b], picture && side === 'mid' ? '#10131a' : c[side], width);
  if (!picture) return;
  // Corners around the one who is followed.
  const x0 = left - pad, y0 = top - pad, x1 = right + pad, y1 = bottom + pad, arm = Math.min(24, size / 6);
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    for (const [color, width] of [['#fff', 6], ['#c1121f', 3]]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(cx + sx * arm, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + sy * arm);
      g.stroke();
    }
  }
}

/** The 3D view: joints in metres, y up, z towards the camera that filmed them. Dragging or the arrow keys turn it. */
class Space {
  constructor(canvas) {
    Object.assign(this, { canvas, yaw: .45, pitch: .12, joints: null, floor: null, middle: null });
    let last = null;
    canvas.addEventListener('pointerdown', e => { last = e; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!last) return;
      this.turn((e.clientX - last.clientX) * .01, (e.clientY - last.clientY) * .01);
      last = e;
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { last = null; });
    canvas.addEventListener('keydown', e => {
      const step = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
      if (!step) return;
      e.preventDefault();
      this.turn(...step);
    });
  }

  turn(yaw, pitch) {
    this.yaw += yaw;
    this.pitch = Math.min(1.5, Math.max(-.3, this.pitch + pitch));
    this.draw();
  }

  front() {
    this.yaw = this.pitch = 0;
    this.draw();
  }

  /** Forgets the floor and place of the person before. */
  clear() {
    this.joints = this.floor = this.middle = null;
    this.draw();
  }

  show(joints) {
    this.joints = joints;
    const low = Math.min(joints[13][1], joints[14][1], joints[15][1], joints[18][1], joints[17][1], joints[20][1]);
    const hips = [(joints[9][0] + joints[10][0]) / 2, (joints[9][2] + joints[10][2]) / 2];
    this.floor = this.floor === null ? low : this.floor + (low - this.floor) * (low < this.floor ? .5 : .03);
    this.middle = this.middle ? this.middle.map((v, i) => v + (hips[i] - v) * .08) : hips;
    this.draw();
  }

  draw() {
    const { g, w, h } = begin(this.canvas), c = colors();
    const [cy, sy, cp, sp] = [Math.cos(this.yaw), Math.sin(this.yaw), Math.cos(this.pitch), Math.sin(this.pitch)];
    const rotate = ([x, y, z]) => { const near = -x * sy + z * cy; return [x * cy + z * sy, y * cp - near * sp, y * sp + near * cp]; };
    const DISTANCE = 5, zoom = Math.min(h / 2.35, w / 2) * DISTANCE, [mx, mz] = this.middle ?? [0, 0], floor = this.floor ?? 0;
    const project = point => {
      const [x, y, z] = rotate([point[0] - mx, point[1] - floor - .92, point[2] - mz]), scale = zoom / (DISTANCE - z);
      return [w / 2 + x * scale, h / 2 - y * scale, scale, z];
    };
    for (let i = -3; i <= 3; i++) {
      const at = i * .5;
      stroke(g, project([mx + at, floor, mz - 1.5]), project([mx + at, floor, mz + 1.5]), c.line, 1);
      stroke(g, project([mx - 1.5, floor, mz + at]), project([mx + 1.5, floor, mz + at]), c.line, 1);
    }
    if (!this.joints) return;
    const at = this.joints.map(project);
    const bones = [...BODY.map(e => [...e, .034]), ...FINGERS.left.map(e => [...e, .011]), ...FINGERS.right.map(e => [...e, .011])];
    bones.sort((p, q) => at[p[0]][3] + at[p[1]][3] - at[q[0]][3] - at[q[1]][3]);
    for (const [a, b, side, width] of bones) stroke(g, at[a], at[b], c[side], Math.max(1.2, width * at[a][2]));
    const [l, r] = [this.joints[3], this.joints[4]], middle = project(l.map((v, i) => (v + r[i]) / 2));  // between the ears
    g.fillStyle = c.mid;
    g.beginPath();
    g.arc(...middle.slice(0, 2), .1 * middle[2], 0, 7);
    g.fill();
    stroke(g, middle, at[0], c.mid, .035 * at[0][2]);  // the nose shows which way the head looks

    // Each hand again, large, from the same side.
    const side = Math.min(118, w * .27), scale = side / .26;
    for (const [hand, x] of [['right', 0], ['left', w - side]]) {
      const middle = this.joints[HAND[hand] + 11];  // the middle finger's knuckle
      const spot = i => { const [px, py] = rotate(this.joints[i].map((v, k) => v - middle[k])); return [x + side / 2 + px * scale, h - side / 2 + -py * scale]; };
      for (const [a, b] of FINGERS[hand]) stroke(g, spot(a), spot(b), c[hand], 3);
    }
  }
}

/** A plain face that does what the values say; without them only its outline. */
function drawFace(canvas, face) {
  const { g, w } = begin(canvas), c = colors(), r = w / 2 - 3, at = (x, y) => [w / 2 + x * r, w / 2 + y * r];
  g.strokeStyle = face ? c.mid : c.line;
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(w / 2, w / 2, r, 0, 7);
  g.stroke();
  if (!face) return;
  // The person's right eye is on the left of the picture.
  for (const [x, blink] of [[-.36, face.blink_r], [.36, face.blink_l]]) {
    const open = Math.max(.02, .17 * (1 - blink) * (1 + .4 * face.surprised)), [ex, ey] = at(x, -.14);
    g.beginPath();
    g.ellipse(ex, ey, .19 * r, open * r, 0, 0, 7);
    g.stroke();
    if (blink < .7) {
      g.fillStyle = c.mid;
      g.beginPath();
      g.arc(ex - face.gaze_x * .1 * r, ey - face.gaze_y * .07 * r, Math.min(.085, open) * r, 0, 7);
      g.fill();
    }
    const inward = -Math.sign(x) * .15, lift = -.42 - .1 * face.surprised;
    stroke(g, at(x + inward, lift + .12 * face.angry - .1 * face.sad), at(x - inward, lift + .06 * face.sad), c.mid, 3);
  }
  const wide = .2 + .16 * (face.vowel_i + face.happy) / 2 - .1 * (face.vowel_u + face.vowel_o * .5);
  const open = .02 + .24 * face.vowel_a + .17 * face.vowel_o + .09 * face.vowel_e + .05 * face.vowel_u, bend = .16 * (face.happy - face.sad);
  g.beginPath();
  g.moveTo(...at(-wide, .42 - bend / 2));
  g.quadraticCurveTo(...at(0, .42 + bend - open), ...at(wide, .42 - bend / 2));
  g.quadraticCurveTo(...at(0, .42 + bend + open * 2), ...at(-wide, .42 - bend / 2));
  g.strokeStyle = c.left;
  g.lineWidth = 3;
  g.stroke();
}
