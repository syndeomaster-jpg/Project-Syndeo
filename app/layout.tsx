import type { Metadata, Viewport } from 'next';
import { Manrope } from 'next/font/google';
import { SesionProvider } from '@/components/Sesion';
import './globals.css';

const fuente = Manrope({ subsets: ['latin'], display: 'swap', variable: '--fuente' });

export const metadata: Metadata = {
  title: 'Syndeo · Facturas',
  description: 'Envía tus facturas a tu asesoría con una foto.',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'Syndeo', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F5F3EE',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={fuente.variable}>
      <body>
        <SesionProvider>{children}</SesionProvider>
      </body>
    </html>
  );
}
