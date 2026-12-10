import { PDFDocument } from "pdf-lib";
import { BRIEFPAPIER_LANGCAT_PDF_BASE64 } from "@/lib/invoice/briefpapier-langcat";

/**
 * Zet een pdf van één pagina (A4, zonder eigen achtergrond) op het
 * briefpapier van Langcat Emaille (toegevoegd 10-12-2026, op verzoek van
 * Christiaan, voor de creditnota). Het briefpapier blijft de originele
 * pdf (scherp logo en letters); de inhoud komt er als laag bovenop.
 */
export async function placeOnLetterhead(contentPdf: Buffer, title: string): Promise<Buffer> {
  const doc = await PDFDocument.load(Buffer.from(BRIEFPAPIER_LANGCAT_PDF_BASE64, "base64"));
  const page = doc.getPage(0);
  const [content] = await doc.embedPdf(contentPdf, [0]);
  page.drawPage(content, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  doc.setTitle(title);
  doc.setAuthor("Langcat Emaille");
  doc.setProducer("Emaillehuisnummerbord.nl");
  doc.setCreator("Emaillehuisnummerbord.nl");
  return Buffer.from(await doc.save());
}
