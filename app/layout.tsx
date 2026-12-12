import type { Metadata, Viewport } from 'next';
import { LocalDevPanel } from '@/components/LocalDevPanel';
import './globals.css';
import './local-dev.css';

export const metadata: Metadata = {
  title: 'COLONY',
  description: 'Telegram economic city builder',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0b0e13',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const localSandbox = process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_LOCAL_DEV === 'true';
  return (
    <html lang="ru">
      <body>
        {localSandbox && <LocalDevPanel />}
        {children}
      </body>
    </html>
  );
}
