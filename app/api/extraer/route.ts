import { createClient } from '@supabase/supabase-js';

/**
 * Lee una factura (fotos o PDF) con IA y devuelve sus datos para que el cliente los revise.
 * No guarda nada: los datos solo se guardan cuando el cliente los confirma.
 *
 * Proveedor de IA: el primero que tenga clave configurada (o el que indique LECTURA_PROVEEDOR):
 *   gemini   → GEMINI_API_KEY    (Google AI Studio; en la UE el nivel gratuito no entrena con los datos)
 *   mistral  → MISTRAL_API_KEY   (empresa y servidores en la UE)
 *   deepseek → DEEPSEEK_API_KEY  (servidores en China: revisar RGPD antes de usarlo)
 *   vercel   → AI_GATEWAY_API_KEY o el token OIDC del despliegue (necesita saldo comprado en Vercel)
 * Todos hablan el mismo formato (chat completions compatible con OpenAI).
 * El modelo se puede cambiar con MODELO_LECTURA.
 */

export const runtime = 'nodejs';
export const maxDuration = 60;
// La foto no sale de la UE: la función corre en Estocolmo (junto a Supabase, eu-north-1)
export const preferredRegion = 'arn1';

type Proveedor = {
  nombre: 'gemini' | 'mistral' | 'deepseek' | 'vercel';
  url: string;
  clave: string;
  modelo: string;
  reserva: string[]; // modelos de reserva si el principal está saturado o sin cupo
  admitePdf: boolean;
  imagenComoTexto: boolean; // Mistral recibe image_url como cadena
  extra: Record<string, unknown>;
};

function elegirProveedor(req: Request): Proveedor | null {
  const e = process.env;
  const modelo = (porDefecto: string) => e.MODELO_LECTURA || porDefecto;
  const opciones: Record<Proveedor['nombre'], () => Proveedor | null> = {
    gemini: () =>
      e.GEMINI_API_KEY
        ? {
            nombre: 'gemini',
            url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
            clave: e.GEMINI_API_KEY,
            modelo: modelo('gemini-3.1-flash-lite'),
            // cada modelo tiene su propio cupo gratuito; los alias -latest no caducan
            reserva: ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash'],
            admitePdf: true, // los PDF van por la API nativa de Gemini (la compatible con OpenAI no los lee)
            imagenComoTexto: false,
            extra: {},
          }
        : null,
    mistral: () =>
      e.MISTRAL_API_KEY
        ? {
            nombre: 'mistral',
            url: 'https://api.mistral.ai/v1/chat/completions',
            clave: e.MISTRAL_API_KEY,
            modelo: modelo('mistral-small-latest'),
            reserva: [],
            admitePdf: false,
            imagenComoTexto: true,
            extra: {},
          }
        : null,
    deepseek: () =>
      e.DEEPSEEK_API_KEY
        ? {
            nombre: 'deepseek',
            url: 'https://api.deepseek.com/chat/completions',
            clave: e.DEEPSEEK_API_KEY,
            modelo: modelo('deepseek-flash'),
            reserva: [],
            admitePdf: false,
            imagenComoTexto: false,
            extra: {},
          }
        : null,
    vercel: () => {
      const clave = e.AI_GATEWAY_API_KEY || req.headers.get('x-vercel-oidc-token') || e.VERCEL_OIDC_TOKEN;
      return clave
        ? {
            nombre: 'vercel',
            url: 'https://ai-gateway.vercel.sh/v1/chat/completions',
            clave,
            modelo: modelo('anthropic/claude-haiku-5.5'),
            reserva: [],
            admitePdf: true,
            imagenComoTexto: false,
            extra: { providerOptions: { gateway: { inferenceRegion: { scope: 'zone', geoRegion: 'eu' } } } },
          }
        : null;
    },
  };
  const pedido = e.LECTURA_PROVEEDOR as Proveedor['nombre'] | undefined;
  if (pedido && opciones[pedido]) return opciones[pedido]();
  return opciones.gemini() ?? opciones.mistral() ?? opciones.deepseek() ?? opciones.vercel();
}

const MAX_PAGINAS = 4;
const MAX_BYTES = 3_000_000; // en base64, por debajo del límite de 4,5 MB de las funciones

type Pagina = { mime: string; datos: string }; // datos en base64

const texto = { type: ['string', 'null'] };
const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'legible', 'es_factura', 'problema', 'tipo_detectado',
    'emisor_nombre', 'emisor_nif', 'receptor_nombre', 'receptor_nif',
    'numero', 'fecha', 'base_imponible', 'cuota_iva', 'retencion', 'total', 'impuesto', 'tipos_iva',
  ],
  properties: {
    legible: { type: 'boolean', description: 'false si la foto está borrosa, cortada, oscura o no se leen los importes' },
    es_factura: { type: 'boolean', description: 'false si el documento no es una factura ni un ticket o factura simplificada' },
    problema: { ...texto, description: 'Si no es legible o no es factura: qué pasa, en una frase corta en español para el cliente' },
    tipo_detectado: { ...texto, description: '"compra" si el cliente es el receptor; "venta" si el cliente es el emisor; null si no se sabe' },
    emisor_nombre: { ...texto, description: 'Nombre o razón social de quien emite la factura' },
    emisor_nif: { ...texto, description: 'NIF/CIF/NIE del emisor, sin espacios ni guiones' },
    receptor_nombre: { ...texto, description: 'Nombre o razón social de quien recibe la factura (el cliente de la factura)' },
    receptor_nif: { ...texto, description: 'NIF/CIF/NIE del receptor, sin espacios ni guiones' },
    numero: { ...texto, description: 'Número de factura tal como aparece' },
    fecha: { ...texto, description: 'Fecha de expedición en formato AAAA-MM-DD' },
    base_imponible: { ...texto, description: 'Suma de bases imponibles. Número con punto decimal y 2 decimales, sin separador de miles, p. ej. 1234.50' },
    cuota_iva: { ...texto, description: 'Suma de cuotas de IVA (o IGIC/IPSI). Mismo formato' },
    retencion: { ...texto, description: 'Retención de IRPF si la hay, en positivo. Mismo formato' },
    total: { ...texto, description: 'Total a pagar de la factura. Mismo formato' },
    impuesto: { ...texto, description: '"IVA", "IGIC" (Canarias) o "IPSI" (Ceuta y Melilla), según la factura' },
    tipos_iva: { ...texto, description: 'Porcentajes de IVA/IGIC/IPSI aplicados, con punto decimal y separados por punto y coma, p. ej. "21", "21; 10" o "9.5"' },
  },
} as const;

function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  // 1) Solo clientes con sesión y acceso activo
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'NO_AUTORIZADO' });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: usuario, error: eUsuario } = await sb.auth.getUser(token);
  if (eUsuario || !usuario.user) return json(401, { error: 'NO_AUTORIZADO' });

  const { data: perfil } = await sb
    .from('perfiles')
    .select('rol, activo, cliente_id')
    .eq('id', usuario.user.id)
    .maybeSingle();
  if (!perfil || !perfil.activo || perfil.rol !== 'cliente' || !perfil.cliente_id) {
    return json(403, { error: 'NO_AUTORIZADO' });
  }
  const { data: cliente } = await sb
    .from('clientes')
    .select('nombre, nif, activo')
    .eq('id', perfil.cliente_id)
    .maybeSingle();
  if (!cliente || !cliente.activo) return json(403, { error: 'NO_AUTORIZADO' });

  // 2) Petición
  let cuerpo: { tipo?: string; paginas?: Pagina[] };
  try {
    cuerpo = await req.json();
  } catch {
    return json(400, { error: 'PETICION_NO_VALIDA' });
  }
  const tipo = cuerpo.tipo === 'venta' ? 'venta' : cuerpo.tipo === 'compra' ? 'compra' : null;
  const paginas = Array.isArray(cuerpo.paginas) ? cuerpo.paginas.slice(0, MAX_PAGINAS) : [];
  if (!tipo || paginas.length === 0) return json(400, { error: 'PETICION_NO_VALIDA' });
  const bytes = paginas.reduce((n, p) => n + (typeof p.datos === 'string' ? p.datos.length : 0), 0);
  if (bytes > MAX_BYTES) return json(413, { error: 'DEMASIADO_GRANDE' });
  const validas = paginas.every(
    (p) => typeof p.datos === 'string' && /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(p.mime),
  );
  if (!validas) return json(400, { error: 'PETICION_NO_VALIDA' });

  // 3) Proveedor de IA
  const prov = elegirProveedor(req);
  if (!prov) return json(503, { error: 'IA_NO_DISPONIBLE' });
  if (!prov.admitePdf && paginas.some((p) => p.mime === 'application/pdf')) {
    return json(415, { error: 'PDF_NO_SOPORTADO' });
  }

  const instrucciones = [
    'Lee esta factura española y extrae sus datos.',
    `El cliente de la asesoría es «${cliente.nombre}», NIF ${cliente.nif}.`,
    'Reglas: null si un dato no se lee con seguridad, sin inventar. Importes con punto decimal y 2 decimales, sin símbolo ni miles (1.234,50 € → 1234.50).',
    'Con varios tipos de IVA, suma bases y cuotas. Fecha de expedición en AAAA-MM-DD. Varias imágenes = páginas de una misma factura.',
    'tipo_detectado: "venta" si el cliente es el emisor, "compra" si es el receptor, null si no aparece.',
    'impuesto: IVA, IGIC o IPSI según lo que ponga la factura. tipos_iva: los porcentajes aplicados que aparecen en la factura.',
  ].join('\n');

  const contenido: unknown[] = [{ type: 'text', text: instrucciones }];
  paginas.forEach((p, i) => {
    if (p.mime === 'application/pdf') {
      contenido.push({
        type: 'file',
        file: { filename: `factura-${i + 1}.pdf`, file_data: `data:application/pdf;base64,${p.datos}` },
      });
    } else {
      const url = `data:${p.mime};base64,${p.datos}`;
      contenido.push({ type: 'image_url', image_url: prov.imagenComoTexto ? url : { url } });
    }
  });

  // 4) Límite diario de lecturas del cliente (lo fija cada asesoría)
  const { error: eLimite } = await sb.rpc('registrar_lectura_ia');
  if (eLimite) {
    return eLimite.message?.includes('LIMITE_LECTURAS')
      ? json(429, { error: 'LIMITE_LECTURAS' })
      : json(403, { error: 'NO_AUTORIZADO' });
  }

  // 5) Llamada al modelo. Si el proveedor no acepta el esquema estricto, se repite pidiendo
  //    el JSON en las instrucciones. Si el modelo está saturado (503), sin cupo (429), falla (5xx)
  //    o no existe, se prueba el siguiente modelo de reserva dentro del tiempo disponible.
  const limite = Date.now() + 52_000;
  const llamar = (modelo: string, conEsquema: boolean) =>
    fetch(prov.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${prov.clave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: 600,
        messages: [
          {
            role: 'user',
            content: conEsquema
              ? contenido
              : [
                  ...contenido,
                  {
                    type: 'text',
                    text:
                      'Responde SOLO con un objeto JSON, sin texto alrededor, con exactamente estas claves: ' +
                      ESQUEMA.required.join(', ') + '. Usa null cuando no se lea un dato.',
                  },
                ],
          },
        ],
        ...(conEsquema
          ? { response_format: { type: 'json_schema', json_schema: { name: 'factura', strict: true, schema: ESQUEMA } } }
          : {}),
        ...prov.extra,
      }),
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(25_000, limite - Date.now()))),
    });

  // API nativa de Gemini para PDF: acepta el documento entero (texto y páginas escaneadas)
  const conPdf = paginas.some((p) => p.mime === 'application/pdf');
  const nativo = prov.nombre === 'gemini' && conPdf;
  const llamarNativo = (modelo: string) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': prov.clave, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: instrucciones },
              ...paginas.map((p) => ({ inline_data: { mime_type: p.mime, data: p.datos } })),
              {
                text:
                  'Responde SOLO con un objeto JSON con exactamente estas claves: ' +
                  ESQUEMA.required.join(', ') + '. Usa null cuando no se lea un dato.',
              },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 2048, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(25_000, limite - Date.now()))),
    });

  const modelos = [...new Set([prov.modelo, ...prov.reserva])];
  let respuesta: Response | null = null;
  for (const [i, modelo] of modelos.entries()) {
    if (Date.now() > limite - 3_000) break;
    try {
      let r = nativo ? await llamarNativo(modelo) : await llamar(modelo, true);
      if (!nativo && (r.status === 400 || r.status === 422)) {
        console.warn('extraer: esquema rechazado', modelo, r.status, (await r.text()).slice(0, 300));
        r = await llamar(modelo, false);
      }
      if (r.ok) {
        if (i > 0) console.info('extraer: leído con el modelo de reserva', modelo);
        respuesta = r;
        break;
      }
      console.error('extraer:', prov.nombre, modelo, r.status, (await r.text()).slice(0, 300));
      if (r.status === 401 || r.status === 403) break; // clave no válida: otro modelo no lo arregla
    } catch (e) {
      console.error('extraer:', prov.nombre, modelo, 'sin respuesta', (e as Error).name);
    }
    await new Promise((ok) => setTimeout(ok, 400));
  }
  if (!respuesta) return json(502, { error: 'IA_ERROR' });

  const resultado = (await respuesta.json()) as {
    choices?: { message?: { content?: string } }[];
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const bruto = nativo
    ? (resultado.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
    : resultado.choices?.[0]?.message?.content ?? '';
  try {
    const inicio = bruto.indexOf('{');
    const fin = bruto.lastIndexOf('}');
    const datos = JSON.parse(bruto.slice(inicio, fin + 1));
    return json(200, { datos: limpiar(datos) });
  } catch {
    console.error('extraer: respuesta no JSON', bruto.slice(0, 300));
    return json(502, { error: 'IA_ERROR' });
  }
}

/** Normaliza lo que devuelve el modelo: importes como "1234.50", NIF sin guiones, fecha válida. */
function limpiar(d: Record<string, unknown>) {
  const cadena = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const importe = (v: unknown) => {
    const s = cadena(typeof v === 'number' ? String(v) : v);
    if (!s) return null;
    let n = s.replace(/[€\s]/g, '');
    if (/,\d{1,2}$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
    else n = n.replace(/,/g, '');
    return /^-?\d{1,12}(\.\d{1,2})?$/.test(n) ? Number(n).toFixed(2) : null;
  };
  const fecha = (v: unknown) => {
    const s = cadena(v);
    return s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
  };
  return {
    legible: d.legible !== false,
    es_factura: d.es_factura !== false,
    problema: cadena(d.problema),
    tipo_detectado: d.tipo_detectado === 'compra' || d.tipo_detectado === 'venta' ? d.tipo_detectado : null,
    emisor_nombre: cadena(d.emisor_nombre),
    emisor_nif: cadena(d.emisor_nif)?.toUpperCase().replace(/[^A-Z0-9]/g, '') || null,
    receptor_nombre: cadena(d.receptor_nombre),
    receptor_nif: cadena(d.receptor_nif)?.toUpperCase().replace(/[^A-Z0-9]/g, '') || null,
    numero: cadena(d.numero),
    fecha: fecha(d.fecha),
    base_imponible: importe(d.base_imponible),
    cuota_iva: importe(d.cuota_iva),
    retencion: importe(d.retencion),
    total: importe(d.total),
    impuesto: ['IVA', 'IGIC', 'IPSI'].includes(String(d.impuesto).toUpperCase().trim())
      ? String(d.impuesto).toUpperCase().trim()
      : null,
    tipos_iva: tipos(d.tipos_iva),
  };
}

/** "21; 10" o [21, 10] → [21, 10]. Solo porcentajes entre 0 y 30, sin repetir. */
function tipos(v: unknown): number[] | null {
  const partes = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[;|/]| y |,\s+/) : typeof v === 'number' ? [String(v)] : [];
  const n = partes
    .map((x) => Number(x.replace('%', '').replace(',', '.').trim()))
    .filter((x) => Number.isFinite(x) && x >= 0 && x <= 30)
    .map((x) => Math.round(x * 100) / 100);
  const unicos = [...new Set(n)].sort((a, b) => b - a).slice(0, 5);
  return unicos.length ? unicos : null;
}
