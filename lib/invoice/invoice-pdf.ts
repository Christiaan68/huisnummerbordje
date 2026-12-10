import { companyInfo } from "@/config/site-content";
import { renderPdf, textWidth, fitText, wrapText, type PdfOp } from "@/lib/invoice/pdf";
import {
  LANGCAT_LOGO_JPEG_BASE64,
  LANGCAT_LOGO_WIDTH,
  LANGCAT_LOGO_HEIGHT,
} from "@/lib/invoice/langcat-logo";
import { placeOnLetterhead } from "@/lib/invoice/letterhead";

// Factuur als pdf (toegevoegd 10-12-2026, op verzoek van Christiaan). Wordt
// als bijlage meegestuurd met de bevestigingsmail aan de klant (zie
// lib/email/sendOrderEmails.ts). Op de factuur staat alles wat ook in de
// bevestigingsmail staat: de configuratie, de prijsopbouw, verzending, het
// totaal, de btw die erin zit, en dat de factuur al betaald is. Het
// bestelnummer staat erop als referentie van de klant.
//
// Factuur en creditnota staan sinds 10-12-2026 (avond) op het briefpapier
// van Langcat Emaille (lib/invoice/letterhead.ts); de eigen opmaak met
// bedrijfsgegevens en logo is er alleen nog als reserve.
//
// Btw = totaal incl. btw × tarief ÷ (100 + tarief), afgerond op centen —
// precies dezelfde berekening als het btw-overzicht in de beheertool
// (lib/vat-report.js daar), zodat factuur en overzicht altijd gelijk zijn.

export interface InvoiceData {
  invoiceNumber: string;
  invoiceDate: Date;
  orderNumber: string; // bv. "#630002"
  orderDate: Date | null;
  paidAt: Date | null;
  paymentMethodName: string | null;
  customer: {
    name: string;
    address: string;
    postalCode: string;
    city: string;
    email: string;
  };
  productTitle: string;
  details: { label: string; value: string }[];
  priceLinesPerPiece?: { label: string; cents: number }[];
  quantity: number;
  shipping: { label: string; cents: number } | null;
  totalCents: number;
  vatPct: number;
  // Creditnota (toegevoegd 10-12-2026): is dit veld gevuld, dan wordt
  // dezelfde opmaak gebruikt als CREDITNOTA voor de volledige factuur
  // `invoiceNumber`: titel "Creditnota", alle bedragen negatief en
  // "Terugbetaald" in plaats van "Betaald". Zie generateCreditNotePdf.
  creditNote?: { number: string; date: Date };
}

const W = 595.28; // A4 staand
const H = 841.89;
const M = 50;

export function splitVat(grossCents: number, vatPct: number): { vat: number; net: number } {
  const hundredths = Math.round(vatPct * 100);
  const vat = Math.round((grossCents * hundredths) / (10000 + hundredths));
  return { vat, net: grossCents - vat };
}

export function euro(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "- " : ""}€ ${whole},${String(abs % 100).padStart(2, "0")}`;
}

function pctLabel(pct: number): string {
  return `${Number.isInteger(pct) ? pct : String(pct).replace(".", ",")}%`;
}

function nlDate(date: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Amsterdam",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return `${p.day}-${p.month}-${p.year}`;
}

export function invoiceFilename(invoiceNumber: string): string {
  return `factuur-${invoiceNumber}.pdf`;
}

export function creditNoteFilename(creditNoteNumber: string): string {
  return `creditnota-${creditNoteNumber}.pdf`;
}

/**
 * Factuur als pdf, op het briefpapier van Langcat Emaille (10-12-2026, op
 * verzoek van Christiaan).
 */
export async function generateInvoicePdf(data: InvoiceData): Promise<Buffer> {
  return onLetterheadOrPlain(data, `Factuur ${data.invoiceNumber}`);
}

/**
 * Creditnota als pdf: de volledige factuur, met negatieve bedragen, op het
 * briefpapier van Langcat Emaille (10-12-2026, op verzoek van Christiaan).
 */
export async function generateCreditNotePdf(
  data: InvoiceData & { creditNote: { number: string; date: Date } }
): Promise<Buffer> {
  return onLetterheadOrPlain(data, `Creditnota ${data.creditNote.number}`);
}

// Lukt het briefpapier om wat voor reden ook niet, dan toch een geldige pdf
// (de eigen opmaak met bedrijfsgegevens en logo), zodat de klant zijn
// factuur of creditnota altijd krijgt. De fout staat in de Vercel-logs.
async function onLetterheadOrPlain(data: InvoiceData, title: string): Promise<Buffer> {
  try {
    return await placeOnLetterhead(renderDocumentPdf(data, { letterhead: true }), title);
  } catch (err) {
    console.error(
      `${title}: briefpapier mislukt, pdf zonder briefpapier gemaakt:`,
      err instanceof Error ? err.message : err
    );
    return renderDocumentPdf(data, { letterhead: false });
  }
}

// letterhead: true = de inhoud komt op het briefpapier. Dan geen eigen
// bedrijfsgegevens rechtsboven en geen logo onderaan (die staan al op het
// briefpapier), en de inhoud begint onder de kop van het briefpapier.
// letterhead: false = de eigen opmaak (alleen nog als reserve, zie hierboven).
function renderDocumentPdf(data: InvoiceData, options: { letterhead?: boolean } = {}): Buffer {
  const letterhead = options.letterhead === true;
  const credit = data.creditNote ?? null;
  // Bij een creditnota staan alle bedragen negatief (op verzoek: de factuur
  // wordt volledig gecrediteerd).
  const sign = credit ? -1 : 1;
  const docLabel = credit ? "Creditnota" : "Factuur";
  const docNumber = credit ? credit.number : data.invoiceNumber;
  const ops: PdfOp[] = [];
  const text = (x: number, y: number, s: string, size = 9.5, bold = false, gray?: number) =>
    ops.push({ type: "text", x, y, text: s, size, bold, gray });
  const right = (xr: number, y: number, s: string, size = 9.5, bold = false, gray?: number) =>
    text(xr - textWidth(s, size, bold), y, s, size, bold, gray);
  const line = (y: number, gray = 0.8, width = 0.5, x1 = M, x2 = W - M) =>
    ops.push({ type: "line", x1, y1: y, x2, y2: y, gray, width });

  // ---- Kop: titel links, bedrijfsgegevens rechts
  let y = letterhead ? H - 128 : H - M - 14;
  text(M, y, docLabel, 24, true);
  text(
    M,
    y - 20,
    letterhead ? "Emaillehuisnummerbord.nl, onderdeel van Langcat Emaille" : "Emaillehuisnummerbord.nl",
    10,
    false,
    0.35
  );

  let cy = H - M - 2;
  if (letterhead) {
    // Briefpapier: adres, KvK, btw en IBAN staan al onderaan.
    right(W - M, y, "www.emaillehuisnummerbord.nl", 8.5, false, 0.25);
    right(W - M, y - 11.5, companyInfo.email, 8.5, false, 0.25);
    cy = y - 23;
  } else {
    const company: [string, boolean][] = [
      [companyInfo.name, true],
      [companyInfo.street, false],
      [`${companyInfo.postalCode} ${companyInfo.city}`, false],
      ["Nederland", false],
      [companyInfo.email, false],
      ["www.emaillehuisnummerbord.nl", false],
      [`KvK ${companyInfo.kvkNumber}`, false],
      [`Btw-id ${companyInfo.vatNumber}`, false],
    ];
    for (const [s, bold] of company) {
      right(W - M, cy, s, 8.5, bold, bold ? undefined : 0.25);
      cy -= 11.5;
    }
  }

  // Op briefpapier iets krappere witruimtes, zodat ook een grote bestelling
  // (twee tekstregels, kader, alle meerprijzen) boven de voettekst past.
  y = Math.min(y - (letterhead ? 34 : 40), cy - 14);
  line(y, 0.6, 0.8);
  y -= letterhead ? 20 : 24;

  // ---- Klant links, factuurgegevens rechts
  const topBlock = y;
  text(M, y, `${docLabel} aan`, 8.5, true, 0.35);
  y -= 15;
  for (const s of [
    data.customer.name,
    data.customer.address,
    `${data.customer.postalCode} ${data.customer.city}`,
    data.customer.email,
  ]) {
    text(M, y, fitText(s, 230, 10), 10);
    y -= 13.5;
  }
  const leftEnd = y;

  let my = topBlock;
  const metaLabelX = W - M - 230;
  const meta: [string, string][] = credit
    ? [
        ["Creditnotanummer", credit.number],
        ["Creditnotadatum", nlDate(credit.date)],
        ["Betreft factuur", data.invoiceNumber],
        ["Factuurdatum", nlDate(data.invoiceDate)],
        ["Bestelnummer (uw referentie)", data.orderNumber],
      ]
    : [
        ["Factuurnummer", data.invoiceNumber],
        ["Factuurdatum", nlDate(data.invoiceDate)],
        ["Bestelnummer (uw referentie)", data.orderNumber],
      ];
  if (data.orderDate) meta.push(["Besteldatum", nlDate(data.orderDate)]);
  for (const [label, value] of meta) {
    text(metaLabelX, my, label, 9.5, false, 0.35);
    right(W - M, my, value, 9.5, true);
    my -= 14.5;
  }

  // "Betaald"-blok
  my -= 6;
  ops.push({ type: "rect", x: metaLabelX, y: my - 7, w: W - M - metaLabelX, h: 22, gray: 0.15 });
  text(metaLabelX + 10, my, credit ? "TERUGBETAALD" : "BETAALD", 11, true, 1);
  const paidText = credit
    ? `op ${nlDate(credit.date)}`
    : data.paidAt
      ? `op ${nlDate(data.paidAt)}`
      : "";
  right(W - M - 10, my, paidText, 9.5, false, 1);
  my -= 22;

  y = Math.min(leftEnd, my) - 24;

  // ---- Tabel
  const COL_QTY = M + 320;
  const COL_UNIT = M + 410;
  const COL_AMOUNT = W - M;
  ops.push({ type: "rect", x: M, y: y - 5, w: W - 2 * M, h: 18, gray: 0.92 });
  text(M + 6, y, "Omschrijving", 9.5, true);
  right(COL_QTY, y, "Aantal", 9.5, true);
  right(COL_UNIT, y, "Prijs per stuk", 9.5, true);
  right(COL_AMOUNT - 6, y, "Bedrag", 9.5, true);
  y -= 24;

  const shippingCents = data.shipping ? data.shipping.cents : 0;
  const productAmount = data.totalCents - shippingCents;
  const qty = data.quantity >= 1 ? data.quantity : 1;
  const unit = Math.round(productAmount / qty);

  right(COL_QTY, y, String(qty), 10);
  right(COL_UNIT, y, euro(sign * unit), 10);
  right(COL_AMOUNT - 6, y, euro(sign * productAmount), 10);
  for (const part of wrapText(data.productTitle, COL_QTY - M - 60, 10.5, true)) {
    text(M + 6, y, part, 10.5, true);
    y -= 13;
  }
  y -= 3;

  // Configuratie (zoals in de bevestigingsmail)
  for (const d of data.details) {
    const wrapped = wrapText(d.value, COL_QTY - M - 150, 8.5);
    text(M + 14, y, `${d.label}:`, 8.5, false, 0.4);
    wrapped.forEach((part, i) => {
      text(M + 140, y - i * 11, part, 8.5, false, 0.15);
    });
    y -= 11 * wrapped.length;
  }

  // Prijsopbouw per stuk
  if (data.priceLinesPerPiece && data.priceLinesPerPiece.length) {
    y -= 6;
    text(M + 14, y, "Prijsopbouw per stuk (incl. btw):", 8.5, true, 0.3);
    y -= 11;
    for (const l of data.priceLinesPerPiece) {
      text(M + 14, y, fitText(l.label, COL_QTY - M - 30, 8.5), 8.5, false, 0.3);
      right(COL_UNIT, y, euro(sign * l.cents), 8.5, false, 0.3);
      y -= 11;
    }
  }

  y -= 8;
  line(y + 4, 0.85);
  y -= 12;

  if (data.shipping) {
    text(M + 6, y, fitText(data.shipping.label, COL_QTY - M - 60, 10), 10);
    right(COL_QTY, y, "1", 10);
    right(COL_UNIT, y, euro(sign * data.shipping.cents), 10);
    right(COL_AMOUNT - 6, y, euro(sign * data.shipping.cents), 10);
    y -= 12;
    line(y + 4, 0.85);
    y -= 12;
  }

  // ---- Totalen
  const { vat, net } = splitVat(data.totalCents, data.vatPct);
  const TOT_LABEL_X = M + 250;
  y -= 6;
  text(TOT_LABEL_X, y, "Totaal excl. btw", 10);
  right(COL_AMOUNT - 6, y, euro(sign * net), 10);
  y -= 15;
  text(TOT_LABEL_X, y, `Btw ${pctLabel(data.vatPct)}`, 10);
  right(COL_AMOUNT - 6, y, euro(sign * vat), 10);
  y -= 8;
  line(y, 0.4, 0.8, TOT_LABEL_X, W - M);
  y -= 15;
  text(TOT_LABEL_X, y, "Totaal incl. btw", 11.5, true);
  right(COL_AMOUNT - 6, y, euro(sign * data.totalCents), 11.5, true);
  y -= 17;
  if (credit) {
    text(TOT_LABEL_X, y, "Terugbetaald", 10, false, 0.3);
    right(COL_AMOUNT - 6, y, euro(data.totalCents), 10, false, 0.3);
    y -= 15;
    text(TOT_LABEL_X, y, "Saldo", 10, true);
  } else {
    text(TOT_LABEL_X, y, "Betaald", 10, false, 0.3);
    right(COL_AMOUNT - 6, y, `- ${euro(data.totalCents)}`, 10, false, 0.3);
    y -= 15;
    text(TOT_LABEL_X, y, "Nog te betalen", 10, true);
  }
  right(COL_AMOUNT - 6, y, euro(0), 10, true);

  // ---- Betaalnotitie
  y -= letterhead ? 26 : 34;
  const how = data.paymentMethodName ? ` via ${data.paymentMethodName}` : "";
  const when = data.paidAt ? ` op ${nlDate(data.paidAt)}` : "";
  const noteText = credit
    ? `Met deze creditnota wordt factuur ${data.invoiceNumber} volledig gecrediteerd. ` +
      `Het bedrag van ${euro(data.totalCents)} is aan je terugbetaald${how}. ` +
      `Het kan een paar werkdagen duren voordat het op je rekening staat.`
    : `Deze factuur is al betaald${how}${when}. Je hoeft niets meer over te maken.`;
  for (const part of wrapText(noteText, W - 2 * M, 9.5)) {
    text(M, y, part, 9.5);
    y -= 13;
  }
  y -= 4;
  for (const part of wrapText(
    credit
      ? `Vragen over deze creditnota? Mail naar ${companyInfo.email} en vermeld het creditnotanummer ${credit.number}.`
      : `Vragen over deze factuur? Mail naar ${companyInfo.email} en vermeld het factuurnummer ${data.invoiceNumber}.`,
    W - 2 * M,
    8.5
  )) {
    text(M, y, part, 8.5, false, 0.4);
    y -= 12;
  }

  if (letterhead) {
    // De voettekst van het briefpapier begint ca. 90 pt van onder; de
    // inhoud blijft daarboven (gecontroleerd met een bestelling met twee
    // tekstregels, kader en meerprijzen).
    return renderPdf([ops], { width: W, height: H, title: `${docLabel} ${docNumber}` });
  }

  // ---- Voettekst: logo + "is onderdeel van"
  const logoH = 26;
  const logoW = (logoH * LANGCAT_LOGO_WIDTH) / LANGCAT_LOGO_HEIGHT;
  const footY = M - 10;
  line(footY + logoH + 12, 0.8);
  ops.push({ type: "image", x: M, y: footY, w: logoW, h: logoH });
  text(M + logoW + 12, footY + logoH / 2 - 3.5, "Emaillehuisnummerbord.nl is onderdeel van Langcat Emaille", 10);
  right(W - M, footY + logoH / 2 - 3.5, `${docLabel} ${docNumber}`, 8, false, 0.45);

  return renderPdf([ops], {
    width: W,
    height: H,
    title: `${docLabel} ${docNumber}`,
    image: {
      jpeg: Buffer.from(LANGCAT_LOGO_JPEG_BASE64, "base64"),
      widthPx: LANGCAT_LOGO_WIDTH,
      heightPx: LANGCAT_LOGO_HEIGHT,
    },
  });
}
