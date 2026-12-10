'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useRequiere, useSesion } from '@/components/Sesion';
import {
  Cargando, EtiquetaTipo, IconoCamara, IconoCerrar, IconoCheck, IconoCompra, IconoDoc, IconoMas, IconoVenta, Marca,
  Pastilla, Visor,
} from '@/components/ui';
import { esPdf, huella, paginasParaIa, pdfParaIa, prepararFoto, type Foto } from '@/lib/imagen';
import { fotosAPdf } from '@/lib/pdf';
import {
  CAMPOS_VACIOS, IMPUESTOS, camposDesdeLectura, etiquetaImpuesto, etiquetaRetencion, impuestoValido, cuadra, datosParaGuardar, euros, fechaCorta, nifLimpio, problemas,
  type Campo, type Campos, type Lectura, type Tipo,
} from '@/lib/factura';
import { BUCKET, fecha, mensajeError, sb } from '@/lib/supabase';

type DatosDoc = { numero: string; fecha: string; contraparte_nombre: string; total: number };
type Doc = {
  id: string;
  tipo: Tipo;
  estado: string;
  num_paginas: number;
  creado_en: string;
  datos_factura: DatosDoc | DatosDoc[] | null;
};

const POR_PAGINA = 30;
const NOMBRE: Record<Tipo, string> = { compra: 'Compra', venta: 'Venta' };

function nombreCorto(n: string): string {
  return n.trim().split(/\s+/)[0] || n;
}
function datosDe(d: Doc): DatosDoc | null {
  return Array.isArray(d.datos_factura) ? d.datos_factura[0] ?? null : d.datos_factura;
}

type EstadoLectura = 'leyendo' | 'lista' | 'sin_lectura' | 'limite' | 'error';

export default function Inicio() {
  const { listo, datos } = useRequiere('cliente');
  const { salir, session } = useSesion();

  const camaraRef = useRef<HTMLInputElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const modoCaptura = useRef<'nueva' | 'anadir' | 'repetir'>('nueva');

  // ----- factura en revisión
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [pdf, setPdf] = useState<{ blob: Blob; nombre: string } | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [estadoLectura, setEstadoLectura] = useState<EstadoLectura>('sin_lectura');
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [campos, setCampos] = useState<Campos>(CAMPOS_VACIOS);
  const tocados = useRef<Set<Campo>>(new Set());
  const [conRetencion, setConRetencion] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [progreso, setProgreso] = useState<number | null>(null);
  const [error, setError] = useState('');
  const lecturaId = useRef(0);

  // ----- listado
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
      .select('id, tipo, estado, num_paginas, creado_en, datos_factura(numero, fecha, contraparte_nombre, total)')
      .order('creado_en', { ascending: false })
      .range(desde, desde + POR_PAGINA - 1);
    const lista = (data ?? []) as unknown as Doc[];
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

  // ----- lectura con IA cada vez que cambian las páginas
  const leer = useCallback(
    async (t: Tipo, f: Foto[], p: { blob: Blob } | null) => {
      const id = ++lecturaId.current;
      setEstadoLectura('leyendo');
      try {
        const paginas = p ? await pdfParaIa(p.blob) : await paginasParaIa(f);
        if (!paginas) {
          if (id === lecturaId.current) setEstadoLectura('sin_lectura');
          return;
        }
        const r = await fetch('/api/extraer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
          body: JSON.stringify({ tipo: t, paginas }),
        });
        if (id !== lecturaId.current) return; // llegó tarde: ya hay otra foto
        if (r.status === 429) {
          setEstadoLectura('limite');
          return;
        }
        if (r.status === 415 || r.status === 503) {
          setEstadoLectura('sin_lectura'); // no se puede leer sola: el cliente escribe los datos
          return;
        }
        if (!r.ok) throw new Error(String(r.status));
        const { datos: l } = (await r.json()) as { datos: Lectura };
        setLectura(l);
        const nuevos = camposDesdeLectura(l, t);
        setCampos((prev) => {
          const c = { ...prev };
          (Object.keys(nuevos) as Campo[]).forEach((k) => {
            if (!tocados.current.has(k)) c[k] = nuevos[k];
          });
          return c;
        });
        if (nuevos.retencion) setConRetencion(true);
        setEstadoLectura('lista');
      } catch {
        if (id === lecturaId.current) setEstadoLectura('error');
      }
    },
    [session?.access_token],
  );

  useEffect(() => {
    if (!tipo || (fotos.length === 0 && !pdf)) return;
    leer(tipo, fotos, pdf);
    // solo al cambiar las páginas o el fichero: el cambio de tipo no gasta otra lectura
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fotos, pdf]);

  /** Compra ↔ venta: la contraparte pasa a ser el otro lado de la factura, sin volver a leer. */
  function cambiarTipo(nuevo: Tipo) {
    setTipo(nuevo);
    setConfirmado(false);
    if (!lectura) return;
    const c = camposDesdeLectura(lectura, nuevo);
    setCampos((prev) => ({
      ...prev,
      ...(tocados.current.has('contraparte_nombre') ? {} : { contraparte_nombre: c.contraparte_nombre }),
      ...(tocados.current.has('contraparte_nif') ? {} : { contraparte_nif: c.contraparte_nif }),
    }));
  }

  /** En el móvil abre la cámara; en el ordenador, el selector de ficheros (foto o PDF). */
  function abrirCaptura(modo: 'nueva' | 'anadir' | 'repetir') {
    modoCaptura.current = modo;
    const movil = window.matchMedia('(pointer: coarse)').matches;
    (movil ? camaraRef : archivoRef).current?.click();
  }

  function limpiarRevision() {
    lecturaId.current++;
    fotos.forEach((f) => URL.revokeObjectURL(f.vista));
    setFotos([]);
    setPdf(null);
    setLectura(null);
    setCampos(CAMPOS_VACIOS);
    tocados.current = new Set();
    setConRetencion(false);
    setConfirmado(false);
    setEstadoLectura('sin_lectura');
    setError('');
  }

  function elegir(t: Tipo) {
    limpiarRevision();
    setTipo(t);
    abrirCaptura('nueva');
  }

  async function alElegirFichero(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const modo = modoCaptura.current;
    setError('');
    setConfirmado(false);

    if (esPdf(file)) {
      if (file.size > 15 * 1024 * 1024) return setError('El PDF es demasiado grande (máximo 15 MB).');
      fotos.forEach((f) => URL.revokeObjectURL(f.vista));
      setFotos([]);
      setPdf({ blob: file, nombre: file.name });
      return;
    }

    setPreparando(true);
    try {
      const f = await prepararFoto(file);
      setPdf(null);
      setFotos((prev) => {
        if (modo === 'anadir') return [...prev, f];
        prev.forEach((p) => URL.revokeObjectURL(p.vista));
        return [f];
      });
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'GRANDE'
          ? 'La foto es demasiado grande.'
          : 'No se ha podido leer la foto. Prueba a hacerla otra vez.',
      );
    } finally {
      setPreparando(false);
    }
  }

  function quitarFoto(i: number) {
    setConfirmado(false);
    setFotos((prev) => {
      URL.revokeObjectURL(prev[i].vista);
      return prev.filter((_, j) => j !== i);
    });
  }

  function cambiar(k: Campo, v: string) {
    tocados.current.add(k);
    setConfirmado(false);
    setCampos((c) => ({ ...c, [k]: v }));
  }

  function cerrarHoja() {
    limpiarRevision();
    setTipo(null);
  }

  async function guardar() {
    if (!datos?.clienteId || !tipo) return;
    const faltan = problemas(campos, tipo);
    if (faltan.length || !confirmado) return;
    setError('');

    const { data: repetida } = await sb().rpc('factura_repetida', {
      p_numero: campos.numero.trim(),
      p_nif: nifLimpio(campos.contraparte_nif),
    });
    if (repetida === true) {
      setError(`Ya enviaste la factura nº ${campos.numero.trim()} de ${campos.contraparte_nombre.trim()}.`);
      return;
    }

    setProgreso(0.1);
    const docId = crypto.randomUUID();
    const ruta = `${datos.asesoriaId}/${datos.clienteId}/${docId}/factura.pdf`;
    let subido = false;
    try {
      // 1) La factura en PDF: el PDF original, o las fotos unidas en un PDF
      const archivo = pdf
        ? pdf.blob
        : fotosAPdf(
            await Promise.all(
              fotos.map(async (f) => ({ jpeg: new Uint8Array(await f.jpeg.arrayBuffer()), ancho: f.ancho, alto: f.alto })),
            ),
          );
      const hash = await huella(archivo);
      setProgreso(0.35);

      const { error: eSubida } = await sb()
        .storage.from(BUCKET)
        .upload(ruta, archivo, { contentType: 'application/pdf', upsert: false });
      if (eSubida) throw eSubida;
      subido = true;
      setProgreso(0.8);

      // 2) Los datos confirmados
      const { error: eRegistro } = await sb().rpc('registrar_factura', {
        p_documento_id: docId,
        p_tipo: tipo,
        p_archivos: [
          {
            ruta,
            mime_type: 'application/pdf',
            tamano_bytes: archivo.size,
            hash_sha256: hash,
            nombre_original: pdf?.nombre ?? 'factura.pdf',
          },
        ],
        p_datos: datosParaGuardar(campos, lectura, pdf ? 1 : fotos.length, tipo),
      });
      if (eRegistro) throw eRegistro;
    } catch (err) {
      if (subido) await sb().storage.from(BUCKET).remove([ruta]);
      setProgreso(null);
      setError(mensajeError(err));
      return;
    }

    const enviado = tipo;
    setProgreso(null);
    cerrarHoja();
    setToast(`Factura de ${enviado} guardada`);
    cargar();
    cargarMes();
  }

  if (!listo || !datos) return <Cargando />;

  const guardando = progreso !== null;
  const a = datos.asesoria;
  const hayDocumento = fotos.length > 0 || !!pdf;
  const faltan = tipo ? problemas(campos, tipo) : [];
  const cuadran = cuadra(campos);
  const etiquetaContraparte = tipo === 'venta' ? 'Cliente' : 'Proveedor';
  const otroTipo: Tipo = tipo === 'compra' ? 'venta' : 'compra';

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

        {error && !tipo && <p className="aviso aviso-error">{error}</p>}

        <h2 className="titulo-seccion">Mis facturas</h2>
        <div className="libro">
          {docs === null && <Cargando />}
          {docs?.length === 0 && <div className="vacio">Aún no has enviado ninguna factura.</div>}
          {docs?.map((d) => {
            const df = datosDe(d);
            return (
              <button key={d.id} className="asiento" onClick={() => setAbierto(d)}>
                <span className={`asiento-ico ${d.tipo}`}>
                  {d.tipo === 'compra' ? <IconoCompra size={20} /> : <IconoVenta size={20} />}
                </span>
                <span className="asiento-txt">
                  <span className="asiento-titulo">{df?.contraparte_nombre ?? NOMBRE[d.tipo]}</span>
                  <span className="asiento-meta num">
                    {df ? `${NOMBRE[d.tipo]} · ${fechaCorta(df.fecha)}` : fecha(d.creado_en)}
                  </span>
                </span>
                <span className="asiento-dcha">
                  {df && <span className="asiento-importe num">{euros(df.total)}</span>}
                  <Pastilla estado={d.estado} />
                </span>
              </button>
            );
          })}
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

      {/* ===== Revisión: la foto y los datos, antes de guardar nada ===== */}
      {tipo && (hayDocumento || preparando) && (
        <div className="velo" role="dialog" aria-modal="true" aria-label="Revisar factura">
          <div className="hoja hoja-revision">
            <div className="hoja-cab">
              <div className="hoja-titulo">
                <EtiquetaTipo tipo={tipo} />
                <span>Revisa la factura</span>
              </div>
              <button className="btn-icono" onClick={cerrarHoja} disabled={guardando} aria-label="Cancelar">
                <IconoCerrar />
              </button>
            </div>

            <div className="hoja-cuerpo">
              {/* 1. La foto */}
              <h3 className="paso">1. ¿Se ve bien toda la factura?</h3>
              {pdf ? (
                <div className="pdf-elegido">
                  <IconoDoc size={28} />
                  <span>{pdf.nombre}</span>
                </div>
              ) : (
                <div className={`paginas ${fotos.length === 1 ? 'paginas-una' : ''}`}>
                  {fotos.map((f, i) => (
                    <div key={f.vista} className="pagina">
                      <a href={f.vista} target="_blank" rel="noreferrer" aria-label={`Ver página ${i + 1} en grande`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={f.vista} alt={`Página ${i + 1} de la factura`} />
                      </a>
                      {fotos.length > 1 && <span className="pagina-n">{i + 1}</span>}
                      {fotos.length > 1 && !guardando && (
                        <button className="pagina-quitar" onClick={() => quitarFoto(i)} aria-label={`Quitar página ${i + 1}`}>
                          <IconoCerrar size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                  {preparando && (
                    <div className="pagina"><span className="spinner" /></div>
                  )}
                </div>
              )}
              {!guardando && (
                <div className="fila-btns fila-foto">
                  <button className="btn btn-sec btn-peq" onClick={() => abrirCaptura('repetir')} disabled={preparando}>
                    <IconoCamara size={18} /> {pdf ? 'Cambiar archivo' : 'Repetir foto'}
                  </button>
                  {!pdf && fotos.length < 20 && (
                    <button className="btn btn-sec btn-peq" onClick={() => abrirCaptura('anadir')} disabled={preparando}>
                      <IconoMas size={18} /> Añadir página
                    </button>
                  )}
                </div>
              )}

              {/* 2. Los datos */}
              <h3 className="paso">2. ¿Son correctos los datos?</h3>
              {estadoLectura === 'leyendo' && (
                <p className="aviso aviso-info"><span className="spinner spinner-sm" /> Leyendo la factura…</p>
              )}
              {estadoLectura === 'limite' && (
                <p className="aviso aviso-info">Has llegado al límite de lecturas automáticas de hoy: escribe los datos.</p>
              )}
              {estadoLectura === 'error' && (
                <div className="aviso aviso-error aviso-accion">
                  <span>No hemos podido leer los datos. Vuelve a intentarlo o escríbelos tú.</span>
                  <button className="btn btn-sec btn-peq" onClick={() => tipo && leer(tipo, fotos, pdf)}>
                    Volver a leer
                  </button>
                </div>
              )}
              {estadoLectura === 'sin_lectura' && hayDocumento && (
                <p className="aviso aviso-info">
                  {pdf ? 'Este PDF no se puede leer solo' : 'La lectura automática no está disponible ahora'}: escribe los datos.
                </p>
              )}
              {estadoLectura === 'lista' && lectura && (!lectura.legible || !lectura.es_factura) && (
                <div className="aviso aviso-error">
                  {lectura.problema ??
                    (lectura.es_factura ? 'La foto no se lee bien.' : 'Esto no parece una factura.')}{' '}
                  Repite la foto para que se lea bien.
                </div>
              )}
              {estadoLectura === 'lista' && lectura?.tipo_detectado && lectura.tipo_detectado !== tipo && (
                <div className="aviso aviso-alerta">
                  Parece una factura de <strong>{lectura.tipo_detectado}</strong>, no de {tipo}.{' '}
                  <button className="btn-texto" onClick={() => cambiarTipo(otroTipo)}>
                    Cambiar a {otroTipo}
                  </button>
                </div>
              )}

              <div className="rejilla-campos">
                <div className="campo campo-ancho">
                  <label htmlFor="f-nombre">{etiquetaContraparte}</label>
                  <input id="f-nombre" autoComplete="off" value={campos.contraparte_nombre}
                    placeholder={estadoLectura === 'leyendo' ? 'Leyendo…' : 'Nombre o razón social'}
                    onChange={(e) => cambiar('contraparte_nombre', e.target.value)} />
                </div>
                <div className="campo">
                  <label htmlFor="f-nif">NIF {tipo === 'compra' ? 'del proveedor' : 'del cliente'}</label>
                  <input id="f-nif" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                    value={campos.contraparte_nif} placeholder="Opcional"
                    onChange={(e) => cambiar('contraparte_nif', e.target.value.toUpperCase())} />
                </div>
                <div className="campo">
                  <label htmlFor="f-num">Nº de factura</label>
                  <input id="f-num" autoComplete="off" spellCheck={false} value={campos.numero}
                    onChange={(e) => cambiar('numero', e.target.value)} />
                </div>
                <div className="campo">
                  <label htmlFor="f-fecha">Fecha</label>
                  <input id="f-fecha" type="date" value={campos.fecha}
                    onChange={(e) => cambiar('fecha', e.target.value)} />
                </div>
                <div className="campo">
                  <label htmlFor="f-base">Base imponible</label>
                  <input id="f-base" inputMode="decimal" autoComplete="off" className="num" placeholder="0,00"
                    value={campos.base_imponible} onChange={(e) => cambiar('base_imponible', e.target.value)} />
                </div>
                <div className="campo">
                  <div className="etiqueta-impuesto">
                    <label htmlFor="f-iva">
                      {etiquetaImpuesto(campos.impuesto, campos.base_imponible, campos.cuota_iva, lectura?.tipos_iva)}
                    </label>
                    <select aria-label="Impuesto" value={impuestoValido(campos.impuesto)}
                      onChange={(e) => cambiar('impuesto', e.target.value)}>
                      {IMPUESTOS.map((i) => <option key={i} value={i}>{i}</option>)}
                    </select>
                  </div>
                  <input id="f-iva" inputMode="decimal" autoComplete="off" className="num" placeholder="0,00"
                    value={campos.cuota_iva} onChange={(e) => cambiar('cuota_iva', e.target.value)} />
                </div>
                {conRetencion ? (
                  <div className="campo">
                    <label htmlFor="f-ret">{etiquetaRetencion(campos.base_imponible, campos.retencion)}</label>
                    <input id="f-ret" inputMode="decimal" autoComplete="off" className="num" placeholder="0,00"
                      value={campos.retencion} onChange={(e) => cambiar('retencion', e.target.value)} />
                  </div>
                ) : (
                  <div className="campo campo-boton">
                    <button className="btn-texto" onClick={() => setConRetencion(true)}>+ Añadir retención</button>
                  </div>
                )}
                <div className="campo campo-total">
                  <label htmlFor="f-total">Total</label>
                  <input id="f-total" inputMode="decimal" autoComplete="off" className="num" placeholder="0,00"
                    value={campos.total} onChange={(e) => cambiar('total', e.target.value)} />
                </div>
              </div>
              {cuadran === false && (
                <p className="aviso aviso-alerta">
                  La base, el impuesto y la retención no suman el total. Revisa los importes.
                </p>
              )}

              {/* 3. Confirmación */}
              <label className="check check-confirmar">
                <input type="checkbox" checked={confirmado} disabled={!hayDocumento || preparando}
                  onChange={(e) => setConfirmado(e.target.checked)} />
                <span>He revisado la factura: la foto se ve bien y los datos son correctos.</span>
              </label>
              {error && <p className="aviso aviso-error">{error}</p>}
            </div>

            <div className="hoja-acciones">
              {guardando && (
                <div className="progreso" aria-label="Guardando">
                  <span style={{ width: `${Math.round((progreso ?? 0) * 100)}%` }} />
                </div>
              )}
              {!guardando && faltan.length > 0 && estadoLectura !== 'leyendo' && (
                <p className="falta">Falta {faltan.join(', ')}.</p>
              )}
              <button className="btn" onClick={guardar}
                disabled={guardando || preparando || !hayDocumento || !confirmado || faltan.length > 0}>
                {guardando ? <><span className="spinner" /> Guardando…</> : 'Guardar factura'}
              </button>
            </div>
          </div>
        </div>
      )}

      {abierto && (
        <Visor
          documentoId={abierto.id}
          titulo={`${NOMBRE[abierto.tipo]} · ${datosDe(abierto)?.contraparte_nombre ?? fecha(abierto.creado_en, false)}`}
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
