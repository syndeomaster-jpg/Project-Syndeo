import { createClient } from '@supabase/supabase-js';

/**
 * Lee una factura (fotos o PDF) con IA y devuelve sus datos para que el cliente los revise.
 * No guarda nada: los datos solo se guardan cuando el cliente los confirma.
 *
 * Modelo: Claude Haiku 5.5 vía Vercel AI Gateway, recibido y ejecutado en la UE (RGPD).
 * Autenticación con la pasarela: AI_GATEWAY_API_KEY si existe; si no, el token OIDC del despliegue.
 */

export const runtime = 'nodejs';
export const maxDuration = 60;
// La foto no sale de la UE: la función corre en Estocolmo (junto a Supabase, eu-north-1)
export const preferredRegion = 'arn1';

const PASARELA = 'https://eu.ai-gateway.vercel.sh/v1/chat/completions';
const MODELO = process.env.MODELO_LECTURA ?? 'anthropic/claude-haiku-5.5';
const MAX_PAGINAS = 4;
const MAX_BYTES = 3_000_000; // en base64, por debajo del límite de 4,5 MB de las funciones

type Pagina = { mime: string; datos: string }; // datos en base64

const texto = { type: ['string', 'null'] };
const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'legible', 'es_factura', 'problema', 'tipo_detectado', 'contraparte_nombre', 'contraparte_nif',
    'numero', 'fecha', 'base_imponible', 'cuota_iva', 'retencion', 'total',
  ],
  properties: {
    legible: { type: 'boolean', description: 'false si la foto está borrosa, cortada, oscura o no se leen los importes' },
    es_factura: { type: 'boolean', description: 'false si el documento no es una factura ni un ticket o factura simplificada' },
    problema: { ...texto, description: 'Si no es legible o no es factura: qué pasa, en una frase corta en español para el cliente' },
    tipo_detectado: { ...texto, description: '"compra" si el cliente es el receptor; "venta" si el cliente es el emisor; null si no se sabe' },
    contraparte_nombre: { ...texto, description: 'Nombre o razón social de la otra parte: el emisor en una compra, el receptor en una venta' },
    contraparte_nif: { ...texto, description: 'NIF/CIF/NIE de la otra parte, sin espacios ni guiones' },
    numero: { ...texto, description: 'Número de factura tal como aparece' },
    fecha: { ...texto, description: 'Fecha de expedición en formato AAAA-MM-DD' },
    base_imponible: { ...texto, description: 'Suma de bases imponibles. Número con punto decimal y 2 decimales, sin separador de miles, p. ej. 1234.50' },
    cuota_iva: { ...texto, description: 'Suma de cuotas de IVA (o IGIC/IPSI). Mismo formato' },
    retencion: { ...texto, description: 'Retención de IRPF si la hay, en positivo. Mismo formato' },
    total: { ...texto, description: 'Total a pagar de la factura. Mismo formato' },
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

  // 3) Credencial de la pasarela de IA
  const credencial =
    process.env.AI_GATEWAY_API_KEY || req.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
  if (!credencial) return json(503, { error: 'IA_NO_DISPONIBLE' });

  const papel =
    tipo === 'compra'
      ? 'Es una factura de COMPRA: el cliente es el RECEPTOR (quien paga). La contraparte es el EMISOR (el proveedor).'
      : 'Es una factura de VENTA: el cliente es el EMISOR (quien la ha hecho). La contraparte es el RECEPTOR (su cliente).';

  const instrucciones = [
    'Eres un asistente de una asesoría contable española. Lee la factura de las imágenes y extrae sus datos.',
    `El cliente de la asesoría es «${cliente.nombre}», NIF ${cliente.nif}.`,
    papel,
    'Reglas:',
    '- Devuelve null en cualquier campo que no se lea con seguridad. No inventes ni deduzcas datos que no estén escritos.',
    '- Importes con punto decimal y dos decimales, sin símbolo ni separador de miles (1.234,50 € → 1234.50).',
    '- Si hay varios tipos de IVA, suma las bases y suma las cuotas.',
    '- La fecha es la de expedición de la factura, en AAAA-MM-DD.',
    '- tipo_detectado: si el NIF o el nombre del cliente aparece como emisor, es venta; si aparece como receptor, es compra.',
    '- Si varias imágenes son páginas de la misma factura, trátalas como un único documento.',
  ].join('\n');

  const contenido: unknown[] = [{ type: 'text', text: instrucciones }];
  paginas.forEach((p, i) => {
    if (p.mime === 'application/pdf') {
      contenido.push({
        type: 'file',
        file: { filename: `factura-${i + 1}.pdf`, file_data: `data:application/pdf;base64,${p.datos}` },
      });
    } else {
      contenido.push({ type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.datos}` } });
    }
  });

  // 4) Llamada al modelo, en la UE. Si la pasarela no acepta el esquema estricto, se repite
  //    pidiendo el JSON en las instrucciones.
  const llamar = (conEsquema: boolean) =>
    fetch(PASARELA, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credencial}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODELO,
        temperature: 0,
        max_tokens: 800,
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
        providerOptions: { gateway: { inferenceRegion: { scope: 'zone', geoRegion: 'eu' } } },
      }),
      signal: AbortSignal.timeout(50_000),
    });

  let respuesta: Response;
  try {
    respuesta = await llamar(true);
    if (respuesta.status === 400 || respuesta.status === 422) {
      console.warn('extraer: esquema rechazado', respuesta.status, (await respuesta.text()).slice(0, 300));
      respuesta = await llamar(false);
    }
  } catch {
    return json(504, { error: 'IA_NO_RESPONDE' });
  }
  if (!respuesta.ok) {
    console.error('extraer: pasarela', respuesta.status, (await respuesta.text()).slice(0, 500));
    return json(502, { error: 'IA_ERROR' });
  }

  const resultado = (await respuesta.json()) as { choices?: { message?: { content?: string } }[] };
  const bruto = resultado.choices?.[0]?.message?.content ?? '';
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
    contraparte_nombre: cadena(d.contraparte_nombre),
    contraparte_nif: cadena(d.contraparte_nif)?.toUpperCase().replace(/[^A-Z0-9]/g, '') || null,
    numero: cadena(d.numero),
    fecha: fecha(d.fecha),
    base_imponible: importe(d.base_imponible),
    cuota_iva: importe(d.cuota_iva),
    retencion: importe(d.retencion),
    total: importe(d.total),
  };
}
