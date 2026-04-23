import Link from 'next/link';

export default function Home() {
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>Navigation Race Test</h1>
      <ul>
        <li>
          <Link href="/test">/test — Race 재현 페이지</Link>
        </li>
        <li>
          <Link href="/dashboard">/dashboard — 라우팅 타겟</Link>
        </li>
      </ul>
    </main>
  );
}
