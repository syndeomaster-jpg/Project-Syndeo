/** Preparación de las fotos de una factura en el navegador. */

/** Una página fotografiada, ya en JPEG: se usa para el PDF y para la lectura con IA. */
export type Foto = {
  jpeg: Blob;
  ancho: number;
  alto: number;
  vista: string; // URL local para ver la foto
};

const LADO_MAX = 2200; // calidad del PDF que se guarda
const LADO_IA = 1280; // copia más ligera para la IA: menos tokens, se sigue leyendo bien
export const TAMANO_MAX = 15 * 1024 * 1024;

export async function huella(blob: Blob): Promise<string> {
  const dig = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(dig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function decodificar(origen: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(origen, { imageOrientation: 'from-image' });
    } catch {
      /* se intenta con <img> */
    }
  }
  const url = URL.createObjectURL(origen);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function aJpeg(origen: Blob, ladoMax: number, calidad: number): Promise<{ jpeg: Blob; ancho: number; alto: number }> {
  const img = await decodificar(origen);
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const escala = Math.min(1, ladoMax / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * escala));
  canvas.height = Math.max(1, Math.round(h * escala));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('LECTURA');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if ('close' in img && typeof img.close === 'function') img.close();
  const jpeg = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', calidad));
  if (!jpeg) throw new Error('LECTURA');
  return { jpeg, ancho: canvas.width, alto: canvas.height };
}

/** Convierte una foto (de la cámara o un fichero de imagen) en una página JPEG. */
export async function prepararFoto(file: File): Promise<Foto> {
  if (file.size > 40 * 1024 * 1024) throw new Error('GRANDE');
  let r: { jpeg: Blob; ancho: number; alto: number };
  try {
    r = await aJpeg(file, LADO_MAX, 0.82);
  } catch {
    throw new Error('LECTURA');
  }
  if (r.jpeg.size > TAMANO_MAX) throw new Error('GRANDE');
  return { ...r, vista: URL.createObjectURL(r.jpeg) };
}

export function esPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

async function aBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Copias ligeras de las páginas, en base64, para enviarlas a leer. */
export async function paginasParaIa(fotos: Foto[]): Promise<{ mime: string; datos: string }[]> {
  const salida: { mime: string; datos: string }[] = [];
  for (const f of fotos.slice(0, 4)) {
    const ligera = Math.max(f.ancho, f.alto) > LADO_IA ? (await aJpeg(f.jpeg, LADO_IA, 0.75)).jpeg : f.jpeg;
    salida.push({ mime: 'image/jpeg', datos: await aBase64(ligera) });
  }
  return salida;
}

export async function pdfParaIa(pdf: Blob): Promise<{ mime: string; datos: string }[] | null> {
  if (pdf.size > 2_000_000) return null; // demasiado grande para leerlo: el cliente rellena los datos
  return [{ mime: 'application/pdf', datos: await aBase64(pdf) }];
}
