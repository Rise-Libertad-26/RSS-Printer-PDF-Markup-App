import type { Metadata } from "next";
import { Archivo_Black, Great_Vibes, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const archivoBlack = Archivo_Black({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-archivo-black",
});

const greatVibes = Great_Vibes({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-signature",
});

export const metadata: Metadata = {
  title: "RSS Print & Markup",
  description: "Simple office printing, scanning, and PDF markup for Rise Specialised Services.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-AU">
      <body className={`${inter.variable} ${archivoBlack.variable} ${greatVibes.variable}`}>{children}</body>
    </html>
  );
}
