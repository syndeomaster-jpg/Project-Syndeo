'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSesion } from '@/components/Sesion';
import { Marca } from '@/components/ui';
import { mensajeError, sb } from '@/lib/supabase';

export default function Entrar() {
  const { cargando, session, datos, salir } = useSesion();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cargando) return;
    if (datos) router.replace(datos.rol === 'admin' ? '/admin' : '/inicio');
    else if (session) {
      // hay sesión pero el acceso está dado de baja
      setError('Tu acceso está desactivado. Contacta con tu asesoría.');
      salir();
    }
  }, [cargando, session, datos, router, salir]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password: clave });
    if (error) {
      setError(mensajeError(error));
      setEnviando(false);
    }
    // si va bien, el efecto de arriba redirige
  }

  return (
    <main className="acceso">
      <div className="acceso-caja">
        <Marca />
        <h1>Entrar</h1>
        <p className="bajada">Accede para enviar tus facturas a tu asesoría.</p>

        <form onSubmit={enviar}>
          {error && <p className="aviso aviso-error">{error}</p>}
          <div className="campo">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" inputMode="email" required
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="clave">Contraseña</label>
            <input id="clave" type="password" autoComplete="current-password" required
              value={clave} onChange={(e) => setClave(e.target.value)} />
          </div>
          <button className="btn" disabled={enviando}>
            {enviando ? <span className="spinner" /> : 'Entrar'}
          </button>
        </form>

        <div className="acceso-pie">
          <span>
            ¿Primera vez? <Link href="/activar">Activa tu cuenta con tu código</Link>
          </span>
          <Link href="/recuperar">He olvidado mi contraseña</Link>
        </div>
      </div>
    </main>
  );
}
