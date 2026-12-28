# dsp-test — Rubber Band R3 / R2 vs WSOLA 비교 테스트

라이브: https://hadongsu-a11y.github.io/dsp-test-/ (저장소 `hadongsu-a11y/dsp-test-`; 이름을 `dsp-test` 로 바꾸면 주소도 `/dsp-test/` 가 됩니다)

저장소: https://github.com/hadongsu-a11y/dsp-test-

본 앱(`hadongsu-a11y/chord-charts`)과 **완전히 분리된** 실시간 오디오 DSP 비교 테스트 페이지입니다.
본 앱은 전혀 건드리지 않았고, 이 저장소에는 **코드·WASM·라이선스만** 올라갑니다. 오디오 파일은 저장소에 없습니다.

## 기능

- **엔진 실시간 전환 (재생 중에도 위치·키·속도·A–B 구간 유지)**
  - `Rubber Band R3` (finer, 고음질) — 윈도우 `짧게` / `표준` 선택 가능
  - `Rubber Band R2` (faster, 경량)
  - `WSOLA` — 본 앱 `projects/chord-charts/pitch-worklet.js` 스테레오 WSOLA 복사본(+속도·A–B 루프 확장)
- **포먼트 보존 ON/OFF** — Rubber Band R3·R2 모두 지원 (WSOLA는 미지원이라 UI에서 비활성 표시)
- **Anytune 스타일 연습 컨트롤**
  - 키 변환 `−` / `+` 스텝퍼 (`−12` ~ `+12 st`), 가운데를 누르면 `0 (Original)`
  - 속도 `0.50x` ~ `1.50x` 슬라이더 + 프리셋 `0.75x` / `1.0x` / `1.25x`
  - `A` / `B` / `해제` A–B 구간 반복 (엔진 내부에서 6 ms 등출력 크로스페이드로 이어 붙임 — 루프 지점 클릭 완화)
  - `−5s` / `+5s`, 시크바, 현재/전체 시간, 재생/일시정지
  - 맥북 키보드: `Space` 재생/일시정지, `←/→` ±5초, `↑/↓` ±1반음
- **음원 소스 2가지**
  - **내 기기 파일 열기**: `<input type="file" accept="audio/*">` → 브라우저 메모리에서만 디코드·재생 (업로드 0바이트)
  - **기존 Cloudflare R2 `worship-audio` 93곡**: `https://worship-audio.practicejazz.workers.dev/catalog.json?k=3927`
    (본 앱 `chord-charts`와 같은 서버·같은 팀 키 `3927`, 검색 필터·다운로드 진행률 표시·`decodeAudioData` 후 재생)
- **상단 상태 표시**: 현재 엔진 / wasm `getEngineVersion()` 실제 값(R3=3, R2=2 검증 배지) / 지연(ms, worklet이 보고한 start delay) / 언더런 횟수 / 컨텍스트 샘플레이트 / WASM 크기
- **디버깅 친화적 오류 표시**: AudioWorklet·WASM 오류, `window.error`, `unhandledrejection`, `processorerror`가 상단 빨간 배너와 `디버그 로그` 패널에 그대로 표시됩니다.

## 실제 지원 범위 (솔직한 메모)

| 엔진 | 피치 ±12 | 속도 0.5–1.5x | 포먼트 보존 | A–B 루프 | 지연 표시 |
|---|---|---|---|---|---|
| Rubber Band R3 | ✓ | ✓ (timeRatio) | ✓ (`OptionFormantPreserved`) | ✓ worklet 내부 루프 + 크로스페이드 | worklet 보고 `startDelay` 프레임 → ms |
| Rubber Band R2 | ✓ | ✓ (timeRatio) | ✓ (`OptionFormantPreserved`) | ✓ worklet 내부 루프 + 크로스페이드 | worklet 보고 `startDelay` 프레임 → ms |
| WSOLA | ✓ | ✓ (원본 코드에 속도 항목 추가) | ✗ (구조상 미지원) | ✓ worklet 내부 크로스페이드 루프 버퍼 | ≈21 ms (2048/1024, 이론치 표기) |

- **R3 윈도우**: `짧게`는 `OptionWindowShort`(단일 윈도우 — CPU·지연 크게 감소, 약간의 음질 타협), `표준`은 기본 윈도우(최대 음질, CPU 부하 큼).
  아이폰/아이패드에서는 `짧게`를 기본값으로, 맥북에서는 `표준`을 기본값으로 시작합니다. R3는 오프라인·실시간 모두 지원되며, 이 WASM은 Rubber Band 4.0.0을 단일 스레드(`RubberBandSingle.cpp`, `STANDALONE_WASM`)로 빌드한 것이라 **SharedArrayBuffer / COOP·COEP 헤더가 필요 없습니다.**
- **R2 / R3 공통 옵션**: `OptionProcessRealTime | OptionPitchHighConsistency` (+ R3는 `OptionEngineFiner | OptionChannelsTogether`, 포먼트 ON 시 `OptionFormantPreserved`). R2는 기본 채널 분리(ChannelsApart)를 유지합니다.
- **포먼트 토글은 노드를 다시 만들어 반영**합니다(옵션이 RubberBandStretcher 생성 시 고정되는 비트마스크). 전환 시 현재 위치·키·속도·A–B 구간·재생 상태를 그대로 이어갑니다.
- **WSOLA 확장 메모**: 원본 `pitch-worklet.js`는 속도 1.0x 전용이고 A–B 루프가 없습니다. 이 저장소의 `wsola-worklet.js`는 (1) `speed` 메시지로 시간 신장, (2) `loop` 메시지로 루프 구간을 미리 크로스페이드한 주기 버퍼로 재생하도록만 추가했습니다. **키 0 · 속도 1.0 · 루프 없음에서는 원본과 샘플 단위로 동일하게 동작**합니다(QuickJS 수치 테스트로 확인: 원본 신호와 최대 오차 6e-8).
- **언더런 배지**: Rubber Band worklet이 재생 중 출력 링 버퍼가 바닥난 횟수를 셉니다. 아이폰에서 R3 표준 윈도우가 버거우면 이 숫자가 올라가고, `짧게`로 바꾸거나 R2로 전환하면 해소됩니다.

## 사용한 실제 소스 / 버전 / 크기

- **Rubber Band Library 4.0.0** (Breakfast Quay, GPL-2.0-or-later) — https://breakfastquay.com/rubberband/
- **@ainsej/rubberband-wasm 4.0.1** (npm, `ains/rubberband-wasm`, Daninet/rubberband-wasm 포크) — `dist/rubberband.wasm`, `dist/rubberband-processor.js` 기반
  - `rubberband.wasm` — **260,995 bytes** (무수정, sha256 `13641ef907f1fcb275322f8cc052035c43f54e96a079d093bede131cddb4b43b`)
  - `rubberband-processor.js` — 원본 32,625 bytes → **38,835 bytes** (dsp-test 패치, 파일 상단에 수정 안내 주석 포함)
    - 추가: `loopRange` 메시지(초 단위 A–B 구간, 6 ms 등출력 크로스페이드 루프), 재생/시크 페이드 인·일시정지 페이드 아웃, `ready`에 `engineVersion`(3=R3, 2=R2), `meta` 메시지(지연·옵션), `position`에 `underruns`
    - 파일 상단에 원본 라이선스 헤더와 수정 사실을 명시했습니다 (GPL-2.0 준수).
- **워십팀 R2 오디오 서버** — `https://worship-audio.practicejazz.workers.dev` (`catalog.json?k=3927`, 93곡, `?k=3927` 또는 `X-Team-Key: 3927`). 본 저장소에는 오디오가 포함되지 않습니다.
- `wsola-worklet.js` — `projects/chord-charts/pitch-worklet.js` (v4.77) 복사 + 속도/A–B 루프 확장.

## 파일 구조

```
index.html               UI + 앱 로직 (단일 파일, 빌드 단계 없음)
wsola-worklet.js         WSOLA AudioWorkletProcessor 'wtc-pitch'
rubberband-processor.js  Rubber Band AudioWorkletProcessor 'rubberband-processor' (패치版)
rubberband.wasm          Rubber Band 4.0.0 single-thread WASM (무수정)
LICENSE                  GPL-2.0 전문
.nojekyll                GitHub Pages Jekyll 처리 비활성
```

## 로컬에서 실행

```bash
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 접속 (localhost는 HTTPS 없이 AudioWorklet 허용)
```

## 검증

- 작성한 JS 전체 QuickJS `new Function` 문법 검사 통과 (`index.html` 인라인 스크립트, `wsola-worklet.js`, `rubberband-processor.js`)
- WSOLA worklet 수치 테스트(QuickJS + numpy FFT): 원본 동일 재생(최대 오차 6e-8), +12 st → 880 Hz, 0.5x → 440 Hz·길이 2배, 0.75x+2 st → 493.85 Hz, A–B 루프 [1 s, 2 s] → 크로스페이드 주기 0.994 s로 RMS·스펙트럼 유지
- 라이브 페이지·`rubberband.wasm`·worklet `.js` HTTP 200 확인 (아래 커밋 기준)
- **미확인**: 아이폰·맥북 사파리 실기기에서의 실제 음질·발열·지연 비교는 사용자가 직접 확인합니다.

## 라이선스

- 이 저장소의 코드는 GPL-2.0 (Rubber Band Library GPL-2.0-or-later의 파생물 포함)으로 배포합니다. 전문은 `LICENSE`.
- Rubber Band Library © Breakfast Quay / Chris Cannam 외 기여자, GPL-2.0-or-later.
- WASM 패키징: `@ainsej/rubberband-wasm` 4.0.1 (Daninet/rubberband-wasm 기반), npm 메타데이터 표기는 GPLv2.
- 오디오(워십팀 녹음)는 저장소에 포함되지 않으며, 재생 시 워십팀 R2 서버에서 받아옵니다.
