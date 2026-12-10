// Factuurnummers (toegevoegd 10-12-2026, besluit Christiaan):
// - vorm "JJJJ-Wnnnn", bijvoorbeeld 2026-W1012 (W = webshop);
// - doorlopend en zonder gaten: een nummer wordt pas uitgedeeld op het moment
//   dat een bestelling betaald (of handmatig bevestigd) is en de factuur
//   gemaakt wordt — zie assignInvoiceNumber in lib/mysql/client.ts;
// - elk jaar begint bij W1012 (als grapje: ingevoerd op 10-12-2026), dus
//   2026-W1012, 2027-W1012, enz. (besluit Christiaan 10-12-2026).

export const INVOICE_LETTER = "W";

/** Laatst gebruikte nummer bij het begin van een jaar (het eerste nummer is dit + 1). */
export function startCounterForYear(_year: number): number {
  return 1011;
}

export function formatInvoiceNumber(year: number, sequence: number): string {
  return `${year}-${INVOICE_LETTER}${String(sequence).padStart(4, "0")}`;
}

/** Het jaartal in Nederlandse tijd (31 december 23:30 hoort nog bij dat jaar). */
export function amsterdamYear(date: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", year: "numeric" }).format(date)
  );
}

// Creditnotanummers (toegevoegd 10-12-2026, besluit Christiaan): een eigen
// doorlopende reeks naast de facturen, in de vorm "JJJJ-Cnnnn" (C =
// creditnota). Ook deze reeks begint elk jaar na 1011, dus 2026-C1012,
// 2027-C1012, enz. Zie assignCreditNoteNumber in lib/mysql/client.ts.
export const CREDIT_NOTE_LETTER = "C";

export function formatCreditNoteNumber(year: number, sequence: number): string {
  return `${year}-${CREDIT_NOTE_LETTER}${String(sequence).padStart(4, "0")}`;
}
