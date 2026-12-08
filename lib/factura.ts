/** Datos de una factura: formato, validación y conversión entre lo que ve el cliente y lo que se guarda. */

export type Tipo = 'compra' | 'venta';

/** Lo que devuelve /api/extraer (importes como "1234.50"). */
export type Lectura = {
  legible: boolean;
  es_factura: boolean;
  problema: string | null;
  tipo_detectado: Tipo | null;
  emisor_nombre: string | null;
  emisor_nif: string | null;
  receptor_nombre: string | null;
  receptor_nif: string | null;
  numero: string | null;
  fecha: string | null;
  base_imponible: string | null;
  cuota_iva: string | null;
  retencion: string | null;
  total: string | null;
};

/** Lo que el cliente ve y edita (importes en formato español, "1234,50"). */
export type Campos = {
  contraparte_nombre: string;
  contraparte_nif: string;
  numero: string;
  fecha: string;
  base_imponible: string;
  cuota_iva: string;
  retencion: string;
  total: string;
};
export type Campo = keyof Campos;

export const CAMPOS_VACIOS: Campos = {
  contraparte_nombre: '',
  contraparte_nif: '',
  numero: '',
  fecha: '',
  base_imponible: '',
  cuota_iva: '',
  retencion: '',
  total: '',
};

export const IMPORTES: Campo[] = ['base_imponible', 'cuota_iva', 'retencion', 'total'];

/** "1234.50" → "1234,50" para mostrar en un campo. */
export function importeAlCampo(v: string | null): string {
  return v ? v.replace('.', ',') : '';
}

/**
 * Lo que escribe el cliente → "1234.50" (o null si está vacío).
 * Acepta "1.234,50", "1234,5", "1234.50", "1234". Devuelve undefined si no es un importe.
 */
export function campoAImporte(v: string): string | null | undefined {
  let s = v.trim().replace(/[€\s]/g, '');
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(/,/g, '');
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(s)) return undefined;
  // en céntimos enteros para no arrastrar errores de coma flotante
  const negativo = s.startsWith('-');
  const [ent, dec = ''] = s.replace('-', '').split('.');
  return `${negativo ? '-' : ''}${BigInt(ent)}.${(dec + '00').slice(0, 2)}`;
}

/** Importe "1234.50" → céntimos (BigInt) para sumar sin errores. */
function centimos(v: string): bigint {
  const negativo = v.startsWith('-');
  const [ent, dec] = v.replace('-', '').split('.');
  const c = BigInt(ent) * BigInt(100) + BigInt(dec);
  return negativo ? -c : c;
}

/** ¿Base + IVA − retención = total? (margen de 2 céntimos). null si no hay base o total. */
export function cuadra(c: Campos): boolean | null {
  const base = campoAImporte(c.base_imponible);
  const total = campoAImporte(c.total);
  if (!base || !total) return null;
  const iva = campoAImporte(c.cuota_iva) || '0.00';
  const ret = campoAImporte(c.retencion) || '0.00';
  const dif = centimos(base) + centimos(iva) - centimos(ret) - centimos(total);
  return dif <= BigInt(2) && dif >= BigInt(-2);
}

export function nifLimpio(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** La contraparte es quien emite la factura en una compra, y quien la recibe en una venta. */
export function camposDesdeLectura(l: Lectura, tipo: Tipo): Campos {
  const compra = tipo === 'compra';
  return {
    contraparte_nombre: (compra ? l.emisor_nombre : l.receptor_nombre) ?? '',
    contraparte_nif: (compra ? l.emisor_nif : l.receptor_nif) ?? '',
    numero: l.numero ?? '',
    fecha: l.fecha ?? '',
    base_imponible: importeAlCampo(l.base_imponible),
    cuota_iva: importeAlCampo(l.cuota_iva),
    retencion: importeAlCampo(l.retencion),
    total: importeAlCampo(l.total),
  };
}

/** Qué falta o está mal para poder guardar. Vacío = se puede guardar. */
export function problemas(c: Campos, tipo: Tipo): string[] {
  const p: string[] = [];
  if (!c.contraparte_nombre.trim()) p.push(tipo === 'compra' ? 'el proveedor' : 'el cliente');
  if (!c.numero.trim()) p.push('el número');
  if (!c.fecha) p.push('la fecha');
  else {
    const f = new Date(`${c.fecha}T00:00:00`);
    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    if (Number.isNaN(f.getTime()) || f > manana || f.getFullYear() < 2000) p.push('una fecha válida');
  }
  const total = campoAImporte(c.total);
  if (!total) p.push('el total');
  for (const k of IMPORTES) {
    if (campoAImporte(c[k]) === undefined) {
      p.push(`un importe válido en ${k === 'base_imponible' ? 'base imponible' : k === 'cuota_iva' ? 'IVA' : k === 'retencion' ? 'retención' : 'total'}`);
    }
  }
  return p;
}

/** Los datos tal como los recibe registrar_factura. */
export function datosParaGuardar(c: Campos, lectura: Lectura | null, numPaginas: number, tipo: Tipo) {
  const valores = {
    numero: c.numero.trim(),
    fecha: c.fecha,
    contraparte_nombre: c.contraparte_nombre.trim(),
    contraparte_nif: nifLimpio(c.contraparte_nif) || null,
    base_imponible: campoAImporte(c.base_imponible) ?? null,
    cuota_iva: campoAImporte(c.cuota_iva) ?? null,
    retencion: campoAImporte(c.retencion) ?? null,
    total: campoAImporte(c.total) ?? null,
  };
  let origen: 'ia' | 'ia_corregido' | 'manual' = 'manual';
  if (lectura) {
    const ia = camposDesdeLectura(lectura, tipo);
    const igual = (Object.keys(ia) as Campo[]).every((k) =>
      IMPORTES.includes(k)
        ? (campoAImporte(ia[k]) ?? null) === (campoAImporte(c[k]) ?? null)
        : (k === 'contraparte_nif' ? nifLimpio(ia[k]) === nifLimpio(c[k]) : ia[k].trim() === c[k].trim()),
    );
    origen = igual ? 'ia' : 'ia_corregido';
  }
  return { ...valores, origen, num_paginas: numPaginas, lectura_ia: lectura };
}

const EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
export function euros(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '–';
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? EUR.format(n) : '–';
}

export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
