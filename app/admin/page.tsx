'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRequiere, useSesion } from '@/components/Sesion';
import { BarraAdmin, Cargando, EtiquetaTipo, IconoCerrar, IconoMas, Pastilla, Visor } from '@/components/ui';
import { fecha, mensajeError, sb } from '@/lib/supabase';
import { euros, fechaCorta } from '@/lib/factura';

type Pestana = 'facturas' | 'clientes' | 'asesoria';

type Cliente = {
  id: string;
  nombre: string;
  nif: string;
  email: string;
  telefono: string | null;
  activo: boolean;
  usuario_id: string | null;
  fecha_alta: string;
  documentos: { count: number }[];
};

type DatosFila = { numero: string; fecha: string; contraparte_nombre: string; total: number; cuadra: boolean };
type Factura = {
  id: string;
  tipo: string;
  estado: string;
  num_paginas: number;
  creado_en: string;
  clientes: { nombre: string; nif: string } | null;
  datos_factura: DatosFila | DatosFila[] | null;
};
function datosFila(f: Factura): DatosFila | null {
  return Array.isArray(f.datos_factura) ? f.datos_factura[0] ?? null : f.datos_factura;
}

type CodigoNuevo = { nombre: string; codigo: string; caduca_en: string };

const POR_PAGINA = 50;

export default function Admin() {
  const { listo, datos } = useRequiere('admin');
  const { salir, recargar } = useSesion();
  const [pestana, setPestana] = useState<Pestana>('facturas');

  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const cargarClientes = useCallback(async () => {
    const { data } = await sb()
      .from('clientes')
      .select('id, nombre, nif, email, telefono, activo, usuario_id, fecha_alta, documentos(count)')
      .order('nombre');
    setClientes((data ?? []) as unknown as Cliente[]);
  }, []);

  useEffect(() => {
    if (listo) cargarClientes();
  }, [listo, cargarClientes]);

  if (!listo || !datos) return <Cargando />;

  return (
    <>
      <BarraAdmin asesoria={datos.asesoria.nombre} usuario={datos.nombre || 'Administración'} onSalir={salir} />
      <main className="contenido contenido-ancho">
        <h1 className="admin-titulo">
          {pestana === 'facturas' ? 'Facturas recibidas' : pestana === 'clientes' ? 'Tus clientes' : 'Tu asesoría'}
        </h1>
        <div className="pestanas" role="tablist">
          {(['facturas', 'clientes', 'asesoria'] as Pestana[]).map((p) => (
            <button key={p} role="tab" aria-selected={pestana === p}
              className={`pestana ${pestana === p ? 'activa' : ''}`} onClick={() => setPestana(p)}>
              {p === 'facturas' ? 'Facturas' : p === 'clientes' ? 'Clientes' : 'Asesoría'}
            </button>
          ))}
        </div>

        {pestana === 'facturas' && <Facturas clientes={clientes ?? []} />}
        {pestana === 'clientes' && <Clientes clientes={clientes} recargar={cargarClientes} asesoria={datos.asesoria.nombre} />}
        {pestana === 'asesoria' && <DatosAsesoria id={datos.asesoriaId} inicial={datos.asesoria} alGuardar={recargar} />}
      </main>
    </>
  );
}

/* =================== Facturas recibidas =================== */

function Facturas({ clientes }: { clientes: Cliente[] }) {
  const [tipo, setTipo] = useState('');
  const [cliente, setCliente] = useState('');
  const [lista, setLista] = useState<Factura[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [abierta, setAbierta] = useState<Factura | null>(null);
  const cerrar = useCallback(() => setAbierta(null), []);

  const cargar = useCallback(
    async (desde = 0) => {
      let q = sb().from('documentos').select('id, tipo, estado, num_paginas, creado_en, clientes(nombre, nif), datos_factura(numero, fecha, contraparte_nombre, total, cuadra)');
      if (tipo) q = q.eq('tipo', tipo);
      if (cliente) q = q.eq('cliente_id', cliente);
      const { data } = await q.order('creado_en', { ascending: false }).range(desde, desde + POR_PAGINA - 1);
      const filas = (data ?? []) as unknown as Factura[];
      setLista((prev) => (desde === 0 ? filas : [...(prev ?? []), ...filas]));
      setHayMas(filas.length === POR_PAGINA);
    },
    [tipo, cliente],
  );

  useEffect(() => {
    setLista(null);
    cargar();
  }, [cargar]);

  return (
    <>
      <div className="barra">
        <div className="filtros">
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo">
            <option value="">Compras y ventas</option>
            <option value="compra">Solo compras</option>
            <option value="venta">Solo ventas</option>
          </select>
          <select value={cliente} onChange={(e) => setCliente(e.target.value)} aria-label="Cliente">
            <option value="">Todos los clientes</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="tabla-wrap">
        {lista === null ? (
          <Cargando />
        ) : lista.length === 0 ? (
          <div className="vacio">No hay facturas todavía.</div>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Recibida</th>
                <th>Cliente</th>
                <th>Tipo</th>
                <th>Proveedor / cliente</th>
                <th>Nº y fecha</th>
                <th className="dcha">Total</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map((f) => {
                const d = datosFila(f);
                return (
                <tr key={f.id}>
                  <td className="num">{fecha(f.creado_en)}</td>
                  <td>
                    {f.clientes?.nombre}
                    <div className="sub num">{f.clientes?.nif}</div>
                  </td>
                  <td><EtiquetaTipo tipo={f.tipo} /></td>
                  <td>{d?.contraparte_nombre ?? <span className="sub">Sin datos</span>}</td>
                  <td className="num">
                    {d?.numero ?? '–'}
                    {d && <div className="sub">{fechaCorta(d.fecha)}</div>}
                  </td>
                  <td className="num dcha">
                    {d ? euros(d.total) : '–'}
                    {d && !d.cuadra && <div className="sub alerta">No cuadra</div>}
                  </td>
                  <td><Pastilla estado={f.estado} /></td>
                  <td className="acciones">
                    <button className="btn btn-sec btn-peq" onClick={() => setAbierta(f)}>Ver</button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {hayMas && (
        <button className="btn btn-sec btn-peq mas" onClick={() => cargar(lista?.length ?? 0)}>Ver más</button>
      )}

      {abierta && (
        <Visor
          documentoId={abierta.id}
          titulo={<><EtiquetaTipo tipo={abierta.tipo} /><span>{abierta.clientes?.nombre}</span></>}
          onCerrar={cerrar}
        />
      )}
    </>
  );
}

/* =================== Clientes =================== */

function estadoCliente(c: Cliente): [string, string] {
  if (!c.activo) return ['Baja', 'p-baja'];
  if (!c.usuario_id) return ['Pendiente de activar', 'p-aviso'];
  return ['Activo', 'p-ok'];
}

function Clientes({ clientes, recargar, asesoria }: { clientes: Cliente[] | null; recargar: () => Promise<void>; asesoria: string }) {
  const [alta, setAlta] = useState(false);
  const [codigo, setCodigo] = useState<CodigoNuevo | null>(null);
  const [error, setError] = useState('');

  async function nuevoCodigo(c: Cliente) {
    setError('');
    const { data, error } = await sb().rpc('regenerar_codigo', { p_cliente_id: c.id });
    const fila = Array.isArray(data) ? data[0] : null;
    if (error || !fila) return setError(mensajeError(error));
    setCodigo({ nombre: c.nombre, codigo: fila.codigo, caduca_en: fila.caduca_en });
  }

  async function baja(c: Cliente) {
    if (!window.confirm(`¿Dar de baja a ${c.nombre}? Perderá el acceso al momento. Sus facturas se conservan.`)) return;
    setError('');
    const { error } = await sb().rpc('dar_de_baja', { p_cliente_id: c.id });
    if (error) return setError(mensajeError(error));
    recargar();
  }

  return (
    <>
      <div className="barra">
        <span className="sub">{clientes ? `${clientes.filter((c) => c.activo).length} clientes activos` : ''}</span>
        <button className="btn btn-peq" onClick={() => setAlta(true)}>
          <IconoMas size={18} /> Nuevo cliente
        </button>
      </div>
      {error && <p className="aviso aviso-error">{error}</p>}

      <div className="tabla-wrap">
        {clientes === null ? (
          <Cargando />
        ) : clientes.length === 0 ? (
          <div className="vacio">Da de alta a tu primer cliente para que pueda enviarte facturas.</div>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Email</th>
                <th>Facturas</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {clientes.map((c) => {
                const [txt, cls] = estadoCliente(c);
                return (
                  <tr key={c.id}>
                    <td>
                      {c.nombre}
                      <div className="sub num">{c.nif}</div>
                    </td>
                    <td>{c.email}</td>
                    <td className="num">{c.documentos?.[0]?.count ?? 0}</td>
                    <td><span className={`pastilla ${cls}`}>{txt}</span></td>
                    <td className="acciones">
                      {c.activo && !c.usuario_id && (
                        <button className="btn-texto" onClick={() => nuevoCodigo(c)}>Nuevo código</button>
                      )}
                      {c.activo && (
                        <button className="btn-texto btn-peligro" onClick={() => baja(c)}>Dar de baja</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {alta && (
        <AltaCliente
          onCerrar={() => setAlta(false)}
          onCreado={(c) => {
            setAlta(false);
            setCodigo(c);
            recargar();
          }}
        />
      )}
      {codigo && <CodigoActivacion datos={codigo} asesoria={asesoria} onCerrar={() => setCodigo(null)} />}
    </>
  );
}

function AltaCliente({ onCerrar, onCreado }: { onCerrar: () => void; onCreado: (c: CodigoNuevo) => void }) {
  const [nombre, setNombre] = useState('');
  const [nif, setNif] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  async function crear(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    const { data, error } = await sb().rpc('crear_cliente', {
      p_nombre: nombre,
      p_nif: nif,
      p_email: email,
      p_telefono: telefono || null,
    });
    setEnviando(false);
    const fila = Array.isArray(data) ? data[0] : null;
    if (error || !fila) return setError(mensajeError(error));
    onCreado({ nombre: nombre.trim(), codigo: fila.codigo, caduca_en: fila.caduca_en });
  }

  return (
    <div className="velo" role="dialog" aria-modal="true" onClick={onCerrar}>
      <form className="hoja" onSubmit={crear} onClick={(e) => e.stopPropagation()}>
        <div className="hoja-cab">
          <div className="hoja-titulo">Nuevo cliente</div>
          <button type="button" className="btn-icono" onClick={onCerrar} aria-label="Cerrar"><IconoCerrar /></button>
        </div>
        <div className="hoja-cuerpo">
          {error && <p className="aviso aviso-error">{error}</p>}
          <div className="campo">
            <label htmlFor="n">Nombre o razón social</label>
            <input id="n" required value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
          </div>
          <div className="campo">
            <label htmlFor="nif">NIF / CIF</label>
            <input id="nif" required value={nif} autoCapitalize="characters" spellCheck={false}
              onChange={(e) => setNif(e.target.value.toUpperCase())} />
          </div>
          <div className="campo">
            <label htmlFor="em">Email</label>
            <input id="em" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="tel">Teléfono (opcional)</label>
            <input id="tel" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          </div>
        </div>
        <div className="hoja-acciones">
          <button className="btn" disabled={enviando}>
            {enviando ? <span className="spinner" /> : 'Dar de alta y generar código'}
          </button>
        </div>
      </form>
    </div>
  );
}

function CodigoActivacion({ datos, asesoria, onCerrar }: { datos: CodigoNuevo; asesoria: string; onCerrar: () => void }) {
  const [copiado, setCopiado] = useState('');
  const enlace = `${window.location.origin}/activar?codigo=${datos.codigo}`;
  const caduca = fecha(datos.caduca_en, false);
  const mensaje =
    `Hola ${datos.nombre}, ya puedes enviar tus facturas a ${asesoria} con una foto desde el móvil.\n\n` +
    `Activa tu cuenta aquí: ${enlace}\n` +
    `Tu código es ${datos.codigo} (válido hasta el ${caduca}).`;

  async function copiar(txt: string, que: string) {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiado(que);
    } catch {
      setCopiado('');
    }
  }

  return (
    <div className="velo" role="dialog" aria-modal="true" onClick={onCerrar}>
      <div className="hoja" onClick={(e) => e.stopPropagation()}>
        <div className="hoja-cab">
          <div className="hoja-titulo">Código de {datos.nombre}</div>
          <button className="btn-icono" onClick={onCerrar} aria-label="Cerrar"><IconoCerrar /></button>
        </div>
        <div className="hoja-cuerpo">
          <p className="bajada" style={{ marginTop: 0 }}>
            Envíaselo a tu cliente. Es de un solo uso y solo se muestra ahora.
          </p>
          <div className="codigo-caja">
            <div className="codigo">{datos.codigo}</div>
            <small>Válido hasta el {caduca}</small>
          </div>
          <div className="fila-btns">
            <button className="btn btn-sec" onClick={() => copiar(datos.codigo, 'codigo')}>
              {copiado === 'codigo' ? 'Copiado' : 'Copiar código'}
            </button>
            <button className="btn" onClick={() => copiar(mensaje, 'mensaje')}>
              {copiado === 'mensaje' ? 'Copiado' : 'Copiar mensaje'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================== Datos de la asesoría =================== */

function DatosAsesoria({
  id, inicial, alGuardar,
}: {
  id: string;
  inicial: { nombre: string; email: string | null; telefono: string | null };
  alGuardar: () => Promise<void>;
}) {
  const [nombre, setNombre] = useState(inicial.nombre);
  const [email, setEmail] = useState(inicial.email ?? '');
  const [telefono, setTelefono] = useState(inicial.telefono ?? '');
  const [limite, setLimite] = useState('');
  const [lecturasMes, setLecturasMes] = useState<number | null>(null);
  const [estado, setEstado] = useState<'' | 'guardando' | 'ok' | 'error'>('');

  useEffect(() => {
    (async () => {
      const { data } = await sb().from('asesorias').select('limite_lecturas_dia').eq('id', id).maybeSingle();
      if (data) setLimite(String(data.limite_lecturas_dia));
      const d = new Date();
      const { count } = await sb()
        .from('lecturas_ia')
        .select('id', { count: 'exact', head: true })
        .gte('creado_en', new Date(d.getFullYear(), d.getMonth(), 1).toISOString());
      setLecturasMes(count ?? 0);
    })();
  }, [id]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setEstado('guardando');
    const { error } = await sb()
      .from('asesorias')
      .update({
        nombre: nombre.trim(),
        email_contacto: email.trim() || null,
        telefono_contacto: telefono.trim() || null,
        ...(limite.trim() ? { limite_lecturas_dia: Math.max(0, Math.min(10000, parseInt(limite, 10) || 0)) } : {}),
      })
      .eq('id', id);
    if (error) return setEstado('error');
    await alGuardar();
    setEstado('ok');
  }

  return (
    <form onSubmit={guardar} className="cristal form-estrecho">
      <p className="bajada" style={{ marginTop: 0 }}>Tus clientes verán estos datos para contactar contigo.</p>
      {estado === 'ok' && <p className="aviso aviso-ok">Guardado.</p>}
      {estado === 'error' && <p className="aviso aviso-error">No se ha podido guardar.</p>}
      <div className="campo">
        <label htmlFor="an">Nombre de la asesoría</label>
        <input id="an" required value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="ae">Email de contacto</label>
        <input id="ae" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="at">Teléfono de contacto</label>
        <input id="at" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="al">Lecturas automáticas por cliente y día</label>
        <input id="al" inputMode="numeric" value={limite} onChange={(e) => setLimite(e.target.value.replace(/\D/g, ''))} />
        <span className="sub">
          Al llegar al límite, el cliente escribe los datos a mano ese día.
          {lecturasMes !== null && ` Este mes: ${lecturasMes} lecturas.`}
        </span>
      </div>
      <button className="btn" disabled={estado === 'guardando'}>
        {estado === 'guardando' ? <span className="spinner" /> : 'Guardar'}
      </button>
    </form>
  );
}
