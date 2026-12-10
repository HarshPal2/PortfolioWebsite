// Root layout for /projects/: the Bedroom PC screen.
import '@/styles/projects.css';
import '@/styles/projects-os.css';
import '@/app/fonts';

export const metadata = {
  title: 'Project 001 — Harsh Portfolio',
  description: 'Editorial project showcase featuring architectural 3D spatial design.',
};

// Runs before first paint: when this page is reached with Back/Forward from a house that was
// showing the Bedroom, the PC zoom is replayed, so the screen content must not flash first.
// (Only reads the flags; the page script consumes them.)
const PRE_PAINT = `try{var n=(performance.getEntriesByType('navigation')[0]||{}).type;var r=document.referrer?new URL(document.referrer):null;
var fromHouse=!!r&&history.length>=2&&r.origin===location.origin&&/^\\/(index\\.html)?$/.test(r.pathname);
if(n==='back_forward'&&fromHouse&&sessionStorage.getItem('houseRoomSettled')==='bedroom'){document.documentElement.classList.add('pc-intro-pending');}}catch(e){}`;

export default function ProjectsLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/Media/logo/apple-touch-icon.png" />
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
        {/* Desktop wallpaper of the PC screen: fetched first, so it does not pop in late. */}
        <link rel="preload" as="image" type="image/webp" href="/projects/Media/os/wallpaper.webp" media="(min-width: 901px)" />
        {/* Fonts: GFS Didot (headings) & Belleza (body) */}
      </head>
      <body className="is-loading" suppressHydrationWarning>{children}</body>
    </html>
  );
}
