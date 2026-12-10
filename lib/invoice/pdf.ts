// Kleine pdf-schrijver zonder extra pakketten (toegevoegd 10-12-2026, voor de
// factuur). Zelfde aanpak als de prijslijst- en btw-pdf in de beheertool
// (lib/pdf.js daar): de standaardletters Helvetica en Helvetica-Bold, die elke
// pdf-lezer al heeft, plus (nieuw) één JPEG-afbeelding voor het logo.
//
// Coördinaten in punten (1/72 inch), (0,0) is linksonder op de pagina.

export type PdfOp =
  | { type: "text"; x: number; y: number; text: string; size: number; bold?: boolean; gray?: number }
  | { type: "rect"; x: number; y: number; w: number; h: number; gray: number }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; gray?: number; width?: number }
  | { type: "image"; x: number; y: number; w: number; h: number };

export interface PdfImage {
  jpeg: Buffer;
  widthPx: number;
  heightPx: number;
}

// Tekenbreedtes van Helvetica en Helvetica-Bold (per 1000 eenheden), voor
// tekens 32 t/m 126. Letters met accent (ë, é, ...) zijn even breed als de
// letter zonder accent.
const HELV =
  "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584"
    .split(",")
    .map(Number);
const HELV_BOLD =
  "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584"
    .split(",")
    .map(Number);

function baseChar(ch: string): string {
  return ch.normalize("NFD").replace(/[̀-ͯ]/g, "") || ch;
}

function charWidth(ch: string, bold: boolean): number {
  if (ch === "€" || ch === "–") return 556;
  if (ch === "—") return 1000;
  if (ch === "×") return 584;
  if (ch === "·") return 278;
  const code = baseChar(ch).charCodeAt(0);
  const table = bold ? HELV_BOLD : HELV;
  if (code >= 32 && code <= 126) return table[code - 32];
  return 556;
}

export function textWidth(str: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of String(str)) w += charWidth(ch, bold);
  return (w / 1000) * size;
}

/** Tekst inkorten met "…" als hij niet in de breedte past. */
export function fitText(str: string, width: number, size: number, bold = false): string {
  const s = String(str);
  if (textWidth(s, size, bold) <= width) return s;
  let out = s;
  while (out.length > 1 && textWidth(out + "…", size, bold) > width) out = out.slice(0, -1);
  return out + "…";
}

/** Tekst over meerdere regels verdelen (breekt bij spaties). */
export function wrapText(str: string, width: number, size: number, bold = false): string[] {
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size, bold) <= width) line = candidate;
    else {
      if (line) lines.push(line);
      line = fitText(word, width, size, bold);
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

// Tekens omzetten naar WinAnsiEncoding (de codering van de standaardletters).
function charCode(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0x3f;
  if (cp === 0x20ac) return 0x80; // €
  if (cp === 0x2013) return 0x96; // –
  if (cp === 0x2014) return 0x97; // —
  if (cp === 0x2026) return 0x85; // …
  if (cp === 0x2018 || cp === 0x2019) return 0x27; // ‘ ’ -> '
  if (cp === 0x201c || cp === 0x201d) return 0x22; // “ ” -> "
  if (cp <= 0xff) return cp;
  return 0x3f; // onbekend teken -> ?
}

function pdfString(str: string): string {
  let out = "";
  for (const ch of String(str).normalize("NFC")) {
    const byte = charCode(ch);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += "\\" + String.fromCharCode(byte);
    else if (byte < 0x20) out += " ";
    else out += String.fromCharCode(byte);
  }
  return `(${out})`;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

function contentStream(ops: PdfOp[]): string {
  const out: string[] = [];
  for (const op of ops) {
    if (op.type === "rect") {
      out.push(`${op.gray} g ${n(op.x)} ${n(op.y)} ${n(op.w)} ${n(op.h)} re f 0 g`);
    } else if (op.type === "line") {
      out.push(
        `${op.gray ?? 0.75} G ${op.width ?? 0.5} w ${n(op.x1)} ${n(op.y1)} m ${n(op.x2)} ${n(op.y2)} l S 0 G`
      );
    } else if (op.type === "image") {
      out.push(`q ${n(op.w)} 0 0 ${n(op.h)} ${n(op.x)} ${n(op.y)} cm /Im1 Do Q`);
    } else {
      out.push("BT");
      out.push(`/${op.bold ? "F1" : "F2"} ${op.size} Tf`);
      if (op.gray !== undefined) out.push(`${op.gray} g`);
      out.push(`1 0 0 1 ${n(op.x)} ${n(op.y)} Tm`);
      out.push(`${pdfString(op.text)} Tj`);
      out.push("ET");
      if (op.gray !== undefined) out.push("0 g");
    }
  }
  return out.join("\n");
}

/**
 * Maakt een pdf van één of meer pagina's. Alle pagina's mogen dezelfde
 * afbeelding (het logo) gebruiken via een "image"-opdracht.
 */
export function renderPdf(
  pages: PdfOp[][],
  options: { width: number; height: number; image?: PdfImage; title?: string }
): Buffer {
  const objects: { num: number; body?: string; stream?: Buffer; streamDict?: string }[] = [];
  const firstPage = 7;
  const kids = pages.map((_, i) => `${firstPage + i * 2} 0 R`);

  objects.push({ num: 1, body: "<< /Type /Catalog /Pages 2 0 R >>" });
  objects.push({ num: 2, body: `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>` });
  objects.push({ num: 3, body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>" });
  objects.push({ num: 4, body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>" });
  if (options.image) {
    objects.push({
      num: 5,
      streamDict: `/Type /XObject /Subtype /Image /Width ${options.image.widthPx} /Height ${options.image.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      stream: options.image.jpeg,
    });
  } else {
    objects.push({ num: 5, body: "null" });
  }
  objects.push({
    num: 6,
    body: `<< /Producer (Emaillehuisnummerbord.nl) /Title ${pdfString(options.title ?? "Factuur")} >>`,
  });

  const xobject = options.image ? " /XObject << /Im1 5 0 R >>" : "";
  pages.forEach((ops, i) => {
    const pageNum = firstPage + i * 2;
    objects.push({
      num: pageNum,
      body: `<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobject} >> /MediaBox [0 0 ${n(options.width)} ${n(options.height)}] /Contents ${pageNum + 1} 0 R >>`,
    });
    objects.push({ num: pageNum + 1, stream: Buffer.from(contentStream(ops), "latin1") });
  });

  objects.sort((a, b) => a.num - b.num);
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (buf: Buffer) => {
    chunks.push(buf);
    pos += buf.length;
  };
  push(Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1"));
  for (const obj of objects) {
    offsets[obj.num] = pos;
    if (obj.stream) {
      push(Buffer.from(`${obj.num} 0 obj\n<< ${obj.streamDict ? obj.streamDict + " " : ""}/Length ${obj.stream.length} >>\nstream\n`, "latin1"));
      push(obj.stream);
      push(Buffer.from("\nendstream\nendobj\n", "latin1"));
    } else {
      push(Buffer.from(`${obj.num} 0 obj\n${obj.body}\nendobj\n`, "latin1"));
    }
  }
  const xrefPos = pos;
  const size = objects.length + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${size} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}
