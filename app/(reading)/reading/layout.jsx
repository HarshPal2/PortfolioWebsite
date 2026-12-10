// Root layout for the reading version (/reading/...): plain, fast, text-first pages.
import '@/app/fonts';
export default function ReadingLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/Media/logo/apple-touch-icon.png" />
      </head>
      <body>{children}</body>
    </html>
  );
}
