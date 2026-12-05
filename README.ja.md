# 🟩 Secondworld.js (`SW`)

[![License: MIT](https://shields.io)](LICENSE)
[![Zero Dependencies](https://shields.io)]()
[![WebGL](https://shields.io)](https://korokorokun2006-web.github.io/secondworld.js/)

**外部ライブラリ完全ゼロ・単一ファイル完結の純粋 2D ネイティブ WebGL & Web Audio ゲームエンジン**  
*Dimensional World Engines（次元三部作）* シリーズの 2D エンジンです（姉妹エンジン：[Thirdworld.js (3D)](https://github.com/korokorokun2006-web/thirdworld.js) / [Fourworld.js (4D)](https://github.com/korokorokun2006-web/fourworld.js)）。

[🇺🇸 English README](./README.md)

## ✨ 主な機能（全22章・オールインワン構成）
- **完全ゼロ依存・単一ファイル完結**: 外部ライブラリは一切不要。ブラウザ標準の WebGL 1.0/2.0 と Web Audio API のみで動作します。
- **Zero-GC（ガベージコレクション回避）設計**: 事前確保した `ArrayBuffer` / `Float32Array` バッチバッファ、オブジェクトプール、スクラッチインスタンスを再利用し、60FPS 動作中のフレームスパイクを排除します。
- **超高速スプライトバッチ描画＆ベクターグラフィックス**: 数千〜数万個のスプライト一括描画、ブレンドモード切替、視錐台カリング、アンチエイリアス対応 `Graphics2D`。
- **2Dダイナミックライティング＆リアルタイムソフトシャドウ**: 2D法線マップライティング（`PointLight2D`, `SpotLight2D`）と、レイキャスト可視領域計算によるリアルタイム 2D ソフトシャドウ（`ShadowCaster2D`）。
- **インタラクティブ物理＆破壊表現**: `Quadtree2D` 空間分割、2D SAT 剛体物理、波動＆浮力シミュレーション水面（`Water2D`）、ピクセル単位でえぐり取れる破壊地形（`DestructibleTerrain2D`）、`VerletRope2D`、`SoftBody2D`、車輪サスペンション（`WheelJoint2D`）、2D ボロノイ剛体破砕（`Fracture2D`）。
- **プラットフォーマー制御＆ゲームAI**: コヨーテタイム・ジャンプ先行入力・坂道・すり抜け床対応の `CharacterController2D`、オートタイル対応 `Tilemap2D`、A* 経路探索 `NavGrid2D`、`BehaviorTree2D`、壁で遮蔽されるステルス視界コーン（`VisionCone2D`）。
- **空間ポータル＆ポストプロセス・日本語UI**: FBO 描画の `Portal2D` & `Mirror2D`、Bloom・CRTブラウン管・衝撃波エフェクト、2D ドップラー空間オーディオ、ダンジョン自動生成、バイナリ同期、日本語動的グリフアトラス対応 `BitmapFont2D` + `UI2D`。

## 🚀 クイックスタート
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

## 📜 ライセンス
[MIT License](./LICENSE)
