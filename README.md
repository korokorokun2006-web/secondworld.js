# 🟩 Secondworld.js (`SW`)

[![License: MIT](https://shields.io)](LICENSE)
[![Zero Dependencies](https://shields.io)]()
[![WebGL](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)

**Pure, zero-dependency, single-file native WebGL & Web Audio 2D game engine.**  
Part of the *Dimensional World Engines* series alongside [Thirdworld.js (3D)](https://github.com/korokorokun2006-web/thirdworld.js) and [Fourworld.js (4D)](https://github.com/korokorokun2006-web/fourworld.js).

## ✨ Key Features (22 Chapters, All-in-One)
- **Zero External Dependencies & Single-File**: Built 100% from scratch on WebGL 1.0/2.0 and Web Audio API.
- **Zero-GC Architecture**: Pre-allocated `ArrayBuffer` / `Float32Array` batching, object pools, and scratch math instances eliminate GC frame spikes.
- **Ultra-Fast Sprite Batcher & Vector Graphics**: Thousands of sprites, blend modes, frustum culling, and anti-aliased `Graphics2D`.
- **2D Dynamic Lighting & Soft Shadows**: 2D normal-map lighting (`PointLight2D`, `SpotLight2D`) and real-time raycast visibility shadows (`ShadowCaster2D`).
- **Interactive Physics & Destruction**: `Quadtree2D` broadphase, 2D SAT rigid-body physics, `Water2D` wave & buoyancy simulation, `DestructibleTerrain2D` pixel carving, `VerletRope2D`, `SoftBody2D`, `WheelJoint2D` vehicle suspension, and `Fracture2D` Voronoi shattering.
- **Platformer & AI**: `CharacterController2D` (coyote time, jump buffering, slopes, one-way platforms), auto-tiling `Tilemap2D`, A* `NavGrid2D`, `BehaviorTree2D`, and wall-occluded `VisionCone2D`.
- **Non-Euclidean Portals & Post-Processing**: FBO `Portal2D` & `Mirror2D`, Bloom, CRT scanlines, shockwave distortion, 2D Doppler audio, procedural dungeon generator, binary net-sync, and dynamic Japanese/Unicode `BitmapFont2D` + `UI2D`.

## 🚀 Quick Start
```javascript
import SW from './secondworld.js';

const game = new SW.Game('#canvas');
game.resize(window.innerWidth, window.innerHeight);

const scene = new SW.Scene2D();
const player = new SW.Entity2D(SW.Texture2D.createChecker(32, 32), 32, 48);
player.setCollider(SW.Collider2D.aabb(32, 48));
player.controller = new SW.CharacterController2D(player, { mode: 'platformer' });
scene.add(player);

game.pushScene(scene);
game.start();
```

## 📜 License
[MIT License](./LICENSE)
