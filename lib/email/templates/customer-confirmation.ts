import { formatPriceCents } from "@/lib/configuration/pricing";
import { getSiteUrl } from "@/lib/mollie/client";

interface CustomerConfirmationData {
  // Het eigen bestelnummer van de webshop (bv. "#630002"), toegevoegd
  // 29-8-2026 op verzoek van Christiaan — al kant-en-klaar geformatteerd
  // doorgegeven, zie lib/email/sendOrderEmails.ts.
  orderNumber?: string;
  // Factuurnummer (10-12-2026): alleen gezet als de factuur-pdf echt als
  // bijlage meegaat.
  invoiceNumber?: string;
  contactName: string;
  shapeName: string;
  finish: "vlak" | "gewelfd";
  // colorName: verplicht voor colorMode "single"-vormen (de 4
  // oorspronkelijke vormen). Sinds 9-9-2026 (uitbreiding naar 7 vormen)
  // optioneel: voor colorMode "ears-and-plate"-vormen (de 3 nieuwe
  // "oren"-vormen) blijft dit veld leeg, en zijn juist earColorName +
  // plateColorName hieronder gevuld (nooit beide tegelijk) — zelfde opzet
  // als lib/email/templates/configuration-confirmation.ts.
  colorName?: string;
  // printColorName ("Opdruk kleur", toegevoegd 16-9-2026) — naast colorName
  // ("Ondergrond kleur") hierboven, zie types/configuration.ts.
  printColorName?: string;
  earColorName?: string;
  plateColorName?: string;
  sizeName: string;
  customText: string;
  extraLine1?: string;
  extraLine2?: string;
  // Sinds 28-8-2026 heeft elk tekstveld zijn eigen lettertype (zie
  // types/configuration.ts) — line1FontName/line2FontName zijn alleen
  // gezet als die tekstregel bestaat.
  numberFontName: string;
  line1FontName?: string;
  line2FontName?: string;
  hasFrame?: boolean;
  quantity: string;
  orderLabel?: string;
  // Content-id van de bijgevoegde voorbeeldafbeelding van het bordje (zie
  // app/api/send-email/route.ts / lib/email/plate-preview-image.tsx).
  // Onbekend/leeg (bv. omdat het genereren onverhoopt mislukt is) → geen
  // afbeelding tonen, de rest van de mail blijft gewoon werken.
  previewImageCid?: string;
  // Prijs — zie lib/configuration/pricing.ts. priceTotalCents is null
  // wanneer er (nog) geen prijs bekend is voor deze maat/afwerking. Blijft,
  // anders dan de interne meldingsmail (configuration-confirmation.ts), WEL
  // gewoon zichtbaar in deze klantmail — 15-9-2026, Christiaan had het
  // verzoek "geen prijzen in de bevestigingsmails" (14-9-2026) bedoeld voor
  // de interne mail, niet voor deze klantbevestiging; hier weer hersteld.
  priceTotalCents?: number | null;
  priceColorSurchargeCents?: number;
  priceExtraCharsCents?: number;
  priceExtraCharsCount?: number;
  priceFrameSurchargeCents?: number;
  // Prijsopbouw per stuk, incl. btw (toegevoegd 25-11-2026) — uit de
  // opgeslagen bestelling. Ontbreekt bij oudere bestellingen.
  priceLines?: { label: string; cents: number }[];
  // Leveringskosten (toegevoegd 17-9-2026) — vervoerder + verzendstaffel +
  // prijs, volledig bepaald door de prijsbeheeromgeving. Expliciet verzoek
  // van Christiaan: dit MOET in de bevestigingsmail aan de klant staan.
  shippingCarrierName?: string;
  shippingTierName?: string;
  shippingCostCents?: number;
  // Betaalgegevens via Mollie (toegevoegd 29-8-2026, na de eerste live
  // test — Christiaan wilde dat de klant hier ook zelf kan zien dát en
  // waarmee er betaald is). Al kant-en-klaar geformatteerd doorgegeven,
  // zie lib/mollie/client.ts (getPaymentMethodLabel) en lib/formatDate.ts.
  paymentMethodName?: string;
  paidAt?: string;
  // Toegevoegd 23-11-2026: tekst uit de beheertool (menu "Verwachte
  // levertijd"), zie lib/shop-texts.ts.
  expectedDeliveryText?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Bevestigingsmail voor de klant zelf. Bewust een andere, warmere toon dan
 * de interne meldingsmail — dit is een "bedankt voor je bestelling"-mail,
 * geen technisch overzicht.
 */
export function renderCustomerConfirmationEmail(
  data: CustomerConfirmationData
): string {
  // Zie de toelichting bij isEarsOrder in
  // lib/email/templates/configuration-confirmation.ts — zelfde afleiding,
  // zelfde reden (geen afwerking/lettertype/kader voor deze vormen).
  const isEarsOrder = Boolean(data.earColorName && data.plateColorName);
  // A1: prijs per stuk = (totaal − verzending) / aantal.
  const quantityNumber = Number(data.quantity);
  const hasPriceLines = Boolean(data.priceLines && data.priceLines.length);
  const unitPriceCents =
    data.priceTotalCents != null &&
    data.shippingCostCents != null &&
    Number.isInteger(quantityNumber) &&
    quantityNumber >= 1
      ? Math.round((data.priceTotalCents - data.shippingCostCents) / quantityNumber)
      : null;

  // Links naar leveringsvoorwaarden en retourbeleid onderaan (23-11-2026).
  // Lukt het bepalen van het site-adres niet, dan liever geen links dan een
  // mail die niet verstuurd wordt.
  let siteUrl = "";
  try {
    siteUrl = getSiteUrl();
  } catch {
    siteUrl = "";
  }

  const row = (label: string, value: string) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e5e0d5;color:#6b6558;font-size:14px;">${label}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e5e0d5;color:#1a1a1a;font-size:14px;text-align:right;font-weight:600;">${value}</td>
    </tr>
  `;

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
                  <span style="color:#f7f5f0;font-size:18px;font-weight:600;">Bedankt voor je bestelling!</span>
                </td>
              </tr>
              <tr>
                <td style="padding:24px 32px 8px;">
                  <p style="margin:0;color:#1a1a1a;font-size:15px;line-height:1.6;">
                    Beste ${data.contactName},
                  </p>
                  <p style="margin:12px 0 0;color:#1a1a1a;font-size:15px;line-height:1.6;">
                    We hebben je configuratie voor een geëmailleerd Huisnummerbord
                    in goede orde ontvangen. Hieronder vind je een overzicht van
                    jouw keuzes. We nemen zo snel mogelijk contact met je op.
                  </p>
                </td>
              </tr>
              ${
                data.paymentMethodName && data.paidAt
                  ? `
              <tr>
                <td style="padding:0 32px 8px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eaf1e6;border:1px solid #c9dcc0;border-radius:6px;">
                    <tr>
                      <td style="padding:14px 18px;color:#33512e;font-size:14px;line-height:1.5;">
                        <strong>Betaling ontvangen</strong> — via ${data.paymentMethodName}, op ${data.paidAt}.${
                          data.invoiceNumber
                            ? `<br />Je factuur (${escapeHtml(data.invoiceNumber)}) zit als pdf-bijlage bij deze e-mail.`
                            : ""
                        }
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              `
                  : ""
              }
              ${
                data.expectedDeliveryText
                  ? `
              <tr>
                <td style="padding:0 32px 8px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ea;border:1px solid #e5e0d5;border-radius:6px;">
                    <tr>
                      <td style="padding:14px 18px;color:#1a1a1a;font-size:14px;line-height:1.5;">
                        <strong>Verwachte levertijd</strong><br />
                        ${escapeHtml(data.expectedDeliveryText).replace(/\n/g, "<br />")}
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              `
                  : ""
              }
              ${
                data.previewImageCid
                  ? `
              <tr>
                <td style="padding:0 32px 8px;" align="center">
                  <img
                    src="cid:${data.previewImageCid}"
                    alt="Voorbeeld van je geconfigureerde Huisnummerbord"
                    width="320"
                    style="display:block;max-width:320px;width:100%;height:auto;border-radius:6px;"
                  />
                </td>
              </tr>
              `
                  : ""
              }
              <tr>
                <td style="padding:16px 32px 24px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    ${data.orderNumber ? row("Bestelnummer", data.orderNumber) : ""}
                    ${data.invoiceNumber ? row("Factuurnummer", escapeHtml(data.invoiceNumber)) : ""}
                    ${row("Vorm", data.shapeName)}
                    ${isEarsOrder ? "" : row("Afwerking", data.finish === "vlak" ? "Facet" : "Gewelfd")}
                    ${
                      isEarsOrder
                        ? row("Ondergrond kleur", data.plateColorName!) +
                          row("Opdruk kleur", data.earColorName!)
                        : (data.colorName ? row("Ondergrond kleur", data.colorName) : "") +
                          (data.printColorName ? row("Opdruk kleur", data.printColorName) : "")
                    }
                    ${row("Maat", data.sizeName)}
                    ${row("Huisnummer", data.customText)}
                    ${data.extraLine1 ? row("Tekstregel 1", data.extraLine1) : ""}
                    ${data.extraLine2 ? row("Tekstregel 2", data.extraLine2) : ""}
                    ${data.orderLabel ? row("Volgorde", data.orderLabel) : ""}
                    ${isEarsOrder ? "" : row("Lettertype huisnummer", data.numberFontName)}
                    ${data.line1FontName ? row("Lettertype tekstregel 1", data.line1FontName) : ""}
                    ${data.line2FontName ? row("Lettertype tekstregel 2", data.line2FontName) : ""}
                    ${
                      isEarsOrder
                        ? ""
                        : row(
                            "Kader",
                            data.hasFrame
                              ? hasPriceLines
                                ? "Ja"
                                : `Ja – ${
                                    data.priceFrameSurchargeCents != null
                                      ? `${formatPriceCents(data.priceFrameSurchargeCents)} per stuk`
                                      : "prijs op aanvraag"
                                  }`
                              : "Nee"
                          )
                    }
                    ${
                      /* 25-11-2026: bij nieuwe bestellingen de volledige
                         prijsopbouw per stuk (incl. btw), zoals onder de
                         preview in de webshop. Oudere bestellingen: de
                         bestaande regels. */
                      hasPriceLines
                        ? data.priceLines!.map((l) => row(`${l.label} (per stuk)`, formatPriceCents(l.cents))).join("")
                        : (data.priceColorSurchargeCents
                            ? row("Meerprijs kleur (per stuk)", formatPriceCents(data.priceColorSurchargeCents))
                            : "") +
                          (data.priceExtraCharsCents
                            ? row(
                                `Meerprijs extra tekens (${data.priceExtraCharsCount}×, per stuk)`,
                                formatPriceCents(data.priceExtraCharsCents)
                              )
                            : "")
                    }
                    ${
                      /* A1 (testrapport 22-11-2026): duidelijk maken dat het
                         om het bestelde aantal borden gaat: prijs per stuk ×
                         aantal, plus één keer de verzendkosten. De
                         totaalprijs (priceTotalCents) is al voor het hele
                         aantal, inclusief verzending. */
                      quantityNumber >= 1 && unitPriceCents !== null
                        ? row("Prijs per stuk", formatPriceCents(unitPriceCents)) +
                          row("Aantal", `${quantityNumber} ${quantityNumber === 1 ? "stuk" : "stuks"}`) +
                          (quantityNumber > 1
                            ? row(
                                `Subtotaal (${quantityNumber} × ${formatPriceCents(unitPriceCents)})`,
                                formatPriceCents(unitPriceCents * quantityNumber)
                              )
                            : "")
                        : row("Aantal", data.quantity)
                    }
                    ${
                      data.shippingCostCents != null
                        ? row(
                            data.shippingCarrierName
                              ? `Verzending (${data.shippingCarrierName}, één keer)`
                              : "Verzending (één keer)",
                            formatPriceCents(data.shippingCostCents)
                          )
                        : ""
                    }
                    ${row(
                      "Totaalprijs (incl. btw)",
                      data.priceTotalCents != null
                        ? formatPriceCents(data.priceTotalCents)
                        : "Prijs op aanvraag"
                    )}
                  </table>
                </td>
              </tr>
              ${
                data.previewImageCid
                  ? `
              <tr>
                <td style="padding:0 32px 8px;" align="center">
                  <span style="display:block;color:#b5ae9d;font-size:10px;font-style:italic;line-height:1.5;">
                    Elk exemplaar wordt met de hand vervaardigd. Tijdens dit proces verfijnen onze makers uw ontwerp op basis van hun vakkennis en de mogelijkheden van het materiaal en gereedschap. Daarbij zorgen zij voor een nauwkeurige uitlijning van het eindresultaat.
                  </span>
                </td>
              </tr>
              `
                  : ""
              }
              <tr>
                <td style="padding:0 32px 28px;">
                  <span style="color:#9a9384;font-size:12px;">
                    Heb je vragen over je bestelling? Reageer gerust op deze e-mail.
                  </span>
                </td>
              </tr>
              ${
                siteUrl
                  ? `
              <tr>
                <td style="padding:0 32px 28px;border-top:1px solid #e5e0d5;">
                  <span style="display:block;padding-top:16px;color:#9a9384;font-size:12px;line-height:1.6;">
                    <a href="${siteUrl}/leveringsvoorwaarden" style="color:#6b6558;text-decoration:underline;">Leveringsvoorwaarden</a>
                    &nbsp;·&nbsp;
                    <a href="${siteUrl}/retourneren-reclameren" style="color:#6b6558;text-decoration:underline;">Retourbeleid</a>
                    &nbsp;·&nbsp;
                    <a href="${siteUrl}/documenten/wettelijke-garantie.pdf" style="color:#6b6558;text-decoration:underline;">Wettelijke garantie</a>
                  </span>
                </td>
              </tr>
              `
                  : ""
              }
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>
  `;
}
