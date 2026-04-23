export async function POST(req: Request) {
  const text = await req.text();
  const ts = new Date().toISOString();
  let formatted = text;
  try {
    const obj = JSON.parse(text);
    const seq = String(obj.seq ?? '?').padStart(3, ' ');
    formatted = `#${seq} ${obj.event} url=${obj.url} perf=${obj.perf} data=${JSON.stringify(obj.data ?? null)}`;
  } catch {
    /* keep raw text */
  }
  console.log(`[LOG ${ts}] ${formatted}`);
  return new Response(null, { status: 204 });
}
