# 인계 노트 (세션 이전용)

## 규칙
- 답변은 한국어. main에 바로 푸시(PR 없음) + 작업 브랜치 `ccr-d1d28de1-228t1w`에도 푸시.
- 커밋 트레일러: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` / `Claude-Session: https://claude.ai/code/session_01J9zhqgNLAK2qTg6ddmR3ND`
- 검증된 것만 커밋 (같은 시간 대국에서 옛 AI 대비 65%↑). `git push HEAD:main`은 조상 커밋도 같이 올리니 미검증 WIP를 브랜치에 두지 말 것.
- sw.js CACHE는 현재 `qqq-v178`. 새 에셋은 ASSETS에 추가 + CACHE 올리기 (tools/sw-files.test.mjs).

## 완료
- 쿼리도 온라인 타이머 바/경고(SVG 필터 일렁임) 재디자인, `.fx-toast` 재디자인.
- 오델로: 새 wasm 엔진(wasm/reversi-ai, Rust) 배포 — 구 JS hard 대비 86% (400ms 동일시간). 가중치 `weights.bin`(w2).
- 쿼리도 대국 도구(tools/quoridor-arena.mjs)를 현재 AI API에 맞게 수정 + `OPEN=n` 무작위 초반 옵션 (6a66140).

## 진행 중 / 미완 (아래 순서)
1. **쿼리도 AI 함정 수정(사용자 최신 요청)**: AI가 벽을 일찍 다 쓰고(27수까지 9/10), 상대의 남은 벽에 말이 갇혀 후퇴함. 원인 확인 완료.
   - `attack` 항(opts.attack, attackWalls) 켜기는 무작위 초반 16판에서 38% (현재 88%) → 채택 안 함. 고정 국면 결과(100%/25%)는 같은 대국 반복이라 무의미했음.
   - 다음: 벽 소진 국면을 모아 가두기 취약성을 직접 재는 검증 → 늦은 벽 가치 상향/막다른 길 벌점/루트 재순위 비교. JS↔wasm 동일성(tools/quoridor-wasm.test.mjs) 유지.
   - 사용 예: `OPEN=4 node tools/quoridor-arena.mjs 16 0.2 hard web/quoridor.html '{"attack":true}'` (오래 걸리니 백그라운드로).
   - 사용자 의견: 옛 AI만 기준으로 삼지 말 것(현재 모델 약점이 많음), 초반 무작위는 이상한 국면에서도 승률 유지가 목적.
2. **오델로**: 깊이 6 재라벨링(`relabel r12.bin r12_d6.lab w2.bin 6 10 0.7 4`, 컨테이너 소멸로 날아갔을 수 있음; 데이터 .bin/.lab은 저장소에 없음). 재생성 후 `train w3.bin 4 0.03 0.0 r12_d6.lab` → w2와 `matchup` → 구 JS와 vsold → 더 강하면 weights.bin 교체. 이후 MPC 보정(`calib`, mpc_tab.rs, `wmpc`), 종반 속도, 가중치 축소.
3. **체스**: Stockfish 방식 강화(비트보드, TT, LMR, null move, SEE, history/killer) 새 WASM 엔진 — 미착수.
4. 남은 것: ataxx/loa/tablut/morris/mancala/checkers/breakthrough/reversi(JS) AI 강화, 옛 페이지 애니메이션, 카드게임 AI 점검, online.js 다이얼로그 한글 번역 누락.

## 사용자가 준 링크 (이 세션에서 못 열었음)
- https://github.com/titaniummachine1/titanium-engine/releases
- 구글 드라이브 폴더 (로그인 필요), "스기야마"가 무엇을 가리키는지 확인 필요.
