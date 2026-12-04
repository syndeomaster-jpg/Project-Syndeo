'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import { sb } from '@/lib/supabase';

export type Rol = 'cliente' | 'admin';

export type Datos = {
  rol: Rol;
  nombre: string;
  asesoriaId: string;
  clienteId: string | null;
  asesoria: { nombre: string; email: string | null; telefono: string | null };
  cliente: { nombre: string; nif: string } | null;
};

type Ctx = {
  cargando: boolean;
  session: Session | null;
  datos: Datos | null;
  salir: () => Promise<void>;
  recargar: () => Promise<void>;
};

const SesionCtx = createContext<Ctx | null>(null);

async function cargarDatos(userId: string): Promise<Datos | null> {
  const { data: p } = await sb()
    .from('perfiles')
    .select('rol, nombre, asesoria_id, cliente_id, activo')
    .eq('id', userId)
    .maybeSingle();
  if (!p || !p.activo) return null;

  const [{ data: a }, cli] = await Promise.all([
    sb().from('asesorias').select('nombre, email_contacto, telefono_contacto').eq('id', p.asesoria_id).maybeSingle(),
    p.cliente_id
      ? sb().from('clientes').select('nombre, nif, activo').eq('id', p.cliente_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!a) return null;
  if (p.rol === 'cliente' && (!cli.data || !cli.data.activo)) return null;

  return {
    rol: p.rol as Rol,
    nombre: (p.rol === 'cliente' ? cli.data?.nombre : p.nombre) ?? '',
    asesoriaId: p.asesoria_id,
    clienteId: p.cliente_id,
    asesoria: { nombre: a.nombre, email: a.email_contacto, telefono: a.telefono_contacto },
    cliente: cli.data ? { nombre: cli.data.nombre, nif: cli.data.nif } : null,
  };
}

export function SesionProvider({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);

  const aplicar = useCallback(async (s: Session | null) => {
    // se cargan los datos antes de publicar la sesión para no tener nunca
    // un estado intermedio "sesión sin datos"
    const d = s ? await cargarDatos(s.user.id) : null;
    setSession(s);
    setDatos(d);
    setCargando(false);
  }, []);

  useEffect(() => {
    let vivo = true;
    sb()
      .auth.getSession()
      .then(({ data }) => {
        if (vivo) aplicar(data.session);
      });
    const { data: sub } = sb().auth.onAuthStateChange((evento, s) => {
      if (!vivo) return;
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'USER_UPDATED' || evento === 'PASSWORD_RECOVERY') {
        // fuera del callback para no bloquear el cliente de auth
        setTimeout(() => vivo && aplicar(s), 0);
      } else if (evento === 'TOKEN_REFRESHED') {
        setSession(s);
      }
    });
    return () => {
      vivo = false;
      sub.subscription.unsubscribe();
    };
  }, [aplicar]);

  const salir = useCallback(async () => {
    await sb().auth.signOut();
    setSession(null);
    setDatos(null);
  }, []);

  const recargar = useCallback(async () => {
    const { data } = await sb().auth.getSession();
    await aplicar(data.session);
  }, [aplicar]);

  return (
    <SesionCtx.Provider value={{ cargando, session, datos, salir, recargar }}>{children}</SesionCtx.Provider>
  );
}

export function useSesion(): Ctx {
  const c = useContext(SesionCtx);
  if (!c) throw new Error('useSesion fuera de SesionProvider');
  return c;
}

/** Protege una página: redirige si no hay sesión o el rol no coincide. */
export function useRequiere(rol: Rol): { listo: boolean; datos: Datos | null } {
  const { cargando, session, datos } = useSesion();
  const router = useRouter();
  useEffect(() => {
    if (cargando) return;
    if (!session || !datos) router.replace('/entrar');
    else if (datos.rol !== rol) router.replace(datos.rol === 'admin' ? '/admin' : '/inicio');
  }, [cargando, session, datos, rol, router]);
  return { listo: !cargando && !!datos && datos.rol === rol, datos };
}
