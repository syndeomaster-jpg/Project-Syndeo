import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cliente: SupabaseClient | null = null;

/** Cliente de Supabase del navegador (se crea la primera vez que se usa). */
export function sb(): SupabaseClient {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }
  cliente = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return cliente;
}

export const BUCKET = 'facturas';
export const PRIVACIDAD_VERSION = '2026-12';

/** Traduce los errores de la base de datos a mensajes para el usuario. */
export function mensajeError(e: unknown): string {
  const raw =
    typeof e === 'string'
      ? e
      : e && typeof e === 'object' && 'message' in e
        ? String((e as { message: unknown }).message)
        : '';
  const mapa: Record<string, string> = {
    CODIGO_NO_VALIDO: 'El código no es válido o ha caducado.',
    CODIGO_REQUERIDO: 'Introduce tu código de activación.',
    NIF_NO_VALIDO: 'El NIF/CIF debe tener 9 caracteres.',
    NIF_DUPLICADO: 'Ya existe un cliente con ese NIF/CIF.',
    EMAIL_NO_VALIDO: 'El email no es válido.',
    NOMBRE_REQUERIDO: 'Escribe el nombre o la razón social.',
    DUPLICADO: 'Esta factura ya la habías enviado.',
    DATOS_INCOMPLETOS: 'Faltan datos de la factura: proveedor o cliente, número, fecha y total.',
    FECHA_NO_VALIDA: 'La fecha de la factura no es válida.',
    LIMITE_LECTURAS: 'Has llegado al límite de lecturas automáticas de hoy.',
    IMPORTE_NO_VALIDO: 'Algún importe no es válido. Usa solo números y coma para los céntimos.',
    NO_AUTORIZADO: 'No tienes permiso para hacer esto.',
    CLIENTE_NO_PENDIENTE: 'Este cliente ya activó su cuenta.',
    'Invalid login credentials': 'Email o contraseña incorrectos.',
    'Email not confirmed': 'Confirma tu email desde el correo que te enviamos.',
    'User already registered': 'Ese email ya tiene cuenta. Entra con tu contraseña.',
    'Database error saving new user': 'El código no es válido o ha caducado.',
  };
  for (const clave of Object.keys(mapa)) {
    if (raw.includes(clave)) return mapa[clave];
  }
  if (/password/i.test(raw) && /(6|8|characters|weak)/i.test(raw)) {
    return 'La contraseña es demasiado débil. Usa al menos 8 caracteres.';
  }
  if (/rate limit|too many/i.test(raw)) return 'Demasiados intentos. Espera unos minutos.';
  if (/fetch|network/i.test(raw)) return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
  return 'Algo ha fallado. Inténtalo de nuevo.';
}

export function formatearCodigo(c: string): string {
  const n = c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return n.length > 4 ? `${n.slice(0, 4)}-${n.slice(4)}` : n;
}

export function fecha(iso: string, conHora = true): string {
  const d = new Date(iso);
  return d.toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(conHora ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}
