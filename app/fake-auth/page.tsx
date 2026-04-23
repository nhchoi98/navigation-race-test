export const dynamic = 'force-dynamic';

export default function FakeAuthPage() {
  console.log(`[FAKE-AUTH ${new Date().toISOString()}] full navigation reached`);
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>FAKE AUTH</h1>
      <p>window.location.href 타겟. 여기 도달하면 href 가 최종 승자.</p>
    </main>
  );
}
