'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { BUCKET, sb } from '@/lib/supabase';
import { etiquetaImpuesto, etiquetaRetencion, euros, fechaCorta } from '@/lib/factura';
import { fotosDePdf } from '@/lib/pdf';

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

/* Geometría del imagotipo (la misma que los SVG del sistema de marca Syndeo) */
const ARCO_SUP = 'M44 20A12 12 0 1 0 26.46 30.64';
const ARCO_INF = 'M37.54 33.36A12 12 0 1 1 20 44';
const LOGOTIPO =
  'M18.25 40A7.5 6 0 1 0 10.75 46A7.5 6 0 1 1 3.25 52 M31.75 34V44A12 12 0 0 0 55.75 44M55.75 34V62A12 12 0 0 1 35.26 70.49 ' +
  'M69.25 58V46A12 12 0 0 1 93.25 46V58M69.25 34V46 M118.75 34A12 12 0 1 0 118.75 58A12 12 0 1 0 118.75 34M130.75 14V58 ' +
  'M144.25 46H168.25A12 12 0 1 0 165.44 53.71 M193.75 34A12 12 0 1 0 193.75 58A12 12 0 1 0 193.75 34';

/** Imagotipo de Syndeo: símbolo de dos arcos + «syndeo». `clara` = versión en blanco para degradados. */
export function Marca({ pequena = false, clara = false }: { pequena?: boolean; clara?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tinta = clara ? '#FFFFFF' : '#2B2652';
  return (
    <svg className="marca" viewBox="0 0 258.2 65" height={pequena ? 24 : 32} role="img" aria-label="Syndeo">
      {!clara && (
        <defs>
          <linearGradient id={`${id}a`} gradientUnits="userSpaceOnUse" x1="46" y1="10" x2="30" y2="34">
            <stop offset="0" stopColor="#F27AA8" />
            <stop offset=".55" stopColor="#D06FD9" />
            <stop offset="1" stopColor="#9B6FF0" />
          </linearGradient>
          <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="34" y1="30" x2="18" y2="56">
            <stop offset="0" stopColor="#9B6FF0" />
            <stop offset="1" stopColor="#6C7FF2" />
          </linearGradient>
        </defs>
      )}
      <g transform="translate(-13.73 -3.1) scale(0.886)" fill="none" strokeWidth={9} strokeLinecap="round">
        <path d={ARCO_INF} stroke={clara ? tinta : `url(#${id}b)`} />
        <path d={ARCO_SUP} stroke={clara ? tinta : `url(#${id}a)`} />
      </g>
      <path transform="translate(49.24 -10.75)" d={LOGOTIPO} fill="none" stroke={tinta} strokeWidth={6.5}
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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
    recogido: ['Recibida', 'p-ok'],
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

/* ---------- Visor de una factura: datos + foto (URLs firmadas, 5 min) ---------- */

type Archivo = { ruta: string; mime_type: string; pagina: number };
type DatosVisor = {
  numero: string;
  fecha: string;
  contraparte_nombre: string;
  contraparte_nif: string | null;
  base_imponible: number | null;
  cuota_iva: number | null;
  retencion: number | null;
  total: number;
  cuadra: boolean;
  impuesto: string;
  tipos_iva: number[] | null;
};
type Pieza = { url: string; pdf: boolean; fotos: string[]; descarga: string | null };

function nombreDescarga(df: DatosVisor | null, tipo: string, i: number, n: number): string {
  const base = df ? `${tipo === 'venta' ? 'Venta' : 'Compra'} ${df.numero} ${df.contraparte_nombre}` : 'Factura';
  const limpio = base.normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${limpio}${n > 1 ? ` (${i + 1})` : ''}.pdf`;
}

export function Visor({ documentoId, titulo, onCerrar }: { documentoId: string; titulo: ReactNode; onCerrar: () => void }) {
  const [piezas, setPiezas] = useState<Pieza[] | null>(null);
  const [error, setError] = useState(false);
  const [df, setDf] = useState<DatosVisor | null>(null);
  const [tipoDoc, setTipoDoc] = useState<string>('compra');

  useEffect(() => {
    let vivo = true;
    const locales: string[] = [];
    const local = (b: Blob) => {
      const u = URL.createObjectURL(b);
      locales.push(u);
      return u;
    };
    (async () => {
      const { data: d } = await sb()
        .from('documentos')
        .select('tipo, datos_factura(numero, fecha, contraparte_nombre, contraparte_nif, base_imponible, cuota_iva, retencion, total, cuadra, impuesto, tipos_iva)')
        .eq('id', documentoId)
        .maybeSingle();
      if (vivo && d) {
        const x = (d as unknown as { tipo: string; datos_factura: DatosVisor | DatosVisor[] | null });
        setTipoDoc(x.tipo);
        setDf(Array.isArray(x.datos_factura) ? x.datos_factura[0] ?? null : x.datos_factura);
      }
      const { data, error } = await sb()
        .from('archivos')
        .select('ruta, mime_type, pagina')
        .eq('documento_id', documentoId)
        .order('pagina');
      if (error || !data) return vivo && setError(true);
      const lista = data as Archivo[];
      const { data: firmadas, error: e2 } = await sb()
        .storage.from(BUCKET)
        .createSignedUrls(lista.map((a) => a.ruta), 300);
      if (e2 || !firmadas) return vivo && setError(true);

      const res = await Promise.all(
        lista.map(async (a, i): Promise<Pieza> => {
          const url = firmadas[i].signedUrl ?? '';
          if (a.mime_type !== 'application/pdf') return { url, pdf: false, fotos: [url], descarga: null };
          try {
            const { data: blob } = await sb().storage.from(BUCKET).download(a.ruta);
            if (!blob) throw new Error('sin fichero');
            const fotos = fotosDePdf(new Uint8Array(await blob.arrayBuffer())).map(local);
            return { url, pdf: true, fotos, descarga: local(blob) };
          } catch {
            return { url, pdf: true, fotos: [], descarga: null };
          }
        }),
      );
      if (vivo) setPiezas(res);
    })();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', esc);
    return () => {
      vivo = false;
      window.removeEventListener('keydown', esc);
      locales.forEach((u) => URL.revokeObjectURL(u));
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
          {df && (
            <dl className="datos-factura">
              <dt>{tipoDoc === 'venta' ? 'Cliente' : 'Proveedor'}</dt>
              <dd>{df.contraparte_nombre}</dd>
              {df.contraparte_nif && (<><dt>NIF</dt><dd className="num">{df.contraparte_nif}</dd></>)}
              <dt>Nº de factura</dt>
              <dd className="num">{df.numero}</dd>
              <dt>Fecha</dt>
              <dd className="num">{fechaCorta(df.fecha)}</dd>
              {df.base_imponible !== null && (<><dt>Base imponible</dt><dd className="num">{euros(df.base_imponible)}</dd></>)}
              {df.cuota_iva !== null && (<><dt>{etiquetaImpuesto(df.impuesto, df.base_imponible, df.cuota_iva, df.tipos_iva?.map(Number))}</dt><dd className="num">{euros(df.cuota_iva)}</dd></>)}
              {df.retencion !== null && Number(df.retencion) !== 0 && (<><dt>{etiquetaRetencion(df.base_imponible, df.retencion)}</dt><dd className="num">−{euros(df.retencion)}</dd></>)}
              <dt className="dt-total">Total</dt>
              <dd className="dd-total num">{euros(df.total)}</dd>
            </dl>
          )}
          {df && !df.cuadra && (
            <p className="aviso aviso-alerta">La base, el impuesto y la retención no suman el total.</p>
          )}
          {error && <p className="aviso aviso-error">No se ha podido abrir la factura.</p>}
          {!error && !piezas && <Cargando />}
          {piezas?.map((p, i) => (
            <div key={i} className="visor-pieza">
              {p.fotos.map((src, j) => (
                <a key={j} href={src} target="_blank" rel="noreferrer" className="visor-foto">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Foto de la factura, página ${j + 1}`} className="visor-img" />
                </a>
              ))}
              {p.pdf && (
                <div className="visor-acciones">
                  <a className="btn btn-sec btn-peq" href={p.url} target="_blank" rel="noreferrer">
                    <IconoDoc size={18} /> Abrir PDF
                  </a>
                  {p.descarga && (
                    <a className="btn btn-sec btn-peq" href={p.descarga}
                      download={nombreDescarga(df, tipoDoc, i, piezas?.length ?? 1)}>
                      Descargar
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
