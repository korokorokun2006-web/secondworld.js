# Secondworld.js (`v1.0.0`)

[English](./README.md) | [日本語](./README.ja.md) | **한국어**

[![Zero Dependencies/WebGL Native/Zero-GC](./banner-2d.jpg)](https://korokorokun2006-web.github.io/secondworld.js/)
[![License(English): MIT](./LICENSE)](LICENSE)
[![License(日本語): MIT](./LICENSE.ja)](LICENSE.ja)
[![License(한국어): MIT](./LICENSE.ko)](LICENSE.ko)

**외부 라이브러리 의존성 제로 · 차세대 퓨어 2D 네이티브 WebGL 게임 엔진.**
PixiJS나 Phaser, 외부 물리 엔진을 전혀 사용하지 않고 바닥부터 구축했습니다. Zero-GC 스프라이트 및 폴리곤 배치 렌더링, 노멀 맵 대응 2D 라이팅 및 실시간 소프트 섀도우, 2D 물리 수면 시뮬레이션, 픽셀 파괴 가능 지형, 보로노이 파쇄, 동적 다국어/한글 비트맵 폰트까지 단일 파일에 통합되어 있습니다.

> **Dimensional Trilogy (차원 3부작)**:
> - **Secondworld.js (`SW`)** — 순수 2D WebGL 게임 엔진([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — 순수 3D WebGL 게임 엔진([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js))
> - **Fourworld.js (`FW`)** — 순수 4D WebGL 게임 엔진([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))

---

## ✨ 주요 기능

- **초고속 Zero-GC 스프라이트 & 벡터 배치 렌더링**: 인터리브 `ArrayBuffer`를 통해 1회 플러시당 최대 16,384개의 쿼드를 일괄 렌더링합니다. 프러스텀 컬링, Z-정렬, 안티앨리어싱이 적용된 `Graphics2D`(선분, 다각형, 베지어 곡선)를 완비했습니다.
- **2D 동적 라이팅 & 실시간 소프트 섀도우**: `PointLight2D`, `SpotLight2D`, 2D 노멀 맵 셰이딩 및 `ShadowCaster2D` 뒤쪽으로 가시광 폴리곤을 레이캐스트하는 `ShadowSystem2D`를 제공합니다.
- **2D 강체 물리 · 비히클 · 파괴 가능 월드**: 풀링된 `Quadtree2D` 광역 충돌 판정, SAT 충돌 해결(원, AABB, OBB, 볼록 다각형), `CharacterController2D`(코요테 타임, 선입력, 경사로, 통과 발판), `WheelJoint2D` 서스펜션, `Water2D`(1D 스프링 격자 파문 및 부력), `DestructibleTerrain2D`(픽셀 단위 지형 파괴 및 노멀 재계산), `Fracture2D`(UV 유지 보로노이 파쇄)를 지원합니다.
- **2D 스켈레탈 애니메이션 · IK · 로프 · 소프트바디**: `Animator2D`, 계층형 `Skeleton2D` / `Bone2D`, 2D FABRIK `IKChain2D`, `VerletRope2D`, 면적 압력 유지형 `SoftBody2D`를 내장했습니다.
- **타일맵 · 오토타일 · AI · 날씨 연출**: `Tilemap2D`(4-bit/8-bit 오토타일 및 콜라이더 자동 병합), 시선 스무딩이 포함된 Zero-GC A* `NavGrid2D`, `BehaviorTree2D`, 장애물 차폐 대응 `VisionCone2D`, `ParallaxBackground2D`, `Weather2D`(비, 눈, 벚꽃, 모래폭풍, 낙뢰)를 제공합니다.
- **포스트 프로세싱 · 동적 다국어 폰트 · 공간 오디오**: `PostProcessor2D`(블룸, CRT 스캔라인 및 곡면 왜곡, 픽셀화, 충격파), 한글/일본어 등 멀티바이트 문자를 `texSubImage2D`로 동적 아틀라스화하는 `BitmapFont2D`, GPU 배치 `UI2D`, 2D 도플러 및 신스 효과음 `Audio2D`, `ReplayRecorder2D`, 16바이트 바이너리 통신 `NetSync2D`를 포함합니다.

---

## 🚀 빠른 시작 (Quick Start)

### 설치

```bash
npm install secondworld.js
```

또는 ES Modules / `<script>` 태그에서 직접 불러와 사용할 수 있습니다:

```html
<canvas id="game-canvas" style="width: 100vw; height: 100vh; display: block;"></canvas>
<script type="module">
  import SW from './secondworld.js';

  const canvas = document.getElementById('game-canvas');
  const game = new SW.Game(canvas);
  game.debugHUD.toggle(true);

  const scene = new SW.Scene2D();
  scene.camera.setBounds(-1000, -1000, 1000, 1000);

  // 프로시저럴 텍스처가 적용된 2D 물리 박스 생성
  const tex = SW.Texture2D.createChecker(64, 64, 16);
  const box = new SW.Entity2D(tex, 64, 64);
  box.setCollider(SW.Collider2D.obb(64, 64, { restitution: 0.6 }));
  scene.add(box);

  // 화면 하단에 인터랙티브 2D 물리 수면 배치
  const water = new SW.Water2D(-400, 180, 800, 220);
  scene.add(water);

  // 2D 포인트 라이트 추가
  const light = new SW.PointLight2D(0, -80, 420, 0.4, 0.85, 1.0, 1.4);
  scene.add(light);

  game.pushScene(scene);
  game.start();
</script>
```

---

## 🌌 Dimensional Trilogy (차원 3부작) 비교

| 기능 및 사양 | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **대상 차원** | **2D (`X, Y`)** | 3D (`X, Y, Z`) | 4D (`X, Y, Z, W`) |
| **회전군** | **`SO(2)` (각도)** | `SO(3)` (사원수) | `SO(4)` (이중 사원수 `Rotor4D` / 6평면) |
| **공간 분할** | **`Quadtree2D` (2² = 4)** | `Octree3D` (2³ = 8) | `Hexadecatree4D` (2⁴ = 16) |
| **렌더링 코어** | **Zero-GC 스프라이트/폴리곤 배치 + 2D 그림자** | PBR-Lite + 섀도우 맵 + 인스턴싱 | Zero-GC 4D 초평면 슬라이서 & 4D 투시 투영 |
| **외부 의존성** | **0** | 0 | 0 |

---

## 📄 라이선스

MIT License © 2026 Secondworld.js Contributors
