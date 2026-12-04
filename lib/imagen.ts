/** Preparación de ficheros antes de subirlos: compresión de fotos y huella SHA-256. */

export type Pagina = {
  blob: Blob;
  mime: string;
  ext: string;
  nombre: string;
  hash: string;
  vista: string; // URL local para la miniatura (o '' si es PDF)
};

const LADO_MAX = 2200;
const CALIDAD = 0.82;

async function huella(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const dig = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(dig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function decodificar(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* se intenta con <img> */
    }
  }
  const url = URL.createObjectURL(file);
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

async function comprimir(file: File): Promise<Blob | null> {
  try {
    const img = await decodificar(file);
    const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
    const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
    const escala = Math.min(1, LADO_MAX / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * escala);
    canvas.height = Math.round(h * escala);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if ('close' in img && typeof img.close === 'function') img.close();
    return await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', CALIDAD));
  } catch {
    return null;
  }
}

export const TAMANO_MAX = 15 * 1024 * 1024;

export async function prepararPagina(file: File): Promise<Pagina> {
  const esPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (esPdf) {
    if (file.size > TAMANO_MAX) throw new Error('GRANDE');
    return {
      blob: file,
      mime: 'application/pdf',
      ext: 'pdf',
      nombre: file.name,
      hash: await huella(file),
      vista: '',
    };
  }
  const comprimida = await comprimir(file);
  const usar = comprimida && comprimida.size < file.size ? comprimida : file;
  if (usar.size > TAMANO_MAX) throw new Error('GRANDE');
  const mime = usar === file ? file.type || 'image/jpeg' : 'image/jpeg';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime.includes('hei') ? 'heic' : 'jpg';
  return {
    blob: usar,
    mime,
    ext,
    nombre: file.name,
    hash: await huella(usar),
    vista: URL.createObjectURL(usar),
  };
}
