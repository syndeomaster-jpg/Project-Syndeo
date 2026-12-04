'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { BUCKET, sb } from '@/lib/supabase';

/* ---------- Iconos (trazo 1.75, 24px) ---------- */

type IconProps = { size?: number };
const base = (size = 22) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export const IconoCompra = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M17 7 7 17" />
    <path d="M17 17H7V7" />
  </svg>
);
export const IconoVenta = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M7 17 17 7" />
    <path d="M7 7h10v10" />
  </svg>
);
export const IconoCamara = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M14.5 4h-5L7.5 6.5H5A2 2 0 0 0 3 8.5v9A2 2 0 0 0 5 19.5h14a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-2.5Z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);
export const IconoMas = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconoCerrar = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);
export const IconoCheck = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconoDoc = ({ size }: IconProps) => (
  <svg {...base(size)}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </svg>
);

/* ---------- Marca ---------- */

export function Marca({ pequena = false, clara = false }: { pequena?: boolean; clara?: boolean }) {
  return (
    <span className={`marca${pequena ? ' marca-sm' : ''}${clara ? ' marca-clara' : ''}`}>
      <span className="marca-signo" aria-hidden>
        <svg viewBox="0 0 24 24" width="100%" height="100%">
          <path d="M5 8h14M5 12h14M5 16h9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </span>
      Syndeo
    </span>
  );
}

/* ---------- Pantallas de acceso: degradado arriba y tarjeta de cristal ---------- */

export function PantallaAcceso({ children, pie }: { children: ReactNode; pie?: ReactNode }) {
  return (
    <main className="acceso">
      <section className="acceso-hero">
        <div className="acceso-hero-in">
          <Marca clara />
          <p className="lema">
            Tus facturas,
            <span>con una foto.</span>
          </p>
        </div>
      </section>
      <div className="tarjeta-acceso">{children}</div>
      {pie && <div className="acceso-pie">{pie}</div>}
    </main>
  );
}

/* ---------- Barra superior del panel de administración ---------- */

export function BarraAdmin({ asesoria, usuario, onSalir }: { asesoria: string; usuario: string; onSalir: () => void }) {
  return (
    <header className="barra-admin">
      <div className="barra-admin-in">
        <div className="barra-admin-izq">
          <Marca pequena />
          <div className="barra-admin-asesoria">
            <strong>{asesoria}</strong>
            <span>{usuario}</span>
          </div>
        </div>
        <button className="btn btn-sec btn-peq" onClick={onSalir}>
          Salir
        </button>
      </div>
    </header>
  );
}

export function Cargando() {
  return (
    <div className="centro">
      <span className="spinner" aria-label="Cargando" />
    </div>
  );
}

export function Pastilla({ estado }: { estado: string }) {
  const t: Record<string, [string, string]> = {
    subido: ['Enviada', 'p-neutra'],
    recogido: ['Recibida por la asesoría', 'p-ok'],
    procesado: ['Contabilizada', 'p-ok'],
  };
  const [txt, cls] = t[estado] ?? [estado, 'p-neutra'];
  return <span className={`pastilla ${cls}`}>{txt}</span>;
}

export function EtiquetaTipo({ tipo }: { tipo: string }) {
  const compra = tipo === 'compra';
  return (
    <span className={`tipo ${compra ? 'tipo-compra' : 'tipo-venta'}`}>
      <span className="tipo-ico">{compra ? <IconoCompra size={14} /> : <IconoVenta size={14} />}</span>
      {compra ? 'Compra' : 'Venta'}
    </span>
  );
}

/* ---------- Visor de una factura (URLs firmadas, 5 min) ---------- */

type Archivo = { ruta: string; mime_type: string; pagina: number };

export function Visor({ documentoId, titulo, onCerrar }: { documentoId: string; titulo: ReactNode; onCerrar: () => void }) {
  const [urls, setUrls] = useState<{ url: string; pdf: boolean }[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await sb()
        .from('archivos')
        .select('ruta, mime_type, pagina')
        .eq('documento_id', documentoId)
        .order('pagina');
      if (error || !data) return vivo && setError(true);
      const lista = data as Archivo[];
      const { data: firmadas, error: e2 } = await sb()
        .storage.from(BUCKET)
        .createSignedUrls(
          lista.map((a) => a.ruta),
          300,
        );
      if (e2 || !firmadas) return vivo && setError(true);
      if (vivo)
        setUrls(
          firmadas.map((f, i) => ({ url: f.signedUrl ?? '', pdf: lista[i].mime_type === 'application/pdf' })),
        );
    })();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', esc);
    return () => {
      vivo = false;
      window.removeEventListener('keydown', esc);
    };
  }, [documentoId, onCerrar]);

  return (
    <div className="velo" onClick={onCerrar} role="dialog" aria-modal="true">
      <div className="hoja hoja-visor" onClick={(e) => e.stopPropagation()}>
        <div className="hoja-cab">
          <div className="hoja-titulo">{titulo}</div>
          <button className="btn-icono" onClick={onCerrar} aria-label="Cerrar">
            <IconoCerrar />
          </button>
        </div>
        <div className="visor-cuerpo">
          {error && <p className="aviso aviso-error">No se ha podido abrir la factura.</p>}
          {!error && !urls && <Cargando />}
          {urls?.map((u, i) =>
            u.pdf ? (
              <a key={i} className="visor-pdf" href={u.url} target="_blank" rel="noreferrer">
                <IconoDoc size={28} />
                <span>Abrir PDF{urls.length > 1 ? ` · página ${i + 1}` : ''}</span>
              </a>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={u.url} alt={`Página ${i + 1}`} className="visor-img" />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
