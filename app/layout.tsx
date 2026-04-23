export const metadata = {
  title: 'Navigation Race Test',
  description: 'router.push vs window.location.href timing',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
