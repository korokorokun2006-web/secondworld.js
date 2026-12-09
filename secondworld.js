/**
 * Secondworld.js v1.0.0 (Pure 2D Native WebGL - Standard 2D Game Engine)
 *
 * MIT License
 *
 * Copyright (c) 2026 Secondworld.js Contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * Secondworld.js root namespace.
 * @namespace SW
 */

const SW = {
  VERSION: '1.0.0',
  EPSILON: 1e-6,
  DEG2RAD: Math.PI / 180,
  RAD2DEG: 180 / Math.PI,
  _plugins: [],
  _pluginMap: new Set()
};

// ============================================================================
// CHAPTER 0: Core, EventEmitter & Plugin Architecture
// ============================================================================

const SW = {
  VERSION: '1.0.0',
  EPSILON: 1e-6,
  DEG2RAD: Math.PI / 180,
  RAD2DEG: 180 / Math.PI,
  TWO_PI: Math.PI * 2,
  HALF_PI: Math.PI * 0.5,

  // Global Constants / Enums
  FilterMode: Object.freeze({
    NEAREST: 0,
    LINEAR: 1,
  }),

  WrapMode: Object.freeze({
    CLAMP: 0,
    REPEAT: 1,
    MIRROR: 2,
  }),

  BlendMode: Object.freeze({
    NORMAL: 0,
    ADDITIVE: 1,
    MULTIPLY: 2,
    SCREEN: 3,
  }),

  // Math Scalar Utilities
  clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  },

  lerp(a, b, t) {
    return a + (b - a) * t;
  },

  smoothstep(edge0, edge1, x) {
    const t = SW.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  },

  isPowerOfTwo(v) {
    return (v & (v - 1)) === 0 && v !== 0;
  },

  nextPowerOfTwo(v) {
    v--;
    v |= v >> 1;
    v |= v >> 2;
    v |= v >> 4;
    v |= v >> 8;
    v |= v >> 16;
    return v + 1;
  },

  // Pack RGBA (0..1) into a single 32-bit unsigned integer (ABGR little-endian for WebGL Uint8)
  packColor(r, g, b, a = 1.0) {
    const ri = (r <= 0 ? 0 : (r >= 1 ? 255 : (r * 255 + 0.5) | 0));
    const gi = (g <= 0 ? 0 : (g >= 1 ? 255 : (g * 255 + 0.5) | 0));
    const bi = (b <= 0 ? 0 : (b >= 1 ? 255 : (b * 255 + 0.5) | 0));
    const ai = (a <= 0 ? 0 : (a >= 1 ? 255 : (a * 255 + 0.5) | 0));
    return ((ai << 24) | (bi << 16) | (gi << 8) | ri) >>> 0;
  },

  // Pack 0..255 bytes into ABGR uint32
  packColorBytes(r, g, b, a = 255) {
    return (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
  },

  // Seeded PRNG (Mulberry32)
  createRNG(seed = 1337) {
    let s = seed >>> 0;
    return function nextRandom() {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  // Plugin Registry
  _plugins: [],
  _pluginSet: new Set(),

  use(plugin, options) {
    if (!plugin || typeof plugin !== 'object') {
      throw new Error('[SW.use] Plugin must be an object.');
    }
    if (SW._pluginSet.has(plugin)) {
      return SW;
    }
    SW._pluginSet.add(plugin);
    SW._plugins.push(plugin);
    if (typeof plugin.install === 'function') {
      plugin.install(SW, options);
    }
    return SW;
  },

  _invokePluginHook(hookName, arg1, arg2) {
    const plugins = SW._plugins;
    for (let i = 0, len = plugins.length; i < len; i++) {
      const fn = plugins[i][hookName];
      if (typeof fn === 'function') {
        fn.call(plugins[i], arg1, arg2);
      }
    }
  },
};

/**
 * Zero-GC EventEmitter
 * Uses pre-allocated listener entries with deferred compaction so `emit()`
 * never allocates temporary arrays even when `off()` or `once()` mutates listeners.
 */
class EventEmitter {
  constructor() {
    this._events = new Map();
    this._emitDepth = 0;
    this._dirtyCompact = false;
  }

  on(event, fn, ctx = null) {
    if (typeof fn !== 'function') return this;
    let list = this._events.get(event);
    if (!list) {
      list = [];
      this._events.set(event, list);
    }
    list.push({ fn, ctx, once: false, removed: false });
    return this;
  }

  once(event, fn, ctx = null) {
    if (typeof fn !== 'function') return this;
    let list = this._events.get(event);
    if (!list) {
      list = [];
      this._events.set(event, list);
    }
    list.push({ fn, ctx, once: true, removed: false });
    return this;
  }

  off(event, fn, ctx = null) {
    const list = this._events.get(event);
    if (!list) return this;
    for (let i = 0, len = list.length; i < len; i++) {
      const entry = list[i];
      if (!entry.removed && entry.fn === fn && (ctx === null || entry.ctx === ctx)) {
        entry.removed = true;
        this._dirtyCompact = true;
      }
    }
    if (this._emitDepth === 0 && this._dirtyCompact) {
      this._compact(event, list);
    }
    return this;
  }

  emit(event, a, b, c, d) {
    const list = this._events.get(event);
    if (!list || list.length === 0) return false;

    this._emitDepth++;
    let called = false;
    const len = list.length; // Snapshot length so listeners added during emit aren't called in same tick
    for (let i = 0; i < len; i++) {
      const entry = list[i];
      if (entry.removed) continue;
      if (entry.once) {
        entry.removed = true;
        this._dirtyCompact = true;
      }
      entry.fn.call(entry.ctx, a, b, c, d);
      called = true;
    }
    this._emitDepth--;

    if (this._emitDepth === 0 && this._dirtyCompact) {
      this._compactAll();
    }
    return called;
  }

  _compact(event, list) {
    let write = 0;
    for (let read = 0, len = list.length; read < len; read++) {
      if (!list[read].removed) {
        list[write++] = list[read];
      }
    }
    list.length = write;
    if (write === 0) {
      this._events.delete(event);
    }
    this._dirtyCompact = false;
  }

  _compactAll() {
    this._events.forEach((list, event) => {
      let write = 0;
      for (let read = 0, len = list.length; read < len; read++) {
        if (!list[read].removed) {
          list[write++] = list[read];
        }
      }
      list.length = write;
      if (write === 0) {
        this._events.delete(event);
      }
    });
    this._dirtyCompact = false;
  }

  removeAllListeners(event) {
    if (event !== undefined) {
      const list = this._events.get(event);
      if (list) {
        if (this._emitDepth > 0) {
          for (let i = 0; i < list.length; i++) list[i].removed = true;
          this._dirtyCompact = true;
        } else {
          list.length = 0;
          this._events.delete(event);
        }
      }
    } else {
      if (this._emitDepth > 0) {
        this._events.forEach((list) => {
          for (let i = 0; i < list.length; i++) list[i].removed = true;
        });
        this._dirtyCompact = true;
      } else {
        this._events.clear();
      }
    }
    return this;
  }

  dispose() {
    this.removeAllListeners();
  }

  static mixin(target) {
    const proto = EventEmitter.prototype;
    const keys = ['on', 'once', 'off', 'emit', 'removeAllListeners'];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!target[k]) target[k] = proto[k];
    }
    target._events = new Map();
    target._emitDepth = 0;
    target._dirtyCompact = false;
    return target;
  }
}

SW.EventEmitter = EventEmitter;


// ============================================================================
// CHAPTER 1: 2D Math & Transform Engine
// ============================================================================

class Vector2 {
  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
  }

  set(x, y) {
    this.x = x;
    this.y = y;
    return this;
  }

  copy(v) {
    this.x = v.x;
    this.y = v.y;
    return this;
  }

  clone() {
    return new Vector2(this.x, this.y);
  }

  add(v) {
    this.x += v.x;
    this.y += v.y;
    return this;
  }

  addVectors(a, b) {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    return this;
  }

  addScaledVector(v, s) {
    this.x += v.x * s;
    this.y += v.y * s;
    return this;
  }

  sub(v) {
    this.x -= v.x;
    this.y -= v.y;
    return this;
  }

  subVectors(a, b) {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    return this;
  }

  multiply(v) {
    this.x *= v.x;
    this.y *= v.y;
    return this;
  }

  multiplyScalar(s) {
    this.x *= s;
    this.y *= s;
    return this;
  }

  divide(v) {
    this.x /= v.x;
    this.y /= v.y;
    return this;
  }

  divideScalar(s) {
    if (s !== 0) {
      const inv = 1 / s;
      this.x *= inv;
      this.y *= inv;
    } else {
      this.x = 0;
      this.y = 0;
    }
    return this;
  }

  dot(v) {
    return this.x * v.x + this.y * v.y;
  }

  /** 2D scalar cross product (z-component of 3D cross) */
  cross(v) {
    return this.x * v.y - this.y * v.x;
  }

  /** Perpendicular vector rotated +90 deg (-y, x) */
  perp() {
    const x = this.x;
    this.x = -this.y;
    this.y = x;
    return this;
  }

  lengthSq() {
    return this.x * this.x + this.y * this.y;
  }

  length() {
    return Math.hypot(this.x, this.y);
  }

  distanceToSq(v) {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    return dx * dx + dy * dy;
  }

  distanceTo(v) {
    return Math.hypot(this.x - v.x, this.y - v.y);
  }

  normalize() {
    const len = Math.hypot(this.x, this.y);
    if (len > SW.EPSILON) {
      const inv = 1 / len;
      this.x *= inv;
      this.y *= inv;
    } else {
      this.x = 0;
      this.y = 0;
    }
    return this;
  }

  negate() {
    this.x = -this.x;
    this.y = -this.y;
    return this;
  }

  rotate(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = this.x;
    const y = this.y;
    this.x = x * c - y * s;
    this.y = x * s + y * c;
    return this;
  }

  rotateAround(center, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = this.x - center.x;
    const y = this.y - center.y;
    this.x = x * c - y * s + center.x;
    this.y = x * s + y * c + center.y;
    return this;
  }

  angle() {
    return Math.atan2(this.y, this.x);
  }

  fromAngle(angle, len = 1) {
    this.x = Math.cos(angle) * len;
    this.y = Math.sin(angle) * len;
    return this;
  }

  lerp(v, t) {
    this.x += (v.x - this.x) * t;
    this.y += (v.y - this.y) * t;
    return this;
  }

  applyMatrix3(m) {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    this.x = e[0] * x + e[3] * y + e[6];
    this.y = e[1] * x + e[4] * y + e[7];
    return this;
  }

  equals(v, eps = SW.EPSILON) {
    return Math.abs(this.x - v.x) <= eps && Math.abs(this.y - v.y) <= eps;
  }
}

Vector2.ZERO = Object.freeze(new Vector2(0, 0));
Vector2.ONE = Object.freeze(new Vector2(1, 1));
Vector2.UP = Object.freeze(new Vector2(0, -1));
Vector2.DOWN = Object.freeze(new Vector2(0, 1));
Vector2.LEFT = Object.freeze(new Vector2(-1, 0));
Vector2.RIGHT = Object.freeze(new Vector2(1, 0));
// Internal Zero-GC scratch vectors
Vector2._s1 = new Vector2();
Vector2._s2 = new Vector2();
Vector2._s3 = new Vector2();

/**
 * 3x3 Column-Major Affine Transformation Matrix (Float32Array(9))
 * Layout:
 * [ e[0] e[3] e[6] ]
 * [ e[1] e[4] e[7] ]
 * [ e[2] e[5] e[8] ]
 */
class Matrix3 {
  constructor() {
    this.elements = new Float32Array([
      1, 0, 0,
      0, 1, 0,
      0, 0, 1,
    ]);
  }

  identity() {
    const e = this.elements;
    e[0] = 1; e[3] = 0; e[6] = 0;
    e[1] = 0; e[4] = 1; e[7] = 0;
    e[2] = 0; e[5] = 0; e[8] = 1;
    return this;
  }

  set(n00, n01, n02, n10, n11, n12, n20, n21, n22) {
    const e = this.elements;
    e[0] = n00; e[3] = n01; e[6] = n02;
    e[1] = n10; e[4] = n11; e[7] = n12;
    e[2] = n20; e[5] = n21; e[8] = n22;
    return this;
  }

  copy(m) {
    this.elements.set(m.elements);
    return this;
  }

  clone() {
    return new Matrix3().copy(this);
  }

  multiply(m) {
    return this.multiplyMatrices(this, m);
  }

  premultiply(m) {
    return this.multiplyMatrices(m, this);
  }

  multiplyMatrices(a, b) {
    const ae = a.elements;
    const be = b.elements;
    const te = this.elements;

    const a11 = ae[0], a12 = ae[3], a13 = ae[6];
    const a21 = ae[1], a22 = ae[4], a23 = ae[7];
    const a31 = ae[2], a32 = ae[5], a33 = ae[8];

    const b11 = be[0], b12 = be[3], b13 = be[6];
    const b21 = be[1], b22 = be[4], b23 = be[7];
    const b31 = be[2], b32 = be[5], b33 = be[8];

    te[0] = a11 * b11 + a12 * b21 + a13 * b31;
    te[3] = a11 * b12 + a12 * b22 + a13 * b32;
    te[6] = a11 * b13 + a12 * b23 + a13 * b33;

    te[1] = a21 * b11 + a22 * b21 + a23 * b31;
    te[4] = a21 * b12 + a22 * b22 + a23 * b32;
    te[7] = a21 * b13 + a22 * b23 + a23 * b33;

    te[2] = a31 * b11 + a32 * b21 + a33 * b31;
    te[5] = a31 * b12 + a32 * b22 + a33 * b32;
    te[8] = a31 * b13 + a32 * b23 + a33 * b33;

    return this;
  }

  makeTranslation(x, y) {
    const e = this.elements;
    e[0] = 1; e[3] = 0; e[6] = x;
    e[1] = 0; e[4] = 1; e[7] = y;
    e[2] = 0; e[5] = 0; e[8] = 1;
    return this;
  }

  makeRotation(theta) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const e = this.elements;
    e[0] = c; e[3] = -s; e[6] = 0;
    e[1] = s; e[4] = c;  e[7] = 0;
    e[2] = 0; e[5] = 0;  e[8] = 1;
    return this;
  }

  makeScale(sx, sy) {
    const e = this.elements;
    e[0] = sx; e[3] = 0;  e[6] = 0;
    e[1] = 0;  e[4] = sy; e[7] = 0;
    e[2] = 0;  e[5] = 0;  e[8] = 1;
    return this;
  }

  compose(tx, ty, rotation, sx, sy) {
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const e = this.elements;
    e[0] = c * sx;  e[3] = -s * sy; e[6] = tx;
    e[1] = s * sx;  e[4] = c * sy;  e[7] = ty;
    e[2] = 0;       e[5] = 0;       e[8] = 1;
    return this;
  }

  determinant() {
    const e = this.elements;
    const a = e[0], b = e[1], c = e[2];
    const d = e[3], f = e[4], g = e[5];
    const h = e[6], i = e[7], j = e[8];
    return a * (f * j - g * i) - b * (d * j - g * h) + c * (d * i - f * h);
  }

  invert() {
    const e = this.elements;
    const n11 = e[0], n21 = e[1], n31 = e[2];
    const n12 = e[3], n22 = e[4], n32 = e[5];
    const n13 = e[6], n23 = e[7], n33 = e[8];

    const t11 = n33 * n22 - n32 * n23;
    const t12 = n32 * n13 - n33 * n12;
    const t13 = n23 * n12 - n22 * n13;

    const det = n11 * t11 + n21 * t12 + n31 * t13;
    if (Math.abs(det) < SW.EPSILON) {
      return this.identity();
    }

    const detInv = 1 / det;
    e[0] = t11 * detInv;
    e[1] = (n31 * n23 - n33 * n21) * detInv;
    e[2] = (n32 * n21 - n31 * n22) * detInv;

    e[3] = t12 * detInv;
    e[4] = (n33 * n11 - n31 * n13) * detInv;
    e[5] = (n31 * n12 - n32 * n11) * detInv;

    e[6] = t13 * detInv;
    e[7] = (n21 * n13 - n23 * n11) * detInv;
    e[8] = (n22 * n11 - n21 * n12) * detInv;

    return this;
  }

  transpose() {
    const e = this.elements;
    let tmp;
    tmp = e[1]; e[1] = e[3]; e[3] = tmp;
    tmp = e[2]; e[2] = e[6]; e[6] = tmp;
    tmp = e[5]; e[5] = e[7]; e[7] = tmp;
    return this;
  }

  /**
   * 2D Orthographic Projection (Top-Left (0,0) or Centered)
   */
  makeOrtho2D(left, right, bottom, top) {
    const e = this.elements;
    const w = right - left;
    const h = top - bottom;
    e[0] = 2 / w;             e[3] = 0;                 e[6] = -(right + left) / w;
    e[1] = 0;                 e[4] = 2 / h;             e[7] = -(top + bottom) / h;
    e[2] = 0;                 e[5] = 0;                 e[8] = 1;
    return this;
  }

  /**
   * Combined Camera View-Projection Matrix (World -> NDC [-1, 1], Y-down screen convention)
   */
  makeViewProjection(camX, camY, zoom, rotation, viewW, viewH) {
    const halfW = viewW * 0.5;
    const halfH = viewH * 0.5;
    const c = Math.cos(-rotation);
    const s = Math.sin(-rotation);
    const sx = zoom / halfW;
    const sy = -zoom / halfH; // Y-down in world maps to NDC +1 top, -1 bottom

    const e = this.elements;
    e[0] = c * sx;
    e[3] = -s * sx;
    e[6] = -(e[0] * camX + e[3] * camY);

    e[1] = s * sy;
    e[4] = c * sy;
    e[7] = -(e[1] * camX + e[4] * camY);

    e[2] = 0;
    e[5] = 0;
    e[8] = 1;
    return this;
  }
}

Matrix3._s1 = new Matrix3();
Matrix3._s2 = new Matrix3();

/**
 * 2D Axis-Aligned Bounding Box (AABB2)
 */
class AABB2 {
  constructor(minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity) {
    this.minX = minX;
    this.minY = minY;
    this.maxX = maxX;
    this.maxY = maxY;
  }

  set(minX, minY, maxX, maxY) {
    this.minX = minX;
    this.minY = minY;
    this.maxX = maxX;
    this.maxY = maxY;
    return this;
  }

  setFromCenterAndSize(cx, cy, width, height) {
    const hw = width * 0.5;
    const hh = height * 0.5;
    this.minX = cx - hw;
    this.minY = cy - hh;
    this.maxX = cx + hw;
    this.maxY = cy + hh;
    return this;
  }

  copy(box) {
    this.minX = box.minX;
    this.minY = box.minY;
    this.maxX = box.maxX;
    this.maxY = box.maxY;
    return this;
  }

  clone() {
    return new AABB2(this.minX, this.minY, this.maxX, this.maxY);
  }

  makeEmpty() {
    this.minX = Infinity;
    this.minY = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
    return this;
  }

  isEmpty() {
    return this.maxX < this.minX || this.maxY < this.minY;
  }

  expandByPoint(x, y) {
    if (x < this.minX) this.minX = x;
    if (y < this.minY) this.minY = y;
    if (x > this.maxX) this.maxX = x;
    if (y > this.maxY) this.maxY = y;
    return this;
  }

  expandByScalar(s) {
    this.minX -= s;
    this.minY -= s;
    this.maxX += s;
    this.maxY += s;
    return this;
  }

  union(box) {
    if (box.minX < this.minX) this.minX = box.minX;
    if (box.minY < this.minY) this.minY = box.minY;
    if (box.maxX > this.maxX) this.maxX = box.maxX;
    if (box.maxY > this.maxY) this.maxY = box.maxY;
    return this;
  }

  containsPoint(x, y) {
    return x >= this.minX && x <= this.maxX && y >= this.minY && y <= this.maxY;
  }

  containsAABB(box) {
    return (
      box.minX >= this.minX &&
      box.maxX <= this.maxX &&
      box.minY >= this.minY &&
      box.maxY <= this.maxY
    );
  }

  intersectsAABB(box) {
    return !(
      box.maxX < this.minX ||
      box.minX > this.maxX ||
      box.maxY < this.minY ||
      box.minY > this.maxY
    );
  }

  intersectsCircle(cx, cy, radius) {
    const closestX = cx < this.minX ? this.minX : (cx > this.maxX ? this.maxX : cx);
    const closestY = cy < this.minY ? this.minY : (cy > this.maxY ? this.maxY : cy);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= radius * radius;
  }

  clampPoint(x, y, out) {
    out.x = x < this.minX ? this.minX : (x > this.maxX ? this.maxX : x);
    out.y = y < this.minY ? this.minY : (y > this.maxY ? this.maxY : y);
    return out;
  }

  getCenter(out) {
    out.x = (this.minX + this.maxX) * 0.5;
    out.y = (this.minY + this.maxY) * 0.5;
    return out;
  }

  getSize(out) {
    out.x = this.maxX - this.minX;
    out.y = this.maxY - this.minY;
    return out;
  }

  get width() {
    return this.maxX - this.minX;
  }

  get height() {
    return this.maxY - this.minY;
  }
}

/**
 * 2D Circle (Circle2)
 */
class Circle2 {
  constructor(x = 0, y = 0, radius = 1) {
    this.x = x;
    this.y = y;
    this.radius = radius;
  }

  set(x, y, radius) {
    this.x = x;
    this.y = y;
    this.radius = radius;
    return this;
  }

  copy(c) {
    this.x = c.x;
    this.y = c.y;
    this.radius = c.radius;
    return this;
  }

  clone() {
    return new Circle2(this.x, this.y, this.radius);
  }

  containsPoint(px, py) {
    const dx = px - this.x;
    const dy = py - this.y;
    return dx * dx + dy * dy <= this.radius * this.radius;
  }

  intersectsCircle(c) {
    const dx = c.x - this.x;
    const dy = c.y - this.y;
    const r = this.radius + c.radius;
    return dx * dx + dy * dy <= r * r;
  }

  intersectsAABB(box) {
    return box.intersectsCircle(this.x, this.y, this.radius);
  }
}

/**
 * 2D Ray (Ray2) for fast raycasting
 */
class Ray2 {
  constructor(ox = 0, oy = 0, dx = 1, dy = 0) {
    this.origin = new Vector2(ox, oy);
    this.direction = new Vector2(dx, dy).normalize();
  }

  set(ox, oy, dx, dy) {
    this.origin.set(ox, oy);
    this.direction.set(dx, dy).normalize();
    return this;
  }

  at(t, out) {
    out.x = this.origin.x + this.direction.x * t;
    out.y = this.origin.y + this.direction.y * t;
    return out;
  }

  /**
   * Intersect Ray2 with AABB2. Returns distance t >= 0 or -1 if no hit.
   * Optionally writes hit point and normal into `outHit` ({ x, y, nx, ny, t }).
   */
  intersectAABB(box, outHit = null) {
    const invDx = this.direction.x !== 0 ? 1 / this.direction.x : Infinity;
    const invDy = this.direction.y !== 0 ? 1 / this.direction.y : Infinity;

    const t1 = (box.minX - this.origin.x) * invDx;
    const t2 = (box.maxX - this.origin.x) * invDx;
    const t3 = (box.minY - this.origin.y) * invDy;
    const t4 = (box.maxY - this.origin.y) * invDy;

    const tminX = t1 < t2 ? t1 : t2;
    const tmaxX = t1 > t2 ? t1 : t2;
    const tminY = t3 < t4 ? t3 : t4;
    const tmaxY = t3 > t4 ? t3 : t4;

    const tmin = tminX > tminY ? tminX : tminY;
    const tmax = tmaxX < tmaxY ? tmaxX : tmaxY;

    if (tmax < 0 || tmin > tmax) return -1;

    const t = tmin >= 0 ? tmin : tmax;
    if (outHit) {
      outHit.t = t;
      outHit.x = this.origin.x + this.direction.x * t;
      outHit.y = this.origin.y + this.direction.y * t;
      if (tminX > tminY) {
        outHit.nx = this.direction.x < 0 ? 1 : -1;
        outHit.ny = 0;
      } else {
        outHit.nx = 0;
        outHit.ny = this.direction.y < 0 ? 1 : -1;
      }
    }
    return t;
  }

  /**
   * Intersect Ray2 with Circle2. Returns distance t >= 0 or -1 if no hit.
   */
  intersectCircle(circle, outHit = null) {
    const ocX = this.origin.x - circle.x;
    const ocY = this.origin.y - circle.y;
    const b = ocX * this.direction.x + ocY * this.direction.y;
    const c = ocX * ocX + ocY * ocY - circle.radius * circle.radius;
    const disc = b * b - c;
    if (disc < 0) return -1;

    const sqrtDisc = Math.sqrt(disc);
    let t = -b - sqrtDisc;
    if (t < 0) t = -b + sqrtDisc;
    if (t < 0) return -1;

    if (outHit) {
      outHit.t = t;
      outHit.x = this.origin.x + this.direction.x * t;
      outHit.y = this.origin.y + this.direction.y * t;
      const invR = circle.radius > SW.EPSILON ? 1 / circle.radius : 1;
      outHit.nx = (outHit.x - circle.x) * invR;
      outHit.ny = (outHit.y - circle.y) * invR;
    }
    return t;
  }

  /**
   * Intersect Ray2 with line segment (ax, ay) -> (bx, by).
   * Returns ray parameter t >= 0 or -1 if no hit.
   */
  intersectSegment(ax, ay, bx, by, outHit = null) {
    const rdx = this.direction.x;
    const rdy = this.direction.y;
    const sdx = bx - ax;
    const sdy = by - ay;

    const denom = rdx * sdy - rdy * sdx;
    if (Math.abs(denom) < SW.EPSILON) return -1;

    const qpx = ax - this.origin.x;
    const qpy = ay - this.origin.y;

    const t = (qpx * sdy - qpy * sdx) / denom;
    const u = (qpx * rdy - qpy * rdx) / denom;

    if (t >= 0 && u >= 0 && u <= 1) {
      if (outHit) {
        outHit.t = t;
        outHit.u = u;
        outHit.x = this.origin.x + rdx * t;
        outHit.y = this.origin.y + rdy * t;
        const len = Math.hypot(sdx, sdy);
        if (len > SW.EPSILON) {
          let nx = sdy / len;
          let ny = -sdx / len;
          if (nx * rdx + ny * rdy > 0) {
            nx = -nx;
            ny = -ny;
          }
          outHit.nx = nx;
          outHit.ny = ny;
        } else {
          outHit.nx = 0;
          outHit.ny = 0;
        }
      }
      return t;
    }
    return -1;
  }
}

SW.Vector2 = Vector2;
SW.Matrix3 = Matrix3;
SW.AABB2 = AABB2;
SW.Circle2 = Circle2;
SW.Ray2 = Ray2;


// ============================================================================
// CHAPTER 2: 2D Textures, Spritesheets & Procedural Atlas
// ============================================================================

let _nextTextureId = 1;

class Texture2D extends EventEmitter {
  constructor(options = {}) {
    super();
    this.id = _nextTextureId++;
    this.width = options.width || 1;
    this.height = options.height || 1;
    this.filter = options.filter !== undefined ? options.filter : SW.FilterMode.LINEAR;
    this.wrap = options.wrap !== undefined ? options.wrap : SW.WrapMode.CLAMP;
    this.generateMipmaps = Boolean(options.generateMipmaps);
    this.loaded = false;
    this.isDisposed = false;

    this._gl = null;
    this._glTexture = null;
    this._source = null; // HTMLImageElement | HTMLCanvasElement | ImageData | Uint8Array
    this._needsUpload = false;
  }

  setFilter(filter) {
    this.filter = filter;
    if (this._gl && this._glTexture) {
      this._applyParameters(this._gl);
    }
    return this;
  }

  setWrap(wrap) {
    this.wrap = wrap;
    if (this._gl && this._glTexture) {
      this._applyParameters(this._gl);
    }
    return this;
  }

  bind(gl, unit = 0) {
    if (this.isDisposed) return;
    if (this._gl !== gl || !this._glTexture) {
      this._gl = gl;
      this._glTexture = gl.createTexture();
      this._needsUpload = true;
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this._glTexture);

    if (this._needsUpload) {
      this._upload(gl);
    }
  }

  _upload(gl) {
    this._needsUpload = false;
    gl.bindTexture(gl.TEXTURE_2D, this._glTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    if (this._source instanceof Uint8Array) {
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA,
        this.width, this.height, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, this._source
      );
    } else if (this._source) {
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA,
        gl.RGBA, gl.UNSIGNED_BYTE, this._source
      );
    } else {
      // 1x1 white fallback
      const fallback = Texture2D._fallbackPixel;
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA,
        1, 1, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, fallback
      );
    }

    this._applyParameters(gl);

    if (this.generateMipmaps && SW.isPowerOfTwo(this.width) && SW.isPowerOfTwo(this.height)) {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }

  _applyParameters(gl) {
    gl.bindTexture(gl.TEXTURE_2D, this._glTexture);
    const isPOT = SW.isPowerOfTwo(this.width) && SW.isPowerOfTwo(this.height);

    const minFilter = this.filter === SW.FilterMode.NEAREST
      ? (this.generateMipmaps && isPOT ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST)
      : (this.generateMipmaps && isPOT ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    const magFilter = this.filter === SW.FilterMode.NEAREST ? gl.NEAREST : gl.LINEAR;

    let wrapMode = gl.CLAMP_TO_EDGE;
    if (isPOT) {
      if (this.wrap === SW.WrapMode.REPEAT) wrapMode = gl.REPEAT;
      else if (this.wrap === SW.WrapMode.MIRROR) wrapMode = gl.MIRRORED_REPEAT;
    }

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
  }

  updateFromCanvas(canvas) {
    this._source = canvas;
    this.width = canvas.width;
    this.height = canvas.height;
    this.loaded = true;
    this._needsUpload = true;
    if (this._gl && this._glTexture) {
      this._upload(this._gl);
    }
    return this;
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this._gl && this._glTexture) {
      this._gl.deleteTexture(this._glTexture);
    }
    this._gl = null;
    this._glTexture = null;
    this._source = null;
    super.dispose();
  }

  // --- Static Factories & Procedural Generators ---

  static fromURL(url, options = {}) {
    const tex = new Texture2D(options);
    // Start with 1x1 fallback until loaded
    tex._source = Texture2D._fallbackPixel;
    tex.width = 1;
    tex.height = 1;
    tex._needsUpload = true;

    const img = new Image();
    if (options.crossOrigin !== undefined) {
      img.crossOrigin = options.crossOrigin;
    } else if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      if (tex.isDisposed) return;
      tex._source = img;
      tex.width = img.naturalWidth || img.width;
      tex.height = img.naturalHeight || img.height;
      tex.loaded = true;
      tex._needsUpload = true;
      if (tex._gl && tex._glTexture) {
        tex._upload(tex._gl);
      }
      tex.emit('load', tex);
    };

    img.onerror = (err) => {
      if (tex.isDisposed) return;
      tex.emit('error', err, tex);
    };

    img.src = url;
    return tex;
  }

  static fromCanvas(canvas, options = {}) {
    const tex = new Texture2D(options);
    tex._source = canvas;
    tex.width = canvas.width;
    tex.height = canvas.height;
    tex.loaded = true;
    tex._needsUpload = true;
    return tex;
  }

  static fromImageData(imageData, options = {}) {
    const tex = new Texture2D(options);
    tex._source = imageData;
    tex.width = imageData.width;
    tex.height = imageData.height;
    tex.loaded = true;
    tex._needsUpload = true;
    return tex;
  }

  static fromBytes(bytes, width, height, options = {}) {
    const tex = new Texture2D(options);
    tex._source = bytes;
    tex.width = width;
    tex.height = height;
    tex.loaded = true;
    tex._needsUpload = true;
    return tex;
  }

  static createWhite(options = {}) {
    return Texture2D.fromBytes(new Uint8Array([255, 255, 255, 255]), 1, 1, options);
  }

  static createFlatNormal(options = {}) {
    return Texture2D.fromBytes(new Uint8Array([128, 128, 255, 255]), 1, 1, options);
  }

  static createChecker(width = 64, height = 64, cellSize = 8, colorA = [220, 220, 220, 255], colorB = [90, 90, 90, 255], options = {}) {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const cy = (y / cellSize) | 0;
      for (let x = 0; x < width; x++) {
        const cx = (x / cellSize) | 0;
        const c = ((cx + cy) & 1) === 0 ? colorA : colorB;
        const idx = (y * width + x) * 4;
        data[idx] = c[0];
        data[idx + 1] = c[1];
        data[idx + 2] = c[2];
        data[idx + 3] = c[3] !== undefined ? c[3] : 255;
      }
    }
    if (options.filter === undefined) options.filter = SW.FilterMode.NEAREST;
    return Texture2D.fromBytes(data, width, height, options);
  }

  static createNoise(width = 64, height = 64, options = {}) {
    const rng = SW.createRNG(options.seed || 42);
    const colored = Boolean(options.colored);
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      if (colored) {
        data[i] = (rng() * 255) | 0;
        data[i + 1] = (rng() * 255) | 0;
        data[i + 2] = (rng() * 255) | 0;
      } else {
        const v = (rng() * 255) | 0;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
      data[i + 3] = 255;
    }
    return Texture2D.fromBytes(data, width, height, options);
  }

  static createRadialGradient(size = 64, innerColor = [255, 255, 255, 255], outerColor = [255, 255, 255, 0], options = {}) {
    const data = new Uint8Array(size * size * 4);
    const half = (size - 1) * 0.5;
    const invHalf = 1 / half;
    for (let y = 0; y < size; y++) {
      const dy = (y - half) * invHalf;
      for (let x = 0; x < size; x++) {
        const dx = (x - half) * invHalf;
        let d = Math.hypot(dx, dy);
        if (d > 1) d = 1;
        const t = options.power ? Math.pow(d, options.power) : d;
        const idx = (y * size + x) * 4;
        data[idx] = SW.lerp(innerColor[0], outerColor[0], t) | 0;
        data[idx + 1] = SW.lerp(innerColor[1], outerColor[1], t) | 0;
        data[idx + 2] = SW.lerp(innerColor[2], outerColor[2], t) | 0;
        data[idx + 3] = SW.lerp(innerColor[3], outerColor[3], t) | 0;
      }
    }
    return Texture2D.fromBytes(data, size, size, options);
  }

  /**
   * Procedural Pixel-Art Grid Texture
   * @param {string[]} rows - Array of equal-length strings (e.g. ["..##..", ".####."])
   * @param {Object<string, number[]>} palette - Char -> [r, g, b, a]
   */
  static createPixelGrid(rows, palette, options = {}) {
    const height = rows.length;
    const width = height > 0 ? rows[0].length : 1;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const row = rows[y];
      for (let x = 0; x < width; x++) {
        const ch = row[x];
        const col = palette[ch];
        const idx = (y * width + x) * 4;
        if (col) {
          data[idx] = col[0];
          data[idx + 1] = col[1];
          data[idx + 2] = col[2];
          data[idx + 3] = col[3] !== undefined ? col[3] : 255;
        }
      }
    }
    if (options.filter === undefined) options.filter = SW.FilterMode.NEAREST;
    return Texture2D.fromBytes(data, width, height, options);
  }
}

Texture2D._fallbackPixel = new Uint8Array([255, 255, 255, 255]);

/**
 * 2D Spritesheet / Texture Atlas UV Frame Manager
 */
class SpriteSheet2D {
  constructor(texture) {
    this.texture = texture;
    this.frames = new Map();
    this.frameList = [];
  }

  defineFrame(name, x, y, w, h) {
    const tw = this.texture.width || 1;
    const th = this.texture.height || 1;
    const frame = {
      name,
      x,
      y,
      w,
      h,
      u0: x / tw,
      v0: y / th,
      u1: (x + w) / tw,
      v1: (y + h) / th,
    };
    this.frames.set(name, frame);
    this.frameList.push(frame);
    return frame;
  }

  defineGrid(frameWidth, frameHeight, cols, rows, margin = 0, spacing = 0, prefix = 'frame_') {
    const tw = this.texture.width || (cols * frameWidth);
    const th = this.texture.height || (rows * frameHeight);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = margin + c * (frameWidth + spacing);
        const y = margin + r * (frameHeight + spacing);
        const name = prefix + idx;
        const frame = {
          name,
          index: idx,
          x,
          y,
          w: frameWidth,
          h: frameHeight,
          u0: x / tw,
          v0: y / th,
          u1: (x + frameWidth) / tw,
          v1: (y + frameHeight) / th,
        };
        this.frames.set(name, frame);
        this.frameList.push(frame);
        idx++;
      }
    }
    return this;
  }

  recomputeUVs() {
    const tw = this.texture.width || 1;
    const th = this.texture.height || 1;
    for (let i = 0; i < this.frameList.length; i++) {
      const f = this.frameList[i];
      f.u0 = f.x / tw;
      f.v0 = f.y / th;
      f.u1 = (f.x + f.w) / tw;
      f.v1 = (f.y + f.h) / th;
    }
    return this;
  }

  getFrame(nameOrIndex) {
    if (typeof nameOrIndex === 'number') {
      return this.frameList[nameOrIndex] || null;
    }
    return this.frames.get(nameOrIndex) || null;
  }

  dispose() {
    this.frames.clear();
    this.frameList.length = 0;
    this.texture = null;
  }
}

SW.Texture2D = Texture2D;
SW.SpriteSheet2D = SpriteSheet2D;


// ============================================================================
// CHAPTER 3: Native WebGL2/1 Ultra-Fast Sprite Batch Renderer & Graphics2D
// ============================================================================

/**
 * 2D Sprite Descriptor / Drawable
 */
class Sprite2D {
  constructor(texture = null, width = 32, height = 32) {
    this.x = 0;
    this.y = 0;
    this.rotation = 0;
    this.scaleX = 1;
    this.scaleY = 1;
    this.originX = 0.5;
    this.originY = 0.5;
    this.width = width;
    this.height = height;

    this.texture = texture;
    this.normalMap = null;
    this.u0 = 0;
    this.v0 = 0;
    this.u1 = 1;
    this.v1 = 1;
    this.flipX = false;
    this.flipY = false;

    this.r = 1;
    this.g = 1;
    this.b = 1;
    this.alpha = 1;

    this.blendMode = SW.BlendMode.NORMAL;
    this.zIndex = 0;
    this.layer = 0;
    this.visible = true;
    this.receiveLight = true;
  }

  setColor(r, g, b, a = 1) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.alpha = a;
    return this;
  }

  setFrame(frame) {
    if (!frame) return this;
    this.u0 = frame.u0;
    this.v0 = frame.v0;
    this.u1 = frame.u1;
    this.v1 = frame.v1;
    this.width = frame.w;
    this.height = frame.h;
    return this;
  }

  setOrigin(ox, oy = ox) {
    this.originX = ox;
    this.originY = oy;
    return this;
  }
}

// --- GLSL Shaders (WebGL 1.0 compatible, works seamlessly in WebGL 2.0) ---

const _SPRITE_VS = `
precision highp float;
attribute vec2 a_pos;
attribute vec2 a_uv;
attribute vec4 a_color;
attribute float a_rot;

uniform mat3 u_viewProj;

varying vec2 v_uv;
varying vec4 v_color;
varying vec2 v_worldPos;
varying float v_rot;

void main() {
  v_uv = a_uv;
  v_color = a_color;
  v_worldPos = a_pos;
  v_rot = a_rot;
  vec3 clip = u_viewProj * vec3(a_pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
`;

const _SPRITE_FS = `
precision highp float;

#define MAX_LIGHTS 16

varying vec2 v_uv;
varying vec4 v_color;
varying vec2 v_worldPos;
varying float v_rot;

uniform sampler2D u_tex;
uniform sampler2D u_normalMap;
uniform int u_useLighting;
uniform int u_hasNormalMap;
uniform vec4 u_ambientLight; // rgb = color, a = intensity
uniform int u_lightCount;

// Each light uses 3 vec4s:
// [0] = (x, y, z, radius)
// [1] = (r, g, b, intensity)
// [2] = (dirX, dirY, cosHalfCone, softness) -> cosHalfCone <= -1.0 means PointLight
uniform vec4 u_lightPosRad[MAX_LIGHTS];
uniform vec4 u_lightColInt[MAX_LIGHTS];
uniform vec4 u_lightSpot[MAX_LIGHTS];

void main() {
  vec4 texColor = texture2D(u_tex, v_uv);
  vec4 baseColor = texColor * v_color;
  if (baseColor.a <= 0.001) discard;

  if (u_useLighting == 0) {
    gl_FragColor = baseColor;
    return;
  }

  vec3 normal = vec3(0.0, 0.0, 1.0);
  if (u_hasNormalMap == 1) {
    vec3 nSample = texture2D(u_normalMap, v_uv).xyz * 2.0 - 1.0;
    float c = cos(v_rot);
    float s = sin(v_rot);
    normal.x = nSample.x * c - nSample.y * s;
    normal.y = nSample.x * s + nSample.y * c;
    normal.z = nSample.z;
    normal = normalize(normal);
  }

  vec3 totalLight = u_ambientLight.rgb * u_ambientLight.a;

  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= u_lightCount) break;
    vec4 posRad = u_lightPosRad[i];
    vec4 colInt = u_lightColInt[i];
    vec4 spot = u_lightSpot[i];

    vec3 toLight = vec3(posRad.xy - v_worldPos, posRad.z);
    float dist2D = length(toLight.xy);
    float radius = max(posRad.w, 1.0);

    if (dist2D < radius) {
      float normDist = dist2D / radius;
      float atten = 1.0 - normDist * normDist;
      atten = atten * atten;

      float spotFactor = 1.0;
      if (spot.z > -0.99) {
        vec2 lightToFrag = dist2D > 0.0001 ? (-toLight.xy / dist2D) : vec2(0.0, 1.0);
        float cosTheta = dot(lightToFrag, spot.xy);
        spotFactor = smoothstep(spot.z - spot.w, spot.z + spot.w, cosTheta);
      }

      vec3 lightDir = normalize(toLight);
      float ndotl = u_hasNormalMap == 1 ? max(dot(normal, lightDir), 0.0) : 1.0;
      totalLight += colInt.rgb * colInt.a * atten * spotFactor * ndotl;
    }
  }

  gl_FragColor = vec4(baseColor.rgb * totalLight, baseColor.a);
}
`;

function _compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('[SW WebGL Shader Error] ' + log);
  }
  return shader;
}

function _createProgram(gl, vsSrc, fsSrc) {
  const vs = _compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = _compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error('[SW WebGL Program Link Error] ' + log);
  }
  return prog;
}

/**
 * Ultra-Fast Zero-GC Sprite & Primitive Batcher
 * Vertex stride: 6 floats (24 bytes) -> [x, y, u, v, packedColorUint32, rot]
 */
class SpriteBatcher2D {
  constructor(gl, maxQuads = 16384) {
    this.gl = gl;
    this.maxQuads = maxQuads;
    this.maxVertices = maxQuads * 4;
    this.maxIndices = maxQuads * 6;
    this.floatsPerVertex = 6;
    this.strideBytes = this.floatsPerVertex * 4;

    // Pre-allocated interleaved vertex buffer
    this._buffer = new ArrayBuffer(this.maxVertices * this.strideBytes);
    this._f32 = new Float32Array(this._buffer);
    this._u32 = new Uint32Array(this._buffer);

    // Pre-allocated index buffer for quads
    const indices = new Uint16Array(this.maxIndices);
    for (let i = 0, v = 0; i < this.maxIndices; i += 6, v += 4) {
      indices[i]     = v;
      indices[i + 1] = v + 1;
      indices[i + 2] = v + 2;
      indices[i + 3] = v;
      indices[i + 4] = v + 2;
      indices[i + 5] = v + 3;
    }

    this._vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._buffer.byteLength, gl.DYNAMIC_DRAW);

    this._ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    // Generic triangle buffer for arbitrary polygons / Graphics2D
    this._polyMode = false;
    this._vertexCount = 0;
    this._indexCount = 0;
    this._polyIndices = new Uint16Array(this.maxIndices);
    this._polyIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._polyIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this._polyIndices.byteLength, gl.DYNAMIC_DRAW);

    this._currentTex = null;
    this._currentNormal = null;
    this._currentBlend = -1;
    this._currentLit = true;

    this._whiteTex = Texture2D.createWhite({ filter: SW.FilterMode.NEAREST });
    this._flatNormal = Texture2D.createFlatNormal({ filter: SW.FilterMode.NEAREST });

    this.drawCalls = 0;
    this.spriteCount = 0;
  }

  begin(program, attribs, uniforms) {
    this._program = program;
    this._attribs = attribs;
    this._uniforms = uniforms;
    this._vertexCount = 0;
    this._indexCount = 0;
    this._currentTex = null;
    this._currentNormal = null;
    this._currentBlend = -1;
    this._polyMode = false;
    this.drawCalls = 0;
    this.spriteCount = 0;
  }

  _setBlendMode(gl, mode) {
    if (this._currentBlend === mode) return;
    this._currentBlend = mode;
    gl.enable(gl.BLEND);
    switch (mode) {
      case SW.BlendMode.ADDITIVE:
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        break;
      case SW.BlendMode.MULTIPLY:
        gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
        break;
      case SW.BlendMode.SCREEN:
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        break;
      case SW.BlendMode.NORMAL:
      default:
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        break;
    }
  }

  _ensureState(tex, normalMap, blendMode, receiveLight, isPoly = false) {
    const t = tex || this._whiteTex;
    const n = normalMap || null;
    if (
      this._vertexCount > 0 &&
      (this._currentTex !== t ||
        this._currentNormal !== n ||
        this._currentBlend !== blendMode ||
        this._currentLit !== receiveLight ||
        this._polyMode !== isPoly)
    ) {
      this.flush();
    }
    this._currentTex = t;
    this._currentNormal = n;
    this._currentBlend = blendMode;
    this._currentLit = receiveLight;
    this._polyMode = isPoly;
  }

  drawQuad(
    x, y, w, h,
    rotation, scaleX, scaleY, originX, originY,
    u0, v0, u1, v1,
    packedColor, texture, normalMap, blendMode, receiveLight
  ) {
    this._ensureState(texture, normalMap, blendMode, receiveLight, false);
    if (this._vertexCount + 4 > this.maxVertices) {
      this.flush();
    }

    const ox = -originX * w * scaleX;
    const oy = -originY * h * scaleY;
    const x1 = ox + w * scaleX;
    const y1 = oy + h * scaleY;

    const c = rotation !== 0 ? Math.cos(rotation) : 1;
    const s = rotation !== 0 ? Math.sin(rotation) : 0;

    const f = this._f32;
    const u = this._u32;
    let ptr = this._vertexCount * 6;

    // Top-Left
    f[ptr]     = x + ox * c - oy * s;
    f[ptr + 1] = y + ox * s + oy * c;
    f[ptr + 2] = u0;
    f[ptr + 3] = v0;
    u[ptr + 4] = packedColor;
    f[ptr + 5] = rotation;

    // Top-Right
    f[ptr + 6]  = x + x1 * c - oy * s;
    f[ptr + 7]  = y + x1 * s + oy * c;
    f[ptr + 8]  = u1;
    f[ptr + 9]  = v0;
    u[ptr + 10] = packedColor;
    f[ptr + 11] = rotation;

    // Bottom-Right
    f[ptr + 12] = x + x1 * c - y1 * s;
    f[ptr + 13] = y + x1 * s + y1 * c;
    f[ptr + 14] = u1;
    f[ptr + 15] = v1;
    u[ptr + 16] = packedColor;
    f[ptr + 17] = rotation;

    // Bottom-Left
    f[ptr + 18] = x + ox * c - y1 * s;
    f[ptr + 19] = y + ox * s + y1 * c;
    f[ptr + 20] = u0;
    f[ptr + 21] = v1;
    u[ptr + 22] = packedColor;
    f[ptr + 23] = rotation;

    this._vertexCount += 4;
    this._indexCount += 6;
    this.spriteCount++;
  }

  /**
   * Push a raw triangle into the polygon batch (Zero-GC)
   */
  drawTriangle(x0, y0, x1, y1, x2, y2, packedColor0, packedColor1, packedColor2, blendMode = SW.BlendMode.NORMAL, receiveLight = false) {
    this._ensureState(this._whiteTex, null, blendMode, receiveLight, true);
    if (this._vertexCount + 3 > this.maxVertices || this._indexCount + 3 > this.maxIndices) {
      this.flush();
    }

    const f = this._f32;
    const u = this._u32;
    const baseV = this._vertexCount;
    let ptr = baseV * 6;

    f[ptr] = x0; f[ptr + 1] = y0; f[ptr + 2] = 0.5; f[ptr + 3] = 0.5; u[ptr + 4] = packedColor0; f[ptr + 5] = 0;
    f[ptr + 6] = x1; f[ptr + 7] = y1; f[ptr + 8] = 0.5; f[ptr + 9] = 0.5; u[ptr + 10] = packedColor1; f[ptr + 11] = 0;
    f[ptr + 12] = x2; f[ptr + 13] = y2; f[ptr + 14] = 0.5; f[ptr + 15] = 0.5; u[ptr + 16] = packedColor2; f[ptr + 17] = 0;

    const idx = this._indexCount;
    this._polyIndices[idx]     = baseV;
    this._polyIndices[idx + 1] = baseV + 1;
    this._polyIndices[idx + 2] = baseV + 2;

    this._vertexCount += 3;
    this._indexCount += 3;
  }

  flush() {
    if (this._vertexCount === 0) return;

    const gl = this.gl;
    const attribs = this._attribs;
    const uniforms = this._uniforms;

    this._setBlendMode(gl, this._currentBlend);

    const tex = this._currentTex || this._whiteTex;
    tex.bind(gl, 0);
    gl.uniform1i(uniforms.u_tex, 0);

    if (this._currentNormal) {
      this._currentNormal.bind(gl, 1);
      gl.uniform1i(uniforms.u_normalMap, 1);
      gl.uniform1i(uniforms.u_hasNormalMap, 1);
    } else {
      this._flatNormal.bind(gl, 1);
      gl.uniform1i(uniforms.u_normalMap, 1);
      gl.uniform1i(uniforms.u_hasNormalMap, 0);
    }

    if (uniforms.u_useLighting) {
      gl.uniform1i(uniforms.u_useLighting, (this._currentLit && uniforms._lightingEnabled) ? 1 : 0);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._f32.subarray(0, this._vertexCount * 6));

    const stride = this.strideBytes;
    gl.enableVertexAttribArray(attribs.a_pos);
    gl.vertexAttribPointer(attribs.a_pos, 2, gl.FLOAT, false, stride, 0);

    gl.enableVertexAttribArray(attribs.a_uv);
    gl.vertexAttribPointer(attribs.a_uv, 2, gl.FLOAT, false, stride, 8);

    gl.enableVertexAttribArray(attribs.a_color);
    gl.vertexAttribPointer(attribs.a_color, 4, gl.UNSIGNED_BYTE, true, stride, 16);

    gl.enableVertexAttribArray(attribs.a_rot);
    gl.vertexAttribPointer(attribs.a_rot, 1, gl.FLOAT, false, stride, 20);

    if (this._polyMode) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._polyIbo);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, this._polyIndices.subarray(0, this._indexCount));
      gl.drawElements(gl.TRIANGLES, this._indexCount, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
      gl.drawElements(gl.TRIANGLES, this._indexCount, gl.UNSIGNED_SHORT, 0);
    }

    this.drawCalls++;
    this._vertexCount = 0;
    this._indexCount = 0;
  }

  dispose() {
    const gl = this.gl;
    if (this._vbo) gl.deleteBuffer(this._vbo);
    if (this._ibo) gl.deleteBuffer(this._ibo);
    if (this._polyIbo) gl.deleteBuffer(this._polyIbo);
    this._whiteTex.dispose();
    this._flatNormal.dispose();
    this._vbo = null;
    this._ibo = null;
    this._polyIbo = null;
  }
}

/**
 * 2D Vector & Primitive Graphics (Zero-GC Batched Drawing)
 */
class Graphics2D {
  constructor(renderer) {
    this.renderer = renderer;
    this.fillColor = SW.packColor(1, 1, 1, 1);
    this.strokeColor = SW.packColor(1, 1, 1, 1);
    this.lineWidth = 2;
    this.blendMode = SW.BlendMode.NORMAL;
    this.receiveLight = false;
  }

  setFillColor(r, g, b, a = 1) {
    this.fillColor = SW.packColor(r, g, b, a);
    return this;
  }

  setStrokeColor(r, g, b, a = 1) {
    this.strokeColor = SW.packColor(r, g, b, a);
    return this;
  }

  setLineWidth(w) {
    this.lineWidth = w;
    return this;
  }

  /**
   * Anti-aliased line using 1px feathered alpha edge quads
   */
  drawLine(x1, y1, x2, y2, width = this.lineWidth, color = this.strokeColor) {
    const batch = this.renderer._batcher;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < SW.EPSILON) return this;

    const nx = -dy / len;
    const ny = dx / len;
    const hw = width * 0.5;
    const feather = 1.0;

    const ix0 = x1 + nx * hw, iy0 = y1 + ny * hw;
    const ix1 = x2 + nx * hw, iy1 = y2 + ny * hw;
    const ix2 = x2 - nx * hw, iy2 = y2 - ny * hw;
    const ix3 = x1 - nx * hw, iy3 = y1 - ny * hw;

    // Core solid quad
    batch.drawTriangle(ix0, iy0, ix1, iy1, ix2, iy2, color, color, color, this.blendMode, this.receiveLight);
    batch.drawTriangle(ix0, iy0, ix2, iy2, ix3, iy3, color, color, color, this.blendMode, this.receiveLight);

    // AA feather edges (alpha = 0)
    const zeroAlpha = color & 0x00FFFFFF;
    const ox0 = ix0 + nx * feather, oy0 = iy0 + ny * feather;
    const ox1 = ix1 + nx * feather, oy1 = iy1 + ny * feather;
    const ox2 = ix2 - nx * feather, oy2 = iy2 - ny * feather;
    const ox3 = ix3 - nx * feather, oy3 = iy3 - ny * feather;

    batch.drawTriangle(ox0, oy0, ox1, oy1, ix1, iy1, zeroAlpha, zeroAlpha, color, this.blendMode, this.receiveLight);
    batch.drawTriangle(ox0, oy0, ix1, iy1, ix0, iy0, zeroAlpha, color, color, this.blendMode, this.receiveLight);
    batch.drawTriangle(ix3, iy3, ix2, iy2, ox2, oy2, color, color, zeroAlpha, this.blendMode, this.receiveLight);
    batch.drawTriangle(ix3, iy3, ox2, oy2, ox3, oy3, color, zeroAlpha, zeroAlpha, this.blendMode, this.receiveLight);

    return this;
  }

  drawPolyline(points, closed = false, width = this.lineWidth, color = this.strokeColor) {
    const count = points.length;
    if (count < 4) return this;
    for (let i = 0; i < count - 2; i += 2) {
      this.drawLine(points[i], points[i + 1], points[i + 2], points[i + 3], width, color);
    }
    if (closed && count >= 6) {
      this.drawLine(points[count - 2], points[count - 1], points[0], points[1], width, color);
    }
    return this;
  }

  fillRect(x, y, w, h, color = this.fillColor) {
    const batch = this.renderer._batcher;
    batch.drawQuad(
      x, y, w, h,
      0, 1, 1, 0, 0,
      0, 0, 1, 1,
      color, null, null, this.blendMode, this.receiveLight
    );
    return this;
  }

  strokeRect(x, y, w, h, width = this.lineWidth, color = this.strokeColor) {
    this.drawLine(x, y, x + w, y, width, color);
    this.drawLine(x + w, y, x + w, y + h, width, color);
    this.drawLine(x + w, y + h, x, y + h, width, color);
    this.drawLine(x, y + h, x, y, width, color);
    return this;
  }

  fillCircle(cx, cy, radius, segments = 24, color = this.fillColor) {
    const batch = this.renderer._batcher;
    const step = SW.TWO_PI / segments;
    let prevX = cx + radius;
    let prevY = cy;
    for (let i = 1; i <= segments; i++) {
      const a = i * step;
      const nx = cx + Math.cos(a) * radius;
      const ny = cy + Math.sin(a) * radius;
      batch.drawTriangle(cx, cy, prevX, prevY, nx, ny, color, color, color, this.blendMode, this.receiveLight);
      prevX = nx;
      prevY = ny;
    }
    return this;
  }

  strokeCircle(cx, cy, radius, segments = 24, width = this.lineWidth, color = this.strokeColor) {
    const step = SW.TWO_PI / segments;
    let prevX = cx + radius;
    let prevY = cy;
    for (let i = 1; i <= segments; i++) {
      const a = i * step;
      const nx = cx + Math.cos(a) * radius;
      const ny = cy + Math.sin(a) * radius;
      this.drawLine(prevX, prevY, nx, ny, width, color);
      prevX = nx;
      prevY = ny;
    }
    return this;
  }

  /**
   * Fill convex polygon from flat coordinate array [x0, y0, x1, y1, ...]
   */
  fillPolygon(points, color = this.fillColor) {
    const batch = this.renderer._batcher;
    const n = points.length;
    if (n < 6) return this;
    const x0 = points[0];
    const y0 = points[1];
    for (let i = 2; i < n - 2; i += 2) {
      batch.drawTriangle(
        x0, y0,
        points[i], points[i + 1],
        points[i + 2], points[i + 3],
        color, color, color,
        this.blendMode, this.receiveLight
      );
    }
    return this;
  }

  drawQuadraticBezier(x0, y0, cx, cy, x1, y1, segments = 16, width = this.lineWidth, color = this.strokeColor) {
    let px = x0;
    let py = y0;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const mt = 1 - t;
      const nx = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const ny = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      this.drawLine(px, py, nx, ny, width, color);
      px = nx;
      py = ny;
    }
    return this;
  }

  drawCubicBezier(x0, y0, cx0, cy0, cx1, cy1, x1, y1, segments = 20, width = this.lineWidth, color = this.strokeColor) {
    let px = x0;
    let py = y0;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const a = mt2 * mt;
      const b = 3 * mt2 * t;
      const c = 3 * mt * t2;
      const d = t2 * t;
      const nx = a * x0 + b * cx0 + c * cx1 + d * x1;
      const ny = a * y0 + b * cy0 + c * cy1 + d * y1;
      this.drawLine(px, py, nx, ny, width, color);
      px = nx;
      py = ny;
    }
    return this;
  }
}

/**
 * Main 2D WebGL2/1 Renderer
 */
class Renderer2D {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.width = canvas.width || 800;
    this.height = canvas.height || 600;
    this.pixelRatio = options.pixelRatio || (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);

    const ctxAttrs = {
      alpha: options.alpha !== undefined ? options.alpha : false,
      antialias: options.antialias !== undefined ? options.antialias : true,
      premultipliedAlpha: false,
      stencil: true,
      preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
    };

    let gl = canvas.getContext('webgl2', ctxAttrs);
    this.isWebGL2 = Boolean(gl);
    if (!gl) {
      gl = canvas.getContext('webgl', ctxAttrs) || canvas.getContext('experimental-webgl', ctxAttrs);
    }
    if (!gl) {
      throw new Error('[SW.Renderer2D] WebGL is not supported in this browser.');
    }
    this.gl = gl;

    this.clearColor = [0.06, 0.07, 0.1, 1.0];
    this.ambientLight = new Float32Array([1.0, 1.0, 1.0, 1.0]); // Full bright by default when no lights active
    this.lightingEnabled = false;

    // Pre-allocated light uniform buffers (16 lights max)
    this._lightPosRad = new Float32Array(16 * 4);
    this._lightColInt = new Float32Array(16 * 4);
    this._lightSpot = new Float32Array(16 * 4);
    this._activeLights = [];

    // Pre-allocated Z-order queue for deferred sorted sprite rendering (Zero-GC)
    this._queue = [];
    this._queueLen = 0;

    // Scratch camera bounds
    this._camBounds = new AABB2();

    this._initShaders();
    this._batcher = new SpriteBatcher2D(gl, options.maxQuads || 16384);
    this.graphics = new Graphics2D(this);
    this._shadowSystem = null; // Lazy or initialized in Chapter 4

    this.resize(this.width, this.height);
  }

  _initShaders() {
    const gl = this.gl;
    this._program = _createProgram(gl, _SPRITE_VS, _SPRITE_FS);
    this._attribs = {
      a_pos: gl.getAttribLocation(this._program, 'a_pos'),
      a_uv: gl.getAttribLocation(this._program, 'a_uv'),
      a_color: gl.getAttribLocation(this._program, 'a_color'),
      a_rot: gl.getAttribLocation(this._program, 'a_rot'),
    };
    this._uniforms = {
      u_viewProj: gl.getUniformLocation(this._program, 'u_viewProj'),
      u_tex: gl.getUniformLocation(this._program, 'u_tex'),
      u_normalMap: gl.getUniformLocation(this._program, 'u_normalMap'),
      u_useLighting: gl.getUniformLocation(this._program, 'u_useLighting'),
      u_hasNormalMap: gl.getUniformLocation(this._program, 'u_hasNormalMap'),
      u_ambientLight: gl.getUniformLocation(this._program, 'u_ambientLight'),
      u_lightCount: gl.getUniformLocation(this._program, 'u_lightCount'),
      u_lightPosRad: gl.getUniformLocation(this._program, 'u_lightPosRad[0]'),
      u_lightColInt: gl.getUniformLocation(this._program, 'u_lightColInt[0]'),
      u_lightSpot: gl.getUniformLocation(this._program, 'u_lightSpot[0]'),
      _lightingEnabled: false,
    };
  }

  setClearColor(r, g, b, a = 1) {
    this.clearColor[0] = r;
    this.clearColor[1] = g;
    this.clearColor[2] = b;
    this.clearColor[3] = a;
    return this;
  }

  setAmbientLight(r, g, b, intensity = 1) {
    this.ambientLight[0] = r;
    this.ambientLight[1] = g;
    this.ambientLight[2] = b;
    this.ambientLight[3] = intensity;
    return this;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    const pw = Math.max(1, (width * this.pixelRatio) | 0);
    const ph = Math.max(1, (height * this.pixelRatio) | 0);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.gl.viewport(0, 0, pw, ph);
    return this;
  }

  clear() {
    const gl = this.gl;
    gl.clearColor(this.clearColor[0], this.clearColor[1], this.clearColor[2], this.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  }

  begin(camera, lights = null) {
    const gl = this.gl;
    gl.useProgram(this._program);

    camera.updateMatrices();
    camera.getWorldBounds(this._camBounds);
    gl.uniformMatrix3fv(this._uniforms.u_viewProj, false, camera.viewProjectionMatrix.elements);

    // Upload lights
    const hasLights = Boolean(lights && lights.length > 0) || this.lightingEnabled;
    this._uniforms._lightingEnabled = hasLights;
    gl.uniform4fv(this._uniforms.u_ambientLight, this.ambientLight);

    let count = 0;
    if (lights && lights.length > 0) {
      for (let i = 0; i < lights.length && count < 16; i++) {
        const l = lights[i];
        if (!l.enabled) continue;
        const base = count * 4;
        this._lightPosRad[base]     = l.x;
        this._lightPosRad[base + 1] = l.y;
        this._lightPosRad[base + 2] = l.z;
        this._lightPosRad[base + 3] = l.radius;

        this._lightColInt[base]     = l.r;
        this._lightColInt[base + 1] = l.g;
        this._lightColInt[base + 2] = l.b;
        this._lightColInt[base + 3] = l.intensity;

        if (l.isSpotLight) {
          this._lightSpot[base]     = Math.cos(l.direction);
          this._lightSpot[base + 1] = Math.sin(l.direction);
          this._lightSpot[base + 2] = Math.cos(l.coneAngle);
          this._lightSpot[base + 3] = l.softness;
        } else {
          this._lightSpot[base]     = 0;
          this._lightSpot[base + 1] = 0;
          this._lightSpot[base + 2] = -2.0; // PointLight flag
          this._lightSpot[base + 3] = 0;
        }
        count++;
      }
    }

    gl.uniform1i(this._uniforms.u_lightCount, count);
    if (count > 0) {
      gl.uniform4fv(this._uniforms.u_lightPosRad, this._lightPosRad);
      gl.uniform4fv(this._uniforms.u_lightColInt, this._lightColInt);
      gl.uniform4fv(this._uniforms.u_lightSpot, this._lightSpot);
    }

    this._queueLen = 0;
    this._batcher.begin(this._program, this._attribs, this._uniforms);
  }

  /**
   * Queue sprite for Z-sorted batched rendering with frustum culling (Zero-GC)
   */
  submitSprite(sprite) {
    if (!sprite.visible || sprite.alpha <= 0) return;

    // Frustum culling against camera AABB
    const hw = Math.abs(sprite.width * sprite.scaleX);
    const hh = Math.abs(sprite.height * sprite.scaleY);
    const maxDim = (hw > hh ? hw : hh) * 1.42; // Conservative bounding radius for rotated origin
    const cb = this._camBounds;
    if (
      sprite.x + maxDim < cb.minX ||
      sprite.x - maxDim > cb.maxX ||
      sprite.y + maxDim < cb.minY ||
      sprite.y - maxDim > cb.maxY
    ) {
      return;
    }

    this._queue[this._queueLen++] = sprite;
  }

  /**
   * Immediate draw (bypasses Z-queue)
   */
  drawSpriteImmediate(sprite) {
    if (!sprite.visible || sprite.alpha <= 0) return;
    const u0 = sprite.flipX ? sprite.u1 : sprite.u0;
    const u1 = sprite.flipX ? sprite.u0 : sprite.u1;
    const v0 = sprite.flipY ? sprite.v1 : sprite.v0;
    const v1 = sprite.flipY ? sprite.v0 : sprite.v1;

    const packed = SW.packColor(sprite.r, sprite.g, sprite.b, sprite.alpha);
    this._batcher.drawQuad(
      sprite.x, sprite.y,
      sprite.width, sprite.height,
      sprite.rotation,
      sprite.scaleX, sprite.scaleY,
      sprite.originX, sprite.originY,
      u0, v0, u1, v1,
      packed,
      sprite.texture,
      sprite.normalMap,
      sprite.blendMode,
      sprite.receiveLight
    );
  }

  /**
   * Zero-GC in-place insertion/quick sort on _queue[0.._queueLen-1]
   */
  _sortQueue() {
    const q = this._queue;
    const n = this._queueLen;
    if (n <= 1) return;
    // Insertion sort is cache-friendly & O(n) for nearly-sorted frame-to-frame Z lists
    for (let i = 1; i < n; i++) {
      const item = q[i];
      const keyLayer = item.layer;
      const keyZ = item.zIndex;
      let j = i - 1;
      while (j >= 0) {
        const cur = q[j];
        if (cur.layer > keyLayer || (cur.layer === keyLayer && cur.zIndex > keyZ)) {
          q[j + 1] = cur;
          j--;
        } else {
          break;
        }
      }
      q[j + 1] = item;
    }
  }

  flushQueue() {
    this._sortQueue();
    const q = this._queue;
    for (let i = 0; i < this._queueLen; i++) {
      this.drawSpriteImmediate(q[i]);
    }
    this._queueLen = 0;
  }

  end() {
    this.flushQueue();
    this._batcher.flush();
  }

  get stats() {
    return {
      drawCalls: this._batcher.drawCalls,
      sprites: this._batcher.spriteCount,
    };
  }

  dispose() {
    const gl = this.gl;
    if (this._program) gl.deleteProgram(this._program);
    if (this._batcher) this._batcher.dispose();
    if (this._shadowSystem) this._shadowSystem.dispose();
    this._queue.length = 0;
    this._program = null;
  }
}

SW.Sprite2D = Sprite2D;
SW.SpriteBatcher2D = SpriteBatcher2D;
SW.Graphics2D = Graphics2D;
SW.Renderer2D = Renderer2D;


// ============================================================================
// CHAPTER 4: 2D Dynamic Lighting, Normal Maps & Real-Time 2D Soft Shadows
// ============================================================================

class PointLight2D {
  constructor(x = 0, y = 0, radius = 250, r = 1, g = 1, b = 1, intensity = 1) {
    this.x = x;
    this.y = y;
    this.z = 40; // Virtual height for 2D normal-map shading
    this.radius = radius;
    this.r = r;
    this.g = g;
    this.b = b;
    this.intensity = intensity;
    this.castShadows = false;
    this.enabled = true;
    this.isSpotLight = false;
  }

  setColor(r, g, b, intensity = this.intensity) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.intensity = intensity;
    return this;
  }

  setPosition(x, y, z = this.z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}

class SpotLight2D extends PointLight2D {
  constructor(x = 0, y = 0, direction = 0, coneAngle = Math.PI / 4, radius = 300, r = 1, g = 1, b = 1, intensity = 1) {
    super(x, y, radius, r, g, b, intensity);
    this.direction = direction;
    this.coneAngle = coneAngle;
    this.softness = 0.08;
    this.isSpotLight = true;
  }
}

/**
 * 2D Shadow Occluder Polygon
 */
class ShadowCaster2D {
  constructor(vertices = null) {
    // Flat array [x0, y0, x1, y1, ...]
    this.vertices = vertices || [];
    this.enabled = true;
    this.bounds = new AABB2();
    if (vertices && vertices.length >= 4) {
      this.recomputeBounds();
    }
  }

  setRect(x, y, w, h) {
    this.vertices.length = 8;
    this.vertices[0] = x;     this.vertices[1] = y;
    this.vertices[2] = x + w; this.vertices[3] = y;
    this.vertices[4] = x + w; this.vertices[5] = y + h;
    this.vertices[6] = x;     this.vertices[7] = y + h;
    return this.recomputeBounds();
  }

  setPolygon(flatCoords) {
    this.vertices.length = flatCoords.length;
    for (let i = 0; i < flatCoords.length; i++) {
      this.vertices[i] = flatCoords[i];
    }
    return this.recomputeBounds();
  }

  recomputeBounds() {
    this.bounds.makeEmpty();
    const v = this.vertices;
    for (let i = 0; i < v.length; i += 2) {
      this.bounds.expandByPoint(v[i], v[i + 1]);
    }
    return this;
  }

  static fromRect(x, y, w, h) {
    return new ShadowCaster2D().setRect(x, y, w, h);
  }
}

const _SHADOW_VS = `
precision highp float;
attribute vec2 a_pos;
attribute float a_dist;
uniform mat3 u_viewProj;
varying vec2 v_worldPos;
varying float v_dist;
void main() {
  v_worldPos = a_pos;
  v_dist = a_dist;
  vec3 clip = u_viewProj * vec3(a_pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
`;

const _SHADOW_FS = `
precision highp float;
varying vec2 v_worldPos;
varying float v_dist;
uniform vec2 u_lightPos;
uniform float u_lightRadius;
uniform vec4 u_lightColor;
uniform vec4 u_spotParams; // dirX, dirY, cosHalfCone, softness
void main() {
  vec2 delta = v_worldPos - u_lightPos;
  float d = length(delta);
  float normDist = clamp(d / max(u_lightRadius, 1.0), 0.0, 1.0);
  float atten = 1.0 - normDist * normDist;
  atten = atten * atten;

  float spotFactor = 1.0;
  if (u_spotParams.z > -0.99 && d > 0.0001) {
    float cosTheta = dot(delta / d, u_spotParams.xy);
    spotFactor = smoothstep(u_spotParams.z - u_spotParams.w, u_spotParams.z + u_spotParams.w, cosTheta);
  }

  gl_FragColor = vec4(u_lightColor.rgb * u_lightColor.a * atten * spotFactor, 1.0);
}
`;

/**
 * Real-Time 2D Visibility Raycasting & Soft Shadow System (Zero-GC)
 */
class ShadowSystem2D {
  constructor(renderer, maxRays = 2048) {
    this.renderer = renderer;
    const gl = renderer.gl;
    this.maxRays = maxRays;

    // Pre-allocated raycasting scratch buffers
    this._segAx = new Float32Array(maxRays);
    this._segAy = new Float32Array(maxRays);
    this._segBx = new Float32Array(maxRays);
    this._segBy = new Float32Array(maxRays);
    this._segCount = 0;

    this._angles = new Float32Array(maxRays * 3);
    this._angleCount = 0;

    // Visibility polygon points [angle, x, y] stored in parallel typed arrays
    this._hitX = new Float32Array(maxRays * 3);
    this._hitY = new Float32Array(maxRays * 3);
    this._hitAngle = new Float32Array(maxRays * 3);
    this._hitCount = 0;

    // Triangle fan vertex buffer: [x, y, dist] * (maxRays*3 + 2)
    this._vertData = new Float32Array((maxRays * 3 + 2) * 3);
    this._vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._vertData.byteLength, gl.DYNAMIC_DRAW);

    this._program = _createProgram(gl, _SHADOW_VS, _SHADOW_FS);
    this._aPos = gl.getAttribLocation(this._program, 'a_pos');
    this._aDist = gl.getAttribLocation(this._program, 'a_dist');
    this._uViewProj = gl.getUniformLocation(this._program, 'u_viewProj');
    this._uLightPos = gl.getUniformLocation(this._program, 'u_lightPos');
    this._uLightRadius = gl.getUniformLocation(this._program, 'u_lightRadius');
    this._uLightColor = gl.getUniformLocation(this._program, 'u_lightColor');
    this._uSpotParams = gl.getUniformLocation(this._program, 'u_spotParams');

    this._ray = new Ray2();
  }

  _addSegment(ax, ay, bx, by) {
    if (this._segCount >= this.maxRays) return;
    const i = this._segCount++;
    this._segAx[i] = ax;
    this._segAy[i] = ay;
    this._segBx[i] = bx;
    this._segBy[i] = by;
  }

  _addAngleTriplet(x, y, lx, ly) {
    const a = Math.atan2(y - ly, x - lx);
    const eps = 0.00015;
    if (this._angleCount + 3 > this._angles.length) return;
    this._angles[this._angleCount++] = a - eps;
    this._angles[this._angleCount++] = a;
    this._angles[this._angleCount++] = a + eps;
  }

  _castVisibility(lx, ly, radius, casters) {
    this._segCount = 0;
    this._angleCount = 0;

    // Bounding box of the light itself as outer boundary
    const minX = lx - radius;
    const minY = ly - radius;
    const maxX = lx + radius;
    const maxY = ly + radius;

    this._addSegment(minX, minY, maxX, minY);
    this._addSegment(maxX, minY, maxX, maxY);
    this._addSegment(maxX, maxY, minX, maxY);
    this._addSegment(minX, maxY, minX, minY);

    this._addAngleTriplet(minX, minY, lx, ly);
    this._addAngleTriplet(maxX, minY, lx, ly);
    this._addAngleTriplet(maxX, maxY, lx, ly);
    this._addAngleTriplet(minX, maxY, lx, ly);

    // Collect occluder segments within light radius
    for (let c = 0; c < casters.length; c++) {
      const caster = casters[c];
      if (!caster.enabled) continue;
      if (!caster.bounds.intersectsCircle(lx, ly, radius)) continue;

      const v = caster.vertices;
      const len = v.length;
      if (len < 4) continue;
      for (let i = 0; i < len; i += 2) {
        const ax = v[i];
        const ay = v[i + 1];
        const next = (i + 2) % len;
        const bx = v[next];
        const by = v[next + 1];
        this._addSegment(ax, ay, bx, by);
        this._addAngleTriplet(ax, ay, lx, ly);
      }
    }

    // Raycast against all collected segments
    this._hitCount = 0;
    const segCount = this._segCount;
    for (let i = 0; i < this._angleCount; i++) {
      const angle = this._angles[i];
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);

      let closestT = radius * 1.5;
      for (let s = 0; s < segCount; s++) {
        const ax = this._segAx[s];
        const ay = this._segAy[s];
        const sdx = this._segBx[s] - ax;
        const sdy = this._segBy[s] - ay;
        const denom = dx * sdy - dy * sdx;
        if (Math.abs(denom) < 1e-7) continue;

        const qpx = ax - lx;
        const qpy = ay - ly;
        const t = (qpx * sdy - qpy * sdx) / denom;
        const u = (qpx * dy - qpy * dx) / denom;
        if (t >= 0 && u >= 0 && u <= 1 && t < closestT) {
          closestT = t;
        }
      }

      const hi = this._hitCount++;
      this._hitAngle[hi] = angle;
      this._hitX[hi] = lx + dx * closestT;
      this._hitY[hi] = ly + dy * closestT;
    }

    // Zero-GC in-place insertion sort by angle
    const n = this._hitCount;
    for (let i = 1; i < n; i++) {
      const ka = this._hitAngle[i];
      const kx = this._hitX[i];
      const ky = this._hitY[i];
      let j = i - 1;
      while (j >= 0 && this._hitAngle[j] > ka) {
        this._hitAngle[j + 1] = this._hitAngle[j];
        this._hitX[j + 1] = this._hitX[j];
        this._hitY[j + 1] = this._hitY[j];
        j--;
      }
      this._hitAngle[j + 1] = ka;
      this._hitX[j + 1] = kx;
      this._hitY[j + 1] = ky;
    }
  }

  /**
   * Render additive 2D visibility light volumes (casting crisp shadows behind ShadowCaster2D)
   */
  renderLightVolumes(camera, lights, casters) {
    if (!lights || lights.length === 0) return;
    const gl = this.renderer.gl;

    gl.useProgram(this._program);
    gl.uniformMatrix3fv(this._uViewProj, false, camera.viewProjectionMatrix.elements);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // Additive light accumulation

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(this._aDist);
    gl.vertexAttribPointer(this._aDist, 1, gl.FLOAT, false, 12, 8);

    for (let i = 0; i < lights.length; i++) {
      const light = lights[i];
      if (!light.enabled || !light.castShadows) continue;

      this._castVisibility(light.x, light.y, light.radius, casters);
      if (this._hitCount < 3) continue;

      const vd = this._vertData;
      vd[0] = light.x;
      vd[1] = light.y;
      vd[2] = 0;

      for (let h = 0; h < this._hitCount; h++) {
        const ptr = (h + 1) * 3;
        vd[ptr]     = this._hitX[h];
        vd[ptr + 1] = this._hitY[h];
        vd[ptr + 2] = 1;
      }
      // Close fan
      const lastPtr = (this._hitCount + 1) * 3;
      vd[lastPtr]     = this._hitX[0];
      vd[lastPtr + 1] = this._hitY[0];
      vd[lastPtr + 2] = 1;

      const vertCount = this._hitCount + 2;
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vd.subarray(0, vertCount * 3));

      gl.uniform2f(this._uLightPos, light.x, light.y);
      gl.uniform1f(this._uLightRadius, light.radius);
      gl.uniform4f(this._uLightColor, light.r, light.g, light.b, light.intensity);
      if (light.isSpotLight) {
        gl.uniform4f(this._uSpotParams, Math.cos(light.direction), Math.sin(light.direction), Math.cos(light.coneAngle), light.softness);
      } else {
        gl.uniform4f(this._uSpotParams, 0, 0, -2.0, 0);
      }

      gl.drawArrays(gl.TRIANGLE_FAN, 0, vertCount);
    }
  }

  dispose() {
    const gl = this.renderer.gl;
    if (this._vbo) gl.deleteBuffer(this._vbo);
    if (this._program) gl.deleteProgram(this._program);
    this._vbo = null;
    this._program = null;
  }
}

SW.PointLight2D = PointLight2D;
SW.SpotLight2D = SpotLight2D;
SW.ShadowCaster2D = ShadowCaster2D;
SW.ShadowSystem2D = ShadowSystem2D;


// ============================================================================
// CHAPTER 5: 2D Camera, Smooth Follow, Shake & Screen Projector
// ============================================================================

class Camera2D {
  constructor(viewportWidth = 800, viewportHeight = 600) {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.rotation = 0;
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;

    this.viewProjectionMatrix = new Matrix3();
    this.invViewProjectionMatrix = new Matrix3();

    // Bounds clamping
    this.bounds = null; // AABB2 | null

    // Smooth follow with deadzone
    this._target = null;
    this._followLerp = 8;
    this._deadzoneW = 0;
    this._deadzoneH = 0;
    this._offsetX = 0;
    this._offsetY = 0;

    // 2D Camera Shake
    this._shakeIntensity = 0;
    this._shakeDuration = 0;
    this._shakeTimer = 0;
    this._shakeFreq = 35;
    this._shakeOffsetX = 0;
    this._shakeOffsetY = 0;
    this._shakeOffsetRot = 0;
  }

  setViewport(width, height) {
    this.viewportWidth = width;
    this.viewportHeight = height;
    return this;
  }

  setBounds(minX, minY, maxX, maxY) {
    if (!this.bounds) this.bounds = new AABB2();
    this.bounds.set(minX, minY, maxX, maxY);
    return this;
  }

  clearBounds() {
    this.bounds = null;
    return this;
  }

  follow(target, options = {}) {
    this._target = target;
    this._followLerp = options.lerpSpeed !== undefined ? options.lerpSpeed : 8;
    this._deadzoneW = options.deadzoneWidth || 0;
    this._deadzoneH = options.deadzoneHeight || 0;
    this._offsetX = options.offsetX || 0;
    this._offsetY = options.offsetY || 0;
    return this;
  }

  shake2D(intensity = 10, duration = 0.35, frequency = 35) {
    this._shakeIntensity = Math.max(this._shakeIntensity, intensity);
    this._shakeDuration = Math.max(this._shakeDuration, duration);
    this._shakeTimer = this._shakeDuration;
    this._shakeFreq = frequency;
    return this;
  }

  update(dt) {
    // Smooth follow with deadzone
    if (this._target) {
      const tx = this._target.x + this._offsetX;
      const ty = this._target.y + this._offsetY;

      let goalX = this.x;
      let goalY = this.y;

      const halfDzW = this._deadzoneW * 0.5;
      const halfDzH = this._deadzoneH * 0.5;

      const dx = tx - this.x;
      const dy = ty - this.y;

      if (Math.abs(dx) > halfDzW) {
        goalX = tx - (dx > 0 ? halfDzW : -halfDzW);
      }
      if (Math.abs(dy) > halfDzH) {
        goalY = ty - (dy > 0 ? halfDzH : -halfDzH);
      }

      const t = 1 - Math.exp(-this._followLerp * dt);
      this.x += (goalX - this.x) * t;
      this.y += (goalY - this.y) * t;
    }

    // Clamp to bounds
    if (this.bounds) {
      const halfViewW = (this.viewportWidth * 0.5) / this.zoom;
      const halfViewH = (this.viewportHeight * 0.5) / this.zoom;
      const minX = this.bounds.minX + halfViewW;
      const maxX = this.bounds.maxX - halfViewW;
      const minY = this.bounds.minY + halfViewH;
      const maxY = this.bounds.maxY - halfViewH;

      if (minX <= maxX) {
        this.x = SW.clamp(this.x, minX, maxX);
      } else {
        this.x = (this.bounds.minX + this.bounds.maxX) * 0.5;
      }
      if (minY <= maxY) {
        this.y = SW.clamp(this.y, minY, maxY);
      } else {
        this.y = (this.bounds.minY + this.bounds.maxY) * 0.5;
      }
    }

    // Update shake
    if (this._shakeTimer > 0) {
      this._shakeTimer -= dt;
      if (this._shakeTimer <= 0) {
        this._shakeTimer = 0;
        this._shakeIntensity = 0;
        this._shakeOffsetX = 0;
        this._shakeOffsetY = 0;
        this._shakeOffsetRot = 0;
      } else {
        const progress = this._shakeTimer / this._shakeDuration;
        const mag = this._shakeIntensity * progress * progress;
        const phase = this._shakeTimer * this._shakeFreq;
        this._shakeOffsetX = (Math.sin(phase * 1.13) + Math.cos(phase * 2.71)) * 0.5 * mag;
        this._shakeOffsetY = (Math.cos(phase * 1.37) - Math.sin(phase * 2.23)) * 0.5 * mag;
        this._shakeOffsetRot = Math.sin(phase * 1.91) * 0.002 * mag;
      }
    }

    this.updateMatrices();
    return this;
  }

  updateMatrices() {
    const cx = this.x + this._shakeOffsetX;
    const cy = this.y + this._shakeOffsetY;
    const rot = this.rotation + this._shakeOffsetRot;
    this.viewProjectionMatrix.makeViewProjection(
      cx, cy, this.zoom, rot,
      this.viewportWidth, this.viewportHeight
    );
    this.invViewProjectionMatrix.copy(this.viewProjectionMatrix).invert();
    return this;
  }

  getWorldBounds(outAABB) {
    const hw = (this.viewportWidth * 0.5) / this.zoom;
    const hh = (this.viewportHeight * 0.5) / this.zoom;
    const rot = this.rotation + this._shakeOffsetRot;
    if (Math.abs(rot) < SW.EPSILON) {
      outAABB.set(this.x - hw, this.y - hh, this.x + hw, this.y + hh);
    } else {
      const c = Math.abs(Math.cos(rot));
      const s = Math.abs(Math.sin(rot));
      const rw = hw * c + hh * s;
      const rh = hw * s + hh * c;
      outAABB.set(this.x - rw, this.y - rh, this.x + rw, this.y + rh);
    }
    return outAABB;
  }

  dispose() {
    this._target = null;
    this.bounds = null;
  }
}

/**
 * 2D World <-> Screen Coordinate Projector (Zero-GC)
 */
const Projector2D = {
  toScreen(worldVec2, camera, outVec2 = Vector2._s1) {
    outVec2.copy(worldVec2).applyMatrix3(camera.viewProjectionMatrix);
    outVec2.x = (outVec2.x * 0.5 + 0.5) * camera.viewportWidth;
    outVec2.y = (0.5 - outVec2.y * 0.5) * camera.viewportHeight;
    return outVec2;
  },

  toWorld(screenVec2, camera, outVec2 = Vector2._s1) {
    const ndcX = (screenVec2.x / camera.viewportWidth) * 2 - 1;
    const ndcY = 1 - (screenVec2.y / camera.viewportHeight) * 2;
    outVec2.set(ndcX, ndcY).applyMatrix3(camera.invViewProjectionMatrix);
    return outVec2;
  },
};

SW.Camera2D = Camera2D;
SW.Projector2D = Projector2D;


// ============================================================================
// CHAPTER 6: 2D Particle System (SoA Zero-GC) & Ribbon Trails
// ============================================================================

class Particles2D {
  constructor(maxParticles = 2048, texture = null) {
    this.maxParticles = maxParticles;
    this.activeCount = 0;
    this.texture = texture || Texture2D.createRadialGradient(32);
    this.blendMode = SW.BlendMode.ADDITIVE;
    this.receiveLight = false;

    // SoA (Structure of Arrays) TypedArrays - Zero GC
    this._x = new Float32Array(maxParticles);
    this._y = new Float32Array(maxParticles);
    this._vx = new Float32Array(maxParticles);
    this._vy = new Float32Array(maxParticles);
    this._life = new Float32Array(maxParticles);
    this._maxLife = new Float32Array(maxParticles);
    this._size0 = new Float32Array(maxParticles);
    this._size1 = new Float32Array(maxParticles);
    this._rot = new Float32Array(maxParticles);
    this._angVel = new Float32Array(maxParticles);

    this._r0 = new Float32Array(maxParticles);
    this._g0 = new Float32Array(maxParticles);
    this._b0 = new Float32Array(maxParticles);
    this._a0 = new Float32Array(maxParticles);
    this._r1 = new Float32Array(maxParticles);
    this._g1 = new Float32Array(maxParticles);
    this._b1 = new Float32Array(maxParticles);
    this._a1 = new Float32Array(maxParticles);

    // Emitter Configuration
    this.x = 0;
    this.y = 0;
    this.emitting = false;
    this.emitRate = 40; // particles per second
    this._emitAccum = 0;
    this.gravityX = 0;
    this.gravityY = 0;
    this.drag = 0.0;

    this.minLife = 0.4;
    this.maxLife = 1.0;
    this.minSpeed = 40;
    this.maxSpeed = 140;
    this.minAngle = 0;
    this.maxAngle = SW.TWO_PI;
    this.startSize = 16;
    this.endSize = 2;
    this.startColor = [1.0, 0.8, 0.3, 1.0];
    this.endColor = [1.0, 0.2, 0.0, 0.0];
    this.spawnRadius = 0;
  }

  spawnOne(px = this.x, py = this.y) {
    if (this.activeCount >= this.maxParticles) return;
    const i = this.activeCount++;

    const angle = this.minAngle + Math.random() * (this.maxAngle - this.minAngle);
    const speed = this.minSpeed + Math.random() * (this.maxSpeed - this.minSpeed);
    const life = this.minLife + Math.random() * (this.maxLife - this.minLife);

    let sx = px;
    let sy = py;
    if (this.spawnRadius > 0) {
      const ra = Math.random() * SW.TWO_PI;
      const rr = Math.sqrt(Math.random()) * this.spawnRadius;
      sx += Math.cos(ra) * rr;
      sy += Math.sin(ra) * rr;
    }

    this._x[i] = sx;
    this._y[i] = sy;
    this._vx[i] = Math.cos(angle) * speed;
    this._vy[i] = Math.sin(angle) * speed;
    this._life[i] = life;
    this._maxLife[i] = life;
    this._size0[i] = this.startSize;
    this._size1[i] = this.endSize;
    this._rot[i] = Math.random() * SW.TWO_PI;
    this._angVel[i] = (Math.random() - 0.5) * 4.0;

    this._r0[i] = this.startColor[0];
    this._g0[i] = this.startColor[1];
    this._b0[i] = this.startColor[2];
    this._a0[i] = this.startColor[3];
    this._r1[i] = this.endColor[0];
    this._g1[i] = this.endColor[1];
    this._b1[i] = this.endColor[2];
    this._a1[i] = this.endColor[3];
  }

  burst(count, x = this.x, y = this.y) {
    for (let i = 0; i < count; i++) {
      if (this.activeCount >= this.maxParticles) break;
      this.spawnOne(x, y);
    }
    return this;
  }

  update(dt) {
    if (this.emitting && this.emitRate > 0) {
      this._emitAccum += dt * this.emitRate;
      while (this._emitAccum >= 1) {
        this._emitAccum -= 1;
        this.spawnOne(this.x, this.y);
      }
    }

    const damp = this.drag > 0 ? Math.max(0, 1 - this.drag * dt) : 1;
    const gx = this.gravityX * dt;
    const gy = this.gravityY * dt;

    let i = 0;
    while (i < this.activeCount) {
      this._life[i] -= dt;
      if (this._life[i] <= 0) {
        // O(1) Swap-and-Pop (Zero-GC)
        const last = --this.activeCount;
        if (i < last) {
          this._x[i] = this._x[last];
          this._y[i] = this._y[last];
          this._vx[i] = this._vx[last];
          this._vy[i] = this._vy[last];
          this._life[i] = this._life[last];
          this._maxLife[i] = this._maxLife[last];
          this._size0[i] = this._size0[last];
          this._size1[i] = this._size1[last];
          this._rot[i] = this._rot[last];
          this._angVel[i] = this._angVel[last];
          this._r0[i] = this._r0[last]; this._g0[i] = this._g0[last];
          this._b0[i] = this._b0[last]; this._a0[i] = this._a0[last];
          this._r1[i] = this._r1[last]; this._g1[i] = this._g1[last];
          this._b1[i] = this._b1[last]; this._a1[i] = this._a1[last];
        }
        continue;
      }

      this._vx[i] = (this._vx[i] + gx) * damp;
      this._vy[i] = (this._vy[i] + gy) * damp;
      this._x[i] += this._vx[i] * dt;
      this._y[i] += this._vy[i] * dt;
      this._rot[i] += this._angVel[i] * dt;
      i++;
    }
    return this;
  }

  render(renderer) {
    const batch = renderer._batcher;
    for (let i = 0; i < this.activeCount; i++) {
      const t = 1 - (this._life[i] / this._maxLife[i]);
      const size = this._size0[i] + (this._size1[i] - this._size0[i]) * t;
      const r = this._r0[i] + (this._r1[i] - this._r0[i]) * t;
      const g = this._g0[i] + (this._g1[i] - this._g0[i]) * t;
      const b = this._b0[i] + (this._b1[i] - this._b0[i]) * t;
      const a = this._a0[i] + (this._a1[i] - this._a0[i]) * t;
      const packed = SW.packColor(r, g, b, a);

      batch.drawQuad(
        this._x[i], this._y[i],
        size, size,
        this._rot[i], 1, 1, 0.5, 0.5,
        0, 0, 1, 1,
        packed,
        this.texture, null, this.blendMode, this.receiveLight
      );
    }
  }

  dispose() {
    this.activeCount = 0;
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
  }
}

/**
 * 2D Smooth Ribbon Trail Effect (Zero-GC Ring Buffer)
 */
class Trail2D {
  constructor(maxPoints = 64, width = 16, lifetime = 0.35) {
    this.maxPoints = maxPoints;
    this.width = width;
    this.lifetime = lifetime;
    this.minDistance = 4;
    this.blendMode = SW.BlendMode.ADDITIVE;
    this.startColor = [0.4, 0.85, 1.0, 0.9];
    this.endColor = [0.1, 0.3, 1.0, 0.0];

    this._px = new Float32Array(maxPoints);
    this._py = new Float32Array(maxPoints);
    this._age = new Float32Array(maxPoints);
    this._head = 0;
    this._count = 0;
  }

  addPoint(x, y) {
    if (this._count > 0) {
      const lastIdx = (this._head + this._count - 1) % this.maxPoints;
      const dx = x - this._px[lastIdx];
      const dy = y - this._py[lastIdx];
      if (dx * dx + dy * dy < this.minDistance * this.minDistance) {
        return;
      }
    }

    if (this._count < this.maxPoints) {
      const idx = (this._head + this._count) % this.maxPoints;
      this._px[idx] = x;
      this._py[idx] = y;
      this._age[idx] = 0;
      this._count++;
    } else {
      this._px[this._head] = x;
      this._py[this._head] = y;
      this._age[this._head] = 0;
      this._head = (this._head + 1) % this.maxPoints;
    }
  }

  update(dt) {
    let alive = 0;
    for (let i = 0; i < this._count; i++) {
      const idx = (this._head + i) % this.maxPoints;
      this._age[idx] += dt;
      if (this._age[idx] < this.lifetime) {
        alive++;
      }
    }
    const expired = this._count - alive;
    if (expired > 0) {
      this._head = (this._head + expired) % this.maxPoints;
      this._count = alive;
    }
  }

  clear() {
    this._head = 0;
    this._count = 0;
  }

  render(renderer) {
    if (this._count < 2) return;
    const batch = renderer._batcher;

    let prevLx = 0, prevLy = 0, prevRx = 0, prevRy = 0, prevCol = 0;

    for (let i = 0; i < this._count; i++) {
      const idx = (this._head + i) % this.maxPoints;
      const x = this._px[idx];
      const y = this._py[idx];

      // Compute tangent from neighbors
      let tx, ty;
      if (i === 0) {
        const nextIdx = (this._head + 1) % this.maxPoints;
        tx = this._px[nextIdx] - x;
        ty = this._py[nextIdx] - y;
      } else if (i === this._count - 1) {
        const prevIdx = (this._head + i - 1) % this.maxPoints;
        tx = x - this._px[prevIdx];
        ty = y - this._py[prevIdx];
      } else {
        const prevIdx = (this._head + i - 1) % this.maxPoints;
        const nextIdx = (this._head + i + 1) % this.maxPoints;
        tx = this._px[nextIdx] - this._px[prevIdx];
        ty = this._py[nextIdx] - this._py[prevIdx];
      }

      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;

      const t = SW.clamp(this._age[idx] / this.lifetime, 0, 1);
      const hw = this.width * 0.5 * (1 - t);
      const lx = x + nx * hw;
      const ly = y + ny * hw;
      const rx = x - nx * hw;
      const ry = y - ny * hw;

      const r = SW.lerp(this.startColor[0], this.endColor[0], t);
      const g = SW.lerp(this.startColor[1], this.endColor[1], t);
      const b = SW.lerp(this.startColor[2], this.endColor[2], t);
      const a = SW.lerp(this.startColor[3], this.endColor[3], t);
      const col = SW.packColor(r, g, b, a);

      if (i > 0) {
        batch.drawTriangle(prevLx, prevLy, lx, ly, rx, ry, prevCol, col, col, this.blendMode, false);
        batch.drawTriangle(prevLx, prevLy, rx, ry, prevRx, prevRy, prevCol, col, prevCol, this.blendMode, false);
      }

      prevLx = lx;
      prevLy = ly;
      prevRx = rx;
      prevRy = ry;
      prevCol = col;
    }
  }

  dispose() {
    this.clear();
  }
}

SW.Particles2D = Particles2D;
SW.Trail2D = Trail2D;

// ============================================================================
// CHAPTER 7: 2D Skeletal / Sprite Frame Animation (Animator2D, Bone2D, Skeleton2D)
// ============================================================================

class Animator2D extends EventEmitter {
  constructor(spriteSheet = null) {
    super();
    this.spriteSheet = spriteSheet;
    this.clips = new Map();
    this.currentClip = null;
    this.currentClipName = '';
    this.frameIndex = 0;
    this.timer = 0;
    this.playing = false;
    this.paused = false;
    this.speed = 1.0;
    this._direction = 1; // 1 for forward, -1 for ping-pong reverse
  }

  addClip(name, frames, fps = 12, loop = true, pingPong = false) {
    this.clips.set(name, {
      name,
      frames, // Array of frame names or indices
      fps,
      frameDuration: fps > 0 ? 1 / fps : 0.1,
      loop,
      pingPong,
    });
    return this;
  }

  play(name, restart = false) {
    const clip = this.clips.get(name);
    if (!clip) return this;
    if (this.currentClipName === name && this.playing && !restart) {
      this.paused = false;
      return this;
    }
    this.currentClip = clip;
    this.currentClipName = name;
    this.frameIndex = 0;
    this.timer = 0;
    this._direction = 1;
    this.playing = true;
    this.paused = false;
    return this;
  }

  stop() {
    this.playing = false;
    this.paused = false;
    this.frameIndex = 0;
    this.timer = 0;
    return this;
  }

  pause() {
    this.paused = true;
    return this;
  }

  resume() {
    this.paused = false;
    return this;
  }

  update(dt, targetSprite = null) {
    if (!this.playing || this.paused || !this.currentClip) return;
    const clip = this.currentClip;
    const total = clip.frames.length;
    if (total === 0) return;

    this.timer += dt * this.speed;
    while (this.timer >= clip.frameDuration) {
      this.timer -= clip.frameDuration;
      let nextIdx = this.frameIndex + this._direction;

      if (clip.pingPong) {
        if (nextIdx >= total) {
          this._direction = -1;
          nextIdx = Math.max(0, total - 2);
        } else if (nextIdx < 0) {
          if (clip.loop) {
            this._direction = 1;
            nextIdx = Math.min(1, total - 1);
          } else {
            this.playing = false;
            this.frameIndex = 0;
            this.emit('complete', clip.name);
            break;
          }
        }
      } else {
        if (nextIdx >= total) {
          if (clip.loop) {
            nextIdx = 0;
          } else {
            this.playing = false;
            this.frameIndex = total - 1;
            this.emit('complete', clip.name);
            break;
          }
        }
      }

      this.frameIndex = nextIdx;
      this.emit('frame', this.frameIndex, clip.name);
    }

    if (targetSprite && this.spriteSheet) {
      const frameKey = clip.frames[this.frameIndex];
      const frame = this.spriteSheet.getFrame(frameKey);
      if (frame) {
        targetSprite.texture = this.spriteSheet.texture;
        targetSprite.setFrame(frame);
      }
    }
  }

  dispose() {
    this.clips.clear();
    this.currentClip = null;
    this.spriteSheet = null;
    super.dispose();
  }
}

/**
 * 2D Hierarchical Bone (Forward Kinematics)
 */
class Bone2D {
  constructor(name = 'bone', length = 32) {
    this.name = name;
    this.x = 0;
    this.y = 0;
    this.rotation = 0;
    this.scaleX = 1;
    this.scaleY = 1;
    this.length = length;

    this.parent = null;
    this.children = [];

    this.localMatrix = new Matrix3();
    this.worldMatrix = new Matrix3();
    this.worldX = 0;
    this.worldY = 0;
    this.worldRotation = 0;
    this.worldScaleX = 1;
    this.worldScaleY = 1;

    this.sprite = null; // Optional attached Sprite2D
  }

  addChild(bone) {
    if (bone.parent) bone.parent.removeChild(bone);
    bone.parent = this;
    this.children.push(bone);
    return bone;
  }

  removeChild(bone) {
    const idx = this.children.indexOf(bone);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      bone.parent = null;
    }
    return this;
  }

  updateWorldTransform(parentMatrix = null) {
    this.localMatrix.compose(this.x, this.y, this.rotation, this.scaleX, this.scaleY);
    if (parentMatrix) {
      this.worldMatrix.multiplyMatrices(parentMatrix, this.localMatrix);
    } else {
      this.worldMatrix.copy(this.localMatrix);
    }

    const e = this.worldMatrix.elements;
    this.worldX = e[6];
    this.worldY = e[7];
    this.worldRotation = Math.atan2(e[1], e[0]);
    this.worldScaleX = Math.hypot(e[0], e[1]);
    this.worldScaleY = Math.hypot(e[3], e[4]);

    if (this.sprite) {
      this.sprite.x = this.worldX;
      this.sprite.y = this.worldY;
      this.sprite.rotation = this.worldRotation;
      this.sprite.scaleX = this.worldScaleX;
      this.sprite.scaleY = this.worldScaleY;
    }

    for (let i = 0, len = this.children.length; i < len; i++) {
      this.children[i].updateWorldTransform(this.worldMatrix);
    }
  }
}

/**
 * 2D Skeletal Animation Controller (Cut-out / Spine style)
 */
class Skeleton2D extends EventEmitter {
  constructor(rootBone = null) {
    super();
    this.root = rootBone || new Bone2D('root', 0);
    this.bones = [];
    this.boneMap = new Map();
    this.animations = new Map();

    this.currentAnim = null;
    this.time = 0;
    this.playing = false;
    this.speed = 1.0;

    this.rebuildBoneList();
  }

  rebuildBoneList() {
    this.bones.length = 0;
    this.boneMap.clear();
    const visit = (b) => {
      this.bones.push(b);
      this.boneMap.set(b.name, b);
      for (let i = 0; i < b.children.length; i++) {
        visit(b.children[i]);
      }
    };
    visit(this.root);
    return this;
  }

  getBone(name) {
    return this.boneMap.get(name) || null;
  }

  /**
   * @param {string} name
   * @param {Array<{boneName:string, times:number[], x?:number[], y?:number[], rotation?:number[], scaleX?:number[], scaleY?:number[]}>} tracks
   */
  addAnimation(name, tracks, duration = 1.0, loop = true) {
    this.animations.set(name, { name, tracks, duration, loop });
    return this;
  }

  play(name, restart = false) {
    const anim = this.animations.get(name);
    if (!anim) return this;
    if (this.currentAnim === anim && this.playing && !restart) return this;
    this.currentAnim = anim;
    this.time = 0;
    this.playing = true;
    return this;
  }

  stop() {
    this.playing = false;
    return this;
  }

  _sampleTrack(times, values, t, isAngle = false) {
    const n = times.length;
    if (n === 0 || !values) return null;
    if (n === 1 || t <= times[0]) return values[0];
    if (t >= times[n - 1]) return values[n - 1];

    let idx = 0;
    for (let i = 0; i < n - 1; i++) {
      if (t >= times[i] && t <= times[i + 1]) {
        idx = i;
        break;
      }
    }
    const t0 = times[idx];
    const t1 = times[idx + 1];
    const alpha = (t1 - t0) > SW.EPSILON ? (t - t0) / (t1 - t0) : 0;
    const v0 = values[idx];
    const v1 = values[idx + 1];
    if (isAngle) {
      let diff = v1 - v0;
      while (diff > Math.PI) diff -= SW.TWO_PI;
      while (diff < -Math.PI) diff += SW.TWO_PI;
      return v0 + diff * alpha;
    }
    return v0 + (v1 - v0) * alpha;
  }

  update(dt, rootMatrix = null) {
    if (this.playing && this.currentAnim) {
      const anim = this.currentAnim;
      this.time += dt * this.speed;
      if (this.time >= anim.duration) {
        if (anim.loop) {
          this.time %= anim.duration;
        } else {
          this.time = anim.duration;
          this.playing = false;
          this.emit('complete', anim.name);
        }
      }

      const tracks = anim.tracks;
      for (let i = 0; i < tracks.length; i++) {
        const tr = tracks[i];
        const bone = this.boneMap.get(tr.boneName);
        if (!bone) continue;

        if (tr.x) bone.x = this._sampleTrack(tr.times, tr.x, this.time, false);
        if (tr.y) bone.y = this._sampleTrack(tr.times, tr.y, this.time, false);
        if (tr.rotation) bone.rotation = this._sampleTrack(tr.times, tr.rotation, this.time, true);
        if (tr.scaleX) bone.scaleX = this._sampleTrack(tr.times, tr.scaleX, this.time, false);
        if (tr.scaleY) bone.scaleY = this._sampleTrack(tr.times, tr.scaleY, this.time, false);
      }
    }

    this.root.updateWorldTransform(rootMatrix);
  }

  render(renderer) {
    for (let i = 0, len = this.bones.length; i < len; i++) {
      const sp = this.bones[i].sprite;
      if (sp) renderer.submitSprite(sp);
    }
  }

  dispose() {
    this.bones.length = 0;
    this.boneMap.clear();
    this.animations.clear();
    this.root = null;
    super.dispose();
  }
}

SW.Animator2D = Animator2D;
SW.Bone2D = Bone2D;
SW.Skeleton2D = Skeleton2D;


// ============================================================================
// CHAPTER 8: 2D Spatial Partitioning (Quadtree2D) & Rigid-Body Physics2D
// ============================================================================

class _QuadNode {
  constructor() {
    this.minX = 0;
    this.minY = 0;
    this.maxX = 0;
    this.maxY = 0;
    this.midX = 0;
    this.midY = 0;
    this.depth = 0;
    this.items = [];
    this.itemCount = 0;
    this.c0 = -1; // NW
    this.c1 = -1; // NE
    this.c2 = -1; // SW
    this.c3 = -1; // SE
    this.hasChildren = false;
  }

  reset(minX, minY, maxX, maxY, depth) {
    this.minX = minX;
    this.minY = minY;
    this.maxX = maxX;
    this.maxY = maxY;
    this.midX = (minX + maxX) * 0.5;
    this.midY = (minY + maxY) * 0.5;
    this.depth = depth;
    this.itemCount = 0;
    this.c0 = -1;
    this.c1 = -1;
    this.c2 = -1;
    this.c3 = -1;
    this.hasChildren = false;
  }
}

/**
 * Zero-GC Pooled Quadtree2D
 */
class Quadtree2D {
  constructor(minX = -2000, minY = -2000, maxX = 2000, maxY = 2000, maxItemsPerNode = 8, maxDepth = 6, poolCapacity = 1024) {
    this.bounds = new AABB2(minX, minY, maxX, maxY);
    this.maxItems = maxItemsPerNode;
    this.maxDepth = maxDepth;

    this._pool = new Array(poolCapacity);
    for (let i = 0; i < poolCapacity; i++) {
      this._pool[i] = new _QuadNode();
    }
    this._nodeCount = 1;
    this._pool[0].reset(minX, minY, maxX, maxY, 0);
    this._queryStamp = 1;
    this._stack = new Int32Array(256); // Non-recursive traversal stack (Zero-GC)
  }

  get nodeCount() {
    return this._nodeCount;
  }

  clear(minX = this.bounds.minX, minY = this.bounds.minY, maxX = this.bounds.maxX, maxY = this.bounds.maxY) {
    this.bounds.set(minX, minY, maxX, maxY);
    this._nodeCount = 1;
    this._pool[0].reset(minX, minY, maxX, maxY, 0);
  }

  _allocNode(minX, minY, maxX, maxY, depth) {
    if (this._nodeCount >= this._pool.length) {
      const oldLen = this._pool.length;
      const newLen = oldLen * 2;
      for (let i = oldLen; i < newLen; i++) {
        this._pool.push(new _QuadNode());
      }
    }
    const idx = this._nodeCount++;
    this._pool[idx].reset(minX, minY, maxX, maxY, depth);
    return idx;
  }

  _subdivide(nodeIdx) {
    const node = this._pool[nodeIdx];
    const d = node.depth + 1;
    const x0 = node.minX, xm = node.midX, x1 = node.maxX;
    const y0 = node.minY, ym = node.midY, y1 = node.maxY;

    node.c0 = this._allocNode(x0, y0, xm, ym, d);
    node.c1 = this._allocNode(xm, y0, x1, ym, d);
    node.c2 = this._allocNode(x0, ym, xm, y1, d);
    node.c3 = this._allocNode(xm, ym, x1, y1, d);
    node.hasChildren = true;

    // Re-distribute existing items that fit strictly or push to children
    const count = node.itemCount;
    node.itemCount = 0;
    for (let i = 0; i < count; i++) {
      const item = node.items[i];
      this._insertInto(nodeIdx, item, item._qtMinX, item._qtMinY, item._qtMaxX, item._qtMaxY);
    }
  }

  insert(item, minX, minY, maxX, maxY) {
    item._qtMinX = minX;
    item._qtMinY = minY;
    item._qtMaxX = maxX;
    item._qtMaxY = maxY;
    this._insertInto(0, item, minX, minY, maxX, maxY);
  }

  _insertInto(nodeIdx, item, minX, minY, maxX, maxY) {
    const node = this._pool[nodeIdx];
    if (!node.hasChildren) {
      if (node.itemCount < this.maxItems || node.depth >= this.maxDepth) {
        node.items[node.itemCount++] = item;
        return;
      }
      this._subdivide(nodeIdx);
    }

    const xm = node.midX;
    const ym = node.midY;
    const top = minY <= ym;
    const bottom = maxY >= ym;
    const left = minX <= xm;
    const right = maxX >= xm;

    if (top && left)     this._insertInto(node.c0, item, minX, minY, maxX, maxY);
    if (top && right)    this._insertInto(node.c1, item, minX, minY, maxX, maxY);
    if (bottom && left)  this._insertInto(node.c2, item, minX, minY, maxX, maxY);
    if (bottom && right) this._insertInto(node.c3, item, minX, minY, maxX, maxY);
  }

  queryBox(minX, minY, maxX, maxY, outArray) {
    outArray.length = 0;
    const stamp = ++this._queryStamp;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const node = this._pool[stack[--sp]];
      if (maxX < node.minX || minX > node.maxX || maxY < node.minY || minY > node.maxY) {
        continue;
      }

      for (let i = 0; i < node.itemCount; i++) {
        const item = node.items[i];
        if (item._qtStamp !== stamp) {
          item._qtStamp = stamp;
          if (!(item._qtMaxX < minX || item._qtMinX > maxX || item._qtMaxY < minY || item._qtMinY > maxY)) {
            outArray.push(item);
          }
        }
      }

      if (node.hasChildren) {
        stack[sp++] = node.c0;
        stack[sp++] = node.c1;
        stack[sp++] = node.c2;
        stack[sp++] = node.c3;
      }
    }
    return outArray;
  }

  queryCircle(cx, cy, radius, outArray) {
    outArray.length = 0;
    const minX = cx - radius;
    const minY = cy - radius;
    const maxX = cx + radius;
    const maxY = cy + radius;
    const rSq = radius * radius;
    const stamp = ++this._queryStamp;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const node = this._pool[stack[--sp]];
      if (maxX < node.minX || minX > node.maxX || maxY < node.minY || minY > node.maxY) {
        continue;
      }

      for (let i = 0; i < node.itemCount; i++) {
        const item = node.items[i];
        if (item._qtStamp !== stamp) {
          item._qtStamp = stamp;
          const closestX = cx < item._qtMinX ? item._qtMinX : (cx > item._qtMaxX ? item._qtMaxX : cx);
          const closestY = cy < item._qtMinY ? item._qtMinY : (cy > item._qtMaxY ? item._qtMaxY : cy);
          const dx = cx - closestX;
          const dy = cy - closestY;
          if (dx * dx + dy * dy <= rSq) {
            outArray.push(item);
          }
        }
      }

      if (node.hasChildren) {
        stack[sp++] = node.c0;
        stack[sp++] = node.c1;
        stack[sp++] = node.c2;
        stack[sp++] = node.c3;
      }
    }
    return outArray;
  }

  queryRay(ray, maxDist, outArray) {
    outArray.length = 0;
    const stamp = ++this._queryStamp;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;

    const tmpBox = Quadtree2D._tmpBox;
    while (sp > 0) {
      const node = this._pool[stack[--sp]];
      tmpBox.set(node.minX, node.minY, node.maxX, node.maxY);
      const tNode = ray.intersectAABB(tmpBox);
      if (tNode < 0 || tNode > maxDist) continue;

      for (let i = 0; i < node.itemCount; i++) {
        const item = node.items[i];
        if (item._qtStamp !== stamp) {
          item._qtStamp = stamp;
          tmpBox.set(item._qtMinX, item._qtMinY, item._qtMaxX, item._qtMaxY);
          const tItem = ray.intersectAABB(tmpBox);
          if (tItem >= 0 && tItem <= maxDist) {
            outArray.push(item);
          }
        }
      }

      if (node.hasChildren) {
        stack[sp++] = node.c0;
        stack[sp++] = node.c1;
        stack[sp++] = node.c2;
        stack[sp++] = node.c3;
      }
    }
    return outArray;
  }

  dispose() {
    for (let i = 0; i < this._pool.length; i++) {
      this._pool[i].items.length = 0;
    }
  }
}

Quadtree2D._tmpBox = new AABB2();

// --- 2D Physics & Colliders ---

SW.ColliderType = Object.freeze({
  CIRCLE: 0,
  AABB: 1,
  OBB: 2,
  POLYGON: 3,
});

class Collider2D {
  constructor(type = SW.ColliderType.AABB, options = {}) {
    this.type = type;
    this.offsetX = options.offsetX || 0;
    this.offsetY = options.offsetY || 0;
    this.radius = options.radius || 16;
    this.width = options.width || 32;
    this.height = options.height || 32;

    // Local polygon vertices [x0, y0, x1, y1, ...] (CCW or CW convex)
    this.localVertices = null;
    this.worldVertices = null;
    this.vertexCount = 0;

    if (type === SW.ColliderType.OBB) {
      const hw = this.width * 0.5;
      const hh = this.height * 0.5;
      this.localVertices = new Float32Array([-hw, -hh, hw, -hh, hw, hh, -hw, hh]);
      this.worldVertices = new Float32Array(8);
      this.vertexCount = 4;
    } else if (type === SW.ColliderType.POLYGON && options.vertices) {
      this.localVertices = new Float32Array(options.vertices);
      this.worldVertices = new Float32Array(options.vertices.length);
      this.vertexCount = (options.vertices.length / 2) | 0;
    }

    this.isTrigger = Boolean(options.isTrigger);
    this.isStatic = Boolean(options.isStatic);
    this.oneWayPlatform = Boolean(options.oneWayPlatform);

    this.mass = this.isStatic ? 0 : (options.mass !== undefined ? options.mass : 1);
    this.invMass = (this.isStatic || this.mass <= 0) ? 0 : 1 / this.mass;
    this.inertia = this.isStatic ? 0 : (options.inertia !== undefined ? options.inertia : this._computeInertia());
    this.invInertia = (this.isStatic || this.inertia <= 0) ? 0 : 1 / this.inertia;

    this.restitution = options.restitution !== undefined ? options.restitution : 0.2;
    this.friction = options.friction !== undefined ? options.friction : 0.4;
    this.layer = options.layer !== undefined ? options.layer : 1;
    this.mask = options.mask !== undefined ? options.mask : 0xFFFFFFFF;

    this.worldX = 0;
    this.worldY = 0;
    this.aabb = new AABB2();
    this.entity = null;
  }

  _computeInertia() {
    if (this.type === SW.ColliderType.CIRCLE) {
      return 0.5 * this.mass * this.radius * this.radius;
    }
    return (1 / 12) * this.mass * (this.width * this.width + this.height * this.height);
  }

  updateWorldGeometry(entityX, entityY, rotation = 0) {
    const c = rotation !== 0 ? Math.cos(rotation) : 1;
    const s = rotation !== 0 ? Math.sin(rotation) : 0;

    this.worldX = entityX + this.offsetX * c - this.offsetY * s;
    this.worldY = entityY + this.offsetX * s + this.offsetY * c;

    if (this.type === SW.ColliderType.CIRCLE) {
      this.aabb.set(
        this.worldX - this.radius,
        this.worldY - this.radius,
        this.worldX + this.radius,
        this.worldY + this.radius
      );
    } else if (this.type === SW.ColliderType.AABB) {
      const hw = this.width * 0.5;
      const hh = this.height * 0.5;
      this.aabb.set(this.worldX - hw, this.worldY - hh, this.worldX + hw, this.worldY + hh);
    } else if (this.localVertices) {
      this.aabb.makeEmpty();
      const lv = this.localVertices;
      const wv = this.worldVertices;
      for (let i = 0; i < this.vertexCount; i++) {
        const idx = i * 2;
        const lx = lv[idx];
        const ly = lv[idx + 1];
        const wx = this.worldX + lx * c - ly * s;
        const wy = this.worldY + lx * s + ly * c;
        wv[idx] = wx;
        wv[idx + 1] = wy;
        this.aabb.expandByPoint(wx, wy);
      }
    }
  }

  static circle(radius, options = {}) {
    options.radius = radius;
    return new Collider2D(SW.ColliderType.CIRCLE, options);
  }

  static aabb(width, height, options = {}) {
    options.width = width;
    options.height = height;
    return new Collider2D(SW.ColliderType.AABB, options);
  }

  static obb(width, height, options = {}) {
    options.width = width;
    options.height = height;
    return new Collider2D(SW.ColliderType.OBB, options);
  }

  static polygon(vertices, options = {}) {
    options.vertices = vertices;
    return new Collider2D(SW.ColliderType.POLYGON, options);
  }
}

class GravityWell2D {
  constructor(x = 0, y = 0, strength = 40000, radius = 300, swirl = 0) {
    this.x = x;
    this.y = y;
    this.strength = strength; // >0 attract, <0 repel
    this.radius = radius;
    this.swirl = swirl;       // Tangential swirl force
    this.enabled = true;
  }
}

class DistanceJoint2D {
  constructor(bodyA, bodyB, restLength = null, stiffness = 0.8, damping = 0.1) {
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.restLength = restLength !== null ? restLength : Math.hypot(bodyB.x - bodyA.x, bodyB.y - bodyA.y);
    this.stiffness = stiffness;
    this.damping = damping;
    this.enabled = true;
  }

  solve(dt) {
    if (!this.enabled) return;
    const a = this.bodyA;
    const b = this.bodyB;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < SW.EPSILON) return;

    const nx = dx / dist;
    const ny = dy / dist;
    const diff = (dist - this.restLength) * this.stiffness;

    const invMA = a.collider ? a.collider.invMass : 1;
    const invMB = b.collider ? b.collider.invMass : 1;
    const totalInvM = invMA + invMB;
    if (totalInvM <= 0) return;

    const corrA = (diff * invMA) / totalInvM;
    const corrB = (diff * invMB) / totalInvM;

    a.x += nx * corrA;
    a.y += ny * corrA;
    b.x -= nx * corrB;
    b.y -= ny * corrB;

    // Velocity damping along constraint axis
    const rvx = (b.vx || 0) - (a.vx || 0);
    const rvy = (b.vy || 0) - (a.vy || 0);
    const relAlong = rvx * nx + rvy * ny;
    const dampImp = relAlong * this.damping;
    if (invMA > 0) { a.vx += nx * dampImp * (invMA / totalInvM); a.vy += ny * dampImp * (invMA / totalInvM); }
    if (invMB > 0) { b.vx -= nx * dampImp * (invMB / totalInvM); b.vy -= ny * dampImp * (invMB / totalInvM); }
  }
}

class SpringJoint2D {
  constructor(bodyA, bodyB, restLength = 60, k = 120, damping = 6) {
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.restLength = restLength;
    this.k = k;
    this.damping = damping;
    this.enabled = true;
  }

  solve(dt) {
    if (!this.enabled) return;
    const a = this.bodyA;
    const b = this.bodyB;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < SW.EPSILON) return;

    const nx = dx / dist;
    const ny = dy / dist;
    const stretch = dist - this.restLength;

    const rvx = (b.vx || 0) - (a.vx || 0);
    const rvy = (b.vy || 0) - (a.vy || 0);
    const force = this.k * stretch + this.damping * (rvx * nx + rvy * ny);

    const invMA = a.collider ? a.collider.invMass : 1;
    const invMB = b.collider ? b.collider.invMass : 1;
    if (invMA > 0) {
      a.vx += nx * force * invMA * dt;
      a.vy += ny * force * invMA * dt;
    }
    if (invMB > 0) {
      b.vx -= nx * force * invMB * dt;
      b.vy -= ny * force * invMB * dt;
    }
  }
}

/**
 * 2D Rigid-Body Physics Engine (Zero-GC SAT + Quadtree Broadphase)
 */
class Physics2D extends EventEmitter {
  constructor(options = {}) {
    super();
    this.gravityX = options.gravityX || 0;
    this.gravityY = options.gravityY !== undefined ? options.gravityY : 980;
    this.quadtree = new Quadtree2D(
      options.minX || -4000,
      options.minY || -4000,
      options.maxX || 4000,
      options.maxY || 4000
    );

    this.gravityWells = [];
    this.joints = [];

    this._candidates = [];
    this._rayCandidates = [];
    this._manifold = { nx: 0, ny: 0, depth: 0, cx: 0, cy: 0 };
    this._tmpAabbVerts = new Float32Array(8);
    this._tmpHit = { t: 0, x: 0, y: 0, nx: 0, ny: 0 };
  }

  addGravityWell(well) {
    this.gravityWells.push(well);
    return well;
  }

  addJoint(joint) {
    this.joints.push(joint);
    return joint;
  }

  step(entities, dt) {
    const qt = this.quadtree;
    qt.clear();

    // 1. Apply forces & integrate velocities + update world colliders + insert to Quadtree
    for (let i = 0, len = entities.length; i < len; i++) {
      const ent = entities[i];
      if (!ent.active) continue;
      const col = ent.collider;
      if (!col) continue;

      if (!col.isStatic && !ent.controller) {
        const gScale = ent.gravityScale !== undefined ? ent.gravityScale : 1;
        ent.vx += this.gravityX * gScale * dt;
        ent.vy += this.gravityY * gScale * dt;

        // Gravity wells
        for (let w = 0; w < this.gravityWells.length; w++) {
          const well = this.gravityWells[w];
          if (!well.enabled) continue;
          const dx = well.x - ent.x;
          const dy = well.y - ent.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1 && dSq < well.radius * well.radius) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            const falloff = 1 - d / well.radius;
            const f = (well.strength * falloff) / Math.max(d, 20);
            ent.vx += (nx * f - ny * well.swirl * falloff) * dt;
            ent.vy += (ny * f + nx * well.swirl * falloff) * dt;
          }
        }

        ent.x += ent.vx * dt;
        ent.y += ent.vy * dt;
        ent.rotation += (ent.angularVelocity || 0) * dt;
      }

      col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      qt.insert(ent, col.aabb.minX, col.aabb.minY, col.aabb.maxX, col.aabb.maxY);
    }

    // 2. Solve joints
    for (let i = 0; i < this.joints.length; i++) {
      this.joints[i].solve(dt);
    }

    // 3. Broadphase + Narrowphase SAT & Impulse Resolution
    const cands = this._candidates;
    const m = this._manifold;

    for (let i = 0, len = entities.length; i < len; i++) {
      const a = entities[i];
      if (!a.active || !a.collider) continue;
      const colA = a.collider;

      qt.queryBox(colA.aabb.minX, colA.aabb.minY, colA.aabb.maxX, colA.aabb.maxY, cands);

      for (let j = 0; j < cands.length; j++) {
        const b = cands[j];
        if (a === b || a.id > b.id) continue; // Unique pair check
        const colB = b.collider;
        if (colA.isStatic && colB.isStatic) continue;
        if ((colA.layer & colB.mask) === 0 || (colB.layer & colA.mask) === 0) continue;
        if (!colA.aabb.intersectsAABB(colB.aabb)) continue;

        if (this._testCollision(colA, colB, m)) {
          if (colA.isTrigger || colB.isTrigger) {
            this.emit('trigger', a, b, m);
          } else {
            this._resolveCollision(a, b, colA, colB, m);
            this.emit('collision', a, b, m);
          }
        }
      }
    }
  }

  _testCollision(a, b, m) {
    const ta = a.type;
    const tb = b.type;

    if (ta === SW.ColliderType.CIRCLE && tb === SW.ColliderType.CIRCLE) {
      return this._circleVsCircle(a, b, m);
    }
    if (ta === SW.ColliderType.AABB && tb === SW.ColliderType.AABB) {
      return this._aabbVsAabb(a, b, m);
    }
    if (ta === SW.ColliderType.CIRCLE && tb === SW.ColliderType.AABB) {
      return this._circleVsAabb(a, b, m, false);
    }
    if (ta === SW.ColliderType.AABB && tb === SW.ColliderType.CIRCLE) {
      return this._circleVsAabb(b, a, m, true);
    }

    // Polygon / OBB SAT path
    if (ta === SW.ColliderType.CIRCLE) {
      return this._circleVsPolygon(a, b, m, false);
    }
    if (tb === SW.ColliderType.CIRCLE) {
      return this._circleVsPolygon(b, a, m, true);
    }

    const vertsA = this._getPolyVerts(a, this._tmpAabbVerts);
    const countA = ta === SW.ColliderType.AABB ? 4 : a.vertexCount;
    const vertsB = b.type === SW.ColliderType.AABB ? this._fillAabbVerts(b) : b.worldVertices;
    const countB = tb === SW.ColliderType.AABB ? 4 : b.vertexCount;
    return this._satPolyVsPoly(vertsA, countA, a.worldX, a.worldY, vertsB, countB, b.worldX, b.worldY, m);
  }

  _getPolyVerts(col, fallback) {
    if (col.type === SW.ColliderType.AABB) {
      const b = col.aabb;
      fallback[0] = b.minX; fallback[1] = b.minY;
      fallback[2] = b.maxX; fallback[3] = b.minY;
      fallback[4] = b.maxX; fallback[5] = b.maxY;
      fallback[6] = b.minX; fallback[7] = b.maxY;
      return fallback;
    }
    return col.worldVertices;
  }

  _fillAabbVerts(col) {
    const b = col.aabb;
    if (!col.worldVertices) col.worldVertices = new Float32Array(8);
    const v = col.worldVertices;
    v[0] = b.minX; v[1] = b.minY;
    v[2] = b.maxX; v[3] = b.minY;
    v[4] = b.maxX; v[5] = b.maxY;
    v[6] = b.minX; v[7] = b.maxY;
    return v;
  }

  _circleVsCircle(a, b, m) {
    const dx = b.worldX - a.worldX;
    const dy = b.worldY - a.worldY;
    const r = a.radius + b.radius;
    const dSq = dx * dx + dy * dy;
    if (dSq >= r * r) return false;
    const d = Math.sqrt(dSq);
    if (d > SW.EPSILON) {
      m.nx = dx / d;
      m.ny = dy / d;
      m.depth = r - d;
    } else {
      m.nx = 0;
      m.ny = -1;
      m.depth = r;
    }
    m.cx = a.worldX + m.nx * a.radius;
    m.cy = a.worldY + m.ny * a.radius;
    return true;
  }

  _aabbVsAabb(a, b, m) {
    const ba = a.aabb;
    const bb = b.aabb;
    const ox = Math.min(ba.maxX, bb.maxX) - Math.max(ba.minX, bb.minX);
    if (ox <= 0) return false;
    const oy = Math.min(ba.maxY, bb.maxY) - Math.max(ba.minY, bb.minY);
    if (oy <= 0) return false;

    if (ox < oy) {
      m.nx = a.worldX < b.worldX ? 1 : -1;
      m.ny = 0;
      m.depth = ox;
    } else {
      m.nx = 0;
      m.ny = a.worldY < b.worldY ? 1 : -1;
      m.depth = oy;
    }
    m.cx = (Math.max(ba.minX, bb.minX) + Math.min(ba.maxX, bb.maxX)) * 0.5;
    m.cy = (Math.max(ba.minY, bb.minY) + Math.min(ba.maxY, bb.maxY)) * 0.5;
    return true;
  }

  _circleVsAabb(circle, box, m, flip) {
    const b = box.aabb;
    const closestX = SW.clamp(circle.worldX, b.minX, b.maxX);
    const closestY = SW.clamp(circle.worldY, b.minY, b.maxY);
    const dx = closestX - circle.worldX;
    const dy = closestY - circle.worldY;
    const dSq = dx * dx + dy * dy;
    if (dSq >= circle.radius * circle.radius) return false;

    const d = Math.sqrt(dSq);
    let nx, ny, depth;
    if (d > SW.EPSILON) {
      nx = dx / d;
      ny = dy / d;
      depth = circle.radius - d;
    } else {
      nx = 0;
      ny = 1;
      depth = circle.radius;
    }
    if (flip) { nx = -nx; ny = -ny; }
    m.nx = nx;
    m.ny = ny;
    m.depth = depth;
    m.cx = closestX;
    m.cy = closestY;
    return true;
  }

  _circleVsPolygon(circle, poly, m, flip) {
    const verts = poly.worldVertices;
    const count = poly.vertexCount;
    let minDepth = Infinity;
    let bestNx = 0;
    let bestNy = 0;

    // Test polygon edge normals
    for (let i = 0; i < count; i++) {
      const i0 = i * 2;
      const i1 = ((i + 1) % count) * 2;
      const ex = verts[i1] - verts[i0];
      const ey = verts[i1 + 1] - verts[i0 + 1];
      const len = Math.hypot(ex, ey) || 1;
      const ax = -ey / len;
      const ay = ex / len;

      let minP = Infinity, maxP = -Infinity;
      for (let v = 0; v < count; v++) {
        const proj = verts[v * 2] * ax + verts[v * 2 + 1] * ay;
        if (proj < minP) minP = proj;
        if (proj > maxP) maxP = proj;
      }
      const cProj = circle.worldX * ax + circle.worldY * ay;
      const minC = cProj - circle.radius;
      const maxC = cProj + circle.radius;

      const overlap = Math.min(maxP, maxC) - Math.max(minP, minC);
      if (overlap <= 0) return false;
      if (overlap < minDepth) {
        minDepth = overlap;
        bestNx = ax;
        bestNy = ay;
      }
    }

    // Test axis from circle center to closest vertex
    let closestV = 0;
    let minDistSq = Infinity;
    for (let v = 0; v < count; v++) {
      const dx = verts[v * 2] - circle.worldX;
      const dy = verts[v * 2 + 1] - circle.worldY;
      const dSq = dx * dx + dy * dy;
      if (dSq < minDistSq) {
        minDistSq = dSq;
        closestV = v;
      }
    }
    const vx = verts[closestV * 2] - circle.worldX;
    const vy = verts[closestV * 2 + 1] - circle.worldY;
    const vLen = Math.hypot(vx, vy);
    if (vLen > SW.EPSILON) {
      const ax = vx / vLen;
      const ay = vy / vLen;
      let minP = Infinity, maxP = -Infinity;
      for (let v = 0; v < count; v++) {
        const proj = verts[v * 2] * ax + verts[v * 2 + 1] * ay;
        if (proj < minP) minP = proj;
        if (proj > maxP) maxP = proj;
      }
      const cProj = circle.worldX * ax + circle.worldY * ay;
      const overlap = Math.min(maxP, cProj + circle.radius) - Math.max(minP, cProj - circle.radius);
      if (overlap <= 0) return false;
      if (overlap < minDepth) {
        minDepth = overlap;
        bestNx = ax;
        bestNy = ay;
      }
    }

    const dirX = poly.worldX - circle.worldX;
    const dirY = poly.worldY - circle.worldY;
    if (dirX * bestNx + dirY * bestNy < 0) {
      bestNx = -bestNx;
      bestNy = -bestNy;
    }
    if (flip) { bestNx = -bestNx; bestNy = -bestNy; }

    m.nx = bestNx;
    m.ny = bestNy;
    m.depth = minDepth;
    m.cx = circle.worldX + bestNx * circle.radius;
    m.cy = circle.worldY + bestNy * circle.radius;
    return true;
  }

  _satPolyVsPoly(va, ca, axPos, ayPos, vb, cb, bxPos, byPos, m) {
    let minDepth = Infinity;
    let bestNx = 0;
    let bestNy = 0;

    for (let pass = 0; pass < 2; pass++) {
      const verts = pass === 0 ? va : vb;
      const count = pass === 0 ? ca : cb;

      for (let i = 0; i < count; i++) {
        const i0 = i * 2;
        const i1 = ((i + 1) % count) * 2;
        const ex = verts[i1] - verts[i0];
        const ey = verts[i1 + 1] - verts[i0 + 1];
        const len = Math.hypot(ex, ey) || 1;
        const ax = -ey / len;
        const ay = ex / len;

        let minA = Infinity, maxA = -Infinity;
        for (let k = 0; k < ca; k++) {
          const p = va[k * 2] * ax + va[k * 2 + 1] * ay;
          if (p < minA) minA = p;
          if (p > maxA) maxA = p;
        }
        let minB = Infinity, maxB = -Infinity;
        for (let k = 0; k < cb; k++) {
          const p = vb[k * 2] * ax + vb[k * 2 + 1] * ay;
          if (p < minB) minB = p;
          if (p > maxB) maxB = p;
        }

        const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
        if (overlap <= 0) return false;
        if (overlap < minDepth) {
          minDepth = overlap;
          bestNx = ax;
          bestNy = ay;
        }
      }
    }

    const dx = bxPos - axPos;
    const dy = byPos - ayPos;
    if (dx * bestNx + dy * bestNy < 0) {
      bestNx = -bestNx;
      bestNy = -bestNy;
    }

    m.nx = bestNx;
    m.ny = bestNy;
    m.depth = minDepth;
    m.cx = (axPos + bxPos) * 0.5;
    m.cy = (ayPos + byPos) * 0.5;
    return true;
  }

  _resolveCollision(a, b, colA, colB, m) {
    const invMA = colA.invMass;
    const invMB = colB.invMass;
    const totalInvM = invMA + invMB;
    if (totalInvM <= 0) return;

    // Positional correction (Baumgarte-style slop)
    const slop = 0.01;
    const percent = 0.85;
    const corrMag = Math.max(m.depth - slop, 0) / totalInvM * percent;
    if (!a.controller && invMA > 0) {
      a.x -= m.nx * corrMag * invMA;
      a.y -= m.ny * corrMag * invMA;
    }
    if (!b.controller && invMB > 0) {
      b.x += m.nx * corrMag * invMB;
      b.y += m.ny * corrMag * invMB;
    }

    const rAx = m.cx - colA.worldX;
    const rAy = m.cy - colA.worldY;
    const rBx = m.cx - colB.worldX;
    const rBy = m.cy - colB.worldY;

    const wA = a.angularVelocity || 0;
    const wB = b.angularVelocity || 0;

    const vAx = (a.vx || 0) - wA * rAy;
    const vAy = (a.vy || 0) + wA * rAx;
    const vBx = (b.vx || 0) - wB * rBy;
    const vBy = (b.vy || 0) + wB * rBx;

    const rvx = vBx - vAx;
    const rvy = vBy - vAy;
    const velAlongNormal = rvx * m.nx + rvy * m.ny;
    if (velAlongNormal > 0) return;

    const e = Math.min(colA.restitution, colB.restitution);
    const rACrossN = rAx * m.ny - rAy * m.nx;
    const rBCrossN = rBx * m.ny - rBy * m.nx;

    const denom = totalInvM + rACrossN * rACrossN * colA.invInertia + rBCrossN * rBCrossN * colB.invInertia;
    const j = (-(1 + e) * velAlongNormal) / (denom || 1);

    const impX = j * m.nx;
    const impY = j * m.ny;

    if (invMA > 0) {
      a.vx -= impX * invMA;
      a.vy -= impY * invMA;
      a.angularVelocity = (a.angularVelocity || 0) - (rAx * impY - rAy * impX) * colA.invInertia;
    }
    if (invMB > 0) {
      b.vx += impX * invMB;
      b.vy += impY * invMB;
      b.angularVelocity = (b.angularVelocity || 0) + (rBx * impY - rBy * impX) * colB.invInertia;
    }

    // Friction impulse
    let tx = rvx - velAlongNormal * m.nx;
    let ty = rvy - velAlongNormal * m.ny;
    const tLen = Math.hypot(tx, ty);
    if (tLen > SW.EPSILON) {
      tx /= tLen;
      ty /= tLen;
      const jt = -((rvx * tx + rvy * ty) / (denom || 1));
      const mu = Math.sqrt(colA.friction * colB.friction);
      const fricJ = Math.abs(jt) < j * mu ? jt : -j * mu;
      const fx = fricJ * tx;
      const fy = fricJ * ty;
      if (invMA > 0) {
        a.vx -= fx * invMA;
        a.vy -= fy * invMA;
      }
      if (invMB > 0) {
        b.vx += fx * invMB;
        b.vy += fy * invMB;
      }
    }
  }

  raycast(ray, maxDist = 1000, mask = 0xFFFFFFFF, outHit = null) {
    const cands = this._rayCandidates;
    this.quadtree.queryRay(ray, maxDist, cands);

    let bestT = maxDist;
    let bestEnt = null;
    let bestNx = 0;
    let bestNy = 0;
    const tmp = this._tmpHit;

    for (let i = 0; i < cands.length; i++) {
      const ent = cands[i];
      const col = ent.collider;
      if (!col || (col.layer & mask) === 0) continue;

      let t = -1;
      if (col.type === SW.ColliderType.CIRCLE) {
        t = ray.intersectCircle({ x: col.worldX, y: col.worldY, radius: col.radius }, tmp);
      } else if (col.type === SW.ColliderType.AABB) {
        t = ray.intersectAABB(col.aabb, tmp);
      } else {
        const v = col.worldVertices;
        const count = col.vertexCount;
        let polyBest = Infinity;
        let pNx = 0, pNy = 0;
        for (let k = 0; k < count; k++) {
          const k0 = k * 2;
          const k1 = ((k + 1) % count) * 2;
          const st = ray.intersectSegment(v[k0], v[k0 + 1], v[k1], v[k1 + 1], tmp);
          if (st >= 0 && st < polyBest) {
            polyBest = st;
            pNx = tmp.nx;
            pNy = tmp.ny;
          }
        }
        if (polyBest < Infinity) {
          t = polyBest;
          tmp.nx = pNx;
          tmp.ny = pNy;
        }
      }

      if (t >= 0 && t < bestT) {
        bestT = t;
        bestEnt = ent;
        bestNx = tmp.nx;
        bestNy = tmp.ny;
      }
    }

    if (bestEnt && outHit) {
      outHit.entity = bestEnt;
      outHit.t = bestT;
      outHit.x = ray.origin.x + ray.direction.x * bestT;
      outHit.y = ray.origin.y + ray.direction.y * bestT;
      outHit.nx = bestNx;
      outHit.ny = bestNy;
    }
    return bestEnt;
  }

  dispose() {
    this.quadtree.dispose();
    this.gravityWells.length = 0;
    this.joints.length = 0;
    super.dispose();
  }
}

SW.Quadtree2D = Quadtree2D;
SW.Collider2D = Collider2D;
SW.GravityWell2D = GravityWell2D;
SW.DistanceJoint2D = DistanceJoint2D;
SW.SpringJoint2D = SpringJoint2D;
SW.Physics2D = Physics2D;


// ============================================================================
// CHAPTER 9: 2D Platformer & Top-Down Character Controller
// ============================================================================

class CharacterController2D {
  constructor(entity, options = {}) {
    this.entity = entity;
    this.mode = options.mode || 'platformer'; // 'platformer' | 'topdown'

    // Common movement
    this.moveSpeed = options.moveSpeed !== undefined ? options.moveSpeed : 260;
    this.acceleration = options.acceleration !== undefined ? options.acceleration : 2200;
    this.deceleration = options.deceleration !== undefined ? options.deceleration : 2600;

    // Platformer specific
    this.gravity = options.gravity !== undefined ? options.gravity : 1400;
    this.maxFallSpeed = options.maxFallSpeed !== undefined ? options.maxFallSpeed : 900;
    this.jumpForce = options.jumpForce !== undefined ? options.jumpForce : 560;
    this.jumpCutMultiplier = options.jumpCutMultiplier !== undefined ? options.jumpCutMultiplier : 0.45;
    this.airControl = options.airControl !== undefined ? options.airControl : 0.75;
    this.coyoteTime = options.coyoteTime !== undefined ? options.coyoteTime : 0.12;
    this.jumpBufferTime = options.jumpBufferTime !== undefined ? options.jumpBufferTime : 0.12;
    this.maxSlopeAngle = (options.maxSlopeAngle !== undefined ? options.maxSlopeAngle : 50) * SW.DEG2RAD;

    // State
    this.isGrounded = false;
    this.onSlope = false;
    this.slopeNormalX = 0;
    this.slopeNormalY = -1;
    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._dropThroughTimer = 0;
    this._groundEntity = null;
    this._lastGroundX = 0;
    this._lastGroundY = 0;

    // Top-down dash
    this._dashTimer = 0;
    this._dashVx = 0;
    this._dashVy = 0;

    // Input state
    this.inputX = 0;
    this.inputY = 0;
    this._jumpHeld = false;

    this._queryResults = [];
  }

  setMoveInput(x, y = 0) {
    this.inputX = x;
    this.inputY = y;
  }

  pressJump() {
    this._jumpBufferTimer = this.jumpBufferTime;
    this._jumpHeld = true;
  }

  releaseJump() {
    this._jumpHeld = false;
    if (this.mode === 'platformer' && this.entity.vy < 0) {
      this.entity.vy *= this.jumpCutMultiplier;
    }
  }

  dropThroughPlatform(duration = 0.2) {
    this._dropThroughTimer = duration;
    this.isGrounded = false;
  }

  dash(dirX, dirY, speed = 700, duration = 0.16) {
    const len = Math.hypot(dirX, dirY) || 1;
    this._dashVx = (dirX / len) * speed;
    this._dashVy = (dirY / len) * speed;
    this._dashTimer = duration;
  }

  update(dt, physics, tilemap = null) {
    const ent = this.entity;
    const col = ent.collider;
    if (!col) return;

    if (this._dropThroughTimer > 0) this._dropThroughTimer -= dt;

    if (this.mode === 'topdown') {
      this._updateTopDown(dt, ent, col, physics, tilemap);
    } else {
      this._updatePlatformer(dt, ent, col, physics, tilemap);
    }
  }

  _updateTopDown(dt, ent, col, physics, tilemap) {
    if (this._dashTimer > 0) {
      this._dashTimer -= dt;
      ent.vx = this._dashVx;
      ent.vy = this._dashVy;
    } else {
      let ix = this.inputX;
      let iy = this.inputY;
      const len = Math.hypot(ix, iy);
      if (len > 1) { ix /= len; iy /= len; }

      const targetVx = ix * this.moveSpeed;
      const targetVy = iy * this.moveSpeed;
      const rate = (ix !== 0 || iy !== 0) ? this.acceleration : this.deceleration;

      ent.vx = this._approach(ent.vx, targetVx, rate * dt);
      ent.vy = this._approach(ent.vy, targetVy, rate * dt);
    }

    // Separate X and Y sweep for smooth wall sliding
    ent.x += ent.vx * dt;
    col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
    this._resolveWorldSweep(ent, col, physics, tilemap, true, false);

    ent.y += ent.vy * dt;
    col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
    this._resolveWorldSweep(ent, col, physics, tilemap, false, false);
  }

  _updatePlatformer(dt, ent, col, physics, tilemap) {
    // Follow moving platform
    if (this.isGrounded && this._groundEntity) {
      const gx = this._groundEntity.x;
      const gy = this._groundEntity.y;
      ent.x += gx - this._lastGroundX;
      ent.y += gy - this._lastGroundY;
      this._lastGroundX = gx;
      this._lastGroundY = gy;
    }

    // Horizontal acceleration
    const targetVx = this.inputX * this.moveSpeed;
    const accel = this.isGrounded
      ? (this.inputX !== 0 ? this.acceleration : this.deceleration)
      : (this.inputX !== 0 ? this.acceleration * this.airControl : this.deceleration * 0.35);
    ent.vx = this._approach(ent.vx, targetVx, accel * dt);

    // Coyote & Jump Buffer timers
    if (this.isGrounded) {
      this._coyoteTimer = this.coyoteTime;
    } else if (this._coyoteTimer > 0) {
      this._coyoteTimer -= dt;
    }

    if (this._jumpBufferTimer > 0) {
      this._jumpBufferTimer -= dt;
      if (this._coyoteTimer > 0) {
        ent.vy = -this.jumpForce;
        this.isGrounded = false;
        this._coyoteTimer = 0;
        this._jumpBufferTimer = 0;
        this._groundEntity = null;
      }
    }

    // Gravity
    ent.vy = Math.min(ent.vy + this.gravity * dt, this.maxFallSpeed);

    // Move X
    const prevY = ent.y;
    ent.x += ent.vx * dt;
    col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
    this._resolveWorldSweep(ent, col, physics, tilemap, true, true);

    // Move Y
    const wasGrounded = this.isGrounded;
    this.isGrounded = false;
    this.onSlope = false;
    this._groundEntity = null;

    const oldBottom = col.aabb.maxY;
    ent.y += ent.vy * dt;
    col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
    this._resolveWorldSweep(ent, col, physics, tilemap, false, true, oldBottom);

    // Slope snapping when walking downhill
    if (wasGrounded && !this.isGrounded && ent.vy >= 0) {
      col.updateWorldGeometry(ent.x, ent.y + 6, ent.rotation);
      if (this._checkGroundSnap(ent, col, physics, tilemap)) {
        this.isGrounded = true;
      } else {
        col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      }
    }
    void prevY;
  }

  _checkGroundSnap(ent, col, physics, tilemap) {
    if (tilemap && tilemap.intersectsAABB(col.aabb)) {
      ent.y += 4;
      col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      this._resolveWorldSweep(ent, col, physics, tilemap, false, true, col.aabb.maxY - 6);
      return this.isGrounded;
    }
    return false;
  }

  _resolveWorldSweep(ent, col, physics, tilemap, isXAxis, isPlatformer, prevBottom = 0) {
    // 1. Tilemap collision
    if (tilemap) {
      const tw = tilemap.tileWidth;
      const th = tilemap.tileHeight;
      const minC = Math.floor(col.aabb.minX / tw);
      const maxC = Math.floor((col.aabb.maxX - 0.01) / tw);
      const minR = Math.floor(col.aabb.minY / th);
      const maxR = Math.floor((col.aabb.maxY - 0.01) / th);

      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          if (!tilemap.isSolidAt(c, r)) continue;
          const tMinX = c * tw;
          const tMaxX = tMinX + tw;
          const tMinY = r * th;
          const tMaxY = tMinY + th;

          if (isXAxis) {
            if (ent.vx > 0) {
              ent.x -= (col.aabb.maxX - tMinX);
              ent.vx = 0;
            } else if (ent.vx < 0) {
              ent.x += (tMaxX - col.aabb.minX);
              ent.vx = 0;
            }
            col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
          } else {
            if (ent.vy >= 0) {
              ent.y -= (col.aabb.maxY - tMinY);
              ent.vy = 0;
              if (isPlatformer) this.isGrounded = true;
            } else if (ent.vy < 0) {
              ent.y += (tMaxY - col.aabb.minY);
              ent.vy = 0;
            }
            col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
          }
        }
      }
    }

    // 2. Static & One-Way Entity Colliders via Quadtree
    if (!physics) return;
    const cands = this._queryResults;
    physics.quadtree.queryBox(col.aabb.minX, col.aabb.minY, col.aabb.maxX, col.aabb.maxY, cands);

    for (let i = 0; i < cands.length; i++) {
      const other = cands[i];
      if (other === ent || !other.active || !other.collider) continue;
      const oCol = other.collider;
      if (oCol.isTrigger || !oCol.isStatic) continue;
      if ((col.layer & oCol.mask) === 0 || (oCol.layer & col.mask) === 0) continue;
      if (!col.aabb.intersectsAABB(oCol.aabb)) continue;

      if (oCol.oneWayPlatform) {
        if (isXAxis || this._dropThroughTimer > 0 || ent.vy < 0 || prevBottom > oCol.aabb.minY + 4) {
          continue;
        }
      }

      if (isXAxis) {
        // Slope check for OBB/Polygon
        if (isPlatformer && (oCol.type === SW.ColliderType.OBB || oCol.type === SW.ColliderType.POLYGON)) {
          const m = physics._manifold;
          if (physics._testCollision(col, oCol, m)) {
            const slopeAngle = Math.acos(SW.clamp(-m.ny, -1, 1));
            if (slopeAngle <= this.maxSlopeAngle && m.ny < 0) {
              ent.y -= m.depth;
              this.isGrounded = true;
              this.onSlope = true;
              this.slopeNormalX = m.nx;
              this.slopeNormalY = m.ny;
              col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
              continue;
            }
          }
        }

        if (ent.vx > 0) {
          ent.x -= (col.aabb.maxX - oCol.aabb.minX);
          ent.vx = 0;
        } else if (ent.vx < 0) {
          ent.x += (oCol.aabb.maxX - col.aabb.minX);
          ent.vx = 0;
        }
        col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      } else {
        if (ent.vy >= 0) {
          ent.y -= (col.aabb.maxY - oCol.aabb.minY);
          ent.vy = 0;
          if (isPlatformer) {
            this.isGrounded = true;
            this._groundEntity = other;
            this._lastGroundX = other.x;
            this._lastGroundY = other.y;
          }
        } else if (ent.vy < 0) {
          ent.y += (oCol.aabb.maxY - col.aabb.minY);
          ent.vy = 0;
        }
        col.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      }
    }
  }

  _approach(val, target, maxDelta) {
    if (val < target) return Math.min(val + maxDelta, target);
    if (val > target) return Math.max(val - maxDelta, target);
    return target;
  }
}

SW.CharacterController2D = CharacterController2D;


// ============================================================================
// CHAPTER 10: 2D Tilemap, Auto-Tiling & A* Pathfinding (NavGrid2D, NavAgent2D)
// ============================================================================

class Tilemap2D {
  constructor(cols, rows, tileWidth = 32, tileHeight = 32, spriteSheet = null) {
    this.cols = cols;
    this.rows = rows;
    this.tileWidth = tileWidth;
    this.tileHeight = tileHeight;
    this.spriteSheet = spriteSheet;

    this.data = new Int32Array(cols * rows);
    this.visualData = new Int32Array(cols * rows); // Resolved auto-tile frame indices
    this.solidTiles = new Set();
    this.tintColor = SW.packColor(1, 1, 1, 1);
    this.blendMode = SW.BlendMode.NORMAL;
    this.receiveLight = true;
    this.chunkSize = 16;

    this._camBounds = new AABB2();
  }

  setSolidTiles(tileIds) {
    this.solidTiles.clear();
    for (let i = 0; i < tileIds.length; i++) {
      this.solidTiles.add(tileIds[i]);
    }
    return this;
  }

  getTile(c, r) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return 0;
    return this.data[r * this.cols + c];
  }

  setTile(c, r, tileId) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
    const idx = r * this.cols + c;
    this.data[idx] = tileId;
    this.visualData[idx] = tileId;
  }

  isSolidAt(c, r) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    return this.solidTiles.has(this.data[r * this.cols + c]);
  }

  intersectsAABB(aabb) {
    const minC = Math.floor(aabb.minX / this.tileWidth);
    const maxC = Math.floor((aabb.maxX - 0.01) / this.tileWidth);
    const minR = Math.floor(aabb.minY / this.tileHeight);
    const maxR = Math.floor((aabb.maxY - 0.01) / this.tileHeight);
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (this.isSolidAt(c, r)) return true;
      }
    }
    return false;
  }

  /**
   * 4-bit (N=1, E=2, S=4, W=8) or 8-bit Auto-Tiling
   * @param {number} targetTileId - Logical tile ID to auto-tile
   * @param {Object<number, number>} maskToFrameMap - Bitmask -> SpriteSheet frame index
   * @param {boolean} use8Bit - Use 8-neighbor bitmask (corners included)
   */
  autoTile(targetTileId, maskToFrameMap, use8Bit = false) {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        if (this.data[idx] !== targetTileId) continue;

        const n = this.getTile(c, r - 1) === targetTileId;
        const e = this.getTile(c + 1, r) === targetTileId;
        const s = this.getTile(c, r + 1) === targetTileId;
        const w = this.getTile(c - 1, r) === targetTileId;

        let mask = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);
        if (use8Bit) {
          const ne = n && e && this.getTile(c + 1, r - 1) === targetTileId;
          const se = s && e && this.getTile(c + 1, r + 1) === targetTileId;
          const sw = s && w && this.getTile(c - 1, r + 1) === targetTileId;
          const nw = n && w && this.getTile(c - 1, r - 1) === targetTileId;
          mask |= (ne ? 16 : 0) | (se ? 32 : 0) | (sw ? 64 : 0) | (nw ? 128 : 0);
        }

        const mapped = maskToFrameMap[mask];
        this.visualData[idx] = mapped !== undefined ? mapped : targetTileId;
      }
    }
    return this;
  }

  /**
   * Merge adjacent horizontal solid tiles into minimal AABB Collider2D entities
   */
  buildMergedColliders() {
    const visited = new Uint8Array(this.cols * this.rows);
    const colliders = [];

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        if (visited[idx] || !this.isSolidAt(c, r)) continue;

        let w = 1;
        while (c + w < this.cols && !visited[r * this.cols + c + w] && this.isSolidAt(c + w, r)) {
          visited[r * this.cols + c + w] = 1;
          w++;
        }
        visited[idx] = 1;

        const width = w * this.tileWidth;
        const height = this.tileHeight;
        const ent = new Entity2D();
        ent.x = c * this.tileWidth + width * 0.5;
        ent.y = r * this.tileHeight + height * 0.5;
        ent.collider = Collider2D.aabb(width, height, { isStatic: true });
        ent.collider.entity = ent;
        ent.collider.updateWorldGeometry(ent.x, ent.y, 0);
        colliders.push(ent);
      }
    }
    return colliders;
  }

  render(renderer, camera) {
    if (!this.spriteSheet || !this.spriteSheet.texture) return;
    camera.getWorldBounds(this._camBounds);
    const cb = this._camBounds;

    const minC = Math.max(0, Math.floor(cb.minX / this.tileWidth));
    const maxC = Math.min(this.cols - 1, Math.floor(cb.maxX / this.tileWidth));
    const minR = Math.max(0, Math.floor(cb.minY / this.tileHeight));
    const maxR = Math.min(this.rows - 1, Math.floor(cb.maxY / this.tileHeight));

    const batch = renderer._batcher;
    const tex = this.spriteSheet.texture;
    const tw = this.tileWidth;
    const th = this.tileHeight;

    for (let r = minR; r <= maxR; r++) {
      const py = r * th;
      const rowOffset = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const vId = this.visualData[rowOffset + c];
        if (vId <= 0) continue;
        const frame = this.spriteSheet.getFrame(vId - 1);
        if (!frame) continue;

        batch.drawQuad(
          c * tw, py, tw, th,
          0, 1, 1, 0, 0,
          frame.u0, frame.v0, frame.u1, frame.v1,
          this.tintColor, tex, null, this.blendMode, this.receiveLight
        );
      }
    }
  }

  dispose() {
    this.spriteSheet = null;
    this.solidTiles.clear();
  }
}

/**
 * Zero-GC A* Navigation Grid with Corner-Cutting Prevention & Line-of-Sight Smoothing
 */
class NavGrid2D {
  constructor(cols, rows, tileWidth = 32, tileHeight = 32) {
    this.cols = cols;
    this.rows = rows;
    this.tileWidth = tileWidth;
    this.tileHeight = tileHeight;
    const n = cols * rows;

    // Cost >= 0: walkable multiplier (1 = normal), < 0: blocked
    this.costs = new Float32Array(n);
    this.costs.fill(1);

    // Pre-allocated A* working buffers (Zero-GC)
    this._gScore = new Float32Array(n);
    this._fScore = new Float32Array(n);
    this._cameFrom = new Int32Array(n);
    this._closedStamp = new Uint32Array(n);
    this._openStamp = new Uint32Array(n);
    this._heap = new Int32Array(n);
    this._stamp = 1;
    this._rawPath = new Int32Array(n);
  }

  bakeFromTilemap(tilemap, costMap = null) {
    const n = this.cols * this.rows;
    for (let i = 0; i < n; i++) {
      const tid = tilemap.data[i];
      if (tilemap.solidTiles.has(tid)) {
        this.costs[i] = -1;
      } else if (costMap && costMap[tid] !== undefined) {
        this.costs[i] = costMap[tid];
      } else {
        this.costs[i] = 1;
      }
    }
    return this;
  }

  setWalkable(c, r, walkable, cost = 1) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
    this.costs[r * this.cols + c] = walkable ? cost : -1;
  }

  isWalkable(c, r) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    return this.costs[r * this.cols + c] >= 0;
  }

  findPath(startX, startY, goalX, goalY, outFlatPoints, allowDiagonal = true, smooth = true) {
    outFlatPoints.length = 0;
    const sc = SW.clamp(Math.floor(startX / this.tileWidth), 0, this.cols - 1);
    const sr = SW.clamp(Math.floor(startY / this.tileHeight), 0, this.rows - 1);
    const gc = SW.clamp(Math.floor(goalX / this.tileWidth), 0, this.cols - 1);
    const gr = SW.clamp(Math.floor(goalY / this.tileHeight), 0, this.rows - 1);

    if (!this.isWalkable(gc, gr)) return false;
    const startIdx = sr * this.cols + sc;
    const goalIdx = gr * this.cols + gc;
    if (startIdx === goalIdx) {
      outFlatPoints.push(goalX, goalY);
      return true;
    }

    const stamp = ++this._stamp;
    const cols = this.cols;
    const rows = this.rows;
    const gScore = this._gScore;
    const fScore = this._fScore;
    const cameFrom = this._cameFrom;
    const closedStamp = this._closedStamp;
    const openStamp = this._openStamp;
    const heap = this._heap;
    let heapSize = 0;

    const pushHeap = (idx) => {
      let i = heapSize++;
      heap[i] = idx;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[i]] < fScore[heap[p]]) {
          const tmp = heap[i]; heap[i] = heap[p]; heap[p] = tmp;
          i = p;
        } else break;
      }
    };

    const popHeap = () => {
      const top = heap[0];
      heap[0] = heap[--heapSize];
      let i = 0;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < heapSize && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < heapSize && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest !== i) {
          const tmp = heap[i]; heap[i] = heap[smallest]; heap[smallest] = tmp;
          i = smallest;
        } else break;
      }
      return top;
    };

    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(gc - sc, gr - sr);
    cameFrom[startIdx] = -1;
    openStamp[startIdx] = stamp;
    pushHeap(startIdx);

    const dirs = allowDiagonal ? NavGrid2D._dirs8 : NavGrid2D._dirs4;
    let found = false;

    while (heapSize > 0) {
      const cur = popHeap();
      if (cur === goalIdx) {
        found = true;
        break;
      }
      closedStamp[cur] = stamp;

      const cc = cur % cols;
      const cr = (cur / cols) | 0;

      for (let d = 0; d < dirs.length; d++) {
        const dc = dirs[d][0];
        const dr = dirs[d][1];
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;

        const nIdx = nr * cols + nc;
        if (closedStamp[nIdx] === stamp) continue;
        const tileCost = this.costs[nIdx];
        if (tileCost < 0) continue;

        // Corner-cutting prevention for diagonal moves
        if (dc !== 0 && dr !== 0) {
          if (this.costs[cr * cols + nc] < 0 || this.costs[nr * cols + cc] < 0) {
            continue;
          }
        }

        const stepCost = dirs[d][2] * tileCost;
        const tentativeG = gScore[cur] + stepCost;

        if (openStamp[nIdx] !== stamp || tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + Math.hypot(gc - nc, gr - nr);
          if (openStamp[nIdx] !== stamp) {
            openStamp[nIdx] = stamp;
            pushHeap(nIdx);
          }
        }
      }
    }

    if (!found) return false;

    // Reconstruct raw grid path
    let len = 0;
    let cur = goalIdx;
    while (cur !== -1) {
      this._rawPath[len++] = cur;
      cur = cameFrom[cur];
    }

    // Reverse and optionally smooth with line-of-sight
    const hw = this.tileWidth * 0.5;
    const hh = this.tileHeight * 0.5;

    if (!smooth || len <= 2) {
      for (let i = len - 1; i >= 0; i--) {
        const idx = this._rawPath[i];
        outFlatPoints.push((idx % cols) * this.tileWidth + hw, ((idx / cols) | 0) * this.tileHeight + hh);
      }
      return true;
    }

    // Line-of-Sight greedy smoothing
    let anchor = len - 1;
    const aIdx0 = this._rawPath[anchor];
    outFlatPoints.push((aIdx0 % cols) * this.tileWidth + hw, ((aIdx0 / cols) | 0) * this.tileHeight + hh);

    while (anchor > 0) {
      let next = anchor - 1;
      for (let test = 0; test < anchor; test++) {
        const ac = this._rawPath[anchor] % cols;
        const ar = (this._rawPath[anchor] / cols) | 0;
        const tc = this._rawPath[test] % cols;
        const tr = (this._rawPath[test] / cols) | 0;
        if (this._hasGridLineOfSight(ac, ar, tc, tr)) {
          next = test;
          break;
        }
      }
      const nIdx = this._rawPath[next];
      outFlatPoints.push((nIdx % cols) * this.tileWidth + hw, ((nIdx / cols) | 0) * this.tileHeight + hh);
      anchor = next;
    }

    return true;
  }

  _hasGridLineOfSight(c0, r0, c1, r1) {
    let dc = Math.abs(c1 - c0);
    let dr = Math.abs(r1 - r0);
    const sc = c0 < c1 ? 1 : -1;
    const sr = r0 < r1 ? 1 : -1;
    let err = dc - dr;
    let c = c0;
    let r = r0;

    while (true) {
      if (!this.isWalkable(c, r)) return false;
      if (c === c1 && r === r1) break;
      const e2 = 2 * err;
      if (e2 > -dr) { err -= dr; c += sc; }
      if (e2 < dc) { err += dc; r += sr; }
    }
    return true;
  }
}

NavGrid2D._dirs4 = [[0, -1, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1]];
NavGrid2D._dirs8 = [
  [0, -1, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1],
  [1, -1, Math.SQRT2], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

class NavAgent2D {
  constructor(entity, navGrid, speed = 160) {
    this.entity = entity;
    this.navGrid = navGrid;
    this.speed = speed;
    this.path = [];
    this.waypointIndex = 0;
    this.arrivalRadius = 8;
    this.target = null;
    this.repathInterval = 0.25;
    this._repathTimer = 0;
  }

  setDestination(x, y) {
    this.navGrid.findPath(this.entity.x, this.entity.y, x, y, this.path, true, true);
    this.waypointIndex = 0;
    return this.path.length > 0;
  }

  followTarget(targetEntity) {
    this.target = targetEntity;
    return this;
  }

  update(dt) {
    if (this.target) {
      this._repathTimer -= dt;
      if (this._repathTimer <= 0) {
        this._repathTimer = this.repathInterval;
        this.setDestination(this.target.x, this.target.y);
      }
    }

    if (this.waypointIndex * 2 >= this.path.length) {
      this.entity.vx = 0;
      this.entity.vy = 0;
      return;
    }

    const tx = this.path[this.waypointIndex * 2];
    const ty = this.path[this.waypointIndex * 2 + 1];
    const dx = tx - this.entity.x;
    const dy = ty - this.entity.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= this.arrivalRadius) {
      this.waypointIndex++;
      if (this.waypointIndex * 2 >= this.path.length) {
        this.entity.vx = 0;
        this.entity.vy = 0;
        return;
      }
    }

    if (dist > SW.EPSILON) {
      this.entity.vx = (dx / dist) * this.speed;
      this.entity.vy = (dy / dist) * this.speed;
      this.entity.x += this.entity.vx * dt;
      this.entity.y += this.entity.vy * dt;
    }
  }
}

SW.Tilemap2D = Tilemap2D;
SW.NavGrid2D = NavGrid2D;
SW.NavAgent2D = NavAgent2D;


// ============================================================================
// CHAPTER 11: 2D Post-Processing Pipeline (Bloom, CRT/Pixelate, Shockwave)
// ============================================================================

const _POST_VS = `
precision highp float;
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const _BLOOM_EXTRACT_FS = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_threshold;
void main() {
  vec4 c = texture2D(u_tex, v_uv);
  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((luma - u_threshold) / max(1.0 - u_threshold, 0.001), 0.0, 1.0);
  gl_FragColor = vec4(c.rgb * soft, 1.0);
}
`;

const _BLUR_FS = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;
void main() {
  vec4 sum = texture2D(u_tex, v_uv) * 0.227027;
  sum += texture2D(u_tex, v_uv + u_dir * 1.384615) * 0.316216;
  sum += texture2D(u_tex, v_uv - u_dir * 1.384615) * 0.316216;
  sum += texture2D(u_tex, v_uv + u_dir * 3.230769) * 0.070270;
  sum += texture2D(u_tex, v_uv - u_dir * 3.230769) * 0.070270;
  gl_FragColor = sum;
}
`;

const _COMPOSITE_FS = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_sceneTex;
uniform sampler2D u_bloomTex;
uniform vec2 u_resolution;

uniform int u_bloomEnabled;
uniform float u_bloomIntensity;

uniform int u_crtEnabled;
uniform float u_scanlineIntensity;
uniform float u_crtCurvature;
uniform float u_pixelateSize;

uniform int u_shockEnabled;
uniform vec2 u_shockCenter;
uniform float u_shockTime;
uniform float u_shockStrength;
uniform float u_chromaticAberration;

vec2 curveUV(vec2 uv, float curv) {
  uv = uv * 2.0 - 1.0;
  vec2 offset = abs(uv.yx) / vec2(curv, curv);
  uv = uv + uv * offset * offset;
  return uv * 0.5 + 0.5;
}

void main() {
  vec2 uv = v_uv;

  if (u_crtEnabled == 1 && u_crtCurvature > 0.0) {
    uv = curveUV(uv, u_crtCurvature);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
  }

  if (u_pixelateSize > 1.0) {
    vec2 grid = u_resolution / u_pixelateSize;
    uv = floor(uv * grid) / grid;
  }

  // Shockwave distortion
  float caOffset = u_chromaticAberration;
  if (u_shockEnabled == 1 && u_shockTime > 0.0) {
    vec2 aspect = vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0);
    vec2 diff = (uv - u_shockCenter) * aspect;
    float dist = length(diff);
    float radius = (1.0 - u_shockTime) * 0.9;
    float width = 0.08;
    if (dist > radius - width && dist < radius + width) {
      float diffR = (dist - radius) / width;
      float powDiff = 1.0 - pow(abs(diffR), 0.8);
      float disp = diffR * powDiff * u_shockStrength * u_shockTime;
      uv -= normalize(diff + vec2(0.0001)) * disp;
      caOffset += abs(disp) * 1.5;
    }
  }

  vec3 col;
  if (caOffset > 0.0001) {
    col.r = texture2D(u_sceneTex, uv + vec2(caOffset, 0.0)).r;
    col.g = texture2D(u_sceneTex, uv).g;
    col.b = texture2D(u_sceneTex, uv - vec2(caOffset, 0.0)).b;
  } else {
    col = texture2D(u_sceneTex, uv).rgb;
  }

  if (u_bloomEnabled == 1) {
    col += texture2D(u_bloomTex, uv).rgb * u_bloomIntensity;
  }

  if (u_crtEnabled == 1) {
    float scan = sin(uv.y * u_resolution.y * 3.14159265) * 0.5 + 0.5;
    col *= 1.0 - u_scanlineIntensity * (1.0 - scan);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

class PostProcessor2D {
  constructor(renderer) {
    this.renderer = renderer;
    const gl = renderer.gl;

    this.enabled = false;
    this.bloomEnabled = true;
    this.bloomThreshold = 0.65;
    this.bloomIntensity = 0.85;

    this.crtEnabled = false;
    this.scanlineIntensity = 0.28;
    this.crtCurvature = 4.5;
    this.pixelateSize = 1.0;

    this.chromaticAberration = 0.0;
    this._shockTimer = 0;
    this._shockDuration = 0.5;
    this._shockStrength = 0.04;
    this._shockCenterX = 0.5;
    this._shockCenterY = 0.5;

    this._width = renderer.canvas.width;
    this._height = renderer.canvas.height;

    // Fullscreen quad VBO
    this._quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this._extractProg = _createProgram(gl, _POST_VS, _BLOOM_EXTRACT_FS);
    this._blurProg = _createProgram(gl, _POST_VS, _BLUR_FS);
    this._compProg = _createProgram(gl, _POST_VS, _COMPOSITE_FS);

    this._sceneFBO = this._createFBO(this._width, this._height);
    this._bloomFBO1 = this._createFBO(Math.max(1, this._width >> 1), Math.max(1, this._height >> 1));
    this._bloomFBO2 = this._createFBO(Math.max(1, this._width >> 1), Math.max(1, this._height >> 1));
  }

  _createFBO(w, h) {
    const gl = this.renderer.gl;
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  _deleteFBO(target) {
    const gl = this.renderer.gl;
    if (!target) return;
    gl.deleteFramebuffer(target.fbo);
    gl.deleteTexture(target.tex);
  }

  resize(pw, ph) {
    if (pw === this._width && ph === this._height) return;
    this._width = Math.max(1, pw);
    this._height = Math.max(1, ph);
    this._deleteFBO(this._sceneFBO);
    this._deleteFBO(this._bloomFBO1);
    this._deleteFBO(this._bloomFBO2);
    this._sceneFBO = this._createFBO(this._width, this._height);
    this._bloomFBO1 = this._createFBO(Math.max(1, this._width >> 1), Math.max(1, this._height >> 1));
    this._bloomFBO2 = this._createFBO(Math.max(1, this._width >> 1), Math.max(1, this._height >> 1));
  }

  triggerShockwave(normX = 0.5, normY = 0.5, duration = 0.6, strength = 0.05) {
    this._shockCenterX = normX;
    this._shockCenterY = 1.0 - normY;
    this._shockDuration = duration;
    this._shockTimer = duration;
    this._shockStrength = strength;
    this.enabled = true;
    return this;
  }

  update(dt) {
    if (this._shockTimer > 0) {
      this._shockTimer = Math.max(0, this._shockTimer - dt);
    }
  }

  beginCapture() {
    if (!this.enabled) return;
    const gl = this.renderer.gl;
    const cw = this.renderer.canvas.width;
    const ch = this.renderer.canvas.height;
    if (cw !== this._width || ch !== this._height) this.resize(cw, ch);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._sceneFBO.fbo);
    gl.viewport(0, 0, this._width, this._height);
  }

  _drawQuad(prog) {
    const gl = this.renderer.gl;
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this._quadVbo);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  endCaptureAndPresent() {
    if (!this.enabled) return;
    const gl = this.renderer.gl;
    gl.disable(gl.BLEND);

    // 1. Bloom passes
    if (this.bloomEnabled) {
      const bw = this._bloomFBO1.w;
      const bh = this._bloomFBO1.h;
      gl.viewport(0, 0, bw, bh);

      // Extract bright pixels
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._bloomFBO1.fbo);
      gl.useProgram(this._extractProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._sceneFBO.tex);
      gl.uniform1i(gl.getUniformLocation(this._extractProg, 'u_tex'), 0);
      gl.uniform1f(gl.getUniformLocation(this._extractProg, 'u_threshold'), this.bloomThreshold);
      this._drawQuad(this._extractProg);

      // Horizontal blur
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._bloomFBO2.fbo);
      gl.useProgram(this._blurProg);
      gl.bindTexture(gl.TEXTURE_2D, this._bloomFBO1.tex);
      gl.uniform1i(gl.getUniformLocation(this._blurProg, 'u_tex'), 0);
      gl.uniform2f(gl.getUniformLocation(this._blurProg, 'u_dir'), 1.0 / bw, 0.0);
      this._drawQuad(this._blurProg);

      // Vertical blur
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._bloomFBO1.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this._bloomFBO2.tex);
      gl.uniform2f(gl.getUniformLocation(this._blurProg, 'u_dir'), 0.0, 1.0 / bh);
      this._drawQuad(this._blurProg);
    }

    // 2. Final Composite to Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this._width, this._height);
    gl.useProgram(this._compProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._sceneFBO.tex);
    gl.uniform1i(gl.getUniformLocation(this._compProg, 'u_sceneTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._bloomFBO1.tex);
    gl.uniform1i(gl.getUniformLocation(this._compProg, 'u_bloomTex'), 1);

    gl.uniform2f(gl.getUniformLocation(this._compProg, 'u_resolution'), this._width, this._height);
    gl.uniform1i(gl.getUniformLocation(this._compProg, 'u_bloomEnabled'), this.bloomEnabled ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_bloomIntensity'), this.bloomIntensity);

    gl.uniform1i(gl.getUniformLocation(this._compProg, 'u_crtEnabled'), this.crtEnabled ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_scanlineIntensity'), this.scanlineIntensity);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_crtCurvature'), this.crtCurvature);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_pixelateSize'), this.pixelateSize);

    const shockT = this._shockDuration > 0 ? this._shockTimer / this._shockDuration : 0;
    gl.uniform1i(gl.getUniformLocation(this._compProg, 'u_shockEnabled'), shockT > 0 ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this._compProg, 'u_shockCenter'), this._shockCenterX, this._shockCenterY);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_shockTime'), shockT);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_shockStrength'), this._shockStrength);
    gl.uniform1f(gl.getUniformLocation(this._compProg, 'u_chromaticAberration'), this.chromaticAberration);

    this._drawQuad(this._compProg);
  }

  dispose() {
    const gl = this.renderer.gl;
    this._deleteFBO(this._sceneFBO);
    this._deleteFBO(this._bloomFBO1);
    this._deleteFBO(this._bloomFBO2);
    if (this._quadVbo) gl.deleteBuffer(this._quadVbo);
    if (this._extractProg) gl.deleteProgram(this._extractProg);
    if (this._blurProg) gl.deleteProgram(this._blurProg);
    if (this._compProg) gl.deleteProgram(this._compProg);
  }
}

SW.PostProcessor2D = PostProcessor2D;


// ============================================================================
// CHAPTER 12: 2D Spatial Audio, Procedural Dungeon, Replay & NetSync2D
// ============================================================================

class Audio2D {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.volume = 0.7;
    this.buffers = new Map();
    this.listenerX = 0;
    this.listenerY = 0;
    this.listenerVx = 0;
    this.listenerVy = 0;
    this.maxDistance = 900;
    this.speedOfSound = 1200;
  }

  _ensureContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setListener(x, y, vx = 0, vy = 0) {
    this.listenerX = x;
    this.listenerY = y;
    this.listenerVx = vx;
    this.listenerVy = vy;
  }

  setMasterVolume(vol) {
    this.volume = SW.clamp(vol, 0, 1);
    if (this.masterGain && !this.muted) {
      this.masterGain.gain.value = this.volume;
    }
  }

  async loadSound(name, url) {
    const ctx = this._ensureContext();
    if (!ctx) return null;
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(buf);
    this.buffers.set(name, audioBuf);
    return audioBuf;
  }

  playSpatial(name, x, y, vx = 0, vy = 0, options = {}) {
    const ctx = this._ensureContext();
    const buf = this.buffers.get(name);
    if (!ctx || !buf) return null;

    const dx = x - this.listenerX;
    const dy = y - this.listenerY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.maxDistance) return null;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(options.loop);

    // 2D Doppler shift
    let rate = options.rate || 1.0;
    if (dist > 1) {
      const nx = dx / dist;
      const ny = dy / dist;
      const relVel = (vx - this.listenerVx) * nx + (vy - this.listenerVy) * ny;
      rate *= SW.clamp(this.speedOfSound / Math.max(this.speedOfSound + relVel, 200), 0.5, 2.0);
    }
    src.playbackRate.value = rate;

    const gainNode = ctx.createGain();
    const atten = 1 - SW.clamp(dist / this.maxDistance, 0, 1);
    gainNode.gain.value = (options.volume !== undefined ? options.volume : 1) * atten * atten;

    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = SW.clamp(dx / (this.maxDistance * 0.5), -1, 1);
      src.connect(gainNode).connect(panner).connect(this.masterGain);
    } else {
      src.connect(gainNode).connect(this.masterGain);
    }

    src.start();
    return src;
  }

  /**
   * Procedural Retro Chiptune & Synth Sound Effect Generator
   */
  playSynth(preset = 'jump', x = this.listenerX, y = this.listenerY, volume = 0.35) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const dx = x - this.listenerX;
    const dist = Math.hypot(dx, y - this.listenerY);
    const atten = 1 - SW.clamp(dist / this.maxDistance, 0, 1);
    const vol = volume * atten;

    if (preset === 'jump') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (preset === 'laser') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.15);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (preset === 'coin') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(987.77, now);
      osc.frequency.setValueAtTime(1318.51, now + 0.07);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    } else if (preset === 'explosion') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.35);
      gain.gain.setValueAtTime(vol * 1.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  dispose() {
    this.buffers.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

/**
 * Procedural Dungeon Generator (Mulberry32 + Rooms & Corridors)
 */
class DungeonGenerator2D {
  static generate(cols = 64, rows = 48, options = {}) {
    const rng = SW.createRNG(options.seed || Date.now());
    const maxRooms = options.maxRooms || 14;
    const minSize = options.minRoomSize || 5;
    const maxSize = options.maxRoomSize || 12;

    const grid = new Int32Array(cols * rows);
    grid.fill(1); // 1 = wall, 0 = floor
    const rooms = [];

    for (let attempt = 0; attempt < maxRooms * 4 && rooms.length < maxRooms; attempt++) {
      const w = minSize + ((rng() * (maxSize - minSize + 1)) | 0);
      const h = minSize + ((rng() * (maxSize - minSize + 1)) | 0);
      const x = 1 + ((rng() * (cols - w - 2)) | 0);
      const y = 1 + ((rng() * (rows - h - 2)) | 0);

      let overlaps = false;
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i];
        if (x <= r.x + r.w && x + w >= r.x && y <= r.y + r.h && y + h >= r.y) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      const room = { x, y, w, h, cx: (x + w * 0.5) | 0, cy: (y + h * 0.5) | 0 };
      for (let ry = y; ry < y + h; ry++) {
        for (let rx = x; rx < x + w; rx++) {
          grid[ry * cols + rx] = 0;
        }
      }

      if (rooms.length > 0) {
        const prev = rooms[rooms.length - 1];
        // L-shaped corridor
        const minX = Math.min(prev.cx, room.cx);
        const maxX = Math.max(prev.cx, room.cx);
        for (let cx = minX; cx <= maxX; cx++) grid[prev.cy * cols + cx] = 0;

        const minY = Math.min(prev.cy, room.cy);
        const maxY = Math.max(prev.cy, room.cy);
        for (let cy = minY; cy <= maxY; cy++) grid[cy * cols + room.cx] = 0;
      }

      rooms.push(room);
    }

    return {
      cols,
      rows,
      grid,
      rooms,
      start: rooms.length > 0 ? { x: rooms[0].cx, y: rooms[0].cy } : { x: 1, y: 1 },
      end: rooms.length > 0 ? { x: rooms[rooms.length - 1].cx, y: rooms[rooms.length - 1].cy } : { x: cols - 2, y: rows - 2 },
    };
  }

  static applyToTilemap(dungeon, tilemap, wallTileId = 1, floorTileId = 0) {
    const n = Math.min(dungeon.grid.length, tilemap.data.length);
    for (let i = 0; i < n; i++) {
      const id = dungeon.grid[i] === 1 ? wallTileId : floorTileId;
      tilemap.data[i] = id;
      tilemap.visualData[i] = id;
    }
    return tilemap;
  }
}

/**
 * Zero-GC Ring-Buffer Replay Recorder (Binary Export/Import)
 */
class ReplayRecorder2D {
  constructor(maxSnapshots = 36000) {
    this.maxSnapshots = maxSnapshots;
    // Stride: 6 floats [frame, entityId, x, y, rotation, vx, vy] -> 7 floats
    this.stride = 7;
    this._data = new Float32Array(maxSnapshots * this.stride);
    this._head = 0;
    this._count = 0;
    this.frame = 0;
  }

  recordFrame(entities) {
    const f = this.frame++;
    for (let i = 0, len = entities.length; i < len; i++) {
      const e = entities[i];
      if (!e.active) continue;
      const idx = ((this._head + this._count) % this.maxSnapshots) * this.stride;
      this._data[idx]     = f;
      this._data[idx + 1] = e.id;
      this._data[idx + 2] = e.x;
      this._data[idx + 3] = e.y;
      this._data[idx + 4] = e.rotation;
      this._data[idx + 5] = e.vx;
      this._data[idx + 6] = e.vy;

      if (this._count < this.maxSnapshots) {
        this._count++;
      } else {
        this._head = (this._head + 1) % this.maxSnapshots;
      }
    }
  }

  exportBinary() {
    const out = new Float32Array(this._count * this.stride);
    for (let i = 0; i < this._count; i++) {
      const src = ((this._head + i) % this.maxSnapshots) * this.stride;
      const dst = i * this.stride;
      for (let k = 0; k < this.stride; k++) out[dst + k] = this._data[src + k];
    }
    return out.buffer;
  }

  importBinary(arrayBuffer) {
    const incoming = new Float32Array(arrayBuffer);
    this._head = 0;
    this._count = Math.min(this.maxSnapshots, (incoming.length / this.stride) | 0);
    this._data.set(incoming.subarray(0, this._count * this.stride));
  }

  applyFrame(targetFrame, entityMap) {
    for (let i = 0; i < this._count; i++) {
      const idx = ((this._head + i) % this.maxSnapshots) * this.stride;
      if ((this._data[idx] | 0) !== targetFrame) continue;
      const ent = entityMap.get(this._data[idx + 1] | 0);
      if (ent) {
        ent.x = this._data[idx + 2];
        ent.y = this._data[idx + 3];
        ent.rotation = this._data[idx + 4];
        ent.vx = this._data[idx + 5];
        ent.vy = this._data[idx + 6];
      }
    }
  }

  clear() {
    this._head = 0;
    this._count = 0;
    this.frame = 0;
  }
}

/**
 * Ultra-Lightweight 16-Byte/Entity Binary Network Sync
 * Layout (16 bytes): [id:u16, rot:i16, x:f32, y:f32, vx:i16, vy:i16]
 */
class NetSync2D {
  constructor(maxEntities = 256) {
    this.maxEntities = maxEntities;
    this._buffer = new ArrayBuffer(maxEntities * 16);
    this._view = new DataView(this._buffer);
    this._bytes = new Uint8Array(this._buffer);
  }

  pack(entities) {
    const view = this._view;
    let count = 0;
    for (let i = 0, len = entities.length; i < len && count < this.maxEntities; i++) {
      const e = entities[i];
      if (!e.active) continue;
      const off = count * 16;
      view.setUint16(off, e.id & 0xFFFF, true);
      view.setInt16(off + 2, SW.clamp((e.rotation * 10000) | 0, -32768, 32767), true);
      view.setFloat32(off + 4, e.x, true);
      view.setFloat32(off + 8, e.y, true);
      view.setInt16(off + 12, SW.clamp(e.vx | 0, -32768, 32767), true);
      view.setInt16(off + 14, SW.clamp(e.vy | 0, -32768, 32767), true);
      count++;
    }
    return this._bytes.subarray(0, count * 16);
  }

  unpack(uint8OrBuffer, entityMap) {
    const view = uint8OrBuffer instanceof ArrayBuffer
      ? new DataView(uint8OrBuffer)
      : new DataView(uint8OrBuffer.buffer, uint8OrBuffer.byteOffset, uint8OrBuffer.byteLength);
    const count = (view.byteLength / 16) | 0;
    for (let i = 0; i < count; i++) {
      const off = i * 16;
      const id = view.getUint16(off, true);
      const ent = entityMap.get(id);
      if (ent) {
        ent.rotation = view.getInt16(off + 2, true) / 10000;
        ent.x = view.getFloat32(off + 4, true);
        ent.y = view.getFloat32(off + 8, true);
        ent.vx = view.getInt16(off + 12, true);
        ent.vy = view.getInt16(off + 14, true);
      }
    }
    return count;
  }
}

SW.Audio2D = Audio2D;
SW.DungeonGenerator2D = DungeonGenerator2D;
SW.ReplayRecorder2D = ReplayRecorder2D;
SW.NetSync2D = NetSync2D;


// ============================================================================
// CHAPTER 13: All-in-One Engine Core (Entity2D, Input2D, DebugHUD2D, Scene2D, Game)
// ============================================================================

let _nextEntityId = 1;

class Entity2D extends Sprite2D {
  constructor(texture = null, width = 32, height = 32) {
    super(texture, width, height);
    this.id = _nextEntityId++;
    this.name = '';
    this.tag = '';
    this.active = true;

    this.vx = 0;
    this.vy = 0;
    this.angularVelocity = 0;
    this.gravityScale = 1;

    this.parent = null;
    this.children = [];
    this.localMatrix = new Matrix3();
    this.worldMatrix = new Matrix3();
    this.worldX = 0;
    this.worldY = 0;
    this.worldRotation = 0;
    this.worldScaleX = 1;
    this.worldScaleY = 1;

    this.collider = null;
    this.animator = null;
    this.controller = null;
    this.skeleton = null;
    this.scene = null;

    // Quadtree internal stamps
    this._qtStamp = 0;
    this._qtMinX = 0;
    this._qtMinY = 0;
    this._qtMaxX = 0;
    this._qtMaxY = 0;
  }

  addChild(child) {
    if (child.parent) child.parent.removeChild(child);
    child.parent = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parent = null;
    }
    return this;
  }

  setCollider(collider) {
    this.collider = collider;
    collider.entity = this;
    collider.updateWorldGeometry(this.x, this.y, this.rotation);
    return this;
  }

  updateWorldTransform(parentMatrix = null) {
    this.localMatrix.compose(this.x, this.y, this.rotation, this.scaleX, this.scaleY);
    if (parentMatrix) {
      this.worldMatrix.multiplyMatrices(parentMatrix, this.localMatrix);
    } else {
      this.worldMatrix.copy(this.localMatrix);
    }
    const e = this.worldMatrix.elements;
    this.worldX = e[6];
    this.worldY = e[7];
    this.worldRotation = Math.atan2(e[1], e[0]);
    this.worldScaleX = Math.hypot(e[0], e[1]);
    this.worldScaleY = Math.hypot(e[3], e[4]);

    for (let i = 0, len = this.children.length; i < len; i++) {
      this.children[i].updateWorldTransform(this.worldMatrix);
    }
  }

  onUpdate(dt) {
    if (this.animator) this.animator.update(dt, this);
    if (this.skeleton) this.skeleton.update(dt, this.worldMatrix);
  }

  render(renderer) {
    if (!this.visible) return;
    if (this.parent) {
      // Draw using world transform temporarily
      const lx = this.x, ly = this.y, lr = this.rotation, lsx = this.scaleX, lsy = this.scaleY;
      this.x = this.worldX;
      this.y = this.worldY;
      this.rotation = this.worldRotation;
      this.scaleX = this.worldScaleX;
      this.scaleY = this.worldScaleY;
      renderer.submitSprite(this);
      this.x = lx; this.y = ly; this.rotation = lr; this.scaleX = lsx; this.scaleY = lsy;
    } else {
      renderer.submitSprite(this);
    }
    if (this.skeleton) this.skeleton.render(renderer);
    for (let i = 0, len = this.children.length; i < len; i++) {
      this.children[i].render(renderer);
    }
  }

  dispose() {
    if (this.animator) this.animator.dispose();
    if (this.skeleton) this.skeleton.dispose();
    for (let i = 0; i < this.children.length; i++) {
      this.children[i].dispose();
    }
    this.children.length = 0;
    this.collider = null;
    this.controller = null;
    this.parent = null;
    this.scene = null;
  }
}

/**
 * Unified Input Manager: Keyboard, Mouse (with World Coords), Touch & Gamepad API
 */
class Input2D {
  constructor(canvas) {
    this.canvas = canvas;
    this._keys = new Set();
    this._prevKeys = new Set();
    this._mouseBtns = new Set();
    this._prevMouseBtns = new Set();

    this.mouseScreen = new Vector2();
    this.mouseWorld = new Vector2();
    this.wheelDelta = 0;
    this.touches = [];

    this._onKeyDown = (e) => { this._keys.add(e.code); };
    this._onKeyUp = (e) => { this._keys.delete(e.code); };
    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreen.set(e.clientX - rect.left, e.clientY - rect.top);
    };
    this._onMouseDown = (e) => { this._mouseBtns.add(e.button); };
    this._onMouseUp = (e) => { this._mouseBtns.delete(e.button); };
    this._onWheel = (e) => { this.wheelDelta += e.deltaY; };
    this._onTouch = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.touches.length = 0;
      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        this.touches.push({ id: t.identifier, x: t.clientX - rect.left, y: t.clientY - rect.top });
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      canvas.addEventListener('mousemove', this._onMouseMove);
      canvas.addEventListener('mousedown', this._onMouseDown);
      window.addEventListener('mouseup', this._onMouseUp);
      canvas.addEventListener('wheel', this._onWheel, { passive: true });
      canvas.addEventListener('touchstart', this._onTouch, { passive: true });
      canvas.addEventListener('touchmove', this._onTouch, { passive: true });
      canvas.addEventListener('touchend', this._onTouch, { passive: true });
    }
  }

  isKeyDown(code) { return this._keys.has(code); }
  isKeyJustPressed(code) { return this._keys.has(code) && !this._prevKeys.has(code); }
  isKeyJustReleased(code) { return !this._keys.has(code) && this._prevKeys.has(code); }

  isMouseDown(btn = 0) { return this._mouseBtns.has(btn); }
  isMouseJustPressed(btn = 0) { return this._mouseBtns.has(btn) && !this._prevMouseBtns.has(btn); }

  getGamepad(index = 0) {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    return pads ? pads[index] || null : null;
  }

  getGamepadAxis(padIndex = 0, axisIndex = 0, deadzone = 0.15) {
    const pad = this.getGamepad(padIndex);
    if (!pad || axisIndex >= pad.axes.length) return 0;
    const v = pad.axes[axisIndex];
    return Math.abs(v) < deadzone ? 0 : v;
  }

  isGamepadButtonDown(padIndex = 0, btnIndex = 0) {
    const pad = this.getGamepad(padIndex);
    return Boolean(pad && pad.buttons[btnIndex] && pad.buttons[btnIndex].pressed);
  }

  updateWorldMouse(camera) {
    if (camera) {
      Projector2D.toWorld(this.mouseScreen, camera, this.mouseWorld);
    }
  }

  endFrame() {
    this._prevKeys.clear();
    this._keys.forEach((k) => this._prevKeys.add(k));
    this._prevMouseBtns.clear();
    this._mouseBtns.forEach((b) => this._prevMouseBtns.add(b));
    this.wheelDelta = 0;
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('mouseup', this._onMouseUp);
      this.canvas.removeEventListener('mousemove', this._onMouseMove);
      this.canvas.removeEventListener('mousedown', this._onMouseDown);
      this.canvas.removeEventListener('wheel', this._onWheel);
      this.canvas.removeEventListener('touchstart', this._onTouch);
      this.canvas.removeEventListener('touchmove', this._onTouch);
      this.canvas.removeEventListener('touchend', this._onTouch);
    }
    this._keys.clear();
    this._prevKeys.clear();
    this._mouseBtns.clear();
    this._prevMouseBtns.clear();
  }
}

/**
 * Lightweight Performance & Engine Debug HUD
 */
class DebugHUD2D {
  constructor(container = null) {
    this.visible = false;
    this._el = null;
    this._fps = 60;
    this._accum = 0;
    this._frames = 0;

    if (typeof document !== 'undefined') {
      const div = document.createElement('div');
      div.style.cssText = [
        'position:fixed', 'top:8px', 'left:8px', 'z-index:99999',
        'background:rgba(10,14,22,0.82)', 'color:#7ef9c6',
        'font:12px/1.4 monospace', 'padding:8px 10px', 'border-radius:6px',
        'border:1px solid rgba(126,249,198,0.28)', 'pointer-events:none',
        'display:none', 'white-space:pre',
      ].join(';');
      (container || document.body).appendChild(div);
      this._el = div;
    }
  }

  toggle(force) {
    this.visible = force !== undefined ? Boolean(force) : !this.visible;
    if (this._el) this._el.style.display = this.visible ? 'block' : 'none';
    return this;
  }

  update(dt, renderer, scene) {
    this._frames++;
    this._accum += dt;
    if (this._accum >= 0.5) {
      this._fps = Math.round(this._frames / this._accum);
      this._frames = 0;
      this._accum = 0;
    }
    if (!this.visible || !this._el) return;

    const stats = renderer ? renderer.stats : { drawCalls: 0, sprites: 0 };
    const ents = scene ? scene.entities.length : 0;
    const qNodes = scene && scene.physics ? scene.physics.quadtree.nodeCount : 0;

    this._el.textContent =
      `SW v${SW.VERSION} | FPS: ${this._fps}\n` +
      `Draws: ${stats.drawCalls} | Sprites: ${stats.sprites}\n` +
      `Entities: ${ents} | QuadNodes: ${qNodes}`;
  }

  dispose() {
    if (this._el && this._el.parentNode) {
      this._el.parentNode.removeChild(this._el);
    }
    this._el = null;
  }
}

/**
 * Integrated 2D Game Scene
 */
class Scene2D extends EventEmitter {
  constructor(options = {}) {
    super();
    this.game = null;
    this.entities = [];
    this.entityMap = new Map();
    this.lights = [];
    this.shadowCasters = [];
    this.tilemaps = [];
    this.particles = [];
    this.trails = [];

    this.camera = new Camera2D(options.width || 800, options.height || 600);
    this.physics = new Physics2D(options.physics);
    this.postProcessor = null;
  }

  add(obj) {
    if (obj instanceof Entity2D) {
      this.entities.push(obj);
      this.entityMap.set(obj.id, obj);
      obj.scene = this;
    } else if (obj instanceof PointLight2D) {
      this.lights.push(obj);
    } else if (obj instanceof ShadowCaster2D) {
      this.shadowCasters.push(obj);
    } else if (obj instanceof Tilemap2D) {
      this.tilemaps.push(obj);
    } else if (obj instanceof Particles2D) {
      this.particles.push(obj);
    } else if (obj instanceof Trail2D) {
      this.trails.push(obj);
    }
    return obj;
  }

  remove(obj) {
    const removeFrom = (arr) => {
      const idx = arr.indexOf(obj);
      if (idx !== -1) arr.splice(idx, 1);
    };
    if (obj instanceof Entity2D) {
      removeFrom(this.entities);
      this.entityMap.delete(obj.id);
      obj.scene = null;
    } else if (obj instanceof PointLight2D) {
      removeFrom(this.lights);
    } else if (obj instanceof ShadowCaster2D) {
      removeFrom(this.shadowCasters);
    } else if (obj instanceof Tilemap2D) {
      removeFrom(this.tilemaps);
    } else if (obj instanceof Particles2D) {
      removeFrom(this.particles);
    } else if (obj instanceof Trail2D) {
      removeFrom(this.trails);
    }
    return this;
  }

  onEnter(game) {
    this.game = game;
    if (game && game.renderer) {
      this.camera.setViewport(game.renderer.width, game.renderer.height);
    }
    this.emit('enter', game);
  }

  onExit() {
    this.emit('exit');
  }

  fixedUpdate(fixedDt) {
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (!e.active) continue;
      if (e.controller) {
        e.controller.update(fixedDt, this.physics, this.tilemaps[0] || null);
      }
    }
    this.physics.step(this.entities, fixedDt);
  }

  update(dt) {
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (!e.active) continue;
      if (!e.parent) e.updateWorldTransform(null);
      e.onUpdate(dt);
    }
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].update(dt);
    }
    for (let i = 0; i < this.trails.length; i++) {
      this.trails[i].update(dt);
    }
    this.camera.update(dt);
    if (this.postProcessor) this.postProcessor.update(dt);
    this.emit('update', dt);
  }

  render(renderer) {
    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.beginCapture();
    }

    renderer.clear();
    renderer.begin(this.camera, this.lights);

    for (let i = 0; i < this.tilemaps.length; i++) {
      this.tilemaps[i].render(renderer, this.camera);
    }
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.active && !e.parent) e.render(renderer);
    }
    for (let i = 0; i < this.trails.length; i++) {
      this.trails[i].render(renderer);
    }
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].render(renderer);
    }

    renderer.end();

    // Real-time 2D Shadow Volumes
    if (this.shadowCasters.length > 0 && this.lights.length > 0) {
      if (!renderer._shadowSystem) {
        renderer._shadowSystem = new ShadowSystem2D(renderer);
      }
      renderer._shadowSystem.renderLightVolumes(this.camera, this.lights, this.shadowCasters);
    }

    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.endCaptureAndPresent();
    }
  }

  dispose() {
    for (let i = 0; i < this.entities.length; i++) this.entities[i].dispose();
    for (let i = 0; i < this.tilemaps.length; i++) this.tilemaps[i].dispose();
    for (let i = 0; i < this.particles.length; i++) this.particles[i].dispose();
    for (let i = 0; i < this.trails.length; i++) this.trails[i].dispose();
    this.entities.length = 0;
    this.entityMap.clear();
    this.lights.length = 0;
    this.shadowCasters.length = 0;
    this.tilemaps.length = 0;
    this.particles.length = 0;
    this.trails.length = 0;
    this.camera.dispose();
    this.physics.dispose();
    if (this.postProcessor) this.postProcessor.dispose();
    super.dispose();
  }
}

/**
 * Main Game Loop, Scene Stack & Auto-Resize Engine
 */
class Game extends EventEmitter {
  constructor(canvas, options = {}) {
    super();
    this.canvas = typeof canvas === 'string' ? document.querySelector(canvas) : canvas;
    this.renderer = new Renderer2D(this.canvas, options);
    this.input = new Input2D(this.canvas);
    this.audio = new Audio2D();
    this.debugHUD = new DebugHUD2D(options.hudContainer);
    this.postProcessor = new PostProcessor2D(this.renderer);

    this.fixedDelta = options.fixedDelta || (1 / 60);
    this.maxFrameDelta = options.maxFrameDelta || 0.1;
    this.autoResize = options.autoResize !== undefined ? options.autoResize : true;

    this._scenes = [];
    this._running = false;
    this._paused = false;
    this._rafId = 0;
    this._lastTime = 0;
    this._accum = 0;

    this._loop = this._tick.bind(this);
    this._onResize = () => {
      if (!this.autoResize || !this.canvas.parentElement) return;
      const w = this.canvas.parentElement.clientWidth || window.innerWidth;
      const h = this.canvas.parentElement.clientHeight || window.innerHeight;
      this.resize(w, h);
    };

    if (this.autoResize && typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize);
    }

    SW._invokePluginHook('onGameInit', this);
  }

  get currentScene() {
    return this._scenes.length > 0 ? this._scenes[this._scenes.length - 1] : null;
  }

  pushScene(scene) {
    scene.postProcessor = scene.postProcessor || this.postProcessor;
    this._scenes.push(scene);
    scene.onEnter(this);
    SW._invokePluginHook('onSceneEnter', scene, this);
    return scene;
  }

  popScene() {
    const old = this._scenes.pop();
    if (old) old.onExit();
    return old;
  }

  replaceScene(scene) {
    while (this._scenes.length > 0) {
      const old = this._scenes.pop();
      old.onExit();
    }
    return this.pushScene(scene);
  }

  resize(width, height) {
    this.renderer.resize(width, height);
    if (this.currentScene) {
      this.currentScene.camera.setViewport(width, height);
    }
    this.emit('resize', width, height);
  }

  start() {
    if (this._running) return this;
    this._running = true;
    this._paused = false;
    this._lastTime = performance.now();
    this._rafId = requestAnimationFrame(this._loop);
    return this;
  }

  stop() {
    this._running = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    return this;
  }

  pause() { this._paused = true; return this; }
  resume() { this._paused = false; this._lastTime = performance.now(); return this; }

  _tick(now) {
    if (!this._running) return;
    this._rafId = requestAnimationFrame(this._loop);

    let dt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    if (dt > this.maxFrameDelta) dt = this.maxFrameDelta;
    if (dt < 0) dt = 0;

    const scene = this.currentScene;
    if (scene && !this._paused) {
      this.input.updateWorldMouse(scene.camera);

      this._accum += dt;
      while (this._accum >= this.fixedDelta) {
        scene.fixedUpdate(this.fixedDelta);
        this._accum -= this.fixedDelta;
      }

      scene.update(dt);
      SW._invokePluginHook('onUpdate', dt, scene);
      scene.render(this.renderer);
      this.debugHUD.update(dt, this.renderer, scene);
      this.input.endFrame();
    }
  }

  dispose() {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
    while (this._scenes.length > 0) {
      const s = this._scenes.pop();
      s.onExit();
      s.dispose();
    }
    this.input.dispose();
    this.audio.dispose();
    this.debugHUD.dispose();
    this.postProcessor.dispose();
    this.renderer.dispose();
    super.dispose();
  }
}

SW.Entity2D = Entity2D;
SW.Input2D = Input2D;
SW.DebugHUD2D = DebugHUD2D;
SW.Scene2D = Scene2D;
SW.Game = Game;

// ============================================================================
// CHAPTER 14: 2D Physical Water & Ripple Simulation (SW.Water2D)
// ============================================================================

const _WATER_VS = `
precision highp float;
attribute vec2 a_pos;
attribute vec2 a_uv;

uniform mat3 u_viewProj;

varying vec2 v_uv;
varying vec2 v_worldPos;

void main() {
  v_uv = a_uv;
  v_worldPos = a_pos;
  vec3 clip = u_viewProj * vec3(a_pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
`;

const _WATER_FS = `
precision highp float;

varying vec2 v_uv;
varying vec2 v_worldPos;

uniform float u_time;
uniform vec4 u_topColor;
uniform vec4 u_bottomColor;
uniform vec4 u_foamColor;
uniform float u_foamThickness;
uniform float u_causticIntensity;
uniform float u_refractionStrength;

void main() {
  // Subtle procedural refraction & caustic shimmer
  float wave1 = sin(v_worldPos.x * 0.06 + u_time * 3.1) * cos(v_worldPos.y * 0.08 - u_time * 2.2);
  float wave2 = sin(v_worldPos.x * 0.13 - u_time * 4.4 + v_worldPos.y * 0.05);
  float shimmer = (wave1 * 0.5 + wave2 * 0.5) * 0.5 + 0.5;

  // Depth gradient (v_uv.y: 0.0 at surface, 1.0 at bottom)
  float depthT = clamp(v_uv.y + wave1 * u_refractionStrength, 0.0, 1.0);
  vec4 waterCol = mix(u_topColor, u_bottomColor, pow(depthT, 0.75));

  // Fresnel surface reflection highlight
  float fresnel = pow(1.0 - clamp(v_uv.y, 0.0, 1.0), 4.0);
  waterCol.rgb += vec3(0.22, 0.34, 0.45) * fresnel;

  // Underwater caustics near surface
  float causticFade = 1.0 - smoothstep(0.0, 0.75, v_uv.y);
  float caustic = pow(shimmer, 3.0) * causticFade * u_causticIntensity;
  waterCol.rgb += vec3(0.35, 0.65, 0.8) * caustic;

  // Surface foam crest line
  float foamMask = 1.0 - smoothstep(0.0, max(u_foamThickness, 0.005), v_uv.y);
  waterCol = mix(waterCol, u_foamColor, foamMask * u_foamColor.a);

  gl_FragColor = waterCol;
}
`;

/**
 * Interactive 2D Physical Water Body (Zero-GC 1D Spring-Grid + Custom GLSL Shader)
 */
class Water2D extends EventEmitter {
  constructor(x, y, width, height, options = {}) {
    super();
    this.x = x;
    this.y = y; // Resting surface Y
    this.width = width;
    this.height = height;
    this.bounds = new AABB2(x, y, x + width, y + height);

    this.segments = options.segments || Math.max(16, Math.min(256, Math.floor(width / 10)));
    this.nodeCount = this.segments + 1;
    this.segmentWidth = width / this.segments;

    // Wave physics parameters
    this.stiffness = options.stiffness !== undefined ? options.stiffness : 160.0;
    this.damping = options.damping !== undefined ? options.damping : 3.2;
    this.spread = options.spread !== undefined ? options.spread : 0.24;
    this.propagationPasses = options.propagationPasses !== undefined ? options.propagationPasses : 4;

    // Buoyancy & fluid drag
    this.buoyancy = options.buoyancy !== undefined ? options.buoyancy : 1.85;
    this.waterDrag = options.waterDrag !== undefined ? options.waterDrag : 4.2;
    this.splashMultiplier = options.splashMultiplier !== undefined ? options.splashMultiplier : 0.35;

    // Visual parameters
    this.topColor = options.topColor || [0.14, 0.58, 0.85, 0.62];
    this.bottomColor = options.bottomColor || [0.03, 0.16, 0.36, 0.86];
    this.foamColor = options.foamColor || [0.88, 0.97, 1.0, 0.92];
    this.foamThickness = options.foamThickness !== undefined ? options.foamThickness : 0.045;
    this.causticIntensity = options.causticIntensity !== undefined ? options.causticIntensity : 0.35;
    this.refractionStrength = options.refractionStrength !== undefined ? options.refractionStrength : 0.03;
    this.ambientWaveAmp = options.ambientWaveAmp !== undefined ? options.ambientWaveAmp : 2.0;
    this.ambientWaveFreq = options.ambientWaveFreq !== undefined ? options.ambientWaveFreq : 2.2;

    this.visible = true;
    this._time = 0;

    // Pre-allocated 1D spring-grid TypedArrays (Zero-GC)
    this._heights = new Float32Array(this.nodeCount);
    this._velocities = new Float32Array(this.nodeCount);
    this._leftDeltas = new Float32Array(this.nodeCount);
    this._rightDeltas = new Float32Array(this.nodeCount);

    // Pre-allocated vertex buffer for TRIANGLE_STRIP: 2 verts/node * 4 floats (x, y, u, v)
    this._vertData = new Float32Array(this.nodeCount * 2 * 4);
    this._gl = null;
    this._vbo = null;
    this._program = null;
    this._locs = null;
  }

  _initGL(gl) {
    if (this._gl === gl && this._program) return;
    this._gl = gl;
    this._program = _createProgram(gl, _WATER_VS, _WATER_FS);
    this._vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._vertData.byteLength, gl.DYNAMIC_DRAW);

    this._locs = {
      a_pos: gl.getAttribLocation(this._program, 'a_pos'),
      a_uv: gl.getAttribLocation(this._program, 'a_uv'),
      u_viewProj: gl.getUniformLocation(this._program, 'u_viewProj'),
      u_time: gl.getUniformLocation(this._program, 'u_time'),
      u_topColor: gl.getUniformLocation(this._program, 'u_topColor'),
      u_bottomColor: gl.getUniformLocation(this._program, 'u_bottomColor'),
      u_foamColor: gl.getUniformLocation(this._program, 'u_foamColor'),
      u_foamThickness: gl.getUniformLocation(this._program, 'u_foamThickness'),
      u_causticIntensity: gl.getUniformLocation(this._program, 'u_causticIntensity'),
      u_refractionStrength: gl.getUniformLocation(this._program, 'u_refractionStrength'),
    };
  }

  getSurfaceYAt(worldX) {
    const localX = SW.clamp(worldX - this.x, 0, this.width);
    const fIdx = localX / this.segmentWidth;
    const i0 = Math.min(this.nodeCount - 1, fIdx | 0);
    const i1 = Math.min(this.nodeCount - 1, i0 + 1);
    const t = fIdx - i0;
    const h = this._heights[i0] + (this._heights[i1] - this._heights[i0]) * t;
    return this.y + h;
  }

  splash(worldX, velocity, radius = 20) {
    if (worldX < this.x - radius || worldX > this.x + this.width + radius) return;
    const centerIdx = Math.round((worldX - this.x) / this.segmentWidth);
    const span = Math.max(1, Math.round(radius / this.segmentWidth));
    const minI = Math.max(0, centerIdx - span);
    const maxI = Math.min(this.nodeCount - 1, centerIdx + span);

    for (let i = minI; i <= maxI; i++) {
      const dist = Math.abs(i - centerIdx) / (span + 1);
      const falloff = Math.cos(dist * SW.HALF_PI);
      this._velocities[i] += velocity * falloff;
    }
    this.emit('splash', worldX, velocity);
  }

  update(dt) {
    this._time += dt;
    const n = this.nodeCount;
    const h = this._heights;
    const v = this._velocities;
    const k = this.stiffness;
    const d = this.damping;

    // 1. Hooke's law spring integration
    for (let i = 0; i < n; i++) {
      const accel = -k * h[i] - d * v[i];
      v[i] += accel * dt;
      h[i] += v[i] * dt;
    }

    // 2. Neighbor wave propagation
    const ld = this._leftDeltas;
    const rd = this._rightDeltas;
    const spread = this.spread;

    for (let pass = 0; pass < this.propagationPasses; pass++) {
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          ld[i] = spread * (h[i] - h[i - 1]);
          v[i - 1] += ld[i];
        }
        if (i < n - 1) {
          rd[i] = spread * (h[i] - h[i + 1]);
          v[i + 1] += rd[i];
        }
      }
      for (let i = 0; i < n; i++) {
        if (i > 0) h[i - 1] += ld[i];
        if (i < n - 1) h[i + 1] += rd[i];
      }
    }

    // Keep endpoints softly anchored
    h[0] *= 0.9;
    h[n - 1] *= 0.9;
  }

  /**
   * Apply Archimedes buoyancy, fluid drag, and auto-splash to Scene2D entities (Zero-GC)
   */
  applyPhysics(entities, gravityY, dt) {
    const minX = this.x;
    const maxX = this.x + this.width;
    const bottomY = this.y + this.height;

    for (let i = 0, len = entities.length; i < len; i++) {
      const ent = entities[i];
      if (!ent.active) continue;
      if (ent.x < minX || ent.x > maxX) {
        ent._swInWater = false;
        continue;
      }

      const col = ent.collider;
      const halfH = col
        ? (col.type === SW.ColliderType.CIRCLE ? col.radius : (col.aabb.maxY - col.aabb.minY) * 0.5)
        : ent.height * 0.5;
      const entTop = ent.y - halfH;
      const entBottom = ent.y + halfH;
      const surfaceY = this.getSurfaceYAt(ent.x);

      const isInWater = entBottom > surfaceY && entTop < bottomY;
      const wasInWater = Boolean(ent._swInWater);

      if (isInWater && !wasInWater) {
        const impactVel = SW.clamp(ent.vy * this.splashMultiplier, -420, 420);
        if (Math.abs(impactVel) > 15) {
          this.splash(ent.x, impactVel, halfH * 1.2);
        }
      } else if (!isInWater && wasInWater) {
        const exitVel = SW.clamp(ent.vy * this.splashMultiplier * 0.7, -300, 300);
        if (Math.abs(exitVel) > 20) {
          this.splash(ent.x, exitVel, halfH);
        }
      }
      ent._swInWater = isInWater;

      if (isInWater && (!col || !col.isStatic)) {
        const entHeight = Math.max(halfH * 2, 1);
        const submerged = SW.clamp((entBottom - surfaceY) / entHeight, 0, 1);

        // Horizontal wake ripple when moving fast near surface
        if (submerged < 0.95 && Math.abs(ent.vx) > 60) {
          this.splash(ent.x, Math.abs(ent.vx) * 0.015, halfH * 0.6);
        }

        // Archimedes buoyancy + fluid drag
        if (!ent.controller) {
          const bScale = ent.buoyancyScale !== undefined ? ent.buoyancyScale : 1.0;
          ent.vy -= gravityY * this.buoyancy * submerged * bScale * dt;
          const drag = Math.max(0, 1 - this.waterDrag * submerged * dt);
          ent.vx *= drag;
          ent.vy *= drag;
          if (ent.angularVelocity) ent.angularVelocity *= drag;
        }
      }
    }
  }

  render(renderer, camera) {
    if (!this.visible) return;
    const gl = renderer.gl;
    this._initGL(gl);

    // Flush active SpriteBatcher2D before switching to custom water shader
    renderer._batcher.flush();

    const n = this.nodeCount;
    const vd = this._vertData;
    const bottomY = this.y + this.height;
    const segW = this.segmentWidth;
    const invSegs = 1 / this.segments;
    const t = this._time;
    const amp = this.ambientWaveAmp;
    const freq = this.ambientWaveFreq;

    for (let i = 0; i < n; i++) {
      const wx = this.x + i * segW;
      const u = i * invSegs;
      const ambient = amp > 0 ? Math.sin(wx * 0.03 + t * freq) * amp : 0;
      const wyTop = this.y + this._heights[i] + ambient;

      const ptr = i * 8;
      // Top surface vertex
      vd[ptr]     = wx;
      vd[ptr + 1] = wyTop;
      vd[ptr + 2] = u;
      vd[ptr + 3] = 0.0;

      // Bottom floor vertex
      vd[ptr + 4] = wx;
      vd[ptr + 5] = bottomY;
      vd[ptr + 6] = u;
      vd[ptr + 7] = 1.0;
    }

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.uniformMatrix3fv(this._locs.u_viewProj, false, camera.viewProjectionMatrix.elements);
    gl.uniform1f(this._locs.u_time, this._time);
    gl.uniform4fv(this._locs.u_topColor, this.topColor);
    gl.uniform4fv(this._locs.u_bottomColor, this.bottomColor);
    gl.uniform4fv(this._locs.u_foamColor, this.foamColor);
    gl.uniform1f(this._locs.u_foamThickness, this.foamThickness);
    gl.uniform1f(this._locs.u_causticIntensity, this.causticIntensity);
    gl.uniform1f(this._locs.u_refractionStrength, this.refractionStrength);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vd);

    gl.enableVertexAttribArray(this._locs.a_pos);
    gl.vertexAttribPointer(this._locs.a_pos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(this._locs.a_uv);
    gl.vertexAttribPointer(this._locs.a_uv, 2, gl.FLOAT, false, 16, 8);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2);

    // Restore Renderer2D main sprite shader & reset batcher blend state
    gl.useProgram(renderer._program);
    renderer._batcher._currentBlend = -1;
  }

  dispose() {
    if (this._gl) {
      if (this._vbo) this._gl.deleteBuffer(this._vbo);
      if (this._program) this._gl.deleteProgram(this._program);
    }
    this._gl = null;
    this._vbo = null;
    this._program = null;
    super.dispose();
  }
}

SW.Water2D = Water2D;


// ============================================================================
// CHAPTER 15: 2D Inverse Kinematics (IKChain2D) & Verlet Rope / SoftBody2D
// ============================================================================

/**
 * 2D Multi-Joint FABRIK Inverse Kinematics with Bend/Pole Hint (Zero-GC)
 */
class IKChain2D {
  constructor(originX = 0, originY = 0, boneLengths = [48, 48]) {
    this.originX = originX;
    this.originY = originY;
    this.count = boneLengths.length;

    // Joint positions: count + 1 points
    this._px = new Float32Array(this.count + 1);
    this._py = new Float32Array(this.count + 1);
    this._lengths = new Float32Array(boneLengths);
    this._angles = new Float32Array(this.count);

    this.totalLength = 0;
    let curX = originX;
    this._px[0] = curX;
    this._py[0] = originY;
    for (let i = 0; i < this.count; i++) {
      this.totalLength += this._lengths[i];
      curX += this._lengths[i];
      this._px[i + 1] = curX;
      this._py[i + 1] = originY;
    }

    // 2D Bend Hint: +1 (clockwise/down) or -1 (counter-clockwise/up), plus optional pole target
    this.bendDirection = 1;
    this.usePole = false;
    this.poleX = 0;
    this.poleY = -100;
  }

  setOrigin(x, y) {
    this.originX = x;
    this.originY = y;
    return this;
  }

  setPole(x, y, enabled = true) {
    this.poleX = x;
    this.poleY = y;
    this.usePole = enabled;
    return this;
  }

  solve(targetX, targetY, iterations = 10, tolerance = 0.25) {
    const n = this.count;
    if (n === 0) return;

    const px = this._px;
    const py = this._py;
    const lengths = this._lengths;
    const ox = this.originX;
    const oy = this.originY;

    const dxRoot = targetX - ox;
    const dyRoot = targetY - oy;
    const distToTarget = Math.hypot(dxRoot, dyRoot);

    // Unreachable target -> fully extend toward target
    if (distToTarget >= this.totalLength - SW.EPSILON) {
      const invD = distToTarget > SW.EPSILON ? 1 / distToTarget : 1;
      const dirX = distToTarget > SW.EPSILON ? dxRoot * invD : 1;
      const dirY = distToTarget > SW.EPSILON ? dyRoot * invD : 0;
      px[0] = ox;
      py[0] = oy;
      for (let i = 0; i < n; i++) {
        px[i + 1] = px[i] + dirX * lengths[i];
        py[i + 1] = py[i] + dirY * lengths[i];
        this._angles[i] = Math.atan2(dirY, dirX);
      }
      return;
    }

    // Apply subtle bend/pole bias to prevent straight-line singularity
    if (n >= 2) {
      const baseAngle = Math.atan2(dyRoot, dxRoot);
      const perpX = -Math.sin(baseAngle);
      const perpY = Math.cos(baseAngle);
      let dirSign = this.bendDirection >= 0 ? 1 : -1;

      if (this.usePole) {
        const toPoleX = this.poleX - ox;
        const toPoleY = this.poleY - oy;
        dirSign = (toPoleX * perpX + toPoleY * perpY) >= 0 ? 1 : -1;
      }

      px[0] = ox;
      py[0] = oy;
      let acc = 0;
      for (let i = 1; i < n; i++) {
        acc += lengths[i - 1];
        const frac = acc / this.totalLength;
        const arch = Math.sin(frac * Math.PI) * 12 * dirSign;
        px[i] = ox + dxRoot * frac + perpX * arch;
        py[i] = oy + dyRoot * frac + perpY * arch;
      }
    }

    // FABRIK iterations (Zero-GC)
    const tolSq = tolerance * tolerance;
    for (let iter = 0; iter < iterations; iter++) {
      // Forward pass (end effector -> target)
      px[n] = targetX;
      py[n] = targetY;
      for (let i = n - 1; i >= 0; i--) {
        const dx = px[i] - px[i + 1];
        const dy = py[i] - py[i + 1];
        const len = Math.hypot(dx, dy) || 1;
        const scale = lengths[i] / len;
        px[i] = px[i + 1] + dx * scale;
        py[i] = py[i + 1] + dy * scale;
      }

      // Backward pass (root -> origin)
      px[0] = ox;
      py[0] = oy;
      for (let i = 0; i < n; i++) {
        const dx = px[i + 1] - px[i];
        const dy = py[i + 1] - py[i];
        const len = Math.hypot(dx, dy) || 1;
        const scale = lengths[i] / len;
        px[i + 1] = px[i] + dx * scale;
        py[i + 1] = py[i] + dy * scale;
      }

      const errX = px[n] - targetX;
      const errY = py[n] - targetY;
      if (errX * errX + errY * errY <= tolSq) break;
    }

    for (let i = 0; i < n; i++) {
      this._angles[i] = Math.atan2(py[i + 1] - py[i], px[i + 1] - px[i]);
    }
  }

  /**
   * Automatically apply solved joint angles onto Skeleton2D Bone2D chain
   */
  applyToSkeleton(skeleton, boneNames) {
    const count = Math.min(this.count, boneNames.length);
    for (let i = 0; i < count; i++) {
      const bone = skeleton.getBone(boneNames[i]);
      if (!bone) continue;
      if (i === 0) {
        bone.x = this.originX;
        bone.y = this.originY;
      }
      const parentWorldRot = bone.parent ? bone.parent.worldRotation : 0;
      bone.rotation = this._angles[i] - parentWorldRot;
      bone.updateWorldTransform(bone.parent ? bone.parent.worldMatrix : null);
    }
    return this;
  }

  debugDraw(graphics, jointColor = SW.packColor(1, 0.9, 0.2, 1), boneColor = SW.packColor(0.2, 0.9, 1, 1)) {
    for (let i = 0; i < this.count; i++) {
      graphics.drawLine(this._px[i], this._py[i], this._px[i + 1], this._py[i + 1], 3, boneColor);
    }
    for (let i = 0; i <= this.count; i++) {
      graphics.fillCircle(this._px[i], this._py[i], 4, 10, jointColor);
    }
  }
}

/**
 * Verlet Integration Rope / Chain / Bridge (Zero-GC)
 */
class VerletRope2D {
  constructor(startX, startY, endX, endY, segments = 16, options = {}) {
    this.segments = segments;
    this.nodeCount = segments + 1;

    const totalDist = Math.hypot(endX - startX, endY - startY);
    this.segmentLength = options.segmentLength !== undefined ? options.segmentLength : (totalDist / segments);

    this.gravityX = options.gravityX || 0;
    this.gravityY = options.gravityY !== undefined ? options.gravityY : 980;
    this.damping = options.damping !== undefined ? options.damping : 0.985;
    this.iterations = options.iterations !== undefined ? options.iterations : 8;

    // Wind sway
    this.windX = options.windX || 0;
    this.windTurbulence = options.windTurbulence || 0;
    this.windFreq = options.windFreq || 2.5;

    // Breaking tension threshold (0 = unbreakable)
    this.breakRatio = options.breakRatio || 0;

    // Visuals
    this.width = options.width || 6;
    this.texture = options.texture || null;
    this.color = options.color || [0.76, 0.62, 0.42, 1.0];
    this.blendMode = SW.BlendMode.NORMAL;
    this.visible = true;
    this._time = 0;

    this._x = new Float32Array(this.nodeCount);
    this._y = new Float32Array(this.nodeCount);
    this._oldX = new Float32Array(this.nodeCount);
    this._oldY = new Float32Array(this.nodeCount);
    this._pinned = new Uint8Array(this.nodeCount);
    this._broken = new Uint8Array(this.segments); // 1 if segment i->i+1 is snapped

    for (let i = 0; i < this.nodeCount; i++) {
      const t = i / segments;
      const px = SW.lerp(startX, endX, t);
      const py = SW.lerp(startY, endY, t);
      this._x[i] = px;
      this._y[i] = py;
      this._oldX[i] = px;
      this._oldY[i] = py;
    }

    if (options.pinStart !== false) this._pinned[0] = 1;
    if (options.pinEnd) this._pinned[this.nodeCount - 1] = 1;
  }

  pin(index, x = this._x[index], y = this._y[index]) {
    if (index < 0 || index >= this.nodeCount) return this;
    this._pinned[index] = 1;
    this._x[index] = x;
    this._y[index] = y;
    this._oldX[index] = x;
    this._oldY[index] = y;
    return this;
  }

  unpin(index) {
    if (index >= 0 && index < this.nodeCount) this._pinned[index] = 0;
    return this;
  }

  update(dt) {
    this._time += dt;
    const n = this.nodeCount;
    const x = this._x;
    const y = this._y;
    const ox = this._oldX;
    const oy = this._oldY;
    const pinned = this._pinned;
    const damp = this.damping;
    const dtSq = dt * dt;

    // 1. Verlet integration
    for (let i = 0; i < n; i++) {
      if (pinned[i]) continue;
      const vx = (x[i] - ox[i]) * damp;
      const vy = (y[i] - oy[i]) * damp;
      ox[i] = x[i];
      oy[i] = y[i];

      const wind = this.windX + (this.windTurbulence !== 0
        ? Math.sin(this._time * this.windFreq + i * 0.45) * this.windTurbulence
        : 0);

      x[i] += vx + (this.gravityX + wind) * dtSq;
      y[i] += vy + this.gravityY * dtSq;
    }

    // 2. Distance constraints
    const segLen = this.segmentLength;
    const segs = this.segments;
    const broken = this._broken;
    const maxAllowed = this.breakRatio > 0 ? segLen * this.breakRatio : Infinity;

    for (let iter = 0; iter < this.iterations; iter++) {
      for (let i = 0; i < segs; i++) {
        if (broken[i]) continue;
        const dx = x[i + 1] - x[i];
        const dy = y[i + 1] - y[i];
        const dist = Math.hypot(dx, dy);
        if (dist < SW.EPSILON) continue;

        if (dist > maxAllowed) {
          broken[i] = 1;
          continue;
        }

        const diff = (dist - segLen) / dist;
        const pA = pinned[i];
        const pB = pinned[i + 1];

        if (!pA && !pB) {
          const hx = dx * 0.5 * diff;
          const hy = dy * 0.5 * diff;
          x[i] += hx;
          y[i] += hy;
          x[i + 1] -= hx;
          y[i + 1] -= hy;
        } else if (pA && !pB) {
          x[i + 1] -= dx * diff;
          y[i + 1] -= dy * diff;
        } else if (!pA && pB) {
          x[i] += dx * diff;
          y[i] += dy * diff;
        }
      }
    }
  }

  render(renderer) {
    if (!this.visible) return;
    const batch = renderer._batcher;
    const col = SW.packColor(this.color[0], this.color[1], this.color[2], this.color[3]);
    const hw = this.width * 0.5;
    const x = this._x;
    const y = this._y;
    const broken = this._broken;

    for (let i = 0; i < this.segments; i++) {
      if (broken[i]) continue;
      const x0 = x[i], y0 = y[i];
      const x1 = x[i + 1], y1 = y[i + 1];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < SW.EPSILON) continue;

      if (this.texture) {
        const angle = Math.atan2(dy, dx);
        batch.drawQuad(
          x0, y0, len, this.width,
          angle, 1, 1, 0, 0.5,
          0, 0, 1, 1,
          col, this.texture, null, this.blendMode, false
        );
      } else {
        const nx = (-dy / len) * hw;
        const ny = (dx / len) * hw;
        batch.drawTriangle(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, col, col, col, this.blendMode, false);
        batch.drawTriangle(x0 + nx, y0 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, col, col, col, this.blendMode, false);
      }
    }
  }

  dispose() {
    this.texture = null;
  }
}

/**
 * 2D Pressure-Preserving Jelly / Slime Soft-Body (Zero-GC Verlet + Area Pressure)
 */
class SoftBody2D {
  constructor(centerX, centerY, radius = 40, pointCount = 14, options = {}) {
    this.pointCount = Math.max(6, pointCount);
    this.radius = radius;
    this.gravityX = options.gravityX || 0;
    this.gravityY = options.gravityY !== undefined ? options.gravityY : 980;
    this.damping = options.damping !== undefined ? options.damping : 0.985;
    this.pressure = options.pressure !== undefined ? options.pressure : 1.05;
    this.stiffness = options.stiffness !== undefined ? options.stiffness : 0.65;
    this.iterations = options.iterations !== undefined ? options.iterations : 6;
    this.bounds = options.bounds || null; // Optional AABB2 floor/walls
    this.restitution = options.restitution !== undefined ? options.restitution : 0.45;

    this.color = options.color || [0.3, 0.95, 0.55, 0.85];
    this.rimColor = options.rimColor || [0.75, 1.0, 0.85, 0.95];
    this.blendMode = SW.BlendMode.NORMAL;
    this.visible = true;

    const n = this.pointCount;
    this._x = new Float32Array(n);
    this._y = new Float32Array(n);
    this._oldX = new Float32Array(n);
    this._oldY = new Float32Array(n);
    this._nx = new Float32Array(n);
    this._ny = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const a = (i / n) * SW.TWO_PI;
      const px = centerX + Math.cos(a) * radius;
      const py = centerY + Math.sin(a) * radius;
      this._x[i] = px;
      this._y[i] = py;
      this._oldX[i] = px;
      this._oldY[i] = py;
    }

    // Perimeter chord length & opposite diameter chord
    this.edgeLength = 2 * radius * Math.sin(Math.PI / n);
    this.diameterLength = 2 * radius;
    this.targetArea = this._computeSignedArea();
  }

  _computeSignedArea() {
    const n = this.pointCount;
    const x = this._x;
    const y = this._y;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += x[i] * y[j] - x[j] * y[i];
    }
    return Math.abs(area) * 0.5;
  }

  addImpulse(ix, iy) {
    for (let i = 0; i < this.pointCount; i++) {
      this._oldX[i] -= ix;
      this._oldY[i] -= iy;
    }
  }

  update(dt, physics = null) {
    const n = this.pointCount;
    const x = this._x;
    const y = this._y;
    const ox = this._oldX;
    const oy = this._oldY;
    const damp = this.damping;
    const dtSq = dt * dt;

    // 1. Verlet integration
    for (let i = 0; i < n; i++) {
      const vx = (x[i] - ox[i]) * damp;
      const vy = (y[i] - oy[i]) * damp;
      ox[i] = x[i];
      oy[i] = y[i];
      x[i] += vx + this.gravityX * dtSq;
      y[i] += vy + this.gravityY * dtSq;
    }

    // 2. Constraints + Gas Pressure + World Bounds
    const halfN = (n / 2) | 0;
    for (let iter = 0; iter < this.iterations; iter++) {
      // Perimeter springs
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const dist = Math.hypot(dx, dy) || 1;
        const diff = ((dist - this.edgeLength) / dist) * 0.5 * this.stiffness;
        x[i] += dx * diff;
        y[i] += dy * diff;
        x[j] -= dx * diff;
        y[j] -= dy * diff;
      }

      // Cross-diameter structural springs to keep shape cohesive
      for (let i = 0; i < halfN; i++) {
        const j = (i + halfN) % n;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const dist = Math.hypot(dx, dy) || 1;
        const diff = ((dist - this.diameterLength) / dist) * 0.12 * this.stiffness;
        x[i] += dx * diff;
        y[i] += dy * diff;
        x[j] -= dx * diff;
        y[j] -= dy * diff;
      }

      // 2D Area / Gas Pressure Force
      const currentArea = Math.max(this._computeSignedArea(), 1);
      const areaDiff = (this.targetArea * this.pressure - currentArea) / (n * this.radius);
      const pressurePush = SW.clamp(areaDiff * 0.25, -4, 4);

      for (let i = 0; i < n; i++) {
        const prev = (i - 1 + n) % n;
        const next = (i + 1) % n;
        const tx = x[next] - x[prev];
        const ty = y[next] - y[prev];
        const tLen = Math.hypot(tx, ty) || 1;
        // Outward normal for CCW ring in Y-down
        const nx = ty / tLen;
        const ny = -tx / tLen;
        x[i] += nx * pressurePush;
        y[i] += ny * pressurePush;
      }

      // Bounds collision
      if (this.bounds) {
        const b = this.bounds;
        for (let i = 0; i < n; i++) {
          if (x[i] < b.minX) { x[i] = b.minX; ox[i] = x[i] + (x[i] - ox[i]) * this.restitution; }
          else if (x[i] > b.maxX) { x[i] = b.maxX; ox[i] = x[i] + (x[i] - ox[i]) * this.restitution; }
          if (y[i] < b.minY) { y[i] = b.minY; oy[i] = y[i] + (y[i] - oy[i]) * this.restitution; }
          else if (y[i] > b.maxY) {
            y[i] = b.maxY;
            // Ground friction
            ox[i] = SW.lerp(ox[i], x[i], 0.15);
          }
        }
      }
    }
    void physics;
  }

  getCenter(outVec2 = Vector2._s1) {
    let sx = 0, sy = 0;
    const n = this.pointCount;
    for (let i = 0; i < n; i++) {
      sx += this._x[i];
      sy += this._y[i];
    }
    return outVec2.set(sx / n, sy / n);
  }

  render(renderer) {
    if (!this.visible) return;
    const batch = renderer._batcher;
    const n = this.pointCount;
    const center = this.getCenter(Vector2._s1);
    const fillCol = SW.packColor(this.color[0], this.color[1], this.color[2], this.color[3]);
    const rimCol = SW.packColor(this.rimColor[0], this.rimColor[1], this.rimColor[2], this.rimColor[3]);

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      batch.drawTriangle(
        center.x, center.y,
        this._x[i], this._y[i],
        this._x[j], this._y[j],
        fillCol, rimCol, rimCol,
        this.blendMode, false
      );
    }
  }

  dispose() {}
}

SW.IKChain2D = IKChain2D;
SW.VerletRope2D = VerletRope2D;
SW.SoftBody2D = SoftBody2D;

// --- Scene2D Lifecycle Hooks for Chapters 14 & 15 ---
(function _hookSceneCh14_15() {
  const _origAdd = Scene2D.prototype.add;
  const _origRemove = Scene2D.prototype.remove;
  const _origFixedUpdate = Scene2D.prototype.fixedUpdate;
  const _origUpdate = Scene2D.prototype.update;
  const _origRender = Scene2D.prototype.render;
  const _origDispose = Scene2D.prototype.dispose;

  function _ensureExtraLists(scene) {
    if (!scene._waters) scene._waters = [];
    if (!scene._ropes) scene._ropes = [];
    if (!scene._softBodies) scene._softBodies = [];
  }

  Scene2D.prototype.add = function (obj) {
    _ensureExtraLists(this);
    if (obj instanceof Water2D) { this._waters.push(obj); return obj; }
    if (obj instanceof VerletRope2D) { this._ropes.push(obj); return obj; }
    if (obj instanceof SoftBody2D) { this._softBodies.push(obj); return obj; }
    return _origAdd.call(this, obj);
  };

  Scene2D.prototype.remove = function (obj) {
    _ensureExtraLists(this);
    const del = (arr) => { const idx = arr.indexOf(obj); if (idx !== -1) arr.splice(idx, 1); };
    if (obj instanceof Water2D) { del(this._waters); return this; }
    if (obj instanceof VerletRope2D) { del(this._ropes); return this; }
    if (obj instanceof SoftBody2D) { del(this._softBodies); return this; }
    return _origRemove.call(this, obj);
  };

  Scene2D.prototype.fixedUpdate = function (fixedDt) {
    _origFixedUpdate.call(this, fixedDt);
    if (this._waters) {
      for (let i = 0; i < this._waters.length; i++) {
        this._waters[i].applyPhysics(this.entities, this.physics.gravityY, fixedDt);
      }
    }
    if (this._ropes) {
      for (let i = 0; i < this._ropes.length; i++) this._ropes[i].update(fixedDt);
    }
    if (this._softBodies) {
      for (let i = 0; i < this._softBodies.length; i++) this._softBodies[i].update(fixedDt, this.physics);
    }
  };

  Scene2D.prototype.update = function (dt) {
    _origUpdate.call(this, dt);
    if (this._waters) {
      for (let i = 0; i < this._waters.length; i++) this._waters[i].update(dt);
    }
  };

  Scene2D.prototype.render = function (renderer) {
    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.beginCapture();
    }

    renderer.clear();
    renderer.begin(this.camera, this.lights);

    for (let i = 0; i < this.tilemaps.length; i++) this.tilemaps[i].render(renderer, this.camera);
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.active && !e.parent) e.render(renderer);
    }
    if (this._ropes) {
      for (let i = 0; i < this._ropes.length; i++) this._ropes[i].render(renderer);
    }
    if (this._softBodies) {
      for (let i = 0; i < this._softBodies.length; i++) this._softBodies[i].render(renderer);
    }
    for (let i = 0; i < this.trails.length; i++) this.trails[i].render(renderer);
    for (let i = 0; i < this.particles.length; i++) this.particles[i].render(renderer);

    // Water renders after world entities for natural foreground blending
    if (this._waters) {
      for (let i = 0; i < this._waters.length; i++) {
        this._waters[i].render(renderer, this.camera);
      }
    }

    renderer.end();

    if (this.shadowCasters.length > 0 && this.lights.length > 0) {
      if (!renderer._shadowSystem) renderer._shadowSystem = new ShadowSystem2D(renderer);
      renderer._shadowSystem.renderLightVolumes(this.camera, this.lights, this.shadowCasters);
    }

    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.endCaptureAndPresent();
    }
  };

  Scene2D.prototype.dispose = function () {
    if (this._waters) { for (let i = 0; i < this._waters.length; i++) this._waters[i].dispose(); this._waters.length = 0; }
    if (this._ropes) { for (let i = 0; i < this._ropes.length; i++) this._ropes[i].dispose(); this._ropes.length = 0; }
    if (this._softBodies) { for (let i = 0; i < this._softBodies.length; i++) this._softBodies[i].dispose(); this._softBodies.length = 0; }
    _origDispose.call(this);
  };
  void _origRender;
})();

// ============================================================================
// CHAPTER 16: 2D Parallax Background & Procedural Weather System
// ============================================================================

/**
 * Infinite Multi-Layer 2D Parallax Scrolling Background (Zero-GC)
 */
class ParallaxBackground2D {
  constructor() {
    this.layers = [];
    this.visible = true;
    this._camBounds = new AABB2();
  }

  addLayer(texture, options = {}) {
    const layer = {
      texture,
      scrollFactorX: options.scrollFactorX !== undefined ? options.scrollFactorX : 0.5,
      scrollFactorY: options.scrollFactorY !== undefined ? options.scrollFactorY : 0.5,
      autoScrollX: options.autoScrollX || 0,
      autoScrollY: options.autoScrollY || 0,
      offsetX: options.offsetX || 0,
      offsetY: options.offsetY || 0,
      scaleX: options.scaleX !== undefined ? options.scaleX : 1,
      scaleY: options.scaleY !== undefined ? options.scaleY : 1,
      repeatX: options.repeatX !== undefined ? options.repeatX : true,
      repeatY: options.repeatY !== undefined ? options.repeatY : false,
      r: options.r !== undefined ? options.r : 1,
      g: options.g !== undefined ? options.g : 1,
      b: options.b !== undefined ? options.b : 1,
      alpha: options.alpha !== undefined ? options.alpha : 1,
      blendMode: options.blendMode !== undefined ? options.blendMode : SW.BlendMode.NORMAL,
      _autoOffsetX: 0,
      _autoOffsetY: 0,
    };
    this.layers.push(layer);
    return layer;
  }

  update(dt) {
    for (let i = 0, len = this.layers.length; i < len; i++) {
      const l = this.layers[i];
      l._autoOffsetX += l.autoScrollX * dt;
      l._autoOffsetY += l.autoScrollY * dt;
    }
  }

  render(renderer, camera) {
    if (!this.visible || this.layers.length === 0) return;
    camera.getWorldBounds(this._camBounds);
    const cb = this._camBounds;
    const batch = renderer._batcher;

    for (let i = 0, len = this.layers.length; i < len; i++) {
      const l = this.layers[i];
      const tex = l.texture;
      if (!tex || l.alpha <= 0) continue;

      const tileW = Math.max(1, tex.width * l.scaleX);
      const tileH = Math.max(1, tex.height * l.scaleY);
      const packed = SW.packColor(l.r, l.g, l.b, l.alpha);

      // Anchor layer position relative to camera parallax
      const baseOriginX = camera.x * (1 - l.scrollFactorX) + l.offsetX + l._autoOffsetX;
      const baseOriginY = camera.y * (1 - l.scrollFactorY) + l.offsetY + l._autoOffsetY;

      let startX = baseOriginX;
      let endX = baseOriginX;
      if (l.repeatX) {
        const minShift = Math.floor((cb.minX - baseOriginX) / tileW);
        const maxShift = Math.floor((cb.maxX - baseOriginX) / tileW);
        startX = baseOriginX + minShift * tileW;
        endX = baseOriginX + maxShift * tileW;
      }

      let startY = baseOriginY;
      let endY = baseOriginY;
      if (l.repeatY) {
        const minShiftY = Math.floor((cb.minY - baseOriginY) / tileH);
        const maxShiftY = Math.floor((cb.maxY - baseOriginY) / tileH);
        startY = baseOriginY + minShiftY * tileH;
        endY = baseOriginY + maxShiftY * tileH;
      }

      for (let py = startY; py <= endY + 0.5; py += tileH) {
        for (let px = startX; px <= endX + 0.5; px += tileW) {
          batch.drawQuad(
            px, py, tileW, tileH,
            0, 1, 1, 0, 0,
            0, 0, 1, 1,
            packed, tex, null, l.blendMode, false
          );
          if (!l.repeatX) break;
        }
        if (!l.repeatY) break;
      }
    }
  }

  dispose() {
    this.layers.length = 0;
  }
}

/**
 * Zero-GC Procedural Weather System (Rain, Snow, Sakura, Sandstorm, Lightning)
 */
class Weather2D {
  constructor(maxParticles = 600) {
    this.maxParticles = maxParticles;
    this.type = 'none'; // 'none' | 'rain' | 'snow' | 'sakura' | 'sandstorm'
    this.intensity = 1.0; // 0..1 active density
    this.windX = -80;
    this.groundY = Infinity; // Optional ground Y for rain splashes
    this.visible = true;

    this._time = 0;
    this._x = new Float32Array(maxParticles);
    this._y = new Float32Array(maxParticles);
    this._vx = new Float32Array(maxParticles);
    this._vy = new Float32Array(maxParticles);
    this._size = new Float32Array(maxParticles);
    this._phase = new Float32Array(maxParticles);
    this._rot = new Float32Array(maxParticles);
    this._initialized = false;

    // Splash ring buffer for rain
    this._splashMax = 64;
    this._splashX = new Float32Array(this._splashMax);
    this._splashY = new Float32Array(this._splashMax);
    this._splashLife = new Float32Array(this._splashMax);
    this._splashHead = 0;

    // Lightning state
    this._flashAlpha = 0;
    this._boltTimer = 0;
    this._boltCoords = new Float32Array(32); // 16 points (x, y)
    this._boltCount = 0;

    this._camBounds = new AABB2();
    this._whiteTex = Texture2D.createWhite({ filter: SW.FilterMode.NEAREST });
  }

  setWeather(type, intensity = 1.0, windX = null) {
    this.type = type;
    this.intensity = SW.clamp(intensity, 0, 1);
    if (windX !== null) {
      this.windX = windX;
    } else if (type === 'rain') {
      this.windX = -110;
    } else if (type === 'snow') {
      this.windX = -25;
    } else if (type === 'sakura') {
      this.windX = -65;
    } else if (type === 'sandstorm') {
      this.windX = -650;
    }
    this._initialized = false;
    return this;
  }

  triggerLightning(camera, strength = 0.85) {
    this._flashAlpha = strength;
    this._boltTimer = 0.22;
    camera.getWorldBounds(this._camBounds);
    const cb = this._camBounds;

    let bx = cb.minX + Math.random() * cb.width;
    let by = cb.minY;
    const stepY = cb.height / 12;
    this._boltCount = 12;
    for (let i = 0; i < 12; i++) {
      this._boltCoords[i * 2] = bx;
      this._boltCoords[i * 2 + 1] = by;
      bx += (Math.random() - 0.5) * 70;
      by += stepY;
    }
    return this;
  }

  _initParticles(cb) {
    const w = Math.max(100, cb.width);
    const h = Math.max(100, cb.height);
    for (let i = 0; i < this.maxParticles; i++) {
      this._x[i] = cb.minX + Math.random() * w;
      this._y[i] = cb.minY + Math.random() * h;
      this._phase[i] = Math.random() * SW.TWO_PI;
      this._rot[i] = Math.random() * SW.TWO_PI;

      if (this.type === 'rain') {
        this._vy[i] = 650 + Math.random() * 250;
        this._vx[i] = this.windX + (Math.random() - 0.5) * 30;
        this._size[i] = 14 + Math.random() * 10;
      } else if (this.type === 'snow') {
        this._vy[i] = 55 + Math.random() * 55;
        this._vx[i] = this.windX;
        this._size[i] = 3 + Math.random() * 4;
      } else if (this.type === 'sakura') {
        this._vy[i] = 45 + Math.random() * 45;
        this._vx[i] = this.windX;
        this._size[i] = 5 + Math.random() * 4;
      } else if (this.type === 'sandstorm') {
        this._vy[i] = 20 + Math.random() * 40;
        this._vx[i] = this.windX - Math.random() * 200;
        this._size[i] = 2 + Math.random() * 3;
      }
    }
    this._initialized = true;
  }

  _spawnSplash(x, y) {
    const idx = this._splashHead;
    this._splashX[idx] = x;
    this._splashY[idx] = y;
    this._splashLife[idx] = 0.2;
    this._splashHead = (idx + 1) % this._splashMax;
  }

  update(dt, camera) {
    this._time += dt;
    if (this._flashAlpha > 0) this._flashAlpha = Math.max(0, this._flashAlpha - dt * 3.2);
    if (this._boltTimer > 0) this._boltTimer = Math.max(0, this._boltTimer - dt);

    for (let i = 0; i < this._splashMax; i++) {
      if (this._splashLife[i] > 0) this._splashLife[i] -= dt;
    }

    if (this.type === 'none' || this.intensity <= 0) return;

    camera.getWorldBounds(this._camBounds);
    const cb = this._camBounds;
    if (!this._initialized) this._initParticles(cb);

    const active = Math.floor(this.maxParticles * this.intensity);
    const pad = 40;
    const minX = cb.minX - pad;
    const maxX = cb.maxX + pad;
    const minY = cb.minY - pad;
    const maxY = cb.maxY + pad;
    const spanX = maxX - minX;
    const spanY = maxY - minY;

    for (let i = 0; i < active; i++) {
      let sway = 0;
      if (this.type === 'snow' || this.type === 'sakura') {
        sway = Math.sin(this._time * 2.4 + this._phase[i]) * 42;
        this._rot[i] += dt * (this.type === 'sakura' ? 3.2 : 1.0);
      }

      this._x[i] += (this._vx[i] + sway) * dt;
      this._y[i] += this._vy[i] * dt;

      if (this.type === 'rain' && this._y[i] >= this.groundY) {
        this._spawnSplash(this._x[i], this.groundY);
        this._y[i] = minY;
        this._x[i] = minX + Math.random() * spanX;
        continue;
      }

      // Wrap around camera viewport
      if (this._x[i] < minX) this._x[i] += spanX;
      else if (this._x[i] > maxX) this._x[i] -= spanX;
      if (this._y[i] > maxY) {
        this._y[i] = minY;
        this._x[i] = minX + Math.random() * spanX;
      }
    }
  }

  render(renderer, camera) {
    if (!this.visible) return;
    const batch = renderer._batcher;

    if (this.type !== 'none' && this.intensity > 0) {
      const active = Math.floor(this.maxParticles * this.intensity);
      if (this.type === 'rain') {
        const col = SW.packColor(0.65, 0.82, 1.0, 0.55);
        const angle = Math.atan2(650, this.windX) - SW.HALF_PI;
        for (let i = 0; i < active; i++) {
          batch.drawQuad(
            this._x[i], this._y[i], 2, this._size[i],
            angle, 1, 1, 0.5, 0.5,
            0, 0, 1, 1, col, this._whiteTex, null, SW.BlendMode.ADDITIVE, false
          );
        }
        // Rain splashes
        const sCol = SW.packColor(0.75, 0.9, 1.0, 0.65);
        for (let i = 0; i < this._splashMax; i++) {
          if (this._splashLife[i] <= 0) continue;
          const r = (0.2 - this._splashLife[i]) * 45;
          batch.drawQuad(
            this._splashX[i], this._splashY[i], r, 2,
            0, 1, 1, 0.5, 0.5,
            0, 0, 1, 1, sCol, this._whiteTex, null, SW.BlendMode.ADDITIVE, false
          );
        }
      } else if (this.type === 'snow') {
        const col = SW.packColor(0.95, 0.98, 1.0, 0.85);
        for (let i = 0; i < active; i++) {
          batch.drawQuad(
            this._x[i], this._y[i], this._size[i], this._size[i],
            this._rot[i], 1, 1, 0.5, 0.5,
            0, 0, 1, 1, col, this._whiteTex, null, SW.BlendMode.NORMAL, false
          );
        }
      } else if (this.type === 'sakura') {
        const col = SW.packColor(1.0, 0.68, 0.82, 0.9);
        for (let i = 0; i < active; i++) {
          batch.drawQuad(
            this._x[i], this._y[i], this._size[i] * 1.4, this._size[i] * 0.7,
            this._rot[i], 1, 1, 0.5, 0.5,
            0, 0, 1, 1, col, this._whiteTex, null, SW.BlendMode.NORMAL, false
          );
        }
      } else if (this.type === 'sandstorm') {
        const col = SW.packColor(0.85, 0.72, 0.48, 0.45);
        for (let i = 0; i < active; i++) {
          batch.drawQuad(
            this._x[i], this._y[i], this._size[i] * 4, this._size[i],
            0, 1, 1, 0.5, 0.5,
            0, 0, 1, 1, col, this._whiteTex, null, SW.BlendMode.NORMAL, false
          );
        }
      }
    }

    // Lightning bolt vector & screen flash
    if (this._boltTimer > 0 && this._boltCount >= 2) {
      const boltCol = SW.packColor(0.85, 0.94, 1.0, SW.clamp(this._boltTimer * 5, 0, 1));
      for (let i = 0; i < this._boltCount - 1; i++) {
        renderer.graphics.drawLine(
          this._boltCoords[i * 2], this._boltCoords[i * 2 + 1],
          this._boltCoords[(i + 1) * 2], this._boltCoords[(i + 1) * 2 + 1],
          4, boltCol
        );
      }
    }

    if (this._flashAlpha > 0.005) {
      camera.getWorldBounds(this._camBounds);
      const cb = this._camBounds;
      const fCol = SW.packColor(0.9, 0.96, 1.0, this._flashAlpha);
      batch.drawQuad(
        cb.minX, cb.minY, cb.width, cb.height,
        0, 1, 1, 0, 0,
        0, 0, 1, 1, fCol, this._whiteTex, null, SW.BlendMode.ADDITIVE, false
      );
    }
  }

  dispose() {
    if (this._whiteTex) {
      this._whiteTex.dispose();
      this._whiteTex = null;
    }
  }
}

SW.ParallaxBackground2D = ParallaxBackground2D;
SW.Weather2D = Weather2D;


// ============================================================================
// CHAPTER 17: 2D Pixel Destructible Terrain (SW.DestructibleTerrain2D)
// ============================================================================

/**
 * Worms / Noita Style Real-Time Pixel-Destructible 2D Terrain (Zero-GC Queries)
 */
class DestructibleTerrain2D {
  constructor(x = 0, y = 0, width = 800, height = 400, pixelScale = 1) {
    this.x = x;
    this.y = y;
    this.pixelScale = Math.max(1, pixelScale);
    this.pixelWidth = Math.max(1, (width / this.pixelScale) | 0);
    this.pixelHeight = Math.max(1, (height / this.pixelScale) | 0);
    this.width = this.pixelWidth * this.pixelScale;
    this.height = this.pixelHeight * this.pixelScale;

    // 1 = solid, 0 = empty
    this.mask = new Uint8Array(this.pixelWidth * this.pixelHeight);

    this.canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.ctx = null;
    if (this.canvas) {
      this.canvas.width = this.pixelWidth;
      this.canvas.height = this.pixelHeight;
      this.ctx = this.canvas.getContext('2d');
    }

    this.texture = this.canvas
      ? Texture2D.fromCanvas(this.canvas, { filter: SW.FilterMode.NEAREST })
      : Texture2D.createWhite({ filter: SW.FilterMode.NEAREST });
    this._dirty = false;
    this.visible = true;
    this.receiveLight = true;
  }

  generateHills(baseYRatio = 0.55, amplitude = 50, topColor = '#46c45a', bodyColor = '#6b472b') {
    const pw = this.pixelWidth;
    const ph = this.pixelHeight;
    const basePy = ph * baseYRatio;

    if (this.ctx) {
      this.ctx.clearRect(0, 0, pw, ph);
    }

    for (let px = 0; px < pw; px++) {
      const surfacePy = Math.floor(
        basePy + Math.sin(px * 0.018) * amplitude + Math.cos(px * 0.045) * (amplitude * 0.35)
      );
      for (let py = 0; py < ph; py++) {
        const solid = py >= surfacePy ? 1 : 0;
        this.mask[py * pw + px] = solid;
      }
      if (this.ctx && surfacePy < ph) {
        const topH = Math.min(6, ph - surfacePy);
        this.ctx.fillStyle = topColor;
        this.ctx.fillRect(px, Math.max(0, surfacePy), 1, topH);
        if (surfacePy + topH < ph) {
          this.ctx.fillStyle = bodyColor;
          this.ctx.fillRect(px, surfacePy + topH, 1, ph - (surfacePy + topH));
        }
      }
    }

    this._dirty = true;
    return this;
  }

  loadFromImage(imgOrCanvas) {
    if (!this.ctx) return this;
    this.ctx.clearRect(0, 0, this.pixelWidth, this.pixelHeight);
    this.ctx.drawImage(imgOrCanvas, 0, 0, this.pixelWidth, this.pixelHeight);
    const imgData = this.ctx.getImageData(0, 0, this.pixelWidth, this.pixelHeight).data;
    for (let i = 0, n = this.mask.length; i < n; i++) {
      this.mask[i] = imgData[i * 4 + 3] > 16 ? 1 : 0;
    }
    this._dirty = true;
    return this;
  }

  carveCircle(worldX, worldY, radius) {
    const cx = ((worldX - this.x) / this.pixelScale) | 0;
    const cy = ((worldY - this.y) / this.pixelScale) | 0;
    const r = Math.ceil(radius / this.pixelScale);
    const rSq = r * r;

    const minX = Math.max(0, cx - r);
    const maxX = Math.min(this.pixelWidth - 1, cx + r);
    const minY = Math.max(0, cy - r);
    const maxY = Math.min(this.pixelHeight - 1, cy + r);
    if (minX > maxX || minY > maxY) return false;

    const pw = this.pixelWidth;
    let carved = false;
    for (let py = minY; py <= maxY; py++) {
      const dy = py - cy;
      const row = py * pw;
      for (let px = minX; px <= maxX; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= rSq && this.mask[row + px] !== 0) {
          this.mask[row + px] = 0;
          carved = true;
        }
      }
    }

    if (carved && this.ctx) {
      this.ctx.save();
      this.ctx.globalCompositeOperation = 'destination-out';
      this.ctx.beginPath();
      this.ctx.arc(cx, cy, r, 0, SW.TWO_PI);
      this.ctx.fill();
      this.ctx.restore();
      this._dirty = true;
    }
    return carved;
  }

  fillCircle(worldX, worldY, radius, fillStyle = '#7c5c3e') {
    const cx = ((worldX - this.x) / this.pixelScale) | 0;
    const cy = ((worldY - this.y) / this.pixelScale) | 0;
    const r = Math.ceil(radius / this.pixelScale);
    const rSq = r * r;

    const minX = Math.max(0, cx - r);
    const maxX = Math.min(this.pixelWidth - 1, cx + r);
    const minY = Math.max(0, cy - r);
    const maxY = Math.min(this.pixelHeight - 1, cy + r);
    if (minX > maxX || minY > maxY) return;

    const pw = this.pixelWidth;
    for (let py = minY; py <= maxY; py++) {
      const dy = py - cy;
      const row = py * pw;
      for (let px = minX; px <= maxX; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= rSq) {
          this.mask[row + px] = 1;
        }
      }
    }

    if (this.ctx) {
      this.ctx.fillStyle = fillStyle;
      this.ctx.beginPath();
      this.ctx.arc(cx, cy, r, 0, SW.TWO_PI);
      this.ctx.fill();
      this._dirty = true;
    }
  }

  isSolidPixel(worldX, worldY) {
    const px = Math.floor((worldX - this.x) / this.pixelScale);
    const py = Math.floor((worldY - this.y) / this.pixelScale);
    if (px < 0 || px >= this.pixelWidth || py < 0 || py >= this.pixelHeight) return false;
    return this.mask[py * this.pixelWidth + px] === 1;
  }

  /**
   * Compute surface normal pointing away from solid terrain pixels (Zero-GC)
   */
  computePixelNormal(worldX, worldY, outVec2 = Vector2._s1, sampleRadius = 3) {
    const cx = Math.floor((worldX - this.x) / this.pixelScale);
    const cy = Math.floor((worldY - this.y) / this.pixelScale);
    const pw = this.pixelWidth;
    const ph = this.pixelHeight;

    let nx = 0;
    let ny = 0;
    for (let dy = -sampleRadius; dy <= sampleRadius; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= ph) continue;
      for (let dx = -sampleRadius; dx <= sampleRadius; dx++) {
        if (dx === 0 && dy === 0) continue;
        const px = cx + dx;
        if (px < 0 || px >= pw) continue;
        if (this.mask[py * pw + px] === 1) {
          nx -= dx;
          ny -= dy;
        }
      }
    }

    const len = Math.hypot(nx, ny);
    if (len > SW.EPSILON) {
      outVec2.set(nx / len, ny / len);
    } else {
      outVec2.set(0, -1);
    }
    return outVec2;
  }

  raycast(ray, maxDist = 800, outHit = null) {
    const step = Math.max(1, this.pixelScale * 0.75);
    for (let t = 0; t <= maxDist; t += step) {
      const wx = ray.origin.x + ray.direction.x * t;
      const wy = ray.origin.y + ray.direction.y * t;
      if (this.isSolidPixel(wx, wy)) {
        if (outHit) {
          outHit.t = t;
          outHit.x = wx;
          outHit.y = wy;
          const n = this.computePixelNormal(wx, wy, Vector2._s1);
          outHit.nx = n.x;
          outHit.ny = n.y;
        }
        return t;
      }
    }
    return -1;
  }

  /**
   * Resolve physics entities (projectiles, dynamic circles, characters) against pixel terrain
   */
  resolveEntities(entities) {
    const nVec = Vector2._s1;
    for (let i = 0, len = entities.length; i < len; i++) {
      const ent = entities[i];
      if (!ent.active) continue;
      const col = ent.collider;
      if (col && col.isStatic) continue;

      const r = col ? (col.type === SW.ColliderType.CIRCLE ? col.radius : col.height * 0.5) : ent.height * 0.5;
      const checkY = ent.y + r;

      if (this.isSolidPixel(ent.x, checkY)) {
        this.computePixelNormal(ent.x, checkY, nVec, 4);
        // Push out along normal
        let pushes = 0;
        while (this.isSolidPixel(ent.x, ent.y + r) && pushes < 16) {
          ent.x += nVec.x * this.pixelScale;
          ent.y += nVec.y * this.pixelScale;
          pushes++;
        }

        const vn = ent.vx * nVec.x + ent.vy * nVec.y;
        if (vn < 0) {
          const rest = col ? col.restitution : 0.2;
          ent.vx -= (1 + rest) * vn * nVec.x;
          ent.vy -= (1 + rest) * vn * nVec.y;
          if (ent.controller && nVec.y < -0.5) {
            ent.controller.isGrounded = true;
            ent.vy = 0;
          }
        }
      }
    }
  }

  render(renderer) {
    if (!this.visible) return;
    if (this._dirty && this.canvas) {
      this.texture.updateFromCanvas(this.canvas);
      this._dirty = false;
    }
    renderer._batcher.drawQuad(
      this.x, this.y, this.width, this.height,
      0, 1, 1, 0, 0,
      0, 0, 1, 1,
      0xFFFFFFFF, this.texture, null, SW.BlendMode.NORMAL, this.receiveLight
    );
  }

  dispose() {
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
    this.canvas = null;
    this.ctx = null;
  }
}

SW.DestructibleTerrain2D = DestructibleTerrain2D;


// ============================================================================
// CHAPTER 18: Tween2D, StateMachine2D, BitmapFont2D & GPU-Batched UI2D
// ============================================================================

const Ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => { const u = t - 1; return u * u * u + 1; },
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
  outBack: (t) => { const s = 1.70158; const u = t - 1; return u * u * ((s + 1) * u + s) + 1; },
  outBounce: (t) => {
    if (t < 1 / 2.75) return 7.5625 * t * t;
    if (t < 2 / 2.75) { t -= 1.5 / 2.75; return 7.5625 * t * t + 0.75; }
    if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return 7.5625 * t * t + 0.9375; }
    t -= 2.625 / 2.75; return 7.5625 * t * t + 0.984375;
  },
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (SW.TWO_PI / 3)) + 1),
};

class Tween2D {
  constructor() {
    this.tweens = [];
  }

  to(target, props, duration = 0.5, options = {}) {
    const keys = Object.keys(props);
    const starts = new Float32Array(keys.length);
    const ends = new Float32Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
      starts[i] = target[keys[i]] || 0;
      ends[i] = props[keys[i]];
    }

    const tw = {
      target,
      keys,
      starts,
      ends,
      duration: Math.max(0.0001, duration),
      elapsed: -(options.delay || 0),
      ease: typeof options.ease === 'function' ? options.ease : (Ease[options.ease] || Ease.outQuad),
      yoyo: Boolean(options.yoyo),
      repeat: options.repeat || 0, // -1 = infinite
      _dir: 1,
      onUpdate: options.onUpdate || null,
      onComplete: options.onComplete || null,
      active: true,
    };
    this.tweens.push(tw);
    return tw;
  }

  update(dt) {
    let i = 0;
    while (i < this.tweens.length) {
      const tw = this.tweens[i];
      if (!tw.active) {
        this.tweens[i] = this.tweens[this.tweens.length - 1];
        this.tweens.pop();
        continue;
      }

      tw.elapsed += dt;
      if (tw.elapsed < 0) { i++; continue; }

      let rawT = SW.clamp(tw.elapsed / tw.duration, 0, 1);
      const t = tw._dir === 1 ? rawT : (1 - rawT);
      const eased = tw.ease(t);

      const keys = tw.keys;
      const starts = tw.starts;
      const ends = tw.ends;
      for (let k = 0; k < keys.length; k++) {
        tw.target[keys[k]] = starts[k] + (ends[k] - starts[k]) * eased;
      }
      if (tw.onUpdate) tw.onUpdate(tw.target, eased);

      if (rawT >= 1) {
        if (tw.yoyo && tw._dir === 1) {
          tw._dir = -1;
          tw.elapsed = 0;
        } else if (tw.repeat === -1 || tw.repeat > 0) {
          if (tw.repeat > 0) tw.repeat--;
          tw._dir = 1;
          tw.elapsed = 0;
        } else {
          tw.active = false;
          if (tw.onComplete) tw.onComplete(tw.target);
          this.tweens[i] = this.tweens[this.tweens.length - 1];
          this.tweens.pop();
          continue;
        }
      }
      i++;
    }
  }

  clear() {
    this.tweens.length = 0;
  }
}

/**
 * Clean Hierarchical State Machine for Player & AI
 */
class StateMachine2D extends EventEmitter {
  constructor(owner = null) {
    super();
    this.owner = owner;
    this.states = new Map();
    this.currentState = null;
    this.currentName = '';
    this.previousName = '';
    this.stateTime = 0;
  }

  addState(name, handlers) {
    this.states.set(name, handlers);
    return this;
  }

  setState(name, payload = null) {
    const next = this.states.get(name);
    if (!next || this.currentName === name) return this;

    if (this.currentState && typeof this.currentState.exit === 'function') {
      this.currentState.exit(this.owner, name);
    }

    this.previousName = this.currentName;
    this.currentName = name;
    this.currentState = next;
    this.stateTime = 0;

    if (typeof next.enter === 'function') {
      next.enter(this.owner, this.previousName, payload);
    }
    this.emit('change', name, this.previousName);
    return this;
  }

  update(dt) {
    if (!this.currentState) return;
    this.stateTime += dt;
    if (typeof this.currentState.update === 'function') {
      this.currentState.update(this.owner, dt, this.stateTime);
    }
  }

  dispose() {
    this.states.clear();
    this.currentState = null;
    this.owner = null;
    super.dispose();
  }
}

/**
 * GPU-Batched Bitmap Font (Auto-generates Glyph Atlas via Offscreen Canvas2D)
 */
class BitmapFont2D {
  constructor(options = {}) {
    this.fontFamily = options.fontFamily || 'sans-serif';
    this.fontSize = options.fontSize || 24;
    this.fontWeight = options.fontWeight || 'bold';
    this.padding = options.padding || 4;
    this.charset = options.charset || (
      ' !"#$%&\'()*+,-./0123456789:;<=>?@' +
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`' +
      'abcdefghijklmnopqrstuvwxyz{|}~'
    );

    this.glyphs = new Map();
    this.lineHeight = this.fontSize * 1.25;
    this.texture = null;
    this._buildAtlas();
  }

  _buildAtlas() {
    if (typeof document === 'undefined') {
      this.texture = Texture2D.createWhite();
      return;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const fontStr = `${this.fontWeight} ${this.fontSize}px ${this.fontFamily}`;
    ctx.font = fontStr;

    const chars = this.charset;
    const cellH = Math.ceil(this.fontSize * 1.4) + this.padding * 2;
    const cols = Math.ceil(Math.sqrt(chars.length));
    let maxCharW = this.fontSize;

    for (let i = 0; i < chars.length; i++) {
      const m = ctx.measureText(chars[i]).width;
      if (m > maxCharW) maxCharW = m;
    }

    const cellW = Math.ceil(maxCharW) + this.padding * 2;
    const atlasW = SW.nextPowerOfTwo(cols * cellW);
    const atlasH = SW.nextPowerOfTwo(Math.ceil(chars.length / cols) * cellH);

    canvas.width = atlasW;
    canvas.height = atlasH;

    ctx.font = fontStr;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.clearRect(0, 0, atlasW, atlasH);

    const invW = 1 / atlasW;
    const invH = 1 / atlasH;

    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const col = i % cols;
      const row = (i / cols) | 0;
      const cx = col * cellW + this.padding;
      const cy = row * cellH + this.padding;
      const advance = ctx.measureText(ch).width;

      ctx.fillText(ch, cx, cy);

      this.glyphs.set(ch, {
        w: Math.max(1, advance),
        h: Math.ceil(this.fontSize * 1.3),
        u0: cx * invW,
        v0: cy * invH,
        u1: (cx + Math.max(1, advance)) * invW,
        v1: (cy + Math.ceil(this.fontSize * 1.3)) * invH,
        advance,
      });
    }

    this.texture = Texture2D.fromCanvas(canvas, { filter: SW.FilterMode.LINEAR });
  }

  measureText(text, scale = 1, letterSpacing = 0) {
    let w = 0;
    let maxW = 0;
    let lines = 1;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') {
        if (w > maxW) maxW = w;
        w = 0;
        lines++;
        continue;
      }
      const g = this.glyphs.get(ch) || this.glyphs.get(' ');
      if (g) w += (g.advance + letterSpacing) * scale;
    }
    if (w > maxW) maxW = w;
    return { width: maxW, height: lines * this.lineHeight * scale };
  }

  /**
   * Draw text directly into SpriteBatcher2D in a single draw call (Zero-GC)
   */
  drawText(renderer, text, x, y, options = {}) {
    if (!text || !this.texture) return;
    const scale = options.scale !== undefined ? options.scale : 1;
    const align = options.align || 'left';
    const letterSpacing = options.letterSpacing || 0;
    const r = options.r !== undefined ? options.r : 1;
    const g = options.g !== undefined ? options.g : 1;
    const b = options.b !== undefined ? options.b : 1;
    const a = options.a !== undefined ? options.a : 1;
    const packed = options.packedColor !== undefined ? options.packedColor : SW.packColor(r, g, b, a);

    let startX = x;
    if (align === 'center' || align === 'right') {
      const m = this.measureText(text, scale, letterSpacing);
      startX = align === 'center' ? x - m.width * 0.5 : x - m.width;
    }

    let cx = startX;
    let cy = y;
    const batch = renderer._batcher;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') {
        cx = startX;
        cy += this.lineHeight * scale;
        continue;
      }
      const glyph = this.glyphs.get(ch) || this.glyphs.get(' ');
      if (!glyph) continue;

      if (ch !== ' ') {
        batch.drawQuad(
          cx, cy,
          glyph.w * scale, glyph.h * scale,
          0, 1, 1, 0, 0,
          glyph.u0, glyph.v0, glyph.u1, glyph.v1,
          packed, this.texture, null, SW.BlendMode.NORMAL, false
        );
      }
      cx += (glyph.advance + letterSpacing) * scale;
    }
  }

  dispose() {
    this.glyphs.clear();
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
  }
}

/**
 * Screen-Space GPU-Batched 2D UI & HUD System (Zero-GC)
 */
class UI2D {
  constructor(font = null) {
    this.font = font || new BitmapFont2D({ fontSize: 20 });
    this._ownsFont = !font;
    this.widgets = [];
    this.visible = true;
    this._screenMatrix = new Matrix3();
    this._whiteTex = Texture2D.createWhite({ filter: SW.FilterMode.NEAREST });
  }

  addPanel(x, y, width, height, options = {}) {
    const w = {
      type: 'panel',
      x, y, width, height,
      bgColor: options.bgColor || [0.08, 0.1, 0.16, 0.85],
      borderColor: options.borderColor || [0.4, 0.75, 1.0, 0.9],
      borderWidth: options.borderWidth !== undefined ? options.borderWidth : 2,
      visible: true,
    };
    this.widgets.push(w);
    return w;
  }

  addHealthBar(x, y, width, height, maxValue = 100, options = {}) {
    const bar = {
      type: 'bar',
      x, y, width, height,
      value: maxValue,
      maxValue,
      delayedValue: maxValue,
      delaySpeed: options.delaySpeed || 40,
      bgColor: options.bgColor || [0.12, 0.12, 0.16, 0.9],
      delayColor: options.delayColor || [1.0, 0.85, 0.25, 0.95],
      fillColor: options.fillColor || [0.22, 0.9, 0.45, 1.0],
      borderColor: options.borderColor || [1, 1, 1, 0.6],
      label: options.label || '',
      visible: true,
      setValue(v) { this.value = SW.clamp(v, 0, this.maxValue); },
    };
    this.widgets.push(bar);
    return bar;
  }

  addButton(x, y, width, height, text, onClick, options = {}) {
    const btn = {
      type: 'button',
      x, y, width, height,
      text,
      onClick,
      normalColor: options.normalColor || [0.16, 0.24, 0.38, 0.92],
      hoverColor: options.hoverColor || [0.24, 0.38, 0.58, 0.96],
      pressColor: options.pressColor || [0.1, 0.16, 0.26, 0.98],
      textColor: options.textColor || [1, 1, 1, 1],
      borderColor: options.borderColor || [0.5, 0.8, 1.0, 0.9],
      hovered: false,
      pressed: false,
      visible: true,
    };
    this.widgets.push(btn);
    return btn;
  }

  addDialogBox(x, y, width, height, options = {}) {
    const dlg = {
      type: 'dialog',
      x, y, width, height,
      speaker: options.speaker || '',
      fullText: options.text || '',
      visibleChars: 0,
      charsPerSec: options.charsPerSec || 35,
      bgColor: options.bgColor || [0.06, 0.08, 0.14, 0.92],
      borderColor: options.borderColor || [0.85, 0.88, 1.0, 0.9],
      visible: options.visible !== undefined ? options.visible : false,
      show(speaker, text) {
        this.speaker = speaker;
        this.fullText = text;
        this.visibleChars = 0;
        this.visible = true;
      },
      hide() { this.visible = false; },
    };
    this.widgets.push(dlg);
    return dlg;
  }

  addLabel(x, y, text, options = {}) {
    const lbl = {
      type: 'label',
      x, y,
      text,
      scale: options.scale || 1,
      align: options.align || 'left',
      color: options.color || [1, 1, 1, 1],
      visible: true,
    };
    this.widgets.push(lbl);
    return lbl;
  }

  update(dt, input = null) {
    const mx = input ? input.mouseScreen.x : -9999;
    const my = input ? input.mouseScreen.y : -9999;
    const down = input ? input.isMouseDown(0) : false;
    const justPressed = input ? input.isMouseJustPressed(0) : false;

    for (let i = 0, len = this.widgets.length; i < len; i++) {
      const w = this.widgets[i];
      if (!w.visible) continue;

      if (w.type === 'bar') {
        if (w.delayedValue > w.value) {
          w.delayedValue = Math.max(w.value, w.delayedValue - w.delaySpeed * dt);
        } else {
          w.delayedValue = w.value;
        }
      } else if (w.type === 'dialog') {
        if (w.visibleChars < w.fullText.length) {
          w.visibleChars = Math.min(w.fullText.length, w.visibleChars + w.charsPerSec * dt);
        }
      } else if (w.type === 'button') {
        const inside = mx >= w.x && mx <= w.x + w.width && my >= w.y && my <= w.y + w.height;
        w.hovered = inside;
        if (inside && justPressed) {
          w.pressed = true;
          if (w.onClick) w.onClick(w);
        } else if (!down) {
          w.pressed = false;
        }
      }
    }
  }

  render(renderer, camera) {
    if (!this.visible || this.widgets.length === 0) return;
    const gl = renderer.gl;
    const batch = renderer._batcher;

    // Flush world sprites and switch viewProj to Screen Orthographic [0..width, 0..height]
    renderer.flushQueue();
    batch.flush();

    this._screenMatrix.makeOrtho2D(0, renderer.width, renderer.height, 0);
    gl.useProgram(renderer._program);
    gl.uniformMatrix3fv(renderer._uniforms.u_viewProj, false, this._screenMatrix.elements);
    renderer._uniforms._lightingEnabled = false;

    for (let i = 0, len = this.widgets.length; i < len; i++) {
      const w = this.widgets[i];
      if (!w.visible) continue;

      if (w.type === 'panel') {
        const bg = SW.packColor(w.bgColor[0], w.bgColor[1], w.bgColor[2], w.bgColor[3]);
        batch.drawQuad(w.x, w.y, w.width, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, bg, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        if (w.borderWidth > 0) {
          const bc = SW.packColor(w.borderColor[0], w.borderColor[1], w.borderColor[2], w.borderColor[3]);
          renderer.graphics.strokeRect(w.x, w.y, w.width, w.height, w.borderWidth, bc);
        }
      } else if (w.type === 'bar') {
        const bg = SW.packColor(w.bgColor[0], w.bgColor[1], w.bgColor[2], w.bgColor[3]);
        const dc = SW.packColor(w.delayColor[0], w.delayColor[1], w.delayColor[2], w.delayColor[3]);
        const fc = SW.packColor(w.fillColor[0], w.fillColor[1], w.fillColor[2], w.fillColor[3]);
        const bc = SW.packColor(w.borderColor[0], w.borderColor[1], w.borderColor[2], w.borderColor[3]);

        batch.drawQuad(w.x, w.y, w.width, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, bg, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        const delayW = w.width * SW.clamp(w.delayedValue / w.maxValue, 0, 1);
        if (delayW > 0) batch.drawQuad(w.x, w.y, delayW, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, dc, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        const fillW = w.width * SW.clamp(w.value / w.maxValue, 0, 1);
        if (fillW > 0) batch.drawQuad(w.x, w.y, fillW, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, fc, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        renderer.graphics.strokeRect(w.x, w.y, w.width, w.height, 1.5, bc);
        if (w.label) {
          this.font.drawText(renderer, w.label, w.x + 6, w.y + 2, { scale: 0.75 });
        }
      } else if (w.type === 'button') {
        const cArr = w.pressed ? w.pressColor : (w.hovered ? w.hoverColor : w.normalColor);
        const bg = SW.packColor(cArr[0], cArr[1], cArr[2], cArr[3]);
        const bc = SW.packColor(w.borderColor[0], w.borderColor[1], w.borderColor[2], w.borderColor[3]);
        batch.drawQuad(w.x, w.y, w.width, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, bg, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        renderer.graphics.strokeRect(w.x, w.y, w.width, w.height, 2, bc);
        this.font.drawText(renderer, w.text, w.x + w.width * 0.5, w.y + (w.height - this.font.fontSize) * 0.4, {
          align: 'center',
          r: w.textColor[0], g: w.textColor[1], b: w.textColor[2], a: w.textColor[3],
        });
      } else if (w.type === 'dialog') {
        const bg = SW.packColor(w.bgColor[0], w.bgColor[1], w.bgColor[2], w.bgColor[3]);
        const bc = SW.packColor(w.borderColor[0], w.borderColor[1], w.borderColor[2], w.borderColor[3]);
        batch.drawQuad(w.x, w.y, w.width, w.height, 0, 1, 1, 0, 0, 0, 0, 1, 1, bg, this._whiteTex, null, SW.BlendMode.NORMAL, false);
        renderer.graphics.strokeRect(w.x, w.y, w.width, w.height, 2, bc);
        if (w.speaker) {
          this.font.drawText(renderer, w.speaker, w.x + 14, w.y + 10, { r: 1, g: 0.88, b: 0.4, a: 1, scale: 0.9 });
        }
        const shown = w.fullText.slice(0, w.visibleChars | 0);
        this.font.drawText(renderer, shown, w.x + 14, w.y + (w.speaker ? 38 : 14), { scale: 0.85 });
      } else if (w.type === 'label') {
        this.font.drawText(renderer, w.text, w.x, w.y, {
          scale: w.scale,
          align: w.align,
          r: w.color[0], g: w.color[1], b: w.color[2], a: w.color[3],
        });
      }
    }

    batch.flush();

    // Restore camera viewProjectionMatrix
    if (camera) {
      gl.uniformMatrix3fv(renderer._uniforms.u_viewProj, false, camera.viewProjectionMatrix.elements);
    }
  }

  dispose() {
    this.widgets.length = 0;
    if (this._ownsFont && this.font) this.font.dispose();
    if (this._whiteTex) this._whiteTex.dispose();
    this.font = null;
    this._whiteTex = null;
  }
}

SW.Ease = Ease;
SW.Tween2D = Tween2D;
SW.StateMachine2D = StateMachine2D;
SW.BitmapFont2D = BitmapFont2D;
SW.UI2D = UI2D;

// --- Scene2D Lifecycle Hooks for Chapters 16, 17 & 18 ---
(function _hookSceneCh16_18() {
  const _origAdd = Scene2D.prototype.add;
  const _origRemove = Scene2D.prototype.remove;
  const _origFixedUpdate = Scene2D.prototype.fixedUpdate;
  const _origUpdate = Scene2D.prototype.update;
  const _origRender = Scene2D.prototype.render;
  const _origDispose = Scene2D.prototype.dispose;

  function _ensureCh16Lists(scene) {
    if (!scene._parallaxBgs) scene._parallaxBgs = [];
    if (!scene._weathers) scene._weathers = [];
    if (!scene._terrains) scene._terrains = [];
    if (!scene._uis) scene._uis = [];
    if (!scene.tweens) scene.tweens = new Tween2D();
  }

  Scene2D.prototype.add = function (obj) {
    _ensureCh16Lists(this);
    if (obj instanceof ParallaxBackground2D) { this._parallaxBgs.push(obj); return obj; }
    if (obj instanceof Weather2D) { this._weathers.push(obj); return obj; }
    if (obj instanceof DestructibleTerrain2D) { this._terrains.push(obj); return obj; }
    if (obj instanceof UI2D) { this._uis.push(obj); return obj; }
    return _origAdd.call(this, obj);
  };

  Scene2D.prototype.remove = function (obj) {
    _ensureCh16Lists(this);
    const del = (arr) => { const idx = arr.indexOf(obj); if (idx !== -1) arr.splice(idx, 1); };
    if (obj instanceof ParallaxBackground2D) { del(this._parallaxBgs); return this; }
    if (obj instanceof Weather2D) { del(this._weathers); return this; }
    if (obj instanceof DestructibleTerrain2D) { del(this._terrains); return this; }
    if (obj instanceof UI2D) { del(this._uis); return this; }
    return _origRemove.call(this, obj);
  };

  Scene2D.prototype.fixedUpdate = function (fixedDt) {
    _origFixedUpdate.call(this, fixedDt);
    if (this._terrains) {
      for (let i = 0; i < this._terrains.length; i++) {
        this._terrains[i].resolveEntities(this.entities);
      }
    }
  };

  Scene2D.prototype.update = function (dt) {
    _origUpdate.call(this, dt);
    if (this.tweens) this.tweens.update(dt);
    if (this._parallaxBgs) {
      for (let i = 0; i < this._parallaxBgs.length; i++) this._parallaxBgs[i].update(dt);
    }
    if (this._weathers) {
      for (let i = 0; i < this._weathers.length; i++) this._weathers[i].update(dt, this.camera);
    }
    if (this._uis) {
      const inp = this.game ? this.game.input : null;
      for (let i = 0; i < this._uis.length; i++) this._uis[i].update(dt, inp);
    }
  };

  Scene2D.prototype.render = function (renderer) {
    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.beginCapture();
    }

    renderer.clear();
    renderer.begin(this.camera, this.lights);

    if (this._parallaxBgs) {
      for (let i = 0; i < this._parallaxBgs.length; i++) {
        this._parallaxBgs[i].render(renderer, this.camera);
      }
      renderer._batcher.flush();
    }

    if (this._terrains) {
      for (let i = 0; i < this._terrains.length; i++) this._terrains[i].render(renderer);
    }
    for (let i = 0; i < this.tilemaps.length; i++) this.tilemaps[i].render(renderer, this.camera);
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.active && !e.parent) e.render(renderer);
    }
    if (this._ropes) {
      for (let i = 0; i < this._ropes.length; i++) this._ropes[i].render(renderer);
    }
    if (this._softBodies) {
      for (let i = 0; i < this._softBodies.length; i++) this._softBodies[i].render(renderer);
    }
    for (let i = 0; i < this.trails.length; i++) this.trails[i].render(renderer);
    for (let i = 0; i < this.particles.length; i++) this.particles[i].render(renderer);

    if (this._waters) {
      for (let i = 0; i < this._waters.length; i++) this._waters[i].render(renderer, this.camera);
    }

    if (this._weathers) {
      for (let i = 0; i < this._weathers.length; i++) this._weathers[i].render(renderer, this.camera);
    }

    renderer.end();

    if (this.shadowCasters.length > 0 && this.lights.length > 0) {
      if (!renderer._shadowSystem) renderer._shadowSystem = new ShadowSystem2D(renderer);
      renderer._shadowSystem.renderLightVolumes(this.camera, this.lights, this.shadowCasters);
    }

    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.endCaptureAndPresent();
    }

    // Screen-space UI rendered on top of post-processed frame
    if (this._uis && this._uis.length > 0) {
      for (let i = 0; i < this._uis.length; i++) {
        this._uis[i].render(renderer, this.camera);
      }
    }
  };

  Scene2D.prototype.dispose = function () {
    if (this.tweens) this.tweens.clear();
    if (this._parallaxBgs) { for (let i = 0; i < this._parallaxBgs.length; i++) this._parallaxBgs[i].dispose(); this._parallaxBgs.length = 0; }
    if (this._weathers) { for (let i = 0; i < this._weathers.length; i++) this._weathers[i].dispose(); this._weathers.length = 0; }
    if (this._terrains) { for (let i = 0; i < this._terrains.length; i++) this._terrains[i].dispose(); this._terrains.length = 0; }
    if (this._uis) { for (let i = 0; i < this._uis.length; i++) this._uis[i].dispose(); this._uis.length = 0; }
    _origDispose.call(this);
  };
  void _origRender;
})();

// ============================================================================
// EXTENSION: Dynamic Japanese / Multibyte Glyph Atlas (SW.BitmapFont2D)
// ============================================================================

(function _extendBitmapFontMultibyte() {
  const _origMeasure = BitmapFont2D.prototype.measureText;
  const _origDraw = BitmapFont2D.prototype.drawText;
  const _origDispose = BitmapFont2D.prototype.dispose;

  BitmapFont2D.prototype._initDynamicAtlas = function () {
    if (this._dynReady || typeof document === 'undefined') return;
    this._dynReady = true;

    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const fontStr = `${this.fontWeight} ${this.fontSize}px ${this.fontFamily}`;
    ctx.font = fontStr;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.clearRect(0, 0, size, size);

    // Sub-canvas for fast gl.texSubImage2D partial GPU uploads
    const subCanvas = document.createElement('canvas');
    const cellH = Math.ceil(this.fontSize * 1.4) + this.padding * 2;
    subCanvas.width = Math.ceil(this.fontSize * 2.5) + this.padding * 2;
    subCanvas.height = cellH;
    const subCtx = subCanvas.getContext('2d');

    this._dynCanvas = canvas;
    this._dynCtx = ctx;
    this._subCanvas = subCanvas;
    this._subCtx = subCtx;
    this._dynSize = size;
    this._dynCellH = cellH;
    this._shelfX = 0;
    this._shelfY = 0;

    // Re-bake existing ASCII glyphs into the unified 1024x1024 atlas so
    // ASCII + Japanese/Emoji render in a single draw call!
    const inv = 1 / size;
    this.glyphs.forEach((glyph, ch) => {
      const advance = ctx.measureText(ch).width;
      const drawW = Math.max(1, Math.ceil(advance));
      const boxW = drawW + this.padding * 2;

      if (this._shelfX + boxW > size) {
        this._shelfX = 0;
        this._shelfY += cellH;
      }

      const cx = this._shelfX + this.padding;
      const cy = this._shelfY + this.padding;
      ctx.fillText(ch, cx, cy);

      glyph.w = Math.max(1, advance);
      glyph.h = Math.ceil(this.fontSize * 1.3);
      glyph.u0 = cx * inv;
      glyph.v0 = cy * inv;
      glyph.u1 = (cx + glyph.w) * inv;
      glyph.v1 = (cy + glyph.h) * inv;
      glyph.advance = advance;

      this._shelfX += boxW;
    });

    if (this.texture) {
      this.texture.updateFromCanvas(canvas);
    } else {
      this.texture = Texture2D.fromCanvas(canvas, { filter: SW.FilterMode.LINEAR });
    }
  };

  /**
   * Dynamically bake any unseen character (Kanji, Hiragana, Katakana, Emoji, etc.)
   * and upload only the new glyph rectangle via gl.texSubImage2D.
   */
  BitmapFont2D.prototype.ensureGlyph = function (ch) {
    if (this.glyphs.has(ch)) return this.glyphs.get(ch);
    if (typeof document === 'undefined') return null;
    if (!this._dynReady) this._initDynamicAtlas();

    const ctx = this._dynCtx;
    const size = this._dynSize;
    const cellH = this._dynCellH;
    const pad = this.padding;

    const advance = ctx.measureText(ch).width;
    const drawW = Math.max(1, Math.ceil(advance));
    const boxW = drawW + pad * 2;

    if (this._shelfX + boxW > size) {
      this._shelfX = 0;
      this._shelfY += cellH;
    }

    // If atlas is completely full, wrap around to top-left after ASCII region
    if (this._shelfY + cellH > size) {
      this._shelfX = 0;
      this._shelfY = cellH * 2;
    }

    const originX = this._shelfX;
    const originY = this._shelfY;
    const cx = originX + pad;
    const cy = originY + pad;

    ctx.clearRect(originX, originY, boxW, cellH);
    ctx.fillText(ch, cx, cy);

    const inv = 1 / size;
    const glyph = {
      w: Math.max(1, advance),
      h: Math.ceil(this.fontSize * 1.3),
      u0: cx * inv,
      v0: cy * inv,
      u1: (cx + Math.max(1, advance)) * inv,
      v1: (cy + Math.ceil(this.fontSize * 1.3)) * inv,
      advance,
    };
    this.glyphs.set(ch, glyph);
    this._shelfX += boxW;

    // Partial GPU upload via gl.texSubImage2D if WebGL texture is already created
    const tex = this.texture;
    if (tex && tex._gl && tex._glTexture && !tex._needsUpload) {
      const gl = tex._gl;
      if (boxW <= this._subCanvas.width) {
        const sctx = this._subCtx;
        sctx.clearRect(0, 0, boxW, cellH);
        sctx.font = ctx.font;
        sctx.textBaseline = 'top';
        sctx.fillStyle = '#ffffff';
        sctx.fillText(ch, pad, pad);

        gl.bindTexture(gl.TEXTURE_2D, tex._glTexture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        // Copy only the dirty sub-rectangle (boxW x cellH)
        const imgData = sctx.getImageData(0, 0, boxW, cellH);
        gl.texSubImage2D(
          gl.TEXTURE_2D, 0,
          originX, originY, boxW, cellH,
          gl.RGBA, gl.UNSIGNED_BYTE, imgData.data
        );
      } else {
        tex._needsUpload = true;
      }
    } else if (tex) {
      tex._needsUpload = true;
    }

    return glyph;
  };

  BitmapFont2D.prototype.measureText = function (text, scale = 1, letterSpacing = 0) {
    if (text) {
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch !== '\n' && ch !== ' ' && !this.glyphs.has(ch)) {
          this.ensureGlyph(ch);
        }
      }
    }
    return _origMeasure.call(this, text, scale, letterSpacing);
  };

  BitmapFont2D.prototype.drawText = function (renderer, text, x, y, options = {}) {
    if (text) {
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch !== '\n' && ch !== ' ' && !this.glyphs.has(ch)) {
          this.ensureGlyph(ch);
        }
      }
    }
    return _origDraw.call(this, renderer, text, x, y, options);
  };

  BitmapFont2D.prototype.dispose = function () {
    this._dynCanvas = null;
    this._dynCtx = null;
    this._subCanvas = null;
    this._subCtx = null;
    this._dynReady = false;
    _origDispose.call(this);
  };
})();


// ============================================================================
// CHAPTER 19: 2D Spatial Portals & Real-Time Reflection Mirrors
// ============================================================================

/**
 * 2D Seamless Spatial Portal (Virtual Camera FBO + Velocity/Rotation Teleportation)
 */
class Portal2D extends EventEmitter {
  constructor(x = 0, y = 0, rotation = 0, width = 120, options = {}) {
    super();
    this.x = x;
    this.y = y;
    this.rotation = rotation; // Normal angle (radians); portal line is perpendicular
    this.width = width;
    this.depth = options.depth || 26;
    this.linkedPortal = options.linkedPortal || null;
    this.frameColor = options.frameColor || [0.25, 0.82, 1.0, 1.0];
    this.cooldownTime = options.cooldownTime !== undefined ? options.cooldownTime : 0.22;
    this.fboSize = options.fboSize || 256;
    this.enabled = true;
    this.visible = true;

    this._gl = null;
    this._fbo = null;
    this._texture = null;
    this._virtualCam = new Camera2D(this.fboSize, this.fboSize);
  }

  link(otherPortal) {
    this.linkedPortal = otherPortal;
    otherPortal.linkedPortal = this;
    return this;
  }

  _initFBO(gl) {
    if (this._gl === gl && this._fbo) return;
    this._gl = gl;
    const s = this.fboSize;
    const fbo = gl.createFramebuffer();
    const glTex = gl.createTexture();

    gl.bindTexture(gl.TEXTURE_2D, glTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, s, s, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this._fbo = fbo;
    const tex = new Texture2D({ width: s, height: s, filter: SW.FilterMode.LINEAR });
    tex._gl = gl;
    tex._glTexture = glTex;
    tex._needsUpload = false;
    tex.loaded = true;
    this._texture = tex;
  }

  getEndpoints(outA = Vector2._s1, outB = Vector2._s2) {
    const tx = -Math.sin(this.rotation);
    const ty = Math.cos(this.rotation);
    const hw = this.width * 0.5;
    outA.set(this.x - tx * hw, this.y - ty * hw);
    outB.set(this.x + tx * hw, this.y + ty * hw);
  }

  /**
   * Check if entity crossed portal segment from (_prevPortalX, _prevPortalY) to (x, y)
   */
  tryTeleport(ent) {
    if (!this.enabled || !this.linkedPortal || !this.linkedPortal.enabled) return false;
    if (ent._portalCooldown > 0 || ent._prevPortalX === undefined) return false;

    const px0 = ent._prevPortalX;
    const py0 = ent._prevPortalY;
    const px1 = ent.x;
    const py1 = ent.y;

    const a = Vector2._s1;
    const b = Vector2._s2;
    this.getEndpoints(a, b);

    // Segment-segment intersection test (Zero-GC)
    const rdx = px1 - px0;
    const rdy = py1 - py0;
    const sdx = b.x - a.x;
    const sdy = b.y - a.y;
    const denom = rdx * sdy - rdy * sdx;
    if (Math.abs(denom) < SW.EPSILON) return false;

    const qpx = a.x - px0;
    const qpy = a.y - py0;
    const t = (qpx * sdy - qpy * sdx) / denom;
    const u = (qpx * rdy - qpy * rdx) / denom;

    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      const dest = this.linkedPortal;
      // Local offset along tangent
      const localTangent = (u - 0.5) * this.width;
      const angleDelta = dest.rotation + Math.PI - this.rotation;

      const destTx = -Math.sin(dest.rotation);
      const destTy = Math.cos(dest.rotation);
      const destNx = Math.cos(dest.rotation);
      const destNy = Math.sin(dest.rotation);

      // Place slightly outside destination portal along its exit normal
      ent.x = dest.x - destTx * localTangent + destNx * 8;
      ent.y = dest.y - destTy * localTangent + destNy * 8;
      ent.rotation += angleDelta;

      // Rotate velocity vector into destination space
      const c = Math.cos(angleDelta);
      const s = Math.sin(angleDelta);
      const vx = ent.vx;
      const vy = ent.vy;
      ent.vx = vx * c - vy * s;
      ent.vy = vx * s + vy * c;

      ent._prevPortalX = ent.x;
      ent._prevPortalY = ent.y;
      ent._portalCooldown = this.cooldownTime;

      if (ent.collider) {
        ent.collider.updateWorldGeometry(ent.x, ent.y, ent.rotation);
      }

      this.emit('teleport', ent, this, dest);
      return true;
    }
    return false;
  }

  dispose() {
    if (this._gl && this._fbo) {
      this._gl.deleteFramebuffer(this._fbo);
    }
    if (this._texture) this._texture.dispose();
    this._virtualCam.dispose();
    this._fbo = null;
    this._texture = null;
    this.linkedPortal = null;
    super.dispose();
  }
}

const _MIRROR_VS = `
precision highp float;
attribute vec2 a_pos;
attribute vec2 a_uv;
uniform mat3 u_viewProj;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  vec3 clip = u_viewProj * vec3(a_pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
`;

const _MIRROR_FS = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_waveAmp;
uniform float u_waveFreq;
uniform vec4 u_tint;
void main() {
  float ripple = sin(v_uv.y * u_waveFreq * 6.28318 + u_time * 4.5) * u_waveAmp;
  vec2 uv = vec2(clamp(v_uv.x + ripple, 0.002, 0.998), clamp(1.0 - v_uv.y, 0.002, 0.998));
  vec4 refl = texture2D(u_tex, uv);
  float fade = 1.0 - smoothstep(0.15, 1.0, v_uv.y);
  gl_FragColor = vec4(refl.rgb * u_tint.rgb, refl.a * u_tint.a * fade);
}
`;

/**
 * 2D Real-Time Reflection Mirror Surface (FBO Inverted Camera + Ripple Shader)
 */
class Mirror2D {
  constructor(x = 0, y = 0, width = 300, height = 140, options = {}) {
    this.x = x; // Center X of reflective surface edge
    this.y = y; // Surface Y
    this.width = width;
    this.height = height;
    this.tint = options.tint || [0.72, 0.88, 1.0, 0.65];
    this.waveAmp = options.waveAmp !== undefined ? options.waveAmp : 0.008;
    this.waveFreq = options.waveFreq !== undefined ? options.waveFreq : 3.5;
    this.fboWidth = options.fboWidth || 512;
    this.fboHeight = options.fboHeight || 256;
    this.enabled = true;
    this.visible = true;

    this._time = 0;
    this._gl = null;
    this._fbo = null;
    this._fboTex = null;
    this._program = null;
    this._vbo = null;
    this._verts = new Float32Array(16); // 4 vertices * (x, y, u, v)
    this._virtualCam = new Camera2D(width, height);
  }

  _initGL(gl) {
    if (this._gl === gl && this._program) return;
    this._gl = gl;

    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.fboWidth, this.fboHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this._fbo = fbo;
    this._fboTex = tex;
    this._program = _createProgram(gl, _MIRROR_VS, _MIRROR_FS);
    this._vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._verts.byteLength, gl.DYNAMIC_DRAW);

    this._aPos = gl.getAttribLocation(this._program, 'a_pos');
    this._aUv = gl.getAttribLocation(this._program, 'a_uv');
    this._uViewProj = gl.getUniformLocation(this._program, 'u_viewProj');
    this._uTex = gl.getUniformLocation(this._program, 'u_tex');
    this._uTime = gl.getUniformLocation(this._program, 'u_time');
    this._uWaveAmp = gl.getUniformLocation(this._program, 'u_waveAmp');
    this._uWaveFreq = gl.getUniformLocation(this._program, 'u_waveFreq');
    this._uTint = gl.getUniformLocation(this._program, 'u_tint');
  }

  update(dt) {
    this._time += dt;
  }

  render(renderer, camera) {
    if (!this.visible || !this.enabled || !this._fboTex) return;
    const gl = renderer.gl;
    this._initGL(gl);
    renderer._batcher.flush();

    const x0 = this.x - this.width * 0.5;
    const x1 = this.x + this.width * 0.5;
    const y0 = this.y;
    const y1 = this.y + this.height;

    const v = this._verts;
    v[0] = x0; v[1] = y0; v[2] = 0; v[3] = 0;
    v[4] = x1; v[5] = y0; v[6] = 1; v[7] = 0;
    v[8] = x0; v[9] = y1; v[10] = 0; v[11] = 1;
    v[12] = x1; v[13] = y1; v[14] = 1; v[15] = 1;

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._fboTex);
    gl.uniform1i(this._uTex, 0);
    gl.uniformMatrix3fv(this._uViewProj, false, camera.viewProjectionMatrix.elements);
    gl.uniform1f(this._uTime, this._time);
    gl.uniform1f(this._uWaveAmp, this.waveAmp);
    gl.uniform1f(this._uWaveFreq, this.waveFreq);
    gl.uniform4fv(this._uTint, this.tint);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(this._aUv);
    gl.vertexAttribPointer(this._aUv, 2, gl.FLOAT, false, 16, 8);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Restore Renderer2D main program & batcher blend state
    gl.useProgram(renderer._program);
    renderer._batcher._currentBlend = -1;
  }

  dispose() {
    if (this._gl) {
      if (this._fbo) this._gl.deleteFramebuffer(this._fbo);
      if (this._fboTex) this._gl.deleteTexture(this._fboTex);
      if (this._vbo) this._gl.deleteBuffer(this._vbo);
      if (this._program) this._gl.deleteProgram(this._program);
    }
    this._virtualCam.dispose();
    this._fbo = null;
    this._fboTex = null;
    this._program = null;
  }
}

/**
 * Portal & Mirror FBO Pass Manager + Teleportation Controller (Zero-GC)
 */
class PortalSystem2D {
  constructor() {
    this.portals = [];
    this.mirrors = [];
    this._isRenderingVirtual = false;
    this._prevViewport = new Int32Array(4);
  }

  addPortal(portal) { this.portals.push(portal); return portal; }
  addMirror(mirror) { this.mirrors.push(mirror); return mirror; }

  remove(obj) {
    if (obj instanceof Portal2D) {
      const idx = this.portals.indexOf(obj);
      if (idx !== -1) this.portals.splice(idx, 1);
    } else if (obj instanceof Mirror2D) {
      const idx = this.mirrors.indexOf(obj);
      if (idx !== -1) this.mirrors.splice(idx, 1);
    }
  }

  update(entities, dt) {
    for (let i = 0, len = entities.length; i < len; i++) {
      const ent = entities[i];
      if (!ent.active) continue;
      if (ent._portalCooldown > 0) {
        ent._portalCooldown = Math.max(0, ent._portalCooldown - dt);
      }
      for (let p = 0; p < this.portals.length; p++) {
        if (this.portals[p].tryTeleport(ent)) break;
      }
      ent._prevPortalX = ent.x;
      ent._prevPortalY = ent.y;
    }

    for (let i = 0; i < this.mirrors.length; i++) {
      this.mirrors[i].update(dt);
    }
  }

  _renderSceneToTarget(renderer, scene, virtualCam) {
    renderer.clear();
    renderer.begin(virtualCam, scene.lights);
    for (let i = 0; i < scene.tilemaps.length; i++) scene.tilemaps[i].render(renderer, virtualCam);
    for (let i = 0; i < scene.entities.length; i++) {
      const e = scene.entities[i];
      if (e.active && !e.parent) e.render(renderer);
    }
    for (let i = 0; i < scene.particles.length; i++) scene.particles[i].render(renderer);
    renderer.end();
  }

  /**
   * Render all Portal & Mirror FBOs before main pass (with recursion guard)
   */
  renderVirtualPasses(renderer, scene) {
    if (this._isRenderingVirtual) return;
    if (this.portals.length === 0 && this.mirrors.length === 0) return;

    this._isRenderingVirtual = true;
    const gl = renderer.gl;
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const vp = gl.getParameter(gl.VIEWPORT);
    this._prevViewport.set(vp);

    // 1. Portal Virtual Camera Passes
    for (let i = 0; i < this.portals.length; i++) {
      const portal = this.portals[i];
      if (!portal.enabled || !portal.visible || !portal.linkedPortal) continue;
      portal._initFBO(gl);

      const dest = portal.linkedPortal;
      const vCam = portal._virtualCam;
      vCam.x = dest.x;
      vCam.y = dest.y;
      vCam.zoom = 1;
      vCam.rotation = dest.rotation + Math.PI - portal.rotation;
      vCam.setViewport(portal.width * 1.4, portal.width * 1.4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, portal._fbo);
      gl.viewport(0, 0, portal.fboSize, portal.fboSize);
      this._renderSceneToTarget(renderer, scene, vCam);
    }

    // 2. Mirror Reflection Passes (captures scene above the mirror edge)
    for (let i = 0; i < this.mirrors.length; i++) {
      const mirror = this.mirrors[i];
      if (!mirror.enabled || !mirror.visible) continue;
      mirror._initGL(gl);

      const vCam = mirror._virtualCam;
      vCam.x = mirror.x;
      vCam.y = mirror.y - mirror.height * 0.5;
      vCam.zoom = 1;
      vCam.rotation = 0;
      vCam.setViewport(mirror.width, mirror.height);

      gl.bindFramebuffer(gl.FRAMEBUFFER, mirror._fbo);
      gl.viewport(0, 0, mirror.fboWidth, mirror.fboHeight);
      this._renderSceneToTarget(renderer, scene, vCam);
    }

    // Restore original FBO, viewport & main shader
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.viewport(this._prevViewport[0], this._prevViewport[1], this._prevViewport[2], this._prevViewport[3]);
    gl.useProgram(renderer._program);
    renderer._batcher._currentBlend = -1;
    this._isRenderingVirtual = false;
  }

  renderWorldSurfaces(renderer, camera) {
    const batch = renderer._batcher;

    // Draw Mirror surfaces
    for (let i = 0; i < this.mirrors.length; i++) {
      this.mirrors[i].render(renderer, camera);
    }

    // Draw Portal openings + neon frames
    for (let i = 0; i < this.portals.length; i++) {
      const p = this.portals[i];
      if (!p.visible || !p.enabled) continue;
      if (p._texture) {
        batch.drawQuad(
          p.x, p.y, p.depth, p.width,
          p.rotation, 1, 1, 0.5, 0.5,
          0, 0, 1, 1,
          0xFFFFFFFF, p._texture, null, SW.BlendMode.NORMAL, false
        );
      }
      const a = Vector2._s1;
      const b = Vector2._s2;
      p.getEndpoints(a, b);
      const fc = SW.packColor(p.frameColor[0], p.frameColor[1], p.frameColor[2], p.frameColor[3]);
      renderer.graphics.drawLine(a.x, a.y, b.x, b.y, 4, fc);
      renderer.graphics.fillCircle(a.x, a.y, 5, 10, fc);
      renderer.graphics.fillCircle(b.x, b.y, 5, 10, fc);
    }
  }

  dispose() {
    for (let i = 0; i < this.portals.length; i++) this.portals[i].dispose();
    for (let i = 0; i < this.mirrors.length; i++) this.mirrors[i].dispose();
    this.portals.length = 0;
    this.mirrors.length = 0;
  }
}

SW.Portal2D = Portal2D;
SW.Mirror2D = Mirror2D;
SW.PortalSystem2D = PortalSystem2D;

// ============================================================================
// CHAPTER 20: 2D Vehicle Suspension (WheelJoint2D) & Voronoi Shatter (Fracture2D)
// ============================================================================

/**
 * 2D Vehicle Suspension & Motor Joint (Spring-Damper + Lateral Constraint + Torque)
 * Compatible with Physics2D.addJoint(joint)
 */
class WheelJoint2D {
  constructor(chassis, wheel, options = {}) {
    this.chassis = chassis;
    this.wheel = wheel;

    // Local anchor on chassis
    if (options.anchorX !== undefined && options.anchorY !== undefined) {
      this.localAnchorX = options.anchorX;
      this.localAnchorY = options.anchorY;
    } else {
      const c = Math.cos(-chassis.rotation);
      const s = Math.sin(-chassis.rotation);
      const dx = wheel.x - chassis.x;
      const dy = wheel.y - chassis.y;
      this.localAnchorX = dx * c - dy * s;
      this.localAnchorY = dx * s + dy * c;
    }

    // Local suspension axis on chassis (normalized, default: downward (0, 1))
    const ax = options.axisX !== undefined ? options.axisX : 0;
    const ay = options.axisY !== undefined ? options.axisY : 1;
    const aLen = Math.hypot(ax, ay) || 1;
    this.localAxisX = ax / aLen;
    this.localAxisY = ay / aLen;

    this.restLength = options.restLength !== undefined ? options.restLength : 0;
    this.minTravel = options.minTravel !== undefined ? options.minTravel : -24;
    this.maxTravel = options.maxTravel !== undefined ? options.maxTravel : 28;

    this.frequencyHz = options.frequencyHz !== undefined ? options.frequencyHz : 6.0;
    this.dampingRatio = options.dampingRatio !== undefined ? options.dampingRatio : 0.7;

    this.enableMotor = Boolean(options.enableMotor);
    this.motorSpeed = options.motorSpeed || 0; // rad/s
    this.maxMotorTorque = options.maxMotorTorque !== undefined ? options.maxMotorTorque : 12000;

    this.enabled = true;
  }

  solve(dt) {
    if (!this.enabled || dt <= 0) return;
    const ch = this.chassis;
    const wh = this.wheel;
    const colA = ch.collider;
    const colB = wh.collider;

    const invMA = colA ? colA.invMass : 0.05;
    const invMB = colB ? colB.invMass : 1.0;
    const invIA = colA ? colA.invInertia : 0.0001;
    const invIB = colB ? colB.invInertia : 0.005;
    const totalInvM = invMA + invMB;
    if (totalInvM <= 0) return;

    const c = Math.cos(ch.rotation);
    const s = Math.sin(ch.rotation);

    // World anchor & suspension axis
    const rAx = this.localAnchorX * c - this.localAnchorY * s;
    const rAy = this.localAnchorX * s + this.localAnchorY * c;
    const anchorX = ch.x + rAx;
    const anchorY = ch.y + rAy;

    const axisX = this.localAxisX * c - this.localAxisY * s;
    const axisY = this.localAxisX * s + this.localAxisY * c;
    const perpX = -axisY;
    const perpY = axisX;

    const dx = wh.x - anchorX;
    const dy = wh.y - anchorY;

    // 1. Lateral (perpendicular) rigid constraint - keeps wheel aligned on suspension strut
    const lateralErr = dx * perpX + dy * perpY;
    const effMassLat = totalInvM + Math.pow(rAx * perpY - rAy * perpX, 2) * invIA;
    if (effMassLat > SW.EPSILON) {
      const posCorr = -lateralErr / effMassLat * 0.9;
      ch.x -= perpX * posCorr * invMA;
      ch.y -= perpY * posCorr * invMA;
      wh.x += perpX * posCorr * invMB;
      wh.y += perpY * posCorr * invMB;

      const vAx = ch.vx - (ch.angularVelocity || 0) * rAy;
      const vAy = ch.vy + (ch.angularVelocity || 0) * rAx;
      const relVx = wh.vx - vAx;
      const relVy = wh.vy - vAy;
      const latVel = relVx * perpX + relVy * perpY;
      const latImp = -latVel / effMassLat;

      ch.vx -= perpX * latImp * invMA;
      ch.vy -= perpY * latImp * invMA;
      ch.angularVelocity = (ch.angularVelocity || 0) - (rAx * perpY - rAy * perpX) * latImp * invIA;
      wh.vx += perpX * latImp * invMB;
      wh.vy += perpY * latImp * invMB;
    }

    // 2. Suspension Spring-Damper along axis
    let travel = dx * axisX + dy * axisY;
    if (travel < this.minTravel) {
      const push = this.minTravel - travel;
      wh.x += axisX * push * (invMB / totalInvM);
      wh.y += axisY * push * (invMB / totalInvM);
      ch.x -= axisX * push * (invMA / totalInvM);
      ch.y -= axisY * push * (invMA / totalInvM);
      travel = this.minTravel;
    } else if (travel > this.maxTravel) {
      const pull = travel - this.maxTravel;
      wh.x -= axisX * pull * (invMB / totalInvM);
      wh.y -= axisY * pull * (invMB / totalInvM);
      ch.x += axisX * pull * (invMA / totalInvM);
      ch.y += axisY * pull * (invMA / totalInvM);
      travel = this.maxTravel;
    }

    const massEff = 1 / totalInvM;
    const omega = SW.TWO_PI * this.frequencyHz;
    const k = massEff * omega * omega;
    const damp = 2 * massEff * this.dampingRatio * omega;

    const vAx2 = ch.vx - (ch.angularVelocity || 0) * rAy;
    const vAy2 = ch.vy + (ch.angularVelocity || 0) * rAx;
    const relAxisVel = (wh.vx - vAx2) * axisX + (wh.vy - vAy2) * axisY;

    const springForce = -k * (travel - this.restLength) - damp * relAxisVel;
    const springImp = springForce * dt;

    wh.vx += axisX * springImp * invMB;
    wh.vy += axisY * springImp * invMB;
    ch.vx -= axisX * springImp * invMA;
    ch.vy -= axisY * springImp * invMA;
    ch.angularVelocity = (ch.angularVelocity || 0) - (rAx * axisY - rAy * axisX) * springImp * invIA;

    // 3. Motor Drive Torque
    if (this.enableMotor && invIB > 0) {
      const wCh = ch.angularVelocity || 0;
      const wWh = wh.angularVelocity || 0;
      const relW = wWh - wCh;
      const effRotMass = 1 / (invIA + invIB);
      let torqueImp = (this.motorSpeed - relW) * effRotMass;
      const maxImp = this.maxMotorTorque * dt;
      torqueImp = SW.clamp(torqueImp, -maxImp, maxImp);

      wh.angularVelocity = wWh + torqueImp * invIB;
      ch.angularVelocity = wCh - torqueImp * invIA;
    }
  }
}

// --- Add textured arbitrary triangle helper to SpriteBatcher2D for Voronoi shards ---
SpriteBatcher2D.prototype.drawTexturedTriangle = function (
  x0, y0, u0, v0,
  x1, y1, u1, v1,
  x2, y2, u2, v2,
  packedColor, texture, blendMode = SW.BlendMode.NORMAL, receiveLight = true
) {
  this._ensureState(texture, null, blendMode, receiveLight, true);
  if (this._vertexCount + 3 > this.maxVertices || this._indexCount + 3 > this.maxIndices) {
    this.flush();
  }

  const f = this._f32;
  const u = this._u32;
  const baseV = this._vertexCount;
  const ptr = baseV * 6;

  f[ptr] = x0; f[ptr + 1] = y0; f[ptr + 2] = u0; f[ptr + 3] = v0; u[ptr + 4] = packedColor; f[ptr + 5] = 0;
  f[ptr + 6] = x1; f[ptr + 7] = y1; f[ptr + 8] = u1; f[ptr + 9] = v1; u[ptr + 10] = packedColor; f[ptr + 11] = 0;
  f[ptr + 12] = x2; f[ptr + 13] = y2; f[ptr + 14] = u2; f[ptr + 15] = v2; u[ptr + 16] = packedColor; f[ptr + 17] = 0;

  const idx = this._indexCount;
  this._polyIndices[idx]     = baseV;
  this._polyIndices[idx + 1] = baseV + 1;
  this._polyIndices[idx + 2] = baseV + 2;

  this._vertexCount += 3;
  this._indexCount += 3;
};

/**
 * Voronoi Fracture Shard Entity (Preserves exact source texture UVs)
 */
class FractureShard2D extends Entity2D {
  constructor(texture, localVerts, uvs, width, height) {
    super(texture, width, height);
    this._shardVerts = localVerts; // Float32Array [x0,y0,...]
    this._shardUvs = uvs;          // Float32Array [u0,v0,...]
    this._vertCount = (localVerts.length / 2) | 0;
  }

  render(renderer) {
    if (!this.visible || this.alpha <= 0 || this._vertCount < 3) return;
    const batch = renderer._batcher;
    const packed = SW.packColor(this.r, this.g, this.b, this.alpha);
    const c = Math.cos(this.rotation);
    const s = Math.sin(this.rotation);
    const v = this._shardVerts;
    const uv = this._shardUvs;

    const x0 = this.x + v[0] * c - v[1] * s;
    const y0 = this.y + v[0] * s + v[1] * c;
    const u0 = uv[0];
    const v0 = uv[1];

    for (let i = 1; i < this._vertCount - 1; i++) {
      const i1 = i * 2;
      const i2 = (i + 1) * 2;
      const x1 = this.x + v[i1] * c - v[i1 + 1] * s;
      const y1 = this.y + v[i1] * s + v[i1 + 1] * c;
      const x2 = this.x + v[i2] * c - v[i2 + 1] * s;
      const y2 = this.y + v[i2] * s + v[i2 + 1] * c;

      batch.drawTexturedTriangle(
        x0, y0, u0, v0,
        x1, y1, uv[i1], uv[i1 + 1],
        x2, y2, uv[i2], uv[i2 + 1],
        packed, this.texture, this.blendMode, this.receiveLight
      );
    }
  }
}

/**
 * 2D Voronoi Rigid-Body Shatter System (Sutherland-Hodgman Half-Plane Clipping)
 */
class Fracture2D {
  /**
   * Shatter an Entity2D into Voronoi convex polygon shards with UV preservation.
   */
  static shatter(entity, impactX, impactY, options = {}) {
    const pieces = Math.max(3, Math.min(32, options.pieces || 10));
    const minSpeed = options.minSpeed !== undefined ? options.minSpeed : 120;
    const maxSpeed = options.maxSpeed !== undefined ? options.maxSpeed : 380;
    const angSpeed = options.angularSpeed !== undefined ? options.angularSpeed : 8;
    const rng = SW.createRNG(options.seed || ((impactX * 73856093) ^ (impactY * 19349663)) >>> 0);

    const w = Math.abs(entity.width * entity.scaleX);
    const h = Math.abs(entity.height * entity.scaleY);
    const ox = -entity.originX * w;
    const oy = -entity.originY * h;

    // Initial convex polygon in entity local space
    let basePoly;
    if (entity.collider && entity.collider.localVertices && entity.collider.vertexCount >= 3) {
      basePoly = [];
      const lv = entity.collider.localVertices;
      for (let i = 0; i < entity.collider.vertexCount; i++) {
        basePoly.push({ x: lv[i * 2], y: lv[i * 2 + 1] });
      }
    } else {
      basePoly = [
        { x: ox, y: oy },
        { x: ox + w, y: oy },
        { x: ox + w, y: oy + h },
        { x: ox, y: oy + h },
      ];
    }

    // Impact point in entity local space
    const ic = Math.cos(-entity.rotation);
    const is = Math.sin(-entity.rotation);
    const dxImp = impactX - entity.x;
    const dyImp = impactY - entity.y;
    const locImpX = SW.clamp(dxImp * ic - dyImp * is, ox, ox + w);
    const locImpY = SW.clamp(dxImp * is + dyImp * ic, oy, oy + h);

    // Generate Voronoi sites clustered near impact point
    const sites = [];
    const maxR = Math.hypot(w, h) * 0.75;
    for (let i = 0; i < pieces; i++) {
      const a = (i / pieces) * SW.TWO_PI + (rng() - 0.5) * 0.5;
      const dist = Math.pow(rng(), 1.35) * maxR;
      sites.push({
        x: SW.clamp(locImpX + Math.cos(a) * dist, ox + 2, ox + w - 2),
        y: SW.clamp(locImpY + Math.sin(a) * dist, oy + 2, oy + h - 2),
      });
    }

    const shards = [];
    const cRot = Math.cos(entity.rotation);
    const sRot = Math.sin(entity.rotation);
    const u0 = entity.flipX ? entity.u1 : entity.u0;
    const u1 = entity.flipX ? entity.u0 : entity.u1;
    const v0 = entity.flipY ? entity.v1 : entity.v0;
    const v1 = entity.flipY ? entity.v0 : entity.v1;

    for (let i = 0; i < sites.length; i++) {
      const si = sites[i];
      let poly = basePoly.slice();

      // Clip basePoly against perpendicular bisectors of all other sites
      for (let j = 0; j < sites.length; j++) {
        if (i === j || poly.length < 3) continue;
        const sj = sites[j];
        const midX = (si.x + sj.x) * 0.5;
        const midY = (si.y + sj.y) * 0.5;
        const nx = si.x - sj.x; // Points toward si (inside)
        const ny = si.y - sj.y;
        poly = Fracture2D._clipHalfPlane(poly, midX, midY, nx, ny);
      }

      if (poly.length < 3) continue;

      // Compute centroid & area
      let cx = 0, cy = 0;
      for (let k = 0; k < poly.length; k++) {
        cx += poly[k].x;
        cy += poly[k].y;
      }
      cx /= poly.length;
      cy /= poly.length;

      const localVerts = new Float32Array(poly.length * 2);
      const uvs = new Float32Array(poly.length * 2);
      let minLx = Infinity, minLy = Infinity, maxLx = -Infinity, maxLy = -Infinity;

      for (let k = 0; k < poly.length; k++) {
        const px = poly[k].x;
        const py = poly[k].y;
        const rx = px - cx;
        const ry = py - cy;
        localVerts[k * 2] = rx;
        localVerts[k * 2 + 1] = ry;

        if (rx < minLx) minLx = rx;
        if (ry < minLy) minLy = ry;
        if (rx > maxLx) maxLx = rx;
        if (ry > maxLy) maxLy = ry;

        const tx = SW.clamp((px - ox) / (w || 1), 0, 1);
        const ty = SW.clamp((py - oy) / (h || 1), 0, 1);
        uvs[k * 2] = SW.lerp(u0, u1, tx);
        uvs[k * 2 + 1] = SW.lerp(v0, v1, ty);
      }

      const shardW = Math.max(4, maxLx - minLx);
      const shardH = Math.max(4, maxLy - minLy);
      const shard = new FractureShard2D(entity.texture, localVerts, uvs, shardW, shardH);

      shard.x = entity.x + cx * cRot - cy * sRot;
      shard.y = entity.y + cx * sRot + cy * cRot;
      shard.rotation = entity.rotation;
      shard.r = entity.r;
      shard.g = entity.g;
      shard.b = entity.b;
      shard.alpha = entity.alpha;
      shard.zIndex = entity.zIndex;
      shard.layer = entity.layer;
      shard.receiveLight = entity.receiveLight;

      const col = Collider2D.polygon(localVerts, {
        mass: Math.max(0.1, (shardW * shardH) / (w * h || 1)),
        restitution: entity.collider ? entity.collider.restitution : 0.35,
        friction: entity.collider ? entity.collider.friction : 0.4,
      });
      shard.setCollider(col);

      // Blast outward from impact point
      const blastDx = shard.x - impactX;
      const blastDy = shard.y - impactY;
      const blastDist = Math.hypot(blastDx, blastDy) || 1;
      const spd = minSpeed + rng() * (maxSpeed - minSpeed);
      shard.vx = (entity.vx || 0) + (blastDx / blastDist) * spd;
      shard.vy = (entity.vy || 0) + (blastDy / blastDist) * spd;
      shard.angularVelocity = (rng() - 0.5) * 2 * angSpeed;

      shards.push(shard);
    }

    if (options.scene) {
      options.scene.remove(entity);
      for (let i = 0; i < shards.length; i++) {
        options.scene.add(shards[i]);
      }
    }

    return shards;
  }

  static _clipHalfPlane(poly, px, py, nx, ny) {
    const out = [];
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const da = (a.x - px) * nx + (a.y - py) * ny;
      const db = (b.x - px) * nx + (b.y - py) * ny;

      if (da >= 0) {
        out.push(a);
        if (db < 0) {
          const t = da / (da - db);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      } else if (db >= 0) {
        const t = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    return out;
  }
}

SW.WheelJoint2D = WheelJoint2D;
SW.FractureShard2D = FractureShard2D;
SW.Fracture2D = Fracture2D;


// ============================================================================
// CHAPTER 21: 2D Behavior Tree AI & Stealth Vision Cone (Shadow-Occluded)
// ============================================================================

SW.BTStatus = Object.freeze({
  SUCCESS: 0,
  FAILURE: 1,
  RUNNING: 2,
});

class BTNode {
  tick(bb, dt) {
    return SW.BTStatus.SUCCESS;
  }
  reset() {}
}

class BTSequence extends BTNode {
  constructor(children = []) {
    super();
    this.children = children;
    this._runningIdx = 0;
  }
  tick(bb, dt) {
    for (let i = this._runningIdx, len = this.children.length; i < len; i++) {
      const status = this.children[i].tick(bb, dt);
      if (status === SW.BTStatus.RUNNING) {
        this._runningIdx = i;
        return SW.BTStatus.RUNNING;
      }
      if (status === SW.BTStatus.FAILURE) {
        this._runningIdx = 0;
        return SW.BTStatus.FAILURE;
      }
    }
    this._runningIdx = 0;
    return SW.BTStatus.SUCCESS;
  }
  reset() {
    this._runningIdx = 0;
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTSelector extends BTNode {
  constructor(children = []) {
    super();
    this.children = children;
    this._runningIdx = 0;
  }
  tick(bb, dt) {
    for (let i = this._runningIdx, len = this.children.length; i < len; i++) {
      const status = this.children[i].tick(bb, dt);
      if (status === SW.BTStatus.RUNNING) {
        this._runningIdx = i;
        return SW.BTStatus.RUNNING;
      }
      if (status === SW.BTStatus.SUCCESS) {
        this._runningIdx = 0;
        return SW.BTStatus.SUCCESS;
      }
    }
    this._runningIdx = 0;
    return SW.BTStatus.FAILURE;
  }
  reset() {
    this._runningIdx = 0;
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTParallel extends BTNode {
  constructor(children = [], policy = 'requireAll') {
    super();
    this.children = children;
    this.policy = policy; // 'requireAll' | 'requireOne'
  }
  tick(bb, dt) {
    let succ = 0;
    let fail = 0;
    const len = this.children.length;
    for (let i = 0; i < len; i++) {
      const s = this.children[i].tick(bb, dt);
      if (s === SW.BTStatus.SUCCESS) succ++;
      else if (s === SW.BTStatus.FAILURE) fail++;
    }
    if (this.policy === 'requireOne') {
      if (succ > 0) return SW.BTStatus.SUCCESS;
      if (fail === len) return SW.BTStatus.FAILURE;
    } else {
      if (fail > 0) return SW.BTStatus.FAILURE;
      if (succ === len) return SW.BTStatus.SUCCESS;
    }
    return SW.BTStatus.RUNNING;
  }
  reset() {
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTInverter extends BTNode {
  constructor(child) {
    super();
    this.child = child;
  }
  tick(bb, dt) {
    const s = this.child.tick(bb, dt);
    if (s === SW.BTStatus.SUCCESS) return SW.BTStatus.FAILURE;
    if (s === SW.BTStatus.FAILURE) return SW.BTStatus.SUCCESS;
    return SW.BTStatus.RUNNING;
  }
  reset() { this.child.reset(); }
}

class BTRepeater extends BTNode {
  constructor(child, count = -1) {
    super();
    this.child = child;
    this.count = count; // -1 = infinite
    this._current = 0;
  }
  tick(bb, dt) {
    const s = this.child.tick(bb, dt);
    if (s === SW.BTStatus.RUNNING) return SW.BTStatus.RUNNING;
    this._current++;
    if (this.count >= 0 && this._current >= this.count) {
      this._current = 0;
      return SW.BTStatus.SUCCESS;
    }
    this.child.reset();
    return SW.BTStatus.RUNNING;
  }
  reset() { this._current = 0; this.child.reset(); }
}

class BTCooldown extends BTNode {
  constructor(child, duration = 1.0) {
    super();
    this.child = child;
    this.duration = duration;
    this._timer = 0;
  }
  tick(bb, dt) {
    if (this._timer > 0) {
      this._timer -= dt;
      return SW.BTStatus.FAILURE;
    }
    const s = this.child.tick(bb, dt);
    if (s === SW.BTStatus.SUCCESS) this._timer = this.duration;
    return s;
  }
  reset() { this._timer = 0; this.child.reset(); }
}

class BTCondition extends BTNode {
  constructor(fn) {
    super();
    this.fn = fn;
  }
  tick(bb, dt) {
    return this.fn(bb, dt) ? SW.BTStatus.SUCCESS : SW.BTStatus.FAILURE;
  }
}

class BTAction extends BTNode {
  constructor(fn) {
    super();
    this.fn = fn;
  }
  tick(bb, dt) {
    const res = this.fn(bb, dt);
    if (res === true) return SW.BTStatus.SUCCESS;
    if (res === false) return SW.BTStatus.FAILURE;
    return res !== undefined ? res : SW.BTStatus.SUCCESS;
  }
}

class BehaviorTree2D {
  constructor(root = null, blackboard = {}) {
    this.root = root;
    this.blackboard = blackboard;
    this.enabled = true;
  }

  tick(dt) {
    if (!this.enabled || !this.root) return SW.BTStatus.FAILURE;
    return this.root.tick(this.blackboard, dt);
  }

  reset() {
    if (this.root) this.root.reset();
  }

  dispose() {
    this.root = null;
    this.blackboard = null;
  }
}

BehaviorTree2D.Node = BTNode;
BehaviorTree2D.Sequence = BTSequence;
BehaviorTree2D.Selector = BTSelector;
BehaviorTree2D.Parallel = BTParallel;
BehaviorTree2D.Inverter = BTInverter;
BehaviorTree2D.Repeater = BTRepeater;
BehaviorTree2D.Cooldown = BTCooldown;
BehaviorTree2D.Condition = BTCondition;
BehaviorTree2D.Action = BTAction;

/**
 * 2D Stealth Vision Cone & Line-of-Sight Sensor (Zero-GC Raycasted Fan)
 */
class VisionCone2D extends EventEmitter {
  constructor(owner = null, options = {}) {
    super();
    this.owner = owner;
    this.x = owner ? owner.x : (options.x || 0);
    this.y = owner ? owner.y : (options.y || 0);
    this.direction = options.direction || 0;
    this.useOwnerRotation = options.useOwnerRotation !== undefined ? options.useOwnerRotation : true;

    this.fovAngle = (options.fovDeg !== undefined ? options.fovDeg : 70) * SW.DEG2RAD;
    this.viewDistance = options.viewDistance !== undefined ? options.viewDistance : 260;
    this.rayCount = options.rayCount || 28;
    this.target = options.target || null;

    this.state = 'patrol'; // 'patrol' | 'suspicious' | 'alert'
    this.isTargetVisible = false;
    this.suspicion = 0; // 0..1
    this.suspicionRate = options.suspicionRate || 1.8;
    this.visible = true;

    this.patrolColor = options.patrolColor || [0.2, 0.9, 0.4, 0.25];
    this.suspiciousColor = options.suspiciousColor || [1.0, 0.85, 0.15, 0.32];
    this.alertColor = options.alertColor || [1.0, 0.18, 0.2, 0.4];

    // Pre-allocated raycast endpoints (Zero-GC)
    this._endX = new Float32Array(this.rayCount + 1);
    this._endY = new Float32Array(this.rayCount + 1);
    this._ray = new Ray2();
  }

  _castAgainstOccluders(ox, oy, dx, dy, maxDist, shadowCasters, tilemap) {
    let bestT = maxDist;

    // 1. ShadowCaster2D polygon edges
    if (shadowCasters && shadowCasters.length > 0) {
      for (let c = 0; c < shadowCasters.length; c++) {
        const caster = shadowCasters[c];
        if (!caster.enabled) continue;
        if (!caster.bounds.intersectsCircle(ox, oy, maxDist)) continue;
        const v = caster.vertices;
        const len = v.length;
        for (let i = 0; i < len; i += 2) {
          const ax = v[i];
          const ay = v[i + 1];
          const next = (i + 2) % len;
          const sdx = v[next] - ax;
          const sdy = v[next + 1] - ay;
          const denom = dx * sdy - dy * sdx;
          if (Math.abs(denom) < 1e-7) continue;

          const qpx = ax - ox;
          const qpy = ay - oy;
          const t = (qpx * sdy - qpy * sdx) / denom;
          const u = (qpx * dy - qpy * dx) / denom;
          if (t >= 0 && u >= 0 && u <= 1 && t < bestT) {
            bestT = t;
          }
        }
      }
    }

    // 2. Tilemap2D solid grid marching
    if (tilemap) {
      const step = Math.min(tilemap.tileWidth, tilemap.tileHeight) * 0.45;
      for (let t = step; t < bestT; t += step) {
        const wx = ox + dx * t;
        const wy = oy + dy * t;
        const col = Math.floor(wx / tilemap.tileWidth);
        const row = Math.floor(wy / tilemap.tileHeight);
        if (tilemap.isSolidAt(col, row)) {
          bestT = t;
          break;
        }
      }
    }

    return bestT;
  }

  update(dt, shadowCasters = null, tilemap = null) {
    if (this.owner) {
      this.x = this.owner.x;
      this.y = this.owner.y;
      if (this.useOwnerRotation) this.direction = this.owner.rotation;
    }

    // 1. Update raycasted visibility fan
    const halfFov = this.fovAngle * 0.5;
    const startA = this.direction - halfFov;
    const stepA = this.fovAngle / this.rayCount;

    for (let i = 0; i <= this.rayCount; i++) {
      const a = startA + i * stepA;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const t = this._castAgainstOccluders(this.x, this.y, dx, dy, this.viewDistance, shadowCasters, tilemap);
      this._endX[i] = this.x + dx * t;
      this._endY[i] = this.y + dy * t;
    }

    // 2. Check target visibility with Line-of-Sight
    const wasVisible = this.isTargetVisible;
    let seenNow = false;
    if (this.target && this.target.active !== false) {
      const tx = this.target.x - this.x;
      const ty = this.target.y - this.y;
      const dist = Math.hypot(tx, ty);
      if (dist <= this.viewDistance && dist > SW.EPSILON) {
        const targetAngle = Math.atan2(ty, tx);
        let diff = targetAngle - this.direction;
        while (diff > Math.PI) diff -= SW.TWO_PI;
        while (diff < -Math.PI) diff += SW.TWO_PI;
        if (Math.abs(diff) <= halfFov) {
          const hitDist = this._castAgainstOccluders(
            this.x, this.y, tx / dist, ty / dist, dist, shadowCasters, tilemap
          );
          if (hitDist >= dist - 2) {
            seenNow = true;
          }
        }
      }
    }

    this.isTargetVisible = seenNow;
    if (seenNow) {
      this.suspicion = Math.min(1, this.suspicion + this.suspicionRate * dt);
      this.state = this.suspicion >= 1 ? 'alert' : 'suspicious';
      if (!wasVisible) this.emit('detected', this.target, this);
    } else {
      this.suspicion = Math.max(0, this.suspicion - dt * 0.5);
      this.state = this.suspicion > 0.05 ? 'suspicious' : 'patrol';
      if (wasVisible) this.emit('lost', this.target, this);
    }
  }

  render(renderer) {
    if (!this.visible) return;
    const c = this.state === 'alert'
      ? this.alertColor
      : (this.state === 'suspicious' ? this.suspiciousColor : this.patrolColor);
    const col = SW.packColor(c[0], c[1], c[2], c[3]);
    const edgeCol = SW.packColor(c[0], c[1], c[2], c[3] * 0.25);
    const batch = renderer._batcher;

    for (let i = 0; i < this.rayCount; i++) {
      batch.drawTriangle(
        this.x, this.y,
        this._endX[i], this._endY[i],
        this._endX[i + 1], this._endY[i + 1],
        col, edgeCol, edgeCol,
        SW.BlendMode.NORMAL, false
      );
    }
  }

  dispose() {
    this.owner = null;
    this.target = null;
    super.dispose();
  }
}

SW.BehaviorTree2D = BehaviorTree2D;
SW.VisionCone2D = VisionCone2D;


// ============================================================================
// Scene2D Lifecycle Hooks for Chapters 19, 20 & 21
// ============================================================================

(function _hookSceneCh19_21() {
  const _origAdd = Scene2D.prototype.add;
  const _origRemove = Scene2D.prototype.remove;
  const _origFixedUpdate = Scene2D.prototype.fixedUpdate;
  const _origUpdate = Scene2D.prototype.update;
  const _origDispose = Scene2D.prototype.dispose;

  function _ensureCh19Lists(scene) {
    if (!scene.portalSystem) scene.portalSystem = new PortalSystem2D();
    if (!scene._visionCones) scene._visionCones = [];
    if (!scene._behaviorTrees) scene._behaviorTrees = [];
  }

  Scene2D.prototype.add = function (obj) {
    _ensureCh19Lists(this);
    if (obj instanceof Portal2D) return this.portalSystem.addPortal(obj);
    if (obj instanceof Mirror2D) return this.portalSystem.addMirror(obj);
    if (obj instanceof VisionCone2D) { this._visionCones.push(obj); return obj; }
    if (obj instanceof BehaviorTree2D) { this._behaviorTrees.push(obj); return obj; }
    return _origAdd.call(this, obj);
  };

  Scene2D.prototype.remove = function (obj) {
    _ensureCh19Lists(this);
    const del = (arr) => { const idx = arr.indexOf(obj); if (idx !== -1) arr.splice(idx, 1); };
    if (obj instanceof Portal2D || obj instanceof Mirror2D) {
      this.portalSystem.remove(obj);
      return this;
    }
    if (obj instanceof VisionCone2D) { del(this._visionCones); return this; }
    if (obj instanceof BehaviorTree2D) { del(this._behaviorTrees); return this; }
    return _origRemove.call(this, obj);
  };

  Scene2D.prototype.fixedUpdate = function (fixedDt) {
    _origFixedUpdate.call(this, fixedDt);
    if (this.portalSystem) {
      this.portalSystem.update(this.entities, fixedDt);
    }
  };

  Scene2D.prototype.update = function (dt) {
    _origUpdate.call(this, dt);
    if (this._visionCones) {
      const tm = this.tilemaps[0] || null;
      for (let i = 0; i < this._visionCones.length; i++) {
        this._visionCones[i].update(dt, this.shadowCasters, tm);
      }
    }
    if (this._behaviorTrees) {
      for (let i = 0; i < this._behaviorTrees.length; i++) {
        this._behaviorTrees[i].tick(dt);
      }
    }
  };

  // Preserve full rendering pipeline from Ch0-18 + Virtual Portal/Mirror FBO passes & VisionCones
  Scene2D.prototype.render = function (renderer) {
    if (this.portalSystem && !this.portalSystem._isRenderingVirtual) {
      this.portalSystem.renderVirtualPasses(renderer, this);
    }

    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.beginCapture();
    }

    renderer.clear();
    renderer.begin(this.camera, this.lights);

    if (this._parallaxBgs) {
      for (let i = 0; i < this._parallaxBgs.length; i++) {
        this._parallaxBgs[i].render(renderer, this.camera);
      }
      renderer._batcher.flush();
    }

    if (this.portalSystem) {
      this.portalSystem.renderWorldSurfaces(renderer, this.camera);
    }

    if (this._terrains) {
      for (let i = 0; i < this._terrains.length; i++) this._terrains[i].render(renderer);
    }
    for (let i = 0; i < this.tilemaps.length; i++) this.tilemaps[i].render(renderer, this.camera);
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.active && !e.parent) e.render(renderer);
    }
    if (this._ropes) {
      for (let i = 0; i < this._ropes.length; i++) this._ropes[i].render(renderer);
    }
    if (this._softBodies) {
      for (let i = 0; i < this._softBodies.length; i++) this._softBodies[i].render(renderer);
    }
    if (this._visionCones) {
      for (let i = 0; i < this._visionCones.length; i++) this._visionCones[i].render(renderer);
    }
    for (let i = 0; i < this.trails.length; i++) this.trails[i].render(renderer);
    for (let i = 0; i < this.particles.length; i++) this.particles[i].render(renderer);

    if (this._waters) {
      for (let i = 0; i < this._waters.length; i++) this._waters[i].render(renderer, this.camera);
    }

    if (this._weathers) {
      for (let i = 0; i < this._weathers.length; i++) this._weathers[i].render(renderer, this.camera);
    }

    renderer.end();

    if (this.shadowCasters.length > 0 && this.lights.length > 0) {
      if (!renderer._shadowSystem) renderer._shadowSystem = new ShadowSystem2D(renderer);
      renderer._shadowSystem.renderLightVolumes(this.camera, this.lights, this.shadowCasters);
    }

    if (this.postProcessor && this.postProcessor.enabled) {
      this.postProcessor.endCaptureAndPresent();
    }

    if (this._uis && this._uis.length > 0) {
      for (let i = 0; i < this._uis.length; i++) {
        this._uis[i].render(renderer, this.camera);
      }
    }
  };

  Scene2D.prototype.dispose = function () {
    if (this.portalSystem) {
      this.portalSystem.dispose();
      this.portalSystem = null;
    }
    if (this._visionCones) {
      for (let i = 0; i < this._visionCones.length; i++) this._visionCones[i].dispose();
      this._visionCones.length = 0;
    }
    if (this._behaviorTrees) {
      for (let i = 0; i < this._behaviorTrees.length; i++) this._behaviorTrees[i].dispose();
      this._behaviorTrees.length = 0;
    }
    _origDispose.call(this);
  };
})();

// ============================================================================
// UNIVERSAL MODULE EXPORTS (ESM + Browser Global)
// ============================================================================

if (typeof globalThis !== 'undefined') {
  globalThis.SW = SW;
  globalThis.Secondworld = SW;
}
if (typeof window !== 'undefined') {
  window.SW = SW;
  window.Secondworld = SW;
}

export { SW, SW as Secondworld };
export default SW;
