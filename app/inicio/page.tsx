'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useRequiere, useSesion } from '@/components/Sesion';
import {
  Cargando, EtiquetaTipo, IconoCamara, IconoCerrar, IconoCheck, IconoCompra, IconoDoc, IconoMas, IconoVenta, Marca,
  Pastilla, Visor,
} from '@/components/ui';
import { prepararPagina, type Pagina } from '@/lib/imagen';
import { BUCKET, fecha, mensajeError, sb } from '@/lib/supabase';

type Tipo = 'compra' | 'venta';
type Doc = { id: string; tipo: Tipo; estado: string; num_paginas: number; creado_en: string };

const POR_PAGINA = 30;
const NOMBRE: Record<Tipo, string> = { compra: 'Compra', venta: 'Venta' };

/** "Talleres García López SL" → "Talleres"; "Ana Pérez" → "Ana" */
function nombreCorto(n: string): string {
  return n.trim().split(/\s+/)[0] || n;
}

export default function Inicio() {
  const { listo, datos } = useRequiere('cliente');
  const { salir } = useSesion();

  const camaraRef = useRef<HTMLInputElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [progreso, setProgreso] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [abierto, setAbierto] = useState<Doc | null>(null);
  const cerrarVisor = useCallback(() => setAbierto(null), []);
  const [mes, setMes] = useState<{ compra: number; venta: number } | null>(null);

  const cargarMes = useCallback(async () => {
    const d = new Date();
    const inicio = new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
    const contar = (t: Tipo) =>
      sb().from('documentos').select('id', { count: 'exact', head: true }).eq('tipo', t).gte('creado_en', inicio);
    const [c, v] = await Promise.all([contar('compra'), contar('venta')]);
    setMes({ compra: c.count ?? 0, venta: v.count ?? 0 });
  }, []);

  const cargar = useCallback(async (desde = 0) => {
    const { data } = await sb()
      .from('documentos')
      .select('id, tipo, estado, num_paginas, creado_en')
      .order('creado_en', { ascending: false })
      .range(desde, desde + POR_PAGINA - 1);
    const lista = (data ?? []) as Doc[];
    setDocs((prev) => (desde === 0 ? lista : [...(prev ?? []), ...lista]));
    setHayMas(lista.length === POR_PAGINA);
  }, []);

  useEffect(() => {
    if (listo) {
      cargar();
      cargarMes();
    }
  }, [listo, cargar, cargarMes]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  /** En el móvil abre la cámara; en el ordenador, el selector de ficheros (foto o PDF). */
  function abrirCaptura() {
    const movil = window.matchMedia('(pointer: coarse)').matches;
    (movil ? camaraRef : archivoRef).current?.click();
  }

  function elegir(t: Tipo) {
    setTipo(t);
    setError('');
    abrirCaptura();
  }

  async function alElegirFichero(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPreparando(true);
    setError('');
    try {
      const p = await prepararPagina(file);
      setPaginas((prev) => [...prev, p]);
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'GRANDE'
          ? 'El archivo es demasiado grande (máximo 15 MB).'
          : 'No se ha podido leer el archivo. Prueba con otra foto.',
      );
    } finally {
      setPreparando(false);
    }
  }

  function quitar(i: number) {
    setPaginas((prev) => {
      const p = prev[i];
      if (p?.vista) URL.revokeObjectURL(p.vista);
      return prev.filter((_, j) => j !== i);
    });
  }

  function cerrarHoja() {
    paginas.forEach((p) => p.vista && URL.revokeObjectURL(p.vista));
    setPaginas([]);
    setTipo(null);
    setError('');
  }

  async function enviar() {
    if (!datos?.clienteId || !tipo || paginas.length === 0) return;
    setError('');

    // 1) ¿Ya enviada?
    const { data: dup } = await sb().rpc('facturas_duplicadas', { p_hashes: paginas.map((p) => p.hash) });
    if (Array.isArray(dup) && dup.length > 0) {
      setError('Esta factura ya la habías enviado.');
      return;
    }

    // 2) Subir los ficheros al almacenamiento privado
    const docId = crypto.randomUUID();
    const carpeta = `${datos.asesoriaId}/${datos.clienteId}/${docId}`;
    const subidos: string[] = [];
    setProgreso(0);
    try {
      for (let i = 0; i < paginas.length; i++) {
        const p = paginas[i];
        const ruta = `${carpeta}/${i + 1}.${p.ext}`;
        const { error } = await sb().storage.from(BUCKET).upload(ruta, p.blob, { contentType: p.mime, upsert: false });
        if (error) throw error;
        subidos.push(ruta);
        setProgreso((i + 1) / (paginas.length + 1));
      }

      // 3) Registrar la factura
      const { error } = await sb().rpc('registrar_factura', {
        p_documento_id: docId,
        p_tipo: tipo,
        p_archivos: paginas.map((p, i) => ({
          ruta: subidos[i],
          mime_type: p.mime,
          tamano_bytes: p.blob.size,
          hash_sha256: p.hash,
          nombre_original: p.nombre,
        })),
      });
      if (error) throw error;
    } catch (err) {
      if (subidos.length) await sb().storage.from(BUCKET).remove(subidos);
      setProgreso(null);
      setError(mensajeError(err));
      return;
    }

    const enviado = tipo;
    setProgreso(null);
    cerrarHoja();
    setToast(`Factura de ${enviado} enviada`);
    cargar();
    cargarMes();
  }

  if (!listo || !datos) return <Cargando />;

  const subiendo = progreso !== null;
  const a = datos.asesoria;

  return (
    <>
      <header className="hero">
        <div className="hero-in">
          <div className="hero-barra">
            <Marca pequena clara />
            <button className="btn-pildora" onClick={salir}>Salir</button>
          </div>
          <p className="hero-asesoria">{a.nombre}</p>
          <h1 className="hero-titulo">
            Hola, <strong>{nombreCorto(datos.nombre)}</strong>
          </h1>
        </div>
      </header>

      <main className="contenido">
        <div className="resumen" aria-label="Este mes">
          <div className="resumen-compra">
            <div className="resumen-cifra num">{mes ? mes.compra : '–'}</div>
            <div className="resumen-txt">{mes?.compra === 1 ? 'compra' : 'compras'} este mes</div>
          </div>
          <div className="resumen-venta">
            <div className="resumen-cifra num">{mes ? mes.venta : '–'}</div>
            <div className="resumen-txt">{mes?.venta === 1 ? 'venta' : 'ventas'} este mes</div>
          </div>
        </div>

        <h2 className="titulo-seccion">¿Qué factura vas a enviar?</h2>
        <div className="eleccion">
          <button className="opcion opcion-compra" onClick={() => elegir('compra')} disabled={preparando}>
            <span className="opcion-cam"><IconoCamara size={20} /></span>
            <span className="opcion-orbe"><IconoCompra size={28} /></span>
            <span>
              <span className="opcion-nombre">Compra</span>
              <span className="opcion-desc">Me la ha hecho un proveedor</span>
            </span>
          </button>
          <button className="opcion opcion-venta" onClick={() => elegir('venta')} disabled={preparando}>
            <span className="opcion-cam"><IconoCamara size={20} /></span>
            <span className="opcion-orbe"><IconoVenta size={28} /></span>
            <span>
              <span className="opcion-nombre">Venta</span>
              <span className="opcion-desc">La he hecho yo a un cliente</span>
            </span>
          </button>
        </div>

        {error && paginas.length === 0 && <p className="aviso aviso-error">{error}</p>}

        <h2 className="titulo-seccion">Enviadas</h2>
        <div className="libro">
          {docs === null && <Cargando />}
          {docs?.length === 0 && <div className="vacio">Aún no has enviado ninguna factura.</div>}
          {docs?.map((d) => (
            <button key={d.id} className="asiento" onClick={() => setAbierto(d)}>
              <span className={`asiento-ico ${d.tipo}`}>
                {d.tipo === 'compra' ? <IconoCompra size={20} /> : <IconoVenta size={20} />}
              </span>
              <span className="asiento-txt">
                <span className="asiento-titulo">{NOMBRE[d.tipo]}</span>
                <span className="asiento-meta num">
                  {fecha(d.creado_en)}
                  {d.num_paginas > 1 ? ` · ${d.num_paginas} págs.` : ''}
                </span>
              </span>
              <Pastilla estado={d.estado} />
            </button>
          ))}
        </div>
        {hayMas && (
          <button className="btn btn-sec btn-peq mas" onClick={() => cargar(docs?.length ?? 0)}>
            Ver más
          </button>
        )}

        {(a.telefono || a.email) && (
          <p className="contacto">
            <span>¿Dudas? Habla con tu asesoría</span>
            {a.telefono && <a href={`tel:${a.telefono.replace(/\s/g, '')}`}>Llamar</a>}
            {a.email && <a href={`mailto:${a.email}`}>Escribir</a>}
          </p>
        )}
      </main>

      {/* Entradas ocultas: cámara (móvil) y fichero (ordenador) */}
      <input ref={camaraRef} className="oculto" type="file" accept="image/*" capture="environment"
        onChange={alElegirFichero} tabIndex={-1} aria-hidden />
      <input ref={archivoRef} className="oculto" type="file" accept="image/*,application/pdf"
        onChange={alElegirFichero} tabIndex={-1} aria-hidden />

      {/* Revisión antes de enviar */}
      {tipo && (paginas.length > 0 || preparando) && (
        <div className="velo" role="dialog" aria-modal="true">
          <div className="hoja">
            <div className="hoja-cab">
              <div className="hoja-titulo">
                <EtiquetaTipo tipo={tipo} />
                <span>{paginas.length > 1 ? `${paginas.length} páginas` : 'Revisa la foto'}</span>
              </div>
              <button className="btn-icono" onClick={cerrarHoja} disabled={subiendo} aria-label="Cancelar">
                <IconoCerrar />
              </button>
            </div>
            <div className="hoja-cuerpo">
              {error && <p className="aviso aviso-error">{error}</p>}
              <div className="paginas">
                {paginas.map((p, i) => (
                  <div key={i} className="pagina">
                    {p.vista ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.vista} alt={`Página ${i + 1}`} />
                    ) : (
                      <IconoDoc size={30} />
                    )}
                    {paginas.length > 1 && <span className="pagina-n">{i + 1}</span>}
                    {!subiendo && (
                      <button className="pagina-quitar" onClick={() => quitar(i)} aria-label={`Quitar página ${i + 1}`}>
                        <IconoCerrar size={16} />
                      </button>
                    )}
                  </div>
                ))}
                {preparando && (
                  <div className="pagina"><span className="spinner" /></div>
                )}
                {!subiendo && !preparando && paginas.length < 20 && (
                  <button className="pagina pagina-anadir" onClick={abrirCaptura}>
                    <IconoMas />
                    Añadir página
                  </button>
                )}
              </div>
            </div>
            <div className="hoja-acciones">
              {subiendo && (
                <div className="progreso" aria-label="Enviando">
                  <span style={{ width: `${Math.max(8, Math.round((progreso ?? 0) * 100))}%` }} />
                </div>
              )}
              <button className="btn" onClick={enviar} disabled={subiendo || preparando || paginas.length === 0}>
                {subiendo ? <><span className="spinner" /> Enviando…</> : 'Enviar a mi asesoría'}
              </button>
            </div>
          </div>
        </div>
      )}

      {abierto && (
        <Visor
          documentoId={abierto.id}
          titulo={`${NOMBRE[abierto.tipo]} · ${fecha(abierto.creado_en, false)}`}
          onCerrar={cerrarVisor}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <IconoCheck size={18} />
          {toast}
        </div>
      )}
    </>
  );
}
