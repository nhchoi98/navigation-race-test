# test-demo — Navigation Race 재현 프로젝트

Next.js 16 App Router + React 19 환경에서 **`router.push()` (soft navigation) 과 `window.location.href` (hard navigation) 의 경쟁 상태**를 실측·계측하기 위한 최소 재현 프로젝트.

> 📄 왜 이런 일이 일어나는지, 엔진별로 어떻게 다른지는 **[NAVIGATION_RACE.md](./NAVIGATION_RACE.md)** 에 정리되어 있다.

## Stack

- Next.js `16.2.4` (App Router, Turbopack)
- React `19.2.5`
- TypeScript `5.6`

## Quick start

```bash
npm install
npm run dev
# http://localhost:3000/test
```

브라우저(Chrome / Safari / Firefox)에서 `/test` 페이지를 열고 **Race 재현** 버튼을 누른 뒤, `next dev` 를 띄운 **터미널**의 로그를 읽는다.

## 시나리오

1. `/api/unauthorized` 호출 → **401** 반환
2. `catch` 블록(이미 microtask) 에서:
   - `router.push('/dashboard')` — soft nav (RSC fetch 뒤에 `pushState`)
   - `setAuthed(false)` — 전역 flag 를 내림
3. **밖의 `useEffect`** 가 `authed === false` 를 감지:
   - `setTimeout(delayMs)` 안에서 `window.location.href = '/fake-auth'` — hard nav

두 navigation 이 경쟁하는 동안, 어느 쪽이 최종 커밋되는지는 브라우저 엔진마다 다르다.

## Instrumentation

`app/test/page.tsx` 에 세 축의 후킹이 걸려 있다. 모든 이벤트는 monotonic `seq` 번호가 붙어 `sendBeacon` 으로 `/api/log` 에 송신된다(페이지 unload 후에도 전송 보장).

| 후킹 지점 | 관측 대상 |
|---|---|
| `window.fetch` 래퍼 | RSC fetch 의 시작 / 완료 / `AbortError` |
| `history.pushState` 래퍼 | Next 의 클라이언트 커밋 시점 |
| `pagehide` / `beforeunload` / `visibilitychange` | 최종 상태 스냅샷 |
| `middleware.ts` | 들어오는 요청이 RSC 인지 HTML 인지 구분 |
| `/dashboard`, `/fake-auth` 서버 컴포넌트 | 어느 페이지가 실제로 렌더됐는지 |

## 프로젝트 구조

```
app/
  layout.tsx            # 루트 레이아웃
  page.tsx              # 인덱스 (링크 허브)
  test/page.tsx         # Race 재현 + 전 계측
  dashboard/page.tsx    # router.push 타겟 (force-dynamic, 서버 렌더 시 로그)
  fake-auth/page.tsx    # window.location.href 타겟 (force-dynamic, 서버 렌더 시 로그)
  api/
    unauthorized/route.ts  # 401 반환 mock
    log/route.ts           # 클라이언트 beacon 수신
middleware.ts           # /test, /dashboard, /fake-auth 요청 분류 로그
NAVIGATION_RACE.md      # 배경·원인·엔진별 차이·처방
```

## 로그 읽는 법

터미널에서 다음 prefix 로 이벤트가 시계열로 찍힌다.

- `[LOG ... #N event=...]` — 클라이언트 beacon 이벤트 (seq 순으로 정렬)
- `[MW ...]` — middleware 가 본 요청 (RSC 여부 포함)
- `[DASHBOARD ...]` — `/dashboard` 가 실제 서버 렌더 됐을 때
- `[FAKE-AUTH ...]` — `/fake-auth` 가 실제 서버 렌더 됐을 때

### 기대 시퀀스 (예시)

```
#1  click:start
#2  fetch:start /api/unauthorized
#3  fetch:end   /api/unauthorized status=401
#4  catch:enter
#5  fetch:start /dashboard          ← router.push 의 RSC fetch
#6  catch:afterRouterPush
#7  catch:setAuthedFalse
#8  effect:authed=false
#9  (history:pushState)              ← RSC 응답이 빠르면 여기서 등장
#10 task:beforeHref
#11 pagehide / fetch:error(AbortError)
→ [FAKE-AUTH ...] full navigation reached
```

`#9` 의 유무, `#5` 가 `fetch:end` 로 끝나는지 `fetch:error AbortError` 로 끝나는지, 최종 도달 페이지가 `/dashboard` 인지 `/fake-auth` 인지 — 이 세 지점이 엔진별로 갈린다.

## 실험 파라미터

- `/test` 페이지의 **href 지연 (ms)** 입력 — `useEffect` 에서 `window.location.href` 를 실행하기 전 `setTimeout` 지연.
  - 0~10ms: href 가 대부분 이김
  - RTT 근처: 경계. 엔진별 차이가 가장 잘 드러남
  - 500ms+: RSC 가 먼저 커밋되고 href 가 덮어씀

## 주의

- **dev 서버(Turbopack) 와 `next build && next start` 의 RSC 타이밍이 미세하게 다르다.** 엄밀한 비교가 필요하면 prod 빌드로 돌릴 것.
- React StrictMode 는 `next.config.ts` 에서 꺼두었다 (double-invoke 로 race 관측이 흐트러지지 않도록).
- `window.location.href` 의 실제 타겟은 외부 도메인(예: `accounts.google.com`) 대신 **로컬 `/fake-auth`** 로 두었다 — 도달 여부를 서버 로그로 관측하기 위함.
