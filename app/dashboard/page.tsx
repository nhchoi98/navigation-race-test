export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  console.log(`[DASHBOARD ${new Date().toISOString()}] server render`);
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>Dashboard</h1>
      <p>router.push 타겟. 서버 렌더가 끝나고 RSC 응답이 커밋되면 보입니다.</p>
    </main>
  );
}
