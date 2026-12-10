import { createResendClient } from "@/lib/email/resend";
import { getSenderFrom } from "@/lib/email/senders";
import { formatPriceCents } from "@/lib/configuration/pricing";

/**
 * Melding aan de webshop als een betaalde bestelling ZONDER factuur naar de
 * klant is gegaan (toegevoegd 10-12-2026, op verzoek van Christiaan: de
 * eigenaar beheert de webshop straks zelf en moet dit dan direct weten).
 *
 * Gaat naar hetzelfde adres als de interne bestelmelding (beheertool →
 * E-mailinstellingen → "Configuratie bestelling webshop naar"), nooit naar de
 * klant. Gooit nooit een fout: een mislukte melding mag de rest niet laten
 * falen (de fout staat dan in de Vercel-logs).
 */
export async function sendInvoiceMissingAlert(input: {
  to: string;
  orderId: number;
  contactName: string;
  contactEmail: string;
  totalCents: number | null;
  invoiceNumber: string | null;
  reason: string;
  customerEmailSent: boolean;
}): Promise<void> {
  try {
    const lines = [
      `Let op: bij bestelling #${input.orderId} is GEEN factuur naar de klant gestuurd.`,
      "",
      `Klant: ${input.contactName} (${input.contactEmail})`,
      `Bedrag: ${input.totalCents !== null ? formatPriceCents(input.totalCents) : "onbekend"} (incl. btw, betaald)`,
      `Factuurnummer: ${input.invoiceNumber ?? "nog niet toegekend"}`,
      `Oorzaak: ${input.reason}`,
      "",
      input.customerEmailSent
        ? "De klant heeft de bevestiging van de bestelling wel ontvangen, alleen zonder factuur."
        : "Ook de bevestiging aan de klant is NIET gelukt. Neem contact op met de klant.",
      "",
      "Wat te doen: stuur de klant zelf een factuur voor deze bestelling (de gegevens staan in de beheertool, Orders).",
      input.invoiceNumber
        ? `Gebruik daarvoor factuurnummer ${input.invoiceNumber}: dat nummer is al aan deze bestelling gekoppeld.`
        : "Er is nog geen factuurnummer aan deze bestelling gekoppeld. Laat dit nakijken, zodat de nummering zonder gaten blijft.",
      "Komt deze melding vaker voor, laat het dan technisch nakijken.",
    ];
    const resend = createResendClient();
    const { error } = await resend.emails.send({
      from: getSenderFrom("orders"),
      to: input.to,
      subject: `Geen factuur verstuurd bij bestelling #${input.orderId} — actie nodig`,
      text: lines.join("\n"),
    });
    if (error) {
      console.error(`Factuurmelding #${input.orderId}: mail mislukt:`, error);
    }
  } catch (err) {
    console.error(
      `Factuurmelding #${input.orderId}: mail mislukt:`,
      err instanceof Error ? err.message : err
    );
  }
}
