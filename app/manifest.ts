import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Syndeo · Facturas',
    short_name: 'Syndeo',
    description: 'Envía tus facturas a tu asesoría con una foto.',
    lang: 'es',
    start_url: '/',
    display: 'standalone',
    background_color: '#F2F0FB',
    theme_color: '#7F5FE8',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
