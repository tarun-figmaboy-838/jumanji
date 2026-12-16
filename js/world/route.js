// =====================================================================
// ROUTE - the fixed path through the sanctuary: straight and arc segments in plan, plus an elevation
// profile. s = metres along the path; heading 0 looks north (-Z), positive turns right.
// Chamber lengths come from each run's timing so obstacle contact times hold exactly.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { LEVELS, RUN_RULES } from '../content/levels.js';
import { clamp, smooth } from '../core/util.js';

export const LANDING_Y = 5.4;      // top of the entry stairs
export const STAIR_LEN = 16.5;     // stairs run from s = -STAIR_LEN (valley floor, y = 0) to s = 0
export const GATE1_S = 18;         // first gate door plane
export const EYE = 1.65;           // explorer eye height

/** distance covered by a run of `seconds` at cruise `speed` (accelerate and decelerate 0.8 s each) */
export const runDistance = (r) => r.speed * (r.seconds - (RUN_RULES.accel + RUN_RULES.decel) / 2);

// turn (radians) of the arc in each chamber 2..8, then the open exit
const TURNS = [0, 0.3, -0.34, 0.3, -0.28, 0.32, -0.3, 0.24];

export class Route {
  constructor() {
    this.segs = [];
    this.gates = [];
    let s = -95;
    this.start = s;
    const add = (len, turn = 0) => { this.segs.push({ s0: s, len, turn }); s += len; };
    add(95 + GATE1_S);                      // ridge -> valley -> stairs -> landing -> gate 1
    this.gates.push(GATE1_S);
    for (let i = 1; i < LEVELS.length; i++) {
      const L = runDistance(LEVELS[i].run);
      const exit = 6.5, approach = 14, arc = L - exit - approach;
      add(exit); add(arc, TURNS[i]); add(approach);
      this.gates.push(s);
    }
    add(12); add(40, 0.12); add(140);       // beyond gate 8: the exit into daylight
    this.end = s;
    // integrate start poses of each segment
    let x = 0, z = -this.segs[0].s0, h = 0; // s=0 sits at the origin
    z = 95; // first segment starts 95 m south of the landing top
    for (const g of this.segs) {
      g.x0 = x; g.z0 = z; g.h0 = h;
      const e = this._local(g, g.len);
      x = e.x; z = e.z; h = e.h;
    }
    // elevation knots [s, y] (smoothed between knots except the entry stairs, which are linear)
    const G = this.gates;
    this.knots = [
      [-95, 0], [-STAIR_LEN, 0], [0, LANDING_Y],
      [G[1] + 8, LANDING_Y], [G[1] + 22, 7.0],
      [G[5] + 9, 7.0], [G[6] - 15, 3.4],
      [G[7] + 30, 3.4], [this.end, 4.8],
    ];
    // the water slide: in the River Steps run the path drops through a carved flume and the explorer rides it down
    this.slide = { s0: G[5] + 7, s1: G[6] - 13 };
  }

  _local(g, d) {
    if (Math.abs(g.turn) < 1e-6) {
      return { x: g.x0 + Math.sin(g.h0) * d, z: g.z0 - Math.cos(g.h0) * d, h: g.h0 };
    }
    const R = g.len / g.turn, h = g.h0 + d / R;
    return { x: g.x0 + R * (Math.cos(g.h0) - Math.cos(h)), z: g.z0 - R * (Math.sin(h) - Math.sin(g.h0)), h };
  }

  seg(s) {
    const S = this.segs;
    if (s <= S[0].s0) return S[0];
    let lo = 0, hi = S.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (S[mid].s0 <= s) lo = mid; else hi = mid - 1; }
    return S[lo];
  }

  /** ground height at s */
  y(s) {
    const K = this.knots;
    if (s <= K[0][0]) return K[0][1];
    for (let i = 1; i < K.length; i++) {
      if (s <= K[i][0]) {
        const [s0, y0] = K[i - 1], [s1, y1] = K[i];
        const t = (s - s0) / (s1 - s0);
        return i === 2 ? y0 + (y1 - y0) * clamp(t, 0, 1) : y0 + (y1 - y0) * smooth(t);
      }
    }
    return K[K.length - 1][1];
  }

  /** frame at s: position on the ground centreline, heading, forward and right vectors */
  frame(s, out = {}) {
    const g = this.seg(s);
    const d = clamp(s - g.s0, -200, g.len + 400);
    const e = this._local(g, d);
    out.pos = (out.pos || new THREE.Vector3()).set(e.x, this.y(s), e.z);
    out.heading = e.h;
    out.fwd = (out.fwd || new THREE.Vector3()).set(Math.sin(e.h), 0, -Math.cos(e.h));
    out.right = (out.right || new THREE.Vector3()).set(Math.cos(e.h), 0, Math.sin(e.h));
    return out;
  }

  /** world point at (s, lateral x, height above ground) */
  at(s, x = 0, up = 0, out = new THREE.Vector3()) {
    const f = this.frame(s, _f);
    return out.copy(f.pos).addScaledVector(f.right, x).setY(f.pos.y + up);
  }

  /** Object3D placement: position at (s, x, up) facing along the path (rotation.y) */
  place(obj, s, x = 0, up = 0, yaw = 0) {
    const f = this.frame(s, _f);
    obj.position.copy(f.pos).addScaledVector(f.right, x); obj.position.y = f.pos.y + up;
    obj.rotation.set(0, -f.heading + yaw, 0);
    return obj;
  }

  /** a matrix for geometry placed in path space (x right, y up, -z forward at s) */
  matrix(s, x = 0, up = 0, yaw = 0, out = new THREE.Matrix4()) {
    const f = this.frame(s, _f);
    _p.copy(f.pos).addScaledVector(f.right, x); _p.y = f.pos.y + up;
    _q.setFromAxisAngle(_Y, -f.heading + yaw);
    return out.compose(_p, _q, _one);
  }

  /** 0..1: how far into the water slide the explorer is at s (eases in over 1.6 m, out over 2.4 m) */
  slideAmt(s) {
    const { s0, s1 } = this.slide;
    return clamp((s - s0 + 1.6) / 1.6, 0, 1) * clamp((s1 + 2.4 - s) / 2.4, 0, 1);
  }

  /** which chamber index (0 = entry valley, 1..8, 9 = exit) contains s */
  chamberAt(s) {
    if (s < 0) return 0;
    for (let i = 0; i < this.gates.length; i++) if (s < this.gates[i]) return i + 1;
    return 9;
  }
}
const _f = {}, _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0), _one = new THREE.Vector3(1, 1, 1);
