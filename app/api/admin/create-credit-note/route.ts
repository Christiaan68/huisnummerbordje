import { NextResponse } from "next/server";
import { createMollie, getSiteUrl } from "@/lib/mollie/client";
import {
  getOrderById,
  assignCreditNoteNumber,
  markCreditNoteSent,
  CreditNoteNotAllowedError,
} from "@/lib/mysql/client";
import { buildInvoiceDataForOrder } from "@/lib/email/sendPaidOrderEmails";
import { generateCreditNotePdf, creditNoteFilename, euro } from "@/lib/invoice/invoice-pdf";
import { renderCreditNoteEmail } from "@/lib/email/templates/credit-note";
import { createResendClient } from "@/lib/email/resend";
import { getSenderFrom, getCustomerReplyTo } from "@/lib/email/senders";
import { companyInfo } from "@/config/site-content";
import type { InvoiceData } from "@/lib/invoice/invoice-pdf";

/**
 * Creditnota maken (toegevoegd 10-12-2026, op verzoek van Christiaan) —
 * wordt aangeroepen door de BEHEERTOOL (een apart project), nooit
 * rechtstreeks door een browser. Zelfde beveiliging als de andere
 * admin-routes hier (x-api-key = ADMIN_TOOL_API_KEY).
 *
 * Afspraken (Christiaan, 10-12-2026):
 * - een creditnota wordt HANDMATIG gemaakt (knop in de beheertool), nadat het
 *   geld is terugbetaald;
 * - altijd de VOLLEDIGE factuur, geen deelbedragen;
 * - eigen doorlopende nummering: 2026-C1012, 2027-C1012, ...;
 * - de klant krijgt de creditnota als pdf per mail;
 * - in het btw-overzicht van de beheertool staat de creditnota als negatieve
 *   regel op de creditnotadatum.
 *
 * Controles vóórdat er een nummer wordt uitgedeeld:
 * 1. de bestelling heeft een factuur (factuurnummer);
 * 2. er is nog geen creditnota (anders: alleen "opnieuw mailen", met
 *    resend: true, en dan met hetzelfde nummer);
 * 3. is de bestelling via Mollie betaald (status 'paid' bij Mollie), dan moet
 *    bij Mollie het VOLLEDIGE bedrag al terugbetaald zijn — vers opgevraagd.
 *    Heeft Mollie het geld nooit ontvangen (handmatig bevestigd, buiten
 *    Mollie om betaald), dan kan Mollie dat niet controleren en gaat het door.
 */

interface RequestBody {
  orderId?: unknown;
  createdBy?: unknown;
  resend?: unknown;
}

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

function toCents(value: string | undefined): number {
  const n = Number.parseFloat(value ?? "0");
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export async function POST(request: Request) {
  const apiKey = request.headers.get("x-api-key");
  const expectedApiKey = process.env.ADMIN_TOOL_API_KEY;
  if (!expectedApiKey || apiKey !== expectedApiKey) {
    return reply(401, { ok: false, reason: "unauthorized", message: "Ongeldige of ontbrekende API-key." });
  }

  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return reply(400, { ok: false, reason: "invalid-request", message: "Ongeldig verzoek (geen geldige JSON)." });
  }

  const orderId =
    typeof body.orderId === "number"
      ? body.orderId
      : typeof body.orderId === "string" && body.orderId.trim() !== ""
        ? Number(body.orderId)
        : NaN;
  const createdBy = typeof body.createdBy === "string" ? body.createdBy.trim().slice(0, 100) : "";
  const resendOnly = body.resend === true;

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return reply(400, { ok: false, reason: "invalid-request", message: "Ongeldig of ontbrekend orderId." });
  }
  if (!createdBy) {
    return reply(400, { ok: false, reason: "invalid-request", message: "Naam van de beheerder ontbreekt." });
  }

  const order = await getOrderById(orderId);
  if (!order) {
    return reply(404, { ok: false, reason: "order-not-found", message: `Bestelling #${orderId} bestaat niet.` });
  }
  if (!order.invoice_number) {
    return reply(409, {
      ok: false,
      reason: "no-invoice",
      message: `Bestelling #${orderId} heeft geen factuur, dus er kan geen creditnota voor worden gemaakt.`,
    });
  }
  if (order.price_total_cents === null || order.price_total_cents === undefined) {
    return reply(409, { ok: false, reason: "no-price", message: `Bestelling #${orderId} heeft geen bekend bedrag.` });
  }
  if (order.credit_note_number && !resendOnly) {
    return reply(409, {
      ok: false,
      reason: "already-exists",
      message: `Bestelling #${orderId} heeft al creditnota ${order.credit_note_number}.`,
    });
  }
  if (!order.credit_note_number && resendOnly) {
    return reply(409, {
      ok: false,
      reason: "no-credit-note",
      message: `Bestelling #${orderId} heeft nog geen creditnota om opnieuw te mailen.`,
    });
  }

  // Controle 3: volledig terugbetaald bij Mollie (alleen bij een nieuwe creditnota).
  if (!order.credit_note_number && order.mollie_payment_id) {
    let status: string;
    let paidCents: number;
    let refundedCents: number;
    try {
      const payment = await createMollie().payments.get(order.mollie_payment_id);
      status = payment.status;
      paidCents = toCents(payment.amount?.value);
      refundedCents = toCents(payment.amountRefunded?.value);
    } catch (err) {
      console.error(
        `create-credit-note: kon betaling ${order.mollie_payment_id} (order #${orderId}) niet bij Mollie opvragen:`,
        err instanceof Error ? err.message : err
      );
      return reply(502, {
        ok: false,
        reason: "mollie-lookup-failed",
        message: "Kon bij Mollie niet controleren of het bedrag is terugbetaald. Probeer het later opnieuw.",
      });
    }
    if (status === "paid" && refundedCents < paidCents) {
      return reply(409, {
        ok: false,
        reason: "not-refunded",
        message:
          `Bij Mollie is nog niet het volledige bedrag terugbetaald (terugbetaald: ${euro(refundedCents)} ` +
          `van ${euro(paidCents)}). Betaal eerst het volledige bedrag terug in het Mollie-dashboard ` +
          `en maak daarna de creditnota.`,
      });
    }
  }

  // Eerst de gegevens opbouwen, dan pas een nummer uitdelen: zo ontstaat er
  // nooit een nummer zonder bijbehorende creditnota.
  let invoiceData: InvoiceData;
  try {
    invoiceData = await buildInvoiceDataForOrder(order);
  } catch (err) {
    console.error(`create-credit-note: gegevens van order #${orderId} niet compleet:`, err);
    return reply(500, {
      ok: false,
      reason: "build-failed",
      message: `De gegevens van bestelling #${orderId} zijn niet compleet genoeg voor een creditnota: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
  }

  let creditNoteNumber: string;
  let creditNoteDate: Date;
  try {
    const assigned = await assignCreditNoteNumber(orderId, createdBy);
    if (!assigned.created && !resendOnly) {
      // Een andere aanvraag (dubbelklik, tweede beheerder) was net iets sneller.
      return reply(409, {
        ok: false,
        reason: "already-exists",
        message: `Bestelling #${orderId} heeft al creditnota ${assigned.creditNoteNumber}.`,
      });
    }
    creditNoteNumber = assigned.creditNoteNumber;
    creditNoteDate = assigned.creditNoteDate;
  } catch (err) {
    if (err instanceof CreditNoteNotAllowedError) {
      return reply(409, { ok: false, reason: "no-invoice", message: err.message });
    }
    console.error(`create-credit-note: nummer voor order #${orderId} mislukt:`, err);
    return reply(500, { ok: false, reason: "number-failed", message: "Het creditnotanummer kon niet worden toegekend." });
  }

  // Pdf + mail naar de klant.
  let emailSent = false;
  let emailError = "";
  try {
    const pdf = await generateCreditNotePdf({
      ...invoiceData,
      creditNote: { number: creditNoteNumber, date: creditNoteDate },
    });
    const html = renderCreditNoteEmail({
      contactName: order.contact_name,
      orderId,
      invoiceNumber: order.invoice_number,
      creditNoteNumber,
      amountLabel: euro(order.price_total_cents),
      paymentMethodName: order.payment_method_name,
      webshopUrl: getSiteUrl(),
      questionsEmail: companyInfo.email,
    });
    const resend = createResendClient();
    const { error } = await resend.emails.send({
      from: getSenderFrom("orders"),
      to: order.contact_email,
      replyTo: getCustomerReplyTo(),
      subject: `Creditnota ${creditNoteNumber} bij bestelling #${orderId} — Emaillehuisnummerbord.nl`,
      html,
      attachments: [{ content: pdf, filename: creditNoteFilename(creditNoteNumber) }],
    });
    if (error) {
      emailError = error.message || "onbekende fout bij Resend";
      console.error(`create-credit-note: Resend-fout bij order #${orderId}:`, error);
    } else {
      emailSent = true;
    }
  } catch (err) {
    emailError = err instanceof Error ? err.message : String(err);
    console.error(`create-credit-note: mail voor order #${orderId} mislukt:`, err);
  }

  if (emailSent) {
    try {
      await markCreditNoteSent(orderId);
    } catch (err) {
      console.error(`create-credit-note: verzendmoment voor order #${orderId} niet opgeslagen:`, err);
    }
    return reply(200, {
      ok: true,
      creditNoteNumber,
      emailSent: true,
      message: `Creditnota ${creditNoteNumber} is ${resendOnly ? "opnieuw " : ""}gemaild naar ${order.contact_email}.`,
    });
  }

  return reply(207, {
    ok: true,
    creditNoteNumber,
    emailSent: false,
    message:
      `Creditnota ${creditNoteNumber} is ${resendOnly ? "" : "gemaakt, maar "}niet naar de klant gemaild ` +
      `(${emailError}). Gebruik "Creditnota opnieuw mailen" in de orderlijst.`,
  });
}
