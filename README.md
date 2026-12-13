# Secondworld.js (`v1.0.0`)

**English** | [日本語](./README.ja.md)

[![Zero Dependencies](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![WebGL Native](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![Zero-GC](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![License: MIT](https://shields.io)](LICENSE)

**A pure, zero-dependency 2D native WebGL game engine.**
Built from scratch without PixiJS, Phaser, or external physics libraries—featuring a Zero-GC sprite & polygon batcher, 2D normal-mapped lighting with real-time raycasted soft shadows, 2D physical spring water, pixel-destructible terrain, Voronoi rigid-body shatter, and dynamic Japanese/multibyte bitmap fonts.

> Part of the **Dimensional Trilogy**:
> - **Secondworld.js (`SW`)** — Pure 2D WebGL Game Engine ([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — Pure 3D WebGL Game Engine ([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js
))
> - **Fourworld.js (`FW`)** — Pure 4D WebGL Game Engine ([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))

---

## ✨ Key Features

- **Ultra-Fast Zero-GC Sprite & Vector Batcher**: Interleaved `ArrayBuffer` (`Float32Array` / `Uint32Array`) batching up to 16,384 quads per flush with automatic frustum culling, Z-layer sorting, and anti-aliased `Graphics2D` primitives (lines, polygons, Bézier curves).
- **2D Dynamic Lighting & Real-Time Soft Shadows**: `PointLight2D`, `SpotLight2D`, tangent-space 2D normal mapping, and `ShadowSystem2D` (Zero-GC visibility raycasting behind `ShadowCaster2D` polygons).
- **2D Physics, Vehicles & Destructible Worlds**: Pooled `Quadtree2D` broadphase, SAT collision solver (`Circle`, `AABB`, `OBB`, convex `Polygon`), `CharacterController2D` (coyote time, jump buffer, slopes, one-way platforms), `WheelJoint2D` vehicle suspension, `Water2D` (1D spring-grid ripples + buoyancy), `DestructibleTerrain2D` (pixel carving & normal recomputation), and `Fracture2D` (UV-preserving Voronoi shatter).
- **2D Skeletal Animation, IK, Rope & Soft-Body**: `Animator2D`, hierarchical `Skeleton2D` / `Bone2D`, 2D FABRIK `IKChain2D`, `VerletRope2D`, and pressure-preserving `SoftBody2D`.
- **Tilemap, Auto-Tiling, AI & Weather**: `Tilemap2D` (4-bit / 8-bit auto-tiling + merged colliders), Zero-GC A* `NavGrid2D` with line-of-sight smoothing, `BehaviorTree2D`, `VisionCone2D` (shadow-occluded stealth cones), `ParallaxBackground2D`, and `Weather2D` (rain, snow, sakura, sandstorm, lightning).
- **Post-Processing, Dynamic Fonts & Spatial Audio**: `PostProcessor2D` (Bloom, CRT scanlines/curvature, pixelate, shockwave), dynamic `BitmapFont2D` (on-demand Japanese/CJK `texSubImage2D` glyph packing), GPU-batched `UI2D`, `Audio2D` (2D Doppler + synth SFX), `ReplayRecorder2D`, and 16-byte binary `NetSync2D`.

---

## 🚀 Quick Start

### Installation

```bash
npm install secondworld.js
```

Or import directly via ES Modules / `<script>` tag:

```html
<canvas id="game-canvas" style="width: 100vw; height: 100vh; display: block;"></canvas>
<script type="module">
  import SW from './secondworld.js';

  const canvas = document.getElementById('game-canvas');
  const game = new SW.Game(canvas);
  game.debugHUD.toggle(true);

  const scene = new SW.Scene2D();
  scene.camera.setBounds(-1000, -1000, 1000, 1000);

  // Create a procedural checker sprite with 2D physics
  const tex = SW.Texture2D.createChecker(64, 64, 16);
  const box = new SW.Entity2D(tex, 64, 64);
  box.setCollider(SW.Collider2D.obb(64, 64, { restitution: 0.6 }));
  scene.add(box);

  // Add interactive 2D spring water below
  const water = new SW.Water2D(-400, 180, 800, 220);
  scene.add(water);

  // Add a dynamic 2D point light
  const light = new SW.PointLight2D(0, -80, 420, 0.4, 0.85, 1.0, 1.4);
  scene.add(light);

  game.pushScene(scene);
  game.start();
</script>
```

---

## 🌌 Dimensional Trilogy Comparison

| Feature | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **Dimension** | **2D (`X, Y`)** | 3D (`X, Y, Z`) | 4D (`X, Y, Z, W`) |
| **Rotation Group** | **`SO(2)` (Angle)** | `SO(3)` (Quaternion) | `SO(4)` (Double-Quaternion `Rotor4D`, 6 Planes) |
| **Spatial Partition** | **`Quadtree2D` (2² = 4)** | `Octree3D` (2³ = 8) | `Hexadecatree4D` (2⁴ = 16) |
| **Rendering Core** | **Zero-GC Sprite/Polygon Batch + 2D Shadows** | PBR-Lite + Shadow Map + Instancing | Zero-GC 4D Hyperplane Slicer & 4D Perspective |
| **Dependencies** | **0** | 0 | 0 |

---

## 📄 License

MIT License © 2026 Secondworld.js Contributors

