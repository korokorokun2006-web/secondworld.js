# Secondworld.js (`v1.0.0`)

[English](./README.md) | **日本語**

[![Zero Dependencies](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![WebGL Native](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![Zero-GC](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)
[![License: MIT](https://shields.io)](LICENSE)

**外部ライブラリ依存ゼロ・次世代ピュア2DネイティブWebGLゲームエンジン。**
PixiJSやPhaser、外部物理エンジンを一切使わずゼロから構築。Zero-GCスプライト＆ポリゴンバッチ描画、法線マップ対応2Dライティング＆リアルタイムソフトシャドウ、2D物理水面シミュレーション、ピクセル破壊可能地形、ボロノイ破砕、動的日本語ビットマップフォントまでを単一ファイルに統合しています。

> **Dimensional Trilogy（次元三部作）**:
> - **Secondworld.js (`SW`)** — 純粋2D WebGLゲームエンジン([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — 純粋3D WebGLゲームエンジン([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js))
> - **Fourworld.js (`FW`)** — 純粋4D WebGLゲームエンジン([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))

---

## ✨ 主な機能

- **超高速 Zero-GC スプライト & ベクターバッチ描画**: インターリーブ `ArrayBuffer` により1フラッシュ最大16,384クワッドを一括描画。フラスタムカリング、Zソート、アンチエイリアス付き `Graphics2D`（線分・多角形・ベジェ曲線）を完備。
- **2D動的ライティング & リアルタイムソフトシャドウ**: `PointLight2D`、`SpotLight2D`、2D法線マップシェーディング、および `ShadowCaster2D` の背後へ可視光ポリゴンをレイキャストする `ShadowSystem2D`。
- **2D剛体物理・ビークル・破壊可能ワールド**: プール化 `Quadtree2D` 広域判定、SAT衝突解決（円・AABB・OBB・凸多角形）、`CharacterController2D`（コヨーテタイム・先行入力・坂道・すり抜け床）、`WheelJoint2D` サスペンション、`Water2D`（1Dバネ格子波紋＆浮力）、`DestructibleTerrain2D`（ピクセル単位の地形破壊＆法線再計算）、`Fracture2D`（UV保持ボロノイ破砕）。
- **2Dスケルタルアニメーション・IK・ロープ・ソフトボディ**: `Animator2D`、階層型 `Skeleton2D` / `Bone2D`、2D FABRIK `IKChain2D`、`VerletRope2D`、面積圧力保持型 `SoftBody2D`。
- **タイルマップ・オートタイル・AI・天候演出**: `Tilemap2D`（4-bit/8-bitオートタイル＆コライダー自動結合）、視線スムージング付きZero-GC A* `NavGrid2D`、`BehaviorTree2D`、障害物遮蔽対応 `VisionCone2D`、`ParallaxBackground2D`、`Weather2D`（雨・雪・桜・砂嵐・落雷）。
- **ポストプロセス・動的日本語フォント・空間オーディオ**: `PostProcessor2D`（ブルーム・CRT走査線＆湾曲・ピクセル化・衝撃波）、日本語/マルチバイト文字を `texSubImage2D` で動的アトラス化する `BitmapFont2D`、GPUバッチ `UI2D`、2Dドップラー＆シンセ効果音 `Audio2D`、`ReplayRecorder2D`、16バイトバイナリ通信 `NetSync2D`。

---

## 🚀 クイックスタート

### インストール

```bash
npm install secondworld.js
```

または ES Modules / `<script>` タグから直接読み込んで使用できます：

```html
<canvas id="game-canvas" style="width: 100vw; height: 100vh; display: block;"></canvas>
<script type="module">
  import SW from './secondworld.js';

  const canvas = document.getElementById('game-canvas');
  const game = new SW.Game(canvas);
  game.debugHUD.toggle(true);

  const scene = new SW.Scene2D();
  scene.camera.setBounds(-1000, -1000, 1000, 1000);

  // プロシージャルテクスチャ付きの2D物理ボックスを生成
  const tex = SW.Texture2D.createChecker(64, 64, 16);
  const box = new SW.Entity2D(tex, 64, 64);
  box.setCollider(SW.Collider2D.obb(64, 64, { restitution: 0.6 }));
  scene.add(box);

  // 画面下部にインタラクティブな2D物理水面を配置
  const water = new SW.Water2D(-400, 180, 800, 220);
  scene.add(water);

  // 2Dポイントライトを追加
  const light = new SW.PointLight2D(0, -80, 420, 0.4, 0.85, 1.0, 1.4);
  scene.add(light);

  game.pushScene(scene);
  game.start();
</script>
```

---

## 🌌 Dimensional Trilogy（次元三部作）比較

| 機能・仕様 | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **対象次元** | **2D (`X, Y`)** | 3D (`X, Y, Z`) | 4D (`X, Y, Z, W`) |
| **回転群** | **`SO(2)` (角度)** | `SO(3)` (四元数) | `SO(4)` (二重四元数 `Rotor4D` / 6平面) |
| **空間分割** | **`Quadtree2D` (2² = 4)** | `Octree3D` (2³ = 8) | `Hexadecatree4D` (2⁴ = 16) |
| **描画コア** | **Zero-GC スプライト/ポリゴンバッチ + 2D影** | PBR-Lite + シャドウマップ + インスタンシング | Zero-GC 4D超平面スライサー & 4D透視投影 |
| **外部依存** | **0** | 0 | 0 |

---

## 📄 ライセンス

MIT License © 2026 Secondworld.js Contributors

