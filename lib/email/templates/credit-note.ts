/**
 * Mail aan de klant bij een creditnota (toegevoegd 10-12-2026, op verzoek van
 * Christiaan). Wordt verstuurd vanuit app/api/admin/create-credit-note/
 * route.ts zodra een beheerder in de beheertool een creditnota maakt; de
 * creditnota zelf zit als pdf-bijlage bij deze mail. Zelfde opmaak en toon
 * als de andere klantmails (zie payment-expired-notification.ts).
 */

interface CreditNoteEmailData {
  contactName: string;
  orderId: number;
  invoiceNumber: string;
  creditNoteNumber: string;
  amountLabel: string; // bv. "€ 97,00"
  paymentMethodName: string | null;
  webshopUrl: string;
  questionsEmail: string; // bv. info@langcat.nl
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderCreditNoteEmail(data: CreditNoteEmailData): string {
  const row = (label: string, value: string) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e5e0d5;color:#6b6558;font-size:14px;">${label}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e5e0d5;color:#1a1a1a;font-size:14px;text-align:right;font-weight:600;">${value}</td>
    </tr>
  `;
  const how = data.paymentMethodName ? ` via ${esc(data.paymentMethodName)}` : "";

  return `
  <!DOCTYPE html>
  <html lang="nl">
    <body style="margin:0;padding:0;background-color:#f4f1ea;font-family:Georgia, 'Times New Roman', serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ea;padding:32px 0;">
        <tr>
          <td align="center">
            <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:6px;overflow:hidden;border:1px solid #e5e0d5;">
              <tr>
                <td style="background-color:#1B2A41;padding:24px 32px;">
                  <span style="color:#f7f5f0;font-size:18px;font-weight:600;">Creditnota bij je bestelling</span>
                </td>
              </tr>
              <tr>
                <td style="padding:24px 32px 8px;">
                  <p style="margin:0;color:#1a1a1a;font-size:15px;line-height:1.6;">
                    Beste ${esc(data.contactName)},
                  </p>
                  <p style="margin:12px 0 0;color:#1a1a1a;font-size:15px;line-height:1.6;">
                    Het volledige bedrag van bestelling #${data.orderId} is aan je
                    terugbetaald${how}. Het kan een paar werkdagen duren voordat
                    het op je rekening staat. Bij deze mail zit de creditnota als
                    pdf-bijlage; daarmee vervalt factuur ${esc(data.invoiceNumber)}.
                  </p>
                </td>
              </tr>
              <tr>
                <td style="padding:12px 32px 24px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    ${row("Creditnotanummer", esc(data.creditNoteNumber))}
                    ${row("Betreft factuur", esc(data.invoiceNumber))}
                    ${row("Bestelnummer", `#${data.orderId}`)}
                    ${row("Terugbetaald bedrag", esc(data.amountLabel))}
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:0 32px 28px;">
                  <span style="color:#9a9384;font-size:12px;line-height:1.6;">
                    Vragen? Mail naar
                    <a href="mailto:${esc(data.questionsEmail)}" style="color:#6b6558;">${esc(data.questionsEmail)}</a>
                    en vermeld het creditnotanummer.
                    <a href="${data.webshopUrl}" style="color:#6b6558;">Emaillehuisnummerbord.nl</a>
                  </span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>
  `;
}
