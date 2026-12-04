'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSesion } from '@/components/Sesion';
import { Cargando } from '@/components/ui';

export default function Raiz() {
  const { cargando, datos } = useSesion();
  const router = useRouter();

  useEffect(() => {
    if (cargando) return;
    if (!datos) router.replace('/entrar');
    else router.replace(datos.rol === 'admin' ? '/admin' : '/inicio');
  }, [cargando, datos, router]);

  return <Cargando />;
}
