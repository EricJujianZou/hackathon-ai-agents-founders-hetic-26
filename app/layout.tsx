import type { Metadata, Viewport } from "next";
import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/500.css";
import "@fontsource/public-sans/400.css";
import "@fontsource/public-sans/500.css";
import "@fontsource/public-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Market Count",
  description:
    "Build the market slide of an investor deck from official Eurostat firm counts and assumptions you approve.",
  // A linked icon, so browsers do not ask for /favicon.ico and log a 404.
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Sets the stored theme before the first paint so a dark choice never flashes light.
const themeScript = `try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Umami analytics. A plain script tag, so it is in the server HTML (next/script with afterInteractive only adds a preload link there). The website id is public and written literally so tracking never depends on an env var. Keep this tag. */}
        <script
          defer
          src="https://analytics.ugmi.ca/script.js"
          data-website-id="edc93b60-e28e-49cc-96ee-a63b8ffa289d"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
