'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSesion } from '@/components/Sesion';
import { Cargando, Marca } from '@/components/ui';
import { mensajeError, sb } from '@/lib/supabase';

export default function NuevaContrasena() {
  const { cargando, session } = useSesion();
  const router = useRouter();
  const [clave, setClave] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (clave.length < 8) return setError('La contraseña debe tener al menos 8 caracteres.');
    setEnviando(true);
    setError('');
    const { error } = await sb().auth.updateUser({ password: clave });
    if (error) {
      setError(mensajeError(error));
      setEnviando(false);
      return;
    }
    router.replace('/');
  }

  if (cargando) return <Cargando />;

  return (
    <main className="acceso">
      <div className="acceso-caja">
        <Marca />
        <h1>Nueva contraseña</h1>
        {!session ? (
          <>
            <p className="aviso aviso-error">El enlace ha caducado o ya se usó. Pide uno nuevo.</p>
            <Link className="btn" href="/recuperar">Pedir otro enlace</Link>
          </>
        ) : (
          <form onSubmit={guardar}>
            <p className="bajada">Elige la contraseña con la que entrarás a partir de ahora.</p>
            {error && <p className="aviso aviso-error">{error}</p>}
            <div className="campo">
              <label htmlFor="clave">Contraseña nueva</label>
              <input id="clave" type="password" autoComplete="new-password" minLength={8} required
                placeholder="Mínimo 8 caracteres" value={clave} onChange={(e) => setClave(e.target.value)} />
            </div>
            <button className="btn" disabled={enviando}>
              {enviando ? <span className="spinner" /> : 'Guardar y entrar'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
