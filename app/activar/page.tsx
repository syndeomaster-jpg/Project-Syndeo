'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSesion } from '@/components/Sesion';
import { Marca } from '@/components/ui';
import { formatearCodigo, mensajeError, PRIVACIDAD_VERSION, sb } from '@/lib/supabase';

type Info = { rol: 'cliente' | 'admin'; asesoria: string; nombre: string; email: string };

export default function Activar() {
  const router = useRouter();
  const { recargar } = useSesion();
  const [codigo, setCodigo] = useState('');
  const [info, setInfo] = useState<Info | null>(null);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [revisaCorreo, setRevisaCorreo] = useState(false);

  // Enlace con el código ya puesto: /activar?codigo=ABCD-EFGH
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('codigo');
    if (c) setCodigo(formatearCodigo(c));
  }, []);

  async function comprobar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    const { data, error } = await sb().rpc('comprobar_codigo', { p_codigo: codigo });
    setEnviando(false);
    const fila = Array.isArray(data) ? (data[0] as Info | undefined) : undefined;
    if (error || !fila) {
      setError('El código no es válido o ha caducado. Pide uno nuevo a tu asesoría.');
      return;
    }
    setInfo(fila);
    setEmail(fila.email);
  }

  async function crear(e: FormEvent) {
    e.preventDefault();
    if (!info) return;
    if (clave.length < 8) return setError('La contraseña debe tener al menos 8 caracteres.');
    if (!acepto) return setError('Debes aceptar el tratamiento de tus datos para continuar.');
    setEnviando(true);
    setError('');
    const { data, error } = await sb().auth.signUp({
      email: email.trim().toLowerCase(),
      password: clave,
      options: {
        emailRedirectTo: `${window.location.origin}/`,
        data: {
          codigo_activacion: codigo,
          privacidad_version: PRIVACIDAD_VERSION,
          ...(info.rol === 'admin' ? { nombre: nombre.trim() } : {}),
        },
      },
    });
    if (error) {
      setError(mensajeError(error));
      setEnviando(false);
      return;
    }
    if (data.session) {
      await recargar();
      router.replace('/');
    } else {
      setRevisaCorreo(true);
      setEnviando(false);
    }
  }

  if (revisaCorreo) {
    return (
      <main className="acceso">
        <div className="acceso-caja">
          <Marca />
          <h1>Revisa tu correo</h1>
          <p className="bajada">
            Te hemos enviado un enlace a <strong>{email}</strong> para confirmar tu cuenta. Después podrás entrar con tu
            contraseña.
          </p>
          <Link className="btn" href="/entrar">Ir a entrar</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="acceso">
      <div className="acceso-caja">
        <Marca />

        {!info ? (
          <form onSubmit={comprobar}>
            <h1>Activa tu cuenta</h1>
            <p className="bajada">Escribe el código que te ha dado tu asesoría.</p>
            {error && <p className="aviso aviso-error">{error}</p>}
            <div className="campo campo-codigo">
              <label htmlFor="codigo">Código de activación</label>
              <input id="codigo" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false}
                placeholder="XXXX-XXXX" required value={codigo}
                onChange={(e) => setCodigo(formatearCodigo(e.target.value))} />
            </div>
            <button className="btn" disabled={enviando || codigo.replace('-', '').length !== 8}>
              {enviando ? <span className="spinner" /> : 'Continuar'}
            </button>
          </form>
        ) : (
          <form onSubmit={crear}>
            <h1>Crea tu acceso</h1>
            <p className="bajada">Elige la contraseña con la que entrarás a partir de ahora.</p>
            <div className="asesoria-chip">
              <small>{info.rol === 'admin' ? 'Administrador de' : 'Tu asesoría'}</small>
              <strong>{info.asesoria}</strong>
              {info.nombre && <small>{info.nombre}</small>}
            </div>
            {error && <p className="aviso aviso-error">{error}</p>}
            {info.rol === 'admin' && (
              <div className="campo">
                <label htmlFor="nombre">Tu nombre</label>
                <input id="nombre" autoComplete="name" required value={nombre}
                  onChange={(e) => setNombre(e.target.value)} />
              </div>
            )}
            <div className="campo">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" inputMode="email" required
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="campo">
              <label htmlFor="clave">Contraseña</label>
              <input id="clave" type="password" autoComplete="new-password" minLength={8} required
                placeholder="Mínimo 8 caracteres" value={clave} onChange={(e) => setClave(e.target.value)} />
            </div>
            <label className="check">
              <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
              <span>
                Acepto que {info.asesoria} trate mis datos y documentos para la gestión contable y fiscal, según su
                política de privacidad.
              </span>
            </label>
            <button className="btn" disabled={enviando}>
              {enviando ? <span className="spinner" /> : 'Crear mi acceso'}
            </button>
          </form>
        )}

        <div className="acceso-pie">
          <span>
            ¿Ya tienes cuenta? <Link href="/entrar">Entrar</Link>
          </span>
        </div>
      </div>
    </main>
  );
}
