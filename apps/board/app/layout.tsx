import type { Metadata } from 'next';
import { Montserrat, Outfit } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// latin-ext carries the naira sign.
const outfit = Outfit({ subsets: ['latin', 'latin-ext'], variable: '--display' });
const montserrat = Montserrat({ subsets: ['latin', 'latin-ext'], variable: '--text' });

export const metadata: Metadata = {
  title: 'Shelta call swarm',
  description: 'Watch an AI phone landlords together to find a student a room.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${montserrat.variable}`}>
      <body>{children}</body>
    </html>
  );
}
