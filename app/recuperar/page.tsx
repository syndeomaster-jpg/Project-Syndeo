'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Marca } from '@/components/ui';
import { mensajeError, sb } from '@/lib/supabase';

export default function Recuperar() {
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState(false);
  const [error, setError] = useState('');

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    const { error } = await sb().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/nueva-contrasena`,
    });
    setEnviando(false);
    if (error) setError(mensajeError(error));
    else setHecho(true);
  }

  return (
    <main className="acceso">
      <div className="acceso-caja">
        <Marca />
        <h1>Recuperar contraseña</h1>
        {hecho ? (
          <p className="aviso aviso-ok">
            Si {email} tiene cuenta, te llegará un correo con un enlace para crear una contraseña nueva.
          </p>
        ) : (
          <form onSubmit={enviar}>
            <p className="bajada">Te enviaremos un enlace para crear una contraseña nueva.</p>
            {error && <p className="aviso aviso-error">{error}</p>}
            <div className="campo">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" inputMode="email" required
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button className="btn" disabled={enviando}>
              {enviando ? <span className="spinner" /> : 'Enviar enlace'}
            </button>
          </form>
        )}
        <div className="acceso-pie">
          <Link href="/entrar">Volver a entrar</Link>
        </div>
      </div>
    </main>
  );
}
