import { NextRequest, NextResponse } from 'next/server';

export function middleware(req: NextRequest) {
  const rsc = req.headers.get('RSC');
  const stateTree = req.headers.get('Next-Router-State-Tree');
  const kind = rsc ? 'RSC' : stateTree ? 'RSC-tree' : 'HTML';
  console.log(
    `[MW ${new Date().toISOString()}] ${req.method} ${req.nextUrl.pathname} kind=${kind}`,
  );
  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/fake-auth/:path*', '/test/:path*'],
};
