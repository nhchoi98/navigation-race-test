'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

// 서버로 이벤트를 흘려보내는 채널. href 이후 JS 컨텍스트가 날아가도
// sendBeacon 은 queued 된 요청을 브라우저가 대신 보내준다.
let __seq = 0;
function ship(event: string, data?: unknown) {
  const seq = ++__seq;
  const payload = JSON.stringify({
    seq,
    event,
    data,
    perf: Math.round(performance.now() * 1000) / 1000,
    now: Date.now(),
    ua: navigator.userAgent,
    url: location.href,
  });
  try {
    const ok = navigator.sendBeacon(
      '/api/log',
      new Blob([payload], { type: 'text/plain' }),
    );
    if (!ok) {
      // 큐잉 실패 시 fetch keepalive 로 fallback
      fetch('/api/log', { method: 'POST', body: payload, keepalive: true });
    }
  } catch {
    fetch('/api/log', { method: 'POST', body: payload, keepalive: true });
  }
  // eslint-disable-next-line no-console
  console.log(`[CLIENT #${seq}]`, event, data ?? '');
}

export default function TestPage() {
  const router = useRouter();
  const [delayMs, setDelayMs] = useState(50);
  // 초기 상태: 인증됨(true). 401 응답이 돌아오면 catch 에서 false 로 내린다.
  // 이 flag 는 "밖"(useEffect)에서 관찰해서 별도 task 로 auth 이동을 스케줄한다.
  const [authed, setAuthed] = useState(true);
  const installed = useRef(false);

  useEffect(() => {
    if (installed.current) return;
    installed.current = true;

    // 1) fetch 래퍼 — abort 여부와 종료 상태 관측
    const origFetch = window.fetch;
    window.fetch = async function patched(...args) {
      const url =
        typeof args[0] === 'string'
          ? args[0]
          : args[0] instanceof URL
            ? args[0].toString()
            : (args[0] as Request).url;
      const id = Math.random().toString(36).slice(2, 7);
      ship('fetch:start', { id, url });
      try {
        const res = await origFetch.apply(this, args as Parameters<typeof fetch>);
        ship('fetch:end', { id, url, status: res.status });
        return res;
      } catch (e) {
        const err = e as Error;
        ship('fetch:error', { id, url, name: err.name, msg: err.message });
        throw e;
      }
    };

    // 2) history.pushState 가로채기 — App Router 의 클라이언트 커밋 시점
    const origPush = history.pushState;
    history.pushState = function patched(...args) {
      ship('history:pushState', { url: String(args[2] ?? '') });
      return origPush.apply(this, args as Parameters<typeof history.pushState>);
    };

    // 3) unload 시점 — 최종 상태 스냅샷
    const onPageHide = (e: PageTransitionEvent) =>
      ship('pagehide', { persisted: e.persisted });
    const onBeforeUnload = () => ship('beforeunload');
    const onVisibility = () =>
      ship('visibilitychange', { state: document.visibilityState });
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibility);

    ship('mount');

    return () => {
      window.fetch = origFetch;
      history.pushState = origPush;
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // authed 가 false 로 바뀌는 걸 "밖"에서 감지하는 옵저버.
  // 이 effect 는 catch block(microtask) 이 끝나고 React 가 커밋한 뒤 task 로 돌아간다.
  // 그 안에서 setTimeout 으로 네트워크 지연만큼 한 번 더 task 를 미룬 뒤 href 로 외부 이동.
  useEffect(() => {
    if (authed) return;
    ship('effect:authed=false', { delayMs });
    const t = setTimeout(() => {
      ship('task:beforeHref', { url: location.href });
      window.location.href = '/fake-auth';
      ship('task:afterHref');
    }, delayMs);
    return () => clearTimeout(t);
  }, [authed, delayMs]);

  const simulateRace = async () => {
    ship('click:start');

    // 실제 401 핸들러: fetch → catch block(microtask) 에서 router.push + flag 내림
    try {
      const res = await fetch('/api/unauthorized');
      ship('fetch:got', { status: res.status });
      if (res.status === 401) throw new Error('401');
    } catch (e) {
      ship('catch:enter', { err: (e as Error).message });
      // (A) microtask 경로: catch block 이 이미 microtask 안에서 router.push.
      router.push('/dashboard');
      ship('catch:afterRouterPush');
      // (B) 밖(useEffect)에서 감지될 수 있도록 flag 를 내린다.
      //     실제 앱에서 전역 auth store 를 내리는 것과 동일한 의미.
      setAuthed(false);
      ship('catch:setAuthedFalse');
    }
  };

  return (
    <main style={{ padding: 24, fontFamily: 'system-ui', lineHeight: 1.6 }}>
      <h1>Navigation Race Test</h1>
      <p>
        catch block(microtask): <code>router.push(&apos;/dashboard&apos;)</code>{' '}
        + <code>setAuthed(false)</code>. <br />
        밖(useEffect): <code>authed === false</code> 감지 → task(setTimeout) →{' '}
        <code>window.location.href = &apos;/fake-auth&apos;</code>.
      </p>
      <p style={{ fontSize: 13 }}>authed = {String(authed)}</p>
      <label style={{ display: 'block', margin: '12px 0' }}>
        href 지연 (ms):{' '}
        <input
          type="number"
          min={0}
          max={5000}
          step={10}
          value={delayMs}
          onChange={(e) => setDelayMs(Number(e.target.value))}
          style={{ width: 80 }}
        />
      </label>
      <button
        onClick={simulateRace}
        style={{ padding: '8px 16px', fontSize: 16 }}
      >
        Race 재현
      </button>
      <p style={{ marginTop: 16, color: '#666', fontSize: 13 }}>
        서버 터미널에서 <code>[LOG ...]</code>, <code>[MW ...]</code>,{' '}
        <code>[DASHBOARD ...]</code>, <code>[FAKE-AUTH ...]</code> 로그의 시계열
        순서를 관찰하세요. 브라우저별(Blink/WebKit/Gecko)로 fetch abort 와
        RSC 커밋 타이밍이 달라집니다.
      </p>
    </main>
  );
}
