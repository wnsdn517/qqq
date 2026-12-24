# qqq

브라우저에서 바로 두는 보드게임 모음: https://wnsdn517.github.io/qqq/

이 저장소에는 사이트 파일만 있습니다.

## 구조

| 위치 | 내용 |
|---|---|
| `web/index.html` | 첫 화면 |
| `web/<게임>.html` | 게임 페이지. 주소는 `/qqq/<게임>/` |
| `web/<게임>.<언어>.json` | 그 게임의 번역 |
| `web/<게임>-scene.js` | 그 게임의 입체 판 |
| `web/<게임>-ai.wasm.js` | 그 게임의 AI (빌드된 파일) |
| `web/stage.js`, `online.js`, `i18n.js`, `records.js` 등 | 여러 게임이 함께 쓰는 코드 |
| `web/sigma/`, `titanium/`, `stockfish/`, `chess-pieces/` | 다른 사람이 만든 것. 각 폴더에 라이선스가 있음 |
| `.github/workflows/` | 배포와 검사 |

## 작업 방식

- `main`에 올라간 `web/`이 그대로 사이트가 됩니다.
- 작업은 `main`에서 만든 브랜치에서 하고 PR로 합칩니다. 합쳐진 브랜치는 자동으로 지워집니다.
- `web/` 밖의 파일이나 가중치 파일이 올라오면 `no-weights` 검사가 실패합니다.
