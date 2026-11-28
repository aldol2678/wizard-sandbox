# Phase 1 — Rust 파괴 물리 코어: 본편 통합 계획

> 상태: 코어 + 폴백 + 패리티 검증 + 모바일 데모 배포 완료. **아티팩트 본편은 건드리지 않음.**
> 라이브 데모: https://wizard-wasm-pilot-v2.pages.dev/ (프리뷰: https://760bc539.wizard-wasm-pilot-v2.pages.dev)
> 이 문서는 부모 에이전트(아티팩트 통합 담당)가 본편의 JS 파괴 물리를 Rust 코어로 교체할 때 읽는 계획서다.

## 1. 패키지 내용 (~/workspace/wasm-pilot/v2/)

| 파일 | 내용 | 크기 |
|---|---|---|
| `house.wasm` | Rust 코어 (ABI v2), 릴리스 빌드 | 43,147 B, SHA-256 `cb116212866d6b2196c2aa4d2f41da136acf7be230e9f3a99684ac3d35f186e1` |
| `wasm-core.js` | 수제 파사드 `HouseWasmCore.load('house.wasm')` (wasm-bindgen 없음) | 2,689 B |
| `fallback.js` | 순수 JS 동일 물리 `HouseFallback.createEngine()` | 18,406 B |
| `index.html` / `app.js` | 모바일 최적화 데모 페이지 (Fable 5.2 CLI 생성) | 7,007 B / 14,118 B |
| `rust-core/` | Rust 소스 (`house-core` 0.2.0, 의존성 0개) | `src/lib.rs` + `src/physics.rs` |
| `tests/parity.test.js` | Rust WASM ↔ JS 폴백 대조 테스트 (Node, 의존성 없음) | — |
| `build.sh` | cargo test → wasm 빌드 → 패리티 → dist/ 스테이징 | — |
| `dist/` | 배포된 5개 파일과 동일 | — |

## 2. 코어 API (ABI v2, 숫자만 오간다)

엔진 두 개가 **완전히 같은 API**를 노출한다. `mode`만 `RUST_WASM` / `JS_FALLBACK`으로 다르다.

```
engine.abiVersion()            // 2
engine.init()                  // 월드 초기화 (집 레이아웃으로 시작)
engine.reset()                 // 모든 블록을 home pose로 복원 (R 되돌리기)
engine.layout(kind)            // 0 = 12블록 탑, 1 = 집+석탑 110블록, 2 = 21x21 들판 441블록
engine.setBlock(i, x,y,z, qw,qx,qy,qz, hx,hy,hz)  // 블록 추가(i==count) 또는 교체, home pose 함께 저장
engine.step(dt)                // 고정 스텝 1회 (dt는 1/60 권장, 내부에서 최대 3서브스텝)
engine.blockCount()            // 블록 수
engine.blockGet(i, field)      // 0=x 1=y 2=z 3=vx 4=vy 5=vz 6=qw 7=qx 8=qy 9=qz
                               // 10=wx 11=wy 12=wz 13=state(0 static/1 active/2 sleep)
                               // 14=hx 15=hy 16=hz — 범위 밖 인덱스/필드는 0
engine.impulse(i, vx,vy,vz)    // 블록 하나에 속도 충격 (깨우고 속도 더함)
engine.explode(cx,cy,cz, radius, power)   // 방사형 폭발 + 0.35 위쪽 편향, 거리 감쇠
engine.knockback(dx,dy,dz, power)         // 균일 방향 넉백 (바람칼)
engine.erupt(cx,cz, radius, power)        // 위쪽 + 0.5 바깥쪽 분출 (용암)
```

물리 상수 (Rust `physics.rs`와 JS `fallback.js`에 동일하게 하드코딩): 중력 16.5, DT 1/60,
반발 0.2(블록 간 0.1), 지면 마찰 6.0, 각감쇠 0.2, 수면 임계 선속 0.08 / 각속 0.35 / 0.5초,
지지 붕괴 지연 0.12초, 지지 간격 0.06.

## 3. 본편 JS 물리 → Rust 코어 교체 지도

본편(아티팩트 `mabeobsa-saendeubagseu-peurototaib`, 빌드 `b652e7b3`)은 `Piece` 클래스 +
`stepPhysics()`의 순수 JS 물리다. 교체는 **호출 지점만** 바꾸는 것이 원칙이다.

| 본편 요소 | 교체 방법 |
|---|---|
| 441개 `Piece` 생성 (집+석탑+나무/바위/울타리) | 시작 시 각 Piece의 위치·회전(쿼터니언)·반치수를 `setBlock(i, ...)`으로 한 번씩 코어에 로드. 코어 내장 레이아웃(집 110 / 들판 441)은 데모용이므로 본편 배치는 반드시 `setBlock`으로 넘길 것. |
| 매 프레임 `stepPhysics()` | `engine.step(1/60)` 한 줄로 교체. 고정 타임스텝·최대 서브스텝 규칙은 코어 내부에 이미 있음. |
| 매 프레임 Piece → 메시 동기화 | `blockGet(i, 0..2)` 위치 + `blockGet(i, 6..9)` 쿼터니언을 메시 position/quaternion에 복사 (데모 `app.js`의 `syncMeshes()`와 동일). |
| 파이어볼/물보라/바위 던지기 명중 | 명중점에서 `engine.explode(x, y, z, radius, power)` — 반경·위력은 주문별 기존 값 재사용. |
| 바람칼 | `engine.knockback(dx, dy, dz, power)` — 기존 바람 방향·위력 그대로. |
| 증기 폭발 / 불폭풍 | `engine.explode(...)` (반경·위력만 다르게). |
| 용암 분출 | `engine.erupt(cx, cz, radius, power)` — 기존 용암 웅덩이 중심 좌표 사용. |
| R 되돌리기 (`resetWorld`) | `engine.reset()` — home pose로 복원. 단, 본편의 되돌리기는 lerp/slerp 연출이므로, 즉시 복원 대신 JS 쪽에서 현재 pose → home pose로 보간하면서 그 사이 코어를 멈추거나(스텝 중단) 보간 결과를 `setBlock`으로 되먹이는 방식 중 하나를 선택할 것. **연출 방식은 통합 담당이 결정.** 발사체·토네이도·용암 웅덩이 제거는 기존 JS 코드 그대로 둔다. |
| 지지 붕괴 (support graph + fallTimer) | 코어 내부에 이미 있음 (지면 접촉 또는 아래 블록과 간격 ≤0.06 + XZ 겹침 ×0.9, 미지지 0.12초 후 낙하, 정지 0.5초 후 sleep). 본편의 `buildSupports()`/`fallTimer`는 삭제하고 코어에 맡긴다. |
| 불타기/그을림/용암 녹이기 | **코어에 없음.** 1단계 범위를 벗어나므로 JS 쪽에 그대로 둔다 (시각 효과 + 필요 시 해당 블록에 `impulse`/`setBlock`으로 간접 조작). |

## 4. 프레임당 경계를 오가는 데이터

- **JS → Rust (매 프레임):** `step(dt)` 1회 호출. 주문이 터진 프레임에만 `explode`/`knockback`/`erupt`/`impulse` 1~수 회.
- **Rust → JS (매 프레임):** 블록당 위치 3개 + 쿼터니언 4개 = 7개 숫자 × 441개 블록.
  데모는 `blockGet`을 블록당 17회 호출하는 단순한 방식을 쓴다 (441×17 ≈ 7,500회 경계 호출/프레임).
  본편 통합 시에는 **벌크 스냅샷 export 추가를 권장한다** (`tw_snapshot` 같은 함수로
  Float64Array 한 번에 읽기 — wasm 메모리 공유). 데모의 방식이 프레임 시간에서 병목으로
  나타나면(데모 페이지의 스텝 ms vs 프레임 ms를 볼 것) 그때 추가하는 것으로 충분하고,
  1단계에서는 필수가 아니다.
- **폴백:** `HouseWasmCore.load()`가 실패하면(404, MIME, ABI 불일치, export 누락)
  즉시 `HouseFallback.createEngine()`으로 전환하고 배지를 `JS_FALLBACK`으로 표시한다.
  두 엔진의 API와 수치가 동일하므로(패리티 검증됨) 게임 코드는 엔진을 몰라도 된다.

## 5. 검증 결과 (2026-11-28)

- `cargo test`: **8/8 PASS** (기울어진 블록 낙하·정착, 자유 회전 각도, 탑 2초 안정+수면,
  지지 붕괴, 폭발 후 정착, 리셋 복원, setBlock 커스텀 배치, 441 들판 안정·유계).
- 패리티 테스트 (`tests/parity.test.js`, 허용 오차 1e-6): **전 시나리오 PASS**
  - A 집 110블록 300스텝 (폭발 60·바람 120·용암 180·충격 240): 10개 이상 이동, 3개 이상 회전 확인.
  - B 탑 12블록 120스텝 (충격 60).
  - C 들판 441블록 60스텝 (폭발 30): 게임 규모에서 패리티 확인.
  - 파사드 검증: 잘못된 ABI(99)·export 누락을 거부, 범위 밖 get은 0.
  - 최종 보고: `PASS: all scenarios, wasm 43147 bytes, exports 12/12`.
- Node 스텝 시간 (441블록, 폭발 직후 전부 활성, 300스텝 평균 — **브라우저 프레임 시간이 아님**):
  Rust WASM **6.79 ms/step**, JS 폴백 **8.36 ms/step** (약 1.2배).
  참고: `opt-level = "s"` 빌드는 13.79 ms/step으로 JS보다 2배 느렸고, `opt-level = 3`으로
  바꾸자 6.79 ms/step이 됐다. 크기 대가 +3,272 B (39,875 → 43,147 B). 이 결정은
  `rust-core/Cargo.toml`에 `opt-level = 3`으로 고정돼 있다.
- 라이브 검증 (curl): `https://wizard-wasm-pilot-v2.pages.dev/` 200 (7,007 B, text/html),
  `/house.wasm` 200 (43,147 B, `application/wasm`), SHA-256이 로컬 빌드와 **바이트 동일**
  (`cb116212…f186e1`), `/app.js`·`/fallback.js`·`/wasm-core.js` 전부 200, Three.js CDN 200.

## 6. Rapier 결정: 채택 안 함 (핸드롤)

- 본편 물리는 이미 단순화된 커스텀 모델이다 (구 근사 충돌 + 지지 그래프).
  Rapier를 붙이면 **정확한 JS 패리티가 불가능**해져 초록길 P2 방식의 "같은 입력 → 같은 결과"
  검증이 깨진다. 또 WASM 크기가 수백 KB 단위로 커진다.
- 핸드롤 코어는 본편 모델을 그대로 미러링하므로 패리티가 0에 가깝게 나온다
  (실측: 전 시나리오 허용 오차 1e-6 이내 PASS).
- 단, **의도적 편차 1건**이 있다: 쌍 충돌을 본편의 구 근사(반경 ×0.72) 대신
  월드 AABB 최소 침투 방식으로 했다. 정지 상태에서 쌓인 블록의 구가 서로 겹쳐
  구 모델이 스택을 터뜨리기 때문이다. 0.72 구 반경은 헬퍼로 남아 있으나 솔버는 안 쓴다.
  이 편차 때문에 패리티는 Rust↔JS 폴백 사이에서만 정의되고, 본편 구 모델과의
  수치 일치는 주장하지 않는다 — 통합 후 플레이 감각으로 최종 판단할 것.
- Rapier는 나중에 진짜 강체 쌓기(회전 있는 안정 스태킹)가 필요해지면 재검토한다.

## 7. 아직 검증 안 된 것 (정직한 기록)

- **실제 브라우저 플레이 미검증.** 이 단계에서는 라이브 브라우저로 배지·붕괴 장면을
  직접 보지 못했다. 데모 페이지의 RUST_WASM 배지·집 붕괴·엔진 전환·FPS 표시는
  부모 에이전트의 라이브 브라우저 확인 또는 알돌 폰 테스트가 필요하다.
- **같은 폰 프레임 시간 비교 미측정.** 데모 페이지에 FPS/프레임 ms/스텝 ms 표시와
  엔진 전환 버튼을 넣어 뒀으니, 같은 폰·같은 장면에서 RUST_WASM과 JS_FALLBACK의
  숫자를 읽어 비교하는 것이 남은 숙제다 (아크 조언 #2). Node 스텝 시간은 참고용일 뿐
  프레임 시간이 아니다.
- **본편 441개 배치 로드 미검증.** `setBlock`으로 커스텀 배치를 넣는 단위 테스트는
  통과했으나, 본편의 실제 집+석탑+나무/바위/울타리 441개 배치를 통째로 로드한 적은 없다.
- **벌크 스냅샷 export 없음.** 위 §4 참고 — 필요해지면 추가한다.
- **불타기/그을림/녹이기는 코어 밖.** §3 표 참고.

## 8. 통합 담당이 할 일 (체크리스트)

1. `house.wasm` + `wasm-core.js` + `fallback.js`를 아티팩트에 첨부 (정적 파일).
2. 시작 시 WASM 비동기 로드 → 실패 시 JS 폴백 + 배지 표시 (데모 `app.js`의 `acquire`/`startEngine` 패턴 재사용).
3. 본편 441개 Piece를 `setBlock`으로 로드 (home pose 포함).
4. `stepPhysics()` 호출 지점을 `engine.step(1/60)`으로 교체. 발사체·토네이도·용암 웅덩이·파티클·R 연출은 JS에 둔다.
5. 주문 명중 지점을 §3 표대로 `explode`/`knockback`/`erupt`에 연결.
6. 모바일 그래픽 설정(본편에 이미 있음)은 그대로 두고, 데모의 모바일 기본값(픽셀비율 ≤1.5·그림자 off)은 참고만 한다.
7. 라이브 브라우저에서 확인: RUST_WASM 배지, 주문 → 붕괴, R 되돌리기, 모바일 터치, FPS/스텝 ms 읽기.
8. 프레임 시간이 기대에 못 미치면 벌크 스냅샷 export 추가를 검토한다.
