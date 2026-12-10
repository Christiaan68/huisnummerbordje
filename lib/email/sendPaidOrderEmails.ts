import { formatPriceCents } from "@/lib/configuration/pricing";
import { getLivePricingData } from "@/lib/configuration/livePricing";
import { getNotificationEmail } from "@/lib/email/settings";
import { getShapeLanguage } from "@/lib/email/shapeLanguage";
import { productShapes, productColors } from "@/config/product-options";
import { buildOrderLabel } from "@/lib/configuration/orderLabel";
import {
  isEarsShape,
  getEarsColorOptions,
} from "@/lib/configuration/shape-helpers";
import { getEarsStyleForShapeId } from "@/lib/configuration/plate-visual";
import { formatDutchDateTime } from "@/lib/formatDate";
import {
  sendOrderEmails,
  type SendOrderEmailsResult,
} from "@/lib/email/sendOrderEmails";
import { assignInvoiceNumber, type OrderRow } from "@/lib/mysql/client";
import { colorLabel } from "@/lib/email/colorLabels";
import type { InvoiceData } from "@/lib/invoice/invoice-pdf";

/**
 * Gedeelde opbouw + verzending van de twee bevestigingsmails (klant +
 * webshop) voor één BETAALDE order — toegevoegd 19-9-2026 (samen met "Order
 * handmatig bevestigen") door de opbouwlogica die tot dan toe alleen inline
 * in app/api/mollie-webhook/route.ts stond, hierheen te verplaatsen.
 *
 * Reden: zowel de Mollie-webhook (de normale weg) als
 * app/api/admin/resend-order-emails/route.ts (de handmatige weg, aangeroepen
 * vanuit het beheertool) moeten EXACT dezelfde mails met dezelfde sjablonen
 * kunnen versturen — op uitdrukkelijk verzoek van Christiaan geen tweede,
 * losstaande implementatie hiervan. Deze functie is dus de ENIGE plek waar
 * de order-rij wordt omgezet naar de invoer die sendOrderEmails() verwacht;
 * verandert de opbouw ooit (nieuwe vorm, ander veld), dan hoeft dat maar op
 * één plek te gebeuren.
 *
 * Gooit een OrderEmailBuildError als de order-gegevens niet meer compleet
 * genoeg zijn om een mail van te bouwen (bijvoorbeeld een vorm/kleur die
 * inmiddels uit config/product-options.ts is verwijderd) — de aanroeper
 * beslist zelf hoe dat getoond/gelogd wordt; er wordt in dat geval nooit een
 * mail met verzonnen/lege gegevens verstuurd.
 */
export class OrderEmailBuildError extends Error {
  constructor(
    message: string,
    public readonly reason: "product-lookup-failed" | "admin-email-missing"
  ) {
    super(message);
    this.name = "OrderEmailBuildError";
  }
}

// Prijsopbouw per stuk (incl. btw) uit de OPGESLAGEN bedragen van de
// bestelling (toegevoegd 25-11-2026) — nooit uit de actuele prijslijst, zodat
// een latere prijswijziging een bevestigingsmail (ook een opnieuw verstuurde)
// nooit verandert. Bestellingen van vóór 25-11-2026 hebben deze bedragen niet
// → undefined, en de mail toont dan de bestaande opbouw.
function storedPriceLines(
  order: OrderRow,
  earsShape: boolean,
  colors: { ondergrond?: { name: string; ralCode?: string }; opdruk?: { name: string; ralCode?: string } }
): { label: string; cents: number }[] | undefined {
  if (order.price_board_cents === null || order.price_board_cents === undefined) return undefined;
  const colorText = (c?: { name: string; ralCode?: string }) =>
    c ? (c.ralCode ? `${c.name} – ${c.ralCode}` : c.name) : "";
  const lines: { label: string; cents: number }[] = [
    {
      label: earsShape ? "Bord" : order.finish === "vlak" ? "Bord facet" : "Bord gewelfd",
      cents: order.price_board_cents,
    },
  ];
  if (order.price_color1_surcharge_cents != null) {
    lines.push({ label: `Kleur ondergrond: ${colorText(colors.ondergrond)}`, cents: order.price_color1_surcharge_cents });
  }
  if (order.price_color2_surcharge_cents != null) {
    lines.push({ label: `Kleur opdruk: ${colorText(colors.opdruk)}`, cents: order.price_color2_surcharge_cents });
  }
  if (order.price_extra_chars_count > 0) {
    const unit = order.price_extra_char_unit_cents;
    lines.push({
      label:
        unit != null
          ? `Extra karakters: ${order.price_extra_chars_count} × ${formatPriceCents(unit)}`
          : `Extra karakters (${order.price_extra_chars_count}×)`,
      cents: order.price_extra_chars_cents,
    });
  }
  if (order.price_frame_surcharge_cents > 0) {
    lines.push({ label: "Kader", cents: order.price_frame_surcharge_cents });
  }
  return lines;
}

// Vorm, maat en kleuren van een bestelling opzoeken (gedeeld door de
// bevestigingsmails en, sinds 10-12-2026, de creditnota — zie
// buildInvoiceDataForOrder hieronder). Gooit een OrderEmailBuildError als iets
// niet meer terug te vinden is.
async function resolveOrderProduct(order: OrderRow) {
  const shape = productShapes.find((s) => s.id === order.shape_id);
  const pricingData = await getLivePricingData();
  const size = pricingData.productSizes.find((s) => s.id === order.size_id);

  if (!shape || !size) {
    throw new OrderEmailBuildError(
      `Vorm/maat (${order.shape_id}/${order.size_id}) van order #${order.id} kon niet meer teruggevonden worden.`,
      "product-lookup-failed"
    );
  }

  // Zelfde 2 takken (colorMode "single" vs. "ears-and-plate") als
  // app/api/mollie-webhook/route.ts vóór deze verplaatsing — zie daar (of
  // types/configuration.ts) voor de volledige achtergrond.
  const earsShape = isEarsShape(shape);
  let color: (typeof productColors)[number] | undefined;
  let printColor: (typeof productColors)[number] | undefined;
  let earColor: ReturnType<typeof getEarsColorOptions>[number] | undefined;
  let plateColor: ReturnType<typeof getEarsColorOptions>[number] | undefined;

  if (earsShape) {
    const earsColors = getEarsColorOptions();
    earColor = earsColors.find((c) => c.id === order.ear_color_id);
    plateColor = earsColors.find((c) => c.id === order.plate_color_id);
    if (!earColor || !plateColor) {
      throw new OrderEmailBuildError(
        `Oren-/vlakkleur (${order.ear_color_id}/${order.plate_color_id}) van order #${order.id} kon niet meer teruggevonden worden.`,
        "product-lookup-failed"
      );
    }
  } else {
    color = productColors.find((c) => c.id === order.color_id);
    printColor = productColors.find((c) => c.id === order.print_color_id);
    if (!color || !printColor) {
      throw new OrderEmailBuildError(
        `Ondergrond-/opdrukkleur (${order.color_id}/${order.print_color_id}) van order #${order.id} kon niet meer teruggevonden worden.`,
        "product-lookup-failed"
      );
    }
  }

  return { shape, size, pricingData, earsShape, color, printColor, earColor, plateColor };
}

export async function buildAndSendOrderEmailsForOrder(
  order: OrderRow,
  paymentMethodName: string | null,
  paidAt: Date | string | null,
  options: { customerOnly?: boolean } = {}
): Promise<SendOrderEmailsResult> {
  const { shape, size, pricingData, earsShape, color, printColor, earColor, plateColor } =
    await resolveOrderProduct(order);

  const fallbackAdminEmail = process.env.ADMIN_EMAIL;
  if (!fallbackAdminEmail) {
    throw new OrderEmailBuildError(
      "ADMIN_EMAIL ontbreekt in de environment variables.",
      "admin-email-missing"
    );
  }
  const adminEmail = await getNotificationEmail(
    "order_notification",
    fallbackAdminEmail
  );
  const emailLanguage = await getShapeLanguage(shape.id);
  const orderLabel = buildOrderLabel(shape, order.number_position, emailLanguage);
  const paidAtFormatted = formatDutchDateTime(paidAt ?? new Date());

  // Factuur (10-12-2026): factuurnummer toekennen (of het bestaande
  // terugkrijgen) en de gegevens voor de pdf klaarzetten. Lukt dat niet, dan
  // gaat de bevestiging gewoon zonder factuur de deur uit (en staat de fout
  // in de Vercel-logs) — een betaalde klant moet altijd zijn bevestiging
  // krijgen. Geen bedrag bekend ("prijs op aanvraag") = geen factuur.
  let invoice: InvoiceData | undefined;
  let invoiceError: string | undefined;
  let invoiceNumberForAlert: string | undefined;
  if (order.price_total_cents === null || order.price_total_cents === undefined) {
    invoiceError = "Geen bedrag bekend bij deze bestelling (prijs op aanvraag).";
  } else {
    try {
      const { invoiceNumber, invoiceDate } = await assignInvoiceNumber(order.id);
      invoiceNumberForAlert = invoiceNumber;
      invoice = invoiceDataFromProduct(
        order,
        { shape, pricingData, earsShape, color, printColor, earColor, plateColor },
        {
          invoiceNumber,
          invoiceDate,
          paymentMethodName: paymentMethodName ?? order.payment_method_name,
          paidAt,
        }
      );
    } catch (err) {
      invoiceError = `Factuur kon niet worden voorbereid: ${err instanceof Error ? err.message : String(err)}`;
      console.error(
        `Factuur voor bestelling #${order.id} kon niet worden voorbereid — bevestiging gaat zonder factuur:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return sendOrderEmails({
    orderId: order.id,
    shape: { id: shape.id, name: shape.name, extraLines: shape.extraLines },
    finish: order.finish,
    colorName: earsShape ? undefined : color!.name,
    printColorName: earsShape ? undefined : printColor!.name,
    earColorName: earsShape ? earColor!.name : undefined,
    plateColorName: earsShape ? plateColor!.name : undefined,
    colorId: earsShape ? null : order.color_id,
    printColorId: earsShape ? null : order.print_color_id,
    earColorId: earsShape ? order.ear_color_id : null,
    plateColorId: earsShape ? order.plate_color_id : null,
    colorHex: earsShape ? plateColor!.hex : color!.hex,
    printColorHex: earsShape ? undefined : printColor!.hex,
    earColorHex: earsShape ? earColor!.hex : undefined,
    plateColorHex: earsShape ? plateColor!.hex : undefined,
    shapeKind: earsShape ? "ears" : shape.id === "ovaal" ? "oval" : "rect",
    earsStyle: earsShape
      ? getEarsStyleForShapeId(shape.id) ?? undefined
      : undefined,
    isOval: shape.id === "ovaal",
    widthMm: size.width,
    heightMm: size.height,
    sizeName: order.size_name,
    numberFontId: order.font_id,
    numberFontName: order.font_name,
    line1FontId: order.line1_font_id,
    line1FontName: order.line1_font_name,
    line2FontId: order.line2_font_id,
    line2FontName: order.line2_font_name,
    customText: order.custom_text,
    extraLine1: order.extra_line_1,
    extraLine2: order.extra_line_2,
    numberPosition: order.number_position,
    hasFrame: Boolean(order.has_frame),
    orderLabel,
    priceTotalCents: order.price_total_cents,
    priceColorSurchargeCents: order.price_color_surcharge_cents,
    priceExtraCharsCents: order.price_extra_chars_cents,
    priceExtraCharsCount: order.price_extra_chars_count,
    priceFrameSurchargeCents: order.price_frame_surcharge_cents,
    priceLines: storedPriceLines(order, earsShape, {
      ondergrond: earsShape ? plateColor : color,
      opdruk: earsShape ? earColor : printColor,
    }),
    shippingCarrierName: order.shipping_carrier_name,
    shippingTierName: order.shipping_tier_name,
    shippingCostCents: order.shipping_cost_cents,
    contact: {
      name: order.contact_name,
      address: order.contact_address,
      postalCode: order.contact_postal_code,
      city: order.contact_city,
      email: order.contact_email,
      phone: order.contact_phone,
      quantity: order.quantity,
    },
    adminEmail,
    emailLanguage,
    paymentMethodName: paymentMethodName ?? "onbekend",
    paidAtFormatted,
    invoice,
    invoiceError,
    invoiceNumberForAlert,
  }, options);
}

type ResolvedProduct = Awaited<ReturnType<typeof resolveOrderProduct>>;

function invoiceDataFromProduct(
  order: OrderRow,
  p: Omit<ResolvedProduct, "size">,
  extra: {
    invoiceNumber: string;
    invoiceDate: Date;
    paymentMethodName: string | null;
    paidAt: Date | string | null;
  }
): InvoiceData {
  return buildInvoiceData(order, {
    invoiceNumber: extra.invoiceNumber,
    invoiceDate: extra.invoiceDate,
    shape: p.shape,
    earsShape: p.earsShape,
    colors: p.earsShape
      ? {
          ondergrond: colorLabel(order.plate_color_id, "nl", p.plateColor?.name),
          opdruk: colorLabel(order.ear_color_id, "nl", p.earColor?.name),
        }
      : {
          ondergrond: colorLabel(order.color_id, "nl", p.color?.name),
          opdruk: colorLabel(order.print_color_id, "nl", p.printColor?.name),
        },
    priceLines: storedPriceLines(order, p.earsShape, {
      ondergrond: p.earsShape ? p.plateColor : p.color,
      opdruk: p.earsShape ? p.earColor : p.printColor,
    }),
    paymentMethodName: extra.paymentMethodName,
    paidAt: extra.paidAt,
    fallbackVatPct: p.pricingData.globalPricingOptions.vatPct,
  });
}

/**
 * Factuurgegevens van een bestelling die al een factuurnummer heeft
 * (toegevoegd 10-12-2026, voor de creditnota — zie
 * app/api/admin/create-credit-note/route.ts). Precies dezelfde configuratie
 * en bedragen als op de oorspronkelijke factuur: alles komt uit de
 * opgeslagen bestelling. Gooit een OrderEmailBuildError als vorm/kleur niet
 * meer terug te vinden is.
 */
export async function buildInvoiceDataForOrder(order: OrderRow): Promise<InvoiceData> {
  if (!order.invoice_number) {
    throw new Error(`Bestelling #${order.id} heeft geen factuurnummer.`);
  }
  if (order.price_total_cents === null || order.price_total_cents === undefined) {
    throw new Error(`Bestelling #${order.id} heeft geen bekend bedrag.`);
  }
  const product = await resolveOrderProduct(order);
  return invoiceDataFromProduct(order, product, {
    invoiceNumber: order.invoice_number,
    invoiceDate: order.invoice_date ? new Date(order.invoice_date) : new Date(),
    paymentMethodName: order.payment_method_name,
    paidAt: order.paid_at,
  });
}

// Gegevens voor de factuur-pdf (10-12-2026): dezelfde configuratie en
// bedragen als in de bevestigingsmail aan de klant.
function buildInvoiceData(
  order: OrderRow,
  extra: {
    invoiceNumber: string;
    invoiceDate: Date;
    shape: { name: string; extraLines: number };
    earsShape: boolean;
    colors: { ondergrond?: string; opdruk?: string };
    priceLines: { label: string; cents: number }[] | undefined;
    paymentMethodName: string | null;
    paidAt: Date | string | null;
    fallbackVatPct: number | null | undefined;
  }
): InvoiceData {
  const details: { label: string; value: string }[] = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value) details.push({ label, value });
  };
  add("Vorm", extra.shape.name);
  if (!extra.earsShape) add("Afwerking", order.finish === "vlak" ? "Facet" : "Gewelfd");
  add("Ondergrond kleur", extra.colors.ondergrond);
  add("Opdruk kleur", extra.colors.opdruk);
  add("Maat", order.size_name);
  add("Huisnummer", order.custom_text);
  add("Tekstregel 1", order.extra_line_1);
  add("Tekstregel 2", order.extra_line_2);
  if (order.extra_line_1 || order.extra_line_2) {
    add("Volgorde", buildOrderLabel(extra.shape, order.number_position, "nl"));
  }
  if (!extra.earsShape) add("Lettertype huisnummer", order.font_name);
  add("Lettertype tekstregel 1", order.line1_font_name);
  add("Lettertype tekstregel 2", order.line2_font_name);
  if (!extra.earsShape) add("Kader", order.has_frame ? "Ja" : "Nee");

  const storedVat =
    order.price_vat_pct === null || order.price_vat_pct === undefined || order.price_vat_pct === ""
      ? null
      : Number(order.price_vat_pct);
  const vatPct =
    storedVat !== null && Number.isFinite(storedVat)
      ? storedVat
      : typeof extra.fallbackVatPct === "number"
        ? extra.fallbackVatPct
        : 21;

  const quantity = Number(order.quantity);
  const paidAt = extra.paidAt ?? order.paid_at;

  return {
    invoiceNumber: extra.invoiceNumber,
    invoiceDate: extra.invoiceDate,
    orderNumber: `#${order.id}`,
    orderDate: order.created_at ? new Date(order.created_at) : null,
    paidAt: paidAt ? new Date(paidAt) : extra.invoiceDate,
    paymentMethodName: extra.paymentMethodName,
    customer: {
      name: order.contact_name,
      address: order.contact_address,
      postalCode: order.contact_postal_code,
      city: order.contact_city,
      email: order.contact_email,
    },
    productTitle: "Geëmailleerd Huisnummerbord",
    details,
    priceLinesPerPiece: extra.priceLines,
    quantity: Number.isInteger(quantity) && quantity >= 1 ? quantity : 1,
    shipping:
      order.shipping_cost_cents !== null && order.shipping_cost_cents !== undefined
        ? {
            label: order.shipping_carrier_name
              ? `Verzending (${order.shipping_carrier_name})`
              : "Verzending",
            cents: order.shipping_cost_cents,
          }
        : null,
    totalCents: order.price_total_cents ?? 0,
    vatPct,
  };
}
