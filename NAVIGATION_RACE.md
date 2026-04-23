# Navigation Race

## 개요

본 문서는, 브라우저 엔진마다 `pushState` 로 라우팅을 하는 방식과, `href` 로 hard loading 되었을 때 엔진별로 이를 처리하는 방식이 달라, Navigation race 상태가 일어나는 것을 설명하는 문서이다.

## 재현 영상

> 📹 **Demo:** _(영상 링크 여기에 삽입)_

로컬 재현:
```bash
npm install && npm run dev
# http://localhost:3000/test 에서 "Race 재현" 클릭
# next dev 터미널의 [LOG ...] / [MW ...] / [DASHBOARD ...] / [FAKE-AUTH ...] 로그를 seq 순서로 관찰
```

## 결론 (두괄식)

> **SPA 프레임워크의 soft navigation(`router.push` → `pushState`)과 브라우저의 hard navigation(`location.href`)이 서로의 존재를 모른 채 동시에 진행되면, HTML spec 의 허용 범위 안에서 엔진마다 다른 결정을 내리기 때문에 최종 URL·history stack·in-flight fetch 의 상태가 비결정적으로 갈린다.**

- **Blink (Chrome/Edge)**: 새 top-level navigation 시 in-flight fetch 를 일관되게 abort → `href` 가 이김.
- **WebKit (Safari)**: pending fetch 완료를 기다리는 경향 → `/dashboard` 가 잠깐 커밋된 뒤 `href` 가 덮는 일이 흔함.
- **Gecko (Firefox)**: navigation scheduler 가 비결정적 → 회차마다 결과가 다름.

## Terminology

### Navigation Race

**단일 document 안에서 서로 다른 주체(SPA 라우터 vs 브라우저 navigation API)가 거의 동시에 URL 전환을 시도할 때, 어느 쪽이 최종 커밋되는지가 JS 이벤트 루프의 스케줄링 순서와 브라우저 엔진의 navigation 알고리즘 구현에 의해 결정되는 비결정적 경쟁 상태.**

**구성 요소**
1. **둘 이상의 navigation 트리거** — `router.push()` + `window.location.href`, `history.pushState` + `window.open`, 연속된 두 `router.push` 등.
2. **비동기 경계** — 적어도 한쪽이 microtask/task/network I/O 뒤에 완료된다.
3. **공유 자원 경쟁** — 두 트리거가 같은 전역 자원(현재 document의 URL, history stack, 진행 중인 navigation 슬롯)을 덮어쓰려고 한다.
4. **명시적 동기화 부재** — SPA 라우터와 브라우저 navigation 큐가 서로를 모른다. 표준 synchronization primitive 가 없다.

### Soft Navigation
SPA 라우터가 `history.pushState()` 로 URL 만 바꾸고 React tree 만 교체하는 전환. 네트워크로 문서를 새로 받지 않는다. Next App Router 의 `router.push` 가 이에 해당.

### Hard Navigation
브라우저가 full navigation 알고리즘을 돌려서 현재 document 를 파괴하고 새 HTML 을 받는 전환. `window.location.href = ...`, `<a href>` 클릭, form submit, `location.assign()` 등이 이에 해당.

### RSC Fetch
Next App Router 가 `router.push` 시 내부적으로 날리는 요청. `RSC: 1` 혹은 `Next-Router-State-Tree` 헤더가 붙은 GET 으로, 서버가 React Server Component payload 를 돌려준다. 이 응답이 도착해야 `pushState` + 클라이언트 커밋이 일어난다.

### Microtask / Task
JS event loop 의 스케줄 계층. Promise chain 은 microtask, `setTimeout` 콜백은 task. 같은 task 안에서 대기 중인 microtask 는 task 가 끝나기 전에 drain 된다. 이 구분이 Navigation Race 의 경계를 정한다.

---

## 1. 두 호출의 "스케줄링 계층"이 다르다

| 호출 | 성격 | 어디서 실행되나 |
|---|---|---|
| `router.push('/dashboard')` | Next App Router의 **soft navigation**. 내부적으로 `fetch('/dashboard', { headers: RSC:1 })` 을 날리고, 응답이 와야 `history.pushState()` + React 커밋 | Promise chain → **microtask queue** |
| `window.location.href = '…'` | 브라우저에게 "지금부터 전체 navigation 시작" 을 알리는 **hard navigation** 지시 | 현재 task 끝나면 브라우저의 **navigation algorithm** 이 돎 |

같은 catch 블록(이미 microtask 안)에서 둘을 연달아 쓰면, 브라우저 입장에서 보이는 건 "짧은 시간 안에 두 번 navigate 해라"가 되고, 누가 이길지는 HTML spec + 엔진 구현이 결정한다.

## 2. 본질적 원인: "soft nav 이 끝나기 전에 hard nav 이 들어온다"

`router.push` 의 내부 fetch 가 `in-flight` 인 시점에 `location.href` 가 실행되면, 브라우저는:

1. 현재 document 의 in-flight fetch 를 어떻게 처리할지 결정하고
2. 새 top-level navigation 을 커밋할지, 큐잉할지, 무시할지 결정

이 두 결정은 HTML "navigate" 알고리즘의 `ongoing navigation` 처리 규칙이 베이스지만, **디테일이 엔진마다 다르다**.

## 3. 엔진별로 다른 이유 — 구현 정책 차이

| 엔진 | 정책 요약 | 관찰되는 현상 |
|---|---|---|
| **Blink** (Chrome/Edge) | 새 top-level navigation 시작 시 기존 in-flight fetch 를 **일관되게 abort**. pushState 가 RSC 응답 뒤에 걸려 있으니 href 가 빠르면 그냥 사라진다 | RSC fetch 가 `AbortError`, `/fake-auth` 로 직행 |
| **WebKit** (Safari) | pending fetch 를 **완료까지 기다리려는 경향**. 이미 pushState 가 들어갔으면 유지되기도 | 운 좋으면 `/dashboard` 가 잠깐 커밋된 뒤 href 가 덮는다. href 이동이 체감상 지연됨 |
| **Gecko** (Firefox) | navigation scheduler 가 **비결정적** — 버전/부하/타이밍에 따라 결과가 바뀜 | 회차마다 abort 여부, pushState 유무, 최종 URL 이 다름 |

## 4. microtask vs task 로 분리해도 왜 완전히 해결되지 않나

`setTimeout` 으로 href 를 **별도 task** 로 밀어도 본질은 똑같다. 미루는 동안 microtask queue 가 한 번 drain 되니까 `router.push` 의 **첫 단계(fetch 송신)** 는 확실히 돌지만, RSC 응답이 돌아오는 건 여전히 네트워크 지연에 달려 있다. `delayMs < RTT` 이면 응답 도착 전에 href 가 이기고, `delayMs > RTT` 이면 pushState 가 먼저 들어간 뒤 href 가 덮어쓴다. **딜레이가 경계값을 넘느냐만 정해줄 뿐, 비결정성은 엔진 구현에 남는다.**

## 5. 실무 처방

- **택일**: 401 핸들러에서 외부 로그인 페이지로 갈 거면 `router.push` 는 지우고 `window.location.assign('/login')` 하나만.
- **굳이 둘 다 써야 한다면**: `router.push` 로 SPA 내 에러 페이지 보여주고, **외부 이동은 사용자 클릭/리디렉션 응답** 으로 넘겨 race 를 원천 차단.
- **전역 auth flag → effect 에서 redirect** 패턴도 결국 task 경계를 하나 넣는 것뿐이라, 네트워크 지연이 경계값을 넘는 순간 같은 증상을 본다. flag 가 내려가면 **router.push 를 아예 하지 말고** href 로만 보내는 게 안전.

---

## References

### HTML 명세
- [HTML Standard — 7.4 Navigation and session history](https://html.spec.whatwg.org/multipage/browsing-the-web.html) — `navigate` 알고리즘, ongoing navigation 처리.
- [HTML Standard — 7.6 The History API](https://html.spec.whatwg.org/multipage/nav-history-apis.html) — `pushState`, `replaceState`, Navigation API.

### MDN
- [`History.pushState()`](https://developer.mozilla.org/en-US/docs/Web/API/History/pushState)
- [`Location.href`](https://developer.mozilla.org/en-US/docs/Web/API/Location/href) / [`Location.assign()`](https://developer.mozilla.org/en-US/docs/Web/API/Location/assign)
- [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) — race 를 표준화된 방식으로 관리하려는 새 API.

### 엔진 구현
- **Blink (Chromium)**: [`third_party/blink/renderer/core/loader/`](https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/loader/) — `FrameLoader`, `DocumentLoader`, `NavigationScheduler`.
- **WebKit**: [`Source/WebCore/loader/`](https://github.com/WebKit/WebKit/tree/main/Source/WebCore/loader) — `FrameLoader.cpp`, `PolicyChecker.cpp`, `NavigationScheduler.cpp`.
- **Gecko (Firefox)**: [`docshell/`](https://searchfox.org/mozilla-central/source/docshell) / [`uriloader/`](https://searchfox.org/mozilla-central/source/uriloader) — `nsDocShell::LoadURI`, `nsDocLoader`.

### Next.js
- [App Router — `useRouter`](https://nextjs.org/docs/app/api-reference/functions/use-router)
- [Linking and Navigating](https://nextjs.org/docs/app/building-your-application/routing/linking-and-navigating)
