# SHADOW.net

SHADOW의 게임을 한곳에서 설치하고, 새 버전으로 바꾸고, 켜는 윈도우 앱입니다. SHADOW 아이디 하나로 두 게임의 이름, 기록, 친구가 이어집니다.

- 받기: [SHADOW 홈페이지](https://gunhe7.github.io/shadow/#net) (윈도우 10, 11)
- 게임: [SHADOWS](https://github.com/gunhe7/seven-shadows), [Soul of Shadows](https://github.com/gunhe7/soul-of-shadows)

서명하지 않은 프로그램이라 처음 열 때 파란 PC 보호 창이 뜰 수 있습니다. 추가 정보, 실행을 차례로 누르면 됩니다.

## 얼개

브라우저 엔진 없이 도는 C++ 프로그램입니다. 화면은 `src/`의 자바스크립트와 CSS로 적고, `native/tools/js2cpp.mjs`가 C++로 옮겨 함께 컴파일합니다. 바깥 라이브러리는 쓰지 않습니다.

| 폴더 | 하는 일 |
|---|---|
| `src/` | 화면과 동작. `cloud.js`가 계정과 친구, `game.js`가 게임의 설치와 실행 |
| `native/src/app/` | 창, 트레이, 게임의 설치·업데이트·실행(`games.cpp`), 앱의 설치(`setup.cpp`). 게임을 직접 켜면 게임이 이 앱을 `/open <게임>`으로 켜서 그 게임의 쪽이 열립니다 |
| `native/src/net/` | 통신과 앱의 업데이트(`care.cpp`) |
| `native/src/ui/`, `host/`, `js/` | 작은 HTML·CSS 엔진과 자바스크립트의 기본 함수 |
| `native/test/` | 시험. 이 컴퓨터 안의 가짜 서버로만 한다 |
| `native/papers/` | 함께 나가는 글꼴과 라이브러리의 사용 조건 |
| `docs/` | 켜져 있는 앱이 새 버전을 알아보는 목록 `app.json` |

## 계정

게임의 계정은 무작위 값 하나로 열립니다. SHADOW 아이디는 그 값을 비밀번호에서 만든 열쇠로 봉해 맡아 둡니다. 비밀번호와 그 열쇠는 이 컴퓨터를 떠나지 않고, 서버에는 비밀번호에서 따로 만든 암호만 갑니다. 계산은 세 곳이 같아야 합니다: 이 앱과 SHADOWS의 `src/cloud.js`, Soul of Shadows의 `native/src/account.cpp`.

## 만들기와 시험

Zig와 Node, 그리고 자바스크립트를 읽는 데 쓰는 `rollup`이 있어야 합니다. 꾸러미를 구울 때는 글꼴(`@fontsource/nanum-myeongjo`)과 크롬도 있어야 합니다. 둘은 이 폴더에서 `npm i --no-save rollup @fontsource/nanum-myeongjo`로 받습니다.

```
node native/tools/build.mjs play      시험용 (끝에 play.exe)
node native/test/account.mjs          계정, 가짜 서버
node native/test/one.mjs                        켜지는 중이나 끝나는 중에 또 켜기
powershell -ExecutionPolicy Bypass -File native/test/frame.ps1 <결과 폴더>    진짜로 켰을 때 창의 테두리 (먼저 release.mjs)
node native/test/setup.mjs <결과 폴더>          앱 설치, 따로 둔 폴더에서만 (먼저 release.mjs)
node native/test/update.mjs <결과 폴더>         앱 업데이트
node native/test/lab.mjs <결과 폴더> 1440x880 native/test/scenes/open.txt native/test/scenes/door.txt    게임을 직접 켰을 때 열리는 쪽
node native/tools/release.mjs         내보낼 파일
```

결과는 `native/build`에 생깁니다. 다른 곳에 두려면 `native/out.txt`에 폴더를 적습니다.

## 새 버전 내기

1. `native/src/net/care.cpp`의 `VERSION`을 올리고 `native/tools/app/news.txt`에 버전과 바뀐 점을 적습니다.
2. `node native/tools/release.mjs`로 `release` 폴더에 파일 넷을 만들고, 그 파일로 시험합니다.
3. `SHADOW.net-Setup.exe`, `SHADOW.net.exe`, `shadow.pak`을 릴리스 `v버전`에 올린 **다음에** `app.json`을 `docs/app.json`에 넣어 푸시합니다. 다시 지으면 지문이 달라지므로 시험한 그 파일을 올립니다.

게임의 새 버전은 이 앱을 고치지 않아도 됩니다. 게임마다 공개한 `app.json`을 보고 바뀐 파일만 받습니다.
