import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "Market Count",
  description:
    "Build the market slide of an investor deck from official Eurostat firm counts and assumptions you approve.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Umami analytics. The website id is public and written literally so tracking never depends on an env var. Keep this tag. */}
        <Script
          defer
          src="https://analytics.ugmi.ca/script.js"
          data-website-id="edc93b60-e28e-49cc-96ee-a63b8ffa289d"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
