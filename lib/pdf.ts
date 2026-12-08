/**
 * Une varias fotos JPEG en un PDF, una por página, sin librerías.
 * Cada página mide 595 pt de ancho (A4) y el alto que pida la proporción de la foto.
 * El JPEG se incrusta tal cual (filtro DCTDecode), sin volver a comprimir.
 * Sin fechas ni identificadores aleatorios: las mismas fotos dan siempre el mismo PDF.
 */

export type PaginaJpeg = { jpeg: Uint8Array; ancho: number; alto: number };

const ANCHO_PT = 595.28;

export function fotosAPdf(paginas: PaginaJpeg[]): Blob {
  const enc = new TextEncoder();
  const trozos: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;

  const escribir = (d: string | Uint8Array) => {
    const b = typeof d === 'string' ? enc.encode(d) : d;
    trozos.push(b);
    pos += b.length;
  };
  const abrir = (n: number) => {
    offsets[n] = pos;
    escribir(`${n} 0 obj\n`);
  };

  const n = paginas.length;
  const numPagina = (i: number) => 3 + i * 3;
  const numContenido = (i: number) => 4 + i * 3;
  const numImagen = (i: number) => 5 + i * 3;
  const total = 2 + n * 3;

  // cabecera con bytes binarios para que los lectores lo traten como binario
  escribir('%PDF-1.4\n');
  escribir(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  abrir(1);
  escribir('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  abrir(2);
  const kids = paginas.map((_, i) => `${numPagina(i)} 0 R`).join(' ');
  escribir(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  paginas.forEach((p, i) => {
    const alto = +(ANCHO_PT * (p.alto / p.ancho)).toFixed(2);
    const ancho = +ANCHO_PT.toFixed(2);

    abrir(numPagina(i));
    escribir(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ancho} ${alto}] ` +
        `/Resources << /XObject << /Im${i} ${numImagen(i)} 0 R >> >> /Contents ${numContenido(i)} 0 R >>\nendobj\n`,
    );

    const flujo = `q ${ancho} 0 0 ${alto} 0 0 cm /Im${i} Do Q`;
    abrir(numContenido(i));
    escribir(`<< /Length ${enc.encode(flujo).length} >>\nstream\n${flujo}\nendstream\nendobj\n`);

    abrir(numImagen(i));
    escribir(
      `<< /Type /XObject /Subtype /Image /Width ${p.ancho} /Height ${p.alto} /ColorSpace /DeviceRGB ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
    );
    escribir(p.jpeg);
    escribir('\nendstream\nendobj\n');
  });

  const inicioXref = pos;
  let xref = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  for (let k = 1; k <= total; k++) xref += `${String(offsets[k]).padStart(10, '0')} 00000 n \n`;
  escribir(xref);
  escribir(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`);

  return new Blob(trozos as BlobPart[], { type: 'application/pdf' });
}

/**
 * Devuelve las fotos JPEG de un PDF hecho por fotosAPdf, en orden de página, para enseñarlas como imagen
 * (los móviles no muestran PDF dentro de la página).
 * Solo acepta PDFs en los que cada página es una foto a página completa; con cualquier otro PDF
 * (por ejemplo una factura digital subida tal cual) devuelve [] y se ofrece abrir el PDF.
 */
export function fotosDePdf(pdf: Uint8Array): Blob[] {
  // latin1: un carácter por byte, así los índices del texto coinciden con los del binario
  const txt = new TextDecoder('latin1').decode(pdf);
  const paginas = (txt.match(/\/Type \/Page /g) ?? []).length;
  const dibujos = (txt.match(/q [\d.]+ 0 0 [\d.]+ 0 0 cm \/Im\d+ Do Q/g) ?? []).length;
  if (paginas === 0 || dibujos !== paginas) return [];

  const fotos: Blob[] = [];
  const re = /\/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) {
    const inicio = m.index + m[0].length;
    const fin = inicio + Number(m[1]);
    if (fin > pdf.length || pdf[inicio] !== 0xff || pdf[inicio + 1] !== 0xd8) return [];
    fotos.push(new Blob([pdf.slice(inicio, fin) as BlobPart], { type: 'image/jpeg' }));
    re.lastIndex = fin;
  }
  return fotos.length === paginas ? fotos : [];
}
