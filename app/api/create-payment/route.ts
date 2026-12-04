import { NextResponse } from "next/server";
import { createConfigurationSchema } from "@/lib/validation/configuration.schema";
import { contactDetailsSchema } from "@/lib/validation/contact.schema";
import {
  calculatePrice,
  totalCentsForQuantity,
  shippingForQuantity,
  type PriceBreakdown,
} from "@/lib/configuration/pricing";
import { getLivePricingData, type PricingData } from "@/lib/configuration/livePricing";
import { saveOrderToDatabase } from "@/lib/mysql/client";
import { getShopStatus, orderingPausedMessage } from "@/lib/shop-status";
import { buildOrderLabel } from "@/lib/configuration/orderLabel";
import { createMolliePaymentForOrder } from "@/lib/mollie/client";
import { isEarsShape, getEarsColorOptions } from "@/lib/configuration/shape-helpers";
import {
  productShapes,
  productColors,
  productFonts,
} from "@/config/product-options";

/**
 * Eerste stap van het betaalproces (toegevoegd 29-8-2026, ter vervanging
 * van het voorheen hier aanwezige app/api/send-email/route.ts, dat direct
 * — zonder te betalen — de bestelling bevestigde). Wordt aangeroepen zodra
 * de klant in de "Controle"-stap van de configurator zijn gegevens
 * bevestigt (zie app/configurator/controle/page.tsx).
 *
 * Doet, in deze volgorde: (1) dezelfde validatie en server-side
 * prijsberekening als voorheen — de prijs die de klant straks bij Mollie
 * ziet, komt dus nooit van de klant zelf; (2) slaat de bestelling alvast in
 * de database op, met payment_status 'pending' (nog geen mail verstuurd —
 * dat gebeurt pas ná een bevestigde betaling, zie app/api/mollie-webhook/
 * route.ts); (3) maakt bij Mollie een betaling aan voor exact dat bedrag;
 * (4) geeft de betaal-URL van Mollie terug, waar de browser van de klant
 * naartoe gestuurd wordt.
 */
// B7 (25-11-2026): de browser stuurt het bedrag mee dat de klant op dat moment
// ziet. Wijkt het server-side berekende bedrag af (of ontbreekt het, bv. bij
// een pagina die al open stond vóór een nieuwe prijslijst of nieuwe versie),
// dan wordt er GEEN betaling gestart en krijgt de klant een duidelijke
// melding. Het bedrag van de browser wordt nooit zelf gebruikt.
function priceChangedResponse(expected: unknown, actual: number): NextResponse | null {
  if (typeof expected === "number" && Number.isInteger(expected) && expected === actual) {
    return null;
  }
  return NextResponse.json(
    {
      error:
        "De prijs is zojuist gewijzigd. Vernieuw de pagina en controleer de nieuwe prijs voordat je bestelt.",
    },
    { status: 409 }
  );
}

// Extra prijsgegevens die bij de bestelling worden vastgelegd (25-11-2026):
// de prijsopbouw zoals die op het moment van bestellen gold, zodat de
// bevestigingsmail en het orderoverzicht nooit uit de actuele prijslijst
// hoeven te lezen.
function priceDetailFields(price: PriceBreakdown, pricingData: PricingData) {
  const ondergrond = price.colorLines.find((l) => l.role === "ondergrond");
  const opdruk = price.colorLines.find((l) => l.role === "opdruk");
  return {
    priceModel: price.pricingModel,
    priceListVersion: pricingData.priceListVersion,
    priceBoardCents: price.basePriceCents,
    priceColor1SurchargeCents: ondergrond ? ondergrond.cents : null,
    priceColor2SurchargeCents: opdruk ? opdruk.cents : null,
    priceExtraCharUnitCents: price.extraCharUnitCents,
    priceVatPct: pricingData.globalPricingOptions.vatPct,
  };
}

export async function POST(request: Request) {
  // Winkelstatus "pauze" (30-11-2026, ingesteld in de beheertool): dan
  // worden er geen nieuwe bestellingen aangenomen, ook niet als de pagina
  // van de klant al open stond vóór de pauze begon. Vers uit de database
  // (geen cache). Bij een storing geldt "open".
  const shopStatus = await getShopStatus({ fresh: true });
  if (shopStatus.mode === "pauze") {
    return NextResponse.json(
      { error: orderingPausedMessage(shopStatus.message) },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Ongeldige aanvraag: geen geldige JSON." },
      { status: 400 }
    );
  }

  const parsed = createConfigurationSchema.safeParse(body);
  const parsedContact = contactDetailsSchema.safeParse(body);

  if (!parsed.success || !parsedContact.success) {
    const issues = [
      ...(parsed.success ? [] : parsed.error.issues),
      ...(parsedContact.success ? [] : parsedContact.error.issues),
    ];
    return NextResponse.json(
      {
        error: "Validatie mislukt.",
        issues: issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const contact = parsedContact.data;
  const expectedTotalCents = (body as { expectedTotalCents?: unknown }).expectedTotalCents;

  const pricingData = await getLivePricingData();

  const shape = productShapes.find((s) => s.id === data.shapeId);
  if (!shape) {
    return NextResponse.json(
      { error: "Onbekende vorm, kleur, maat of lettertype." },
      { status: 400 }
    );
  }

  // Sinds 9-9-2026 (uitbreiding naar 7 vormen, zie config/product-options.ts)
  // lopen de validatie/lookup en het opslaan van de bestelling hieronder
  // uiteen naar 2 takken, afhankelijk van shape.colorMode (zie
  // lib/configuration/shape-helpers.ts, isEarsShape):
  // - colorMode "single" (de 4 oorspronkelijke vormen): EXACT hetzelfde
  //   gedrag als vóór deze uitbreiding — zie de tak "else" hieronder.
  // - colorMode "ears-and-plate" (de 3 nieuwe "oren"-vormen): 2 losse,
  //   allebei verplichte kleuren (oren + vlak) uit de aparte lijst
  //   getEarsColorOptions() i.p.v. productColors, geen lettertype- of
  //   afwerkingkeuze, en een vaste (niet door de klant gekozen) maat die
  //   nog wél opgezocht wordt — nodig voor de prijsberekening.
  const earsShape = isEarsShape(shape);

  const orderLabel = buildOrderLabel(shape, data.numberPosition);

  let orderId: number;
  // Alleen gezet ná de "prijs bekend?"-check in elke tak hieronder — bewust
  // een los, altijd-een-getal veld (i.p.v. het bredere PriceBreakdown-type
  // van calculatePrice() hier opnieuw op te slaan) zodat de Mollie-
  // betaalaanmaak verderop in deze functie niet opnieuw met een mogelijk
  // `null` totaalbedrag om hoeft te gaan.
  let priceTotalCentsForPayment: number;

  if (earsShape) {
    const earsColors = getEarsColorOptions();
    const earColor = earsColors.find((c) => c.id === data.earColorId);
    const plateColor = earsColors.find((c) => c.id === data.plateColorId);
    // Geen maatkeuze voor deze vormen (hasSizeChoice: false) — de ene vaste
    // maat wordt hier via het shapeId opgezocht, niet via data.sizeId (dat
    // veld is voor deze vormen niet verplicht ingevuld, zie
    // lib/validation/configuration.schema.ts).
    const size = pricingData.productSizes.find((s) => s.shapeId === shape.id);

    if (!earColor || !plateColor) {
      return NextResponse.json(
        {
          error:
            "Kies een geldige kleur voor zowel de oren als het vlak van dit huisnummerbord.",
        },
        { status: 400 }
      );
    }
    if (!size) {
      return NextResponse.json(
        { error: "Onbekende vorm, kleur, maat of lettertype." },
        { status: 400 }
      );
    }

    // BUGFIX 9-9-2026 (uitbreiding naar 7 vormen): `data.finish` (uit
    // createConfigurationSchema) is sinds deze uitbreiding getypeerd als
    // `PlateFinish | null | undefined` (zie types/configuration.ts,
    // CreateConfigurationInput — `finish` is het enige veld dat zods
    // `.nullable()` gebruikt, en heeft daarnaast geen `.default()`, dus kan
    // ook `undefined` zijn). `calculatePrice()` verwacht het strengere
    // `ConfiguratorSelection` (finish: PlateFinish | null, zonder
    // `undefined`) — vandaar hier `?? null`, puur om aan dat type te
    // voldoen; dit verandert niets aan het gedrag (calculatePrice
    // behandelt `null`/`undefined` toch al identiek, zie
    // lib/configuration/pricing.ts).
    const price = calculatePrice(
      { ...data, sizeId: size.id, finish: data.finish ?? null },
      pricingData
    );

    if (price === null || price.totalCents == null || price.totalCents <= 0) {
      return NextResponse.json(
        {
          error:
            "Voor deze combinatie is de prijs nog niet bekend, dus kunnen we 'm nog niet laten betalen. Gebruik het contactformulier (\"Stel een vraag\") om 'm alsnog bij ons aan te vragen.",
        },
        { status: 400 }
      );
    }
    priceTotalCentsForPayment = totalCentsForQuantity(price, Number(contact.quantity));
    {
      const changed = priceChangedResponse(expectedTotalCents, priceTotalCentsForPayment);
      if (changed) return changed;
    }

    const priceFields = {
      // Totaal voor het gekozen aantal (besluit A1, testrapport 22-11-2026).
      priceTotalCents: priceTotalCentsForPayment,
      priceColorSurchargeCents: price.colorSurchargeCents,
      priceExtraCharsCents: price.extraCharsCents,
      priceExtraCharsCount: price.extraCharsCount,
      priceFrameSurchargeCents: price.frameSurchargeCents,
      // Leveringskosten (toegevoegd 17-9-2026) — door de prijstool bepaald
      // op basis van dit product/deze maat, zie lib/configuration/pricing.ts.
      // Sinds 4-12-2026 per aantal: bij meer dan 3 borden één staffel hoger
      // (shippingForQuantity in lib/configuration/pricing.ts).
      shippingCarrierName: shippingForQuantity(price, Number(contact.quantity)).carrierName,
      shippingTierName: shippingForQuantity(price, Number(contact.quantity)).tierName,
      shippingCostCents: shippingForQuantity(price, Number(contact.quantity)).costCents,
      ...priceDetailFields(price, pricingData),
    };

    try {
      orderId = await saveOrderToDatabase({
        shapeId: shape.id,
        shapeName: shape.name,
        // Deze vormen kennen geen vlak/gewelfd-onderscheid (hasFinishChoice:
        // false) — de kolom `finish` is desondanks NOT NULL (zie
        // database/mysql/orders-schema.sql), dus hier een vaste waarde
        // ("vlak") als placeholder. Eigen keuze — zie het rapport van deze
        // wijziging.
        finish: "vlak",
        colorId: null,
        colorName: null,
        printColorId: null,
        printColorName: null,
        earColorId: earColor.id,
        earColorName: earColor.name,
        plateColorId: plateColor.id,
        plateColorName: plateColor.name,
        sizeId: size.id,
        sizeName: size.name,
        // Geen lettertypekeuze voor deze vormen (hasFontChoice: false) — zie
        // de toelichting bij NewOrderRow.numberFontId in lib/mysql/client.ts.
        numberFontId: "",
        numberFontName: "",
        line1FontId: null,
        line1FontName: null,
        line2FontId: null,
        line2FontName: null,
        customText: data.customText,
        extraLine1: null,
        extraLine2: null,
        numberPosition: data.numberPosition,
        hasFrame: false,
        priceSource: pricingData.bron,
        contactName: contact.name,
        contactAddress: contact.address,
        contactPostalCode: contact.postalCode,
        contactCity: contact.city,
        contactEmail: contact.email,
        contactPhone: contact.phone || null,
        quantity: contact.quantity,
        ...priceFields,
      });
    } catch (err) {
      console.error(
        "Opslaan van de (nog niet betaalde) bestelling is mislukt:",
        err instanceof Error ? err.message : err
      );
      return NextResponse.json(
        { error: "Er ging iets mis op de server. Probeer het opnieuw." },
        { status: 500 }
      );
    }
  } else {
    // --- Bestaande vormen (colorMode "single") — dit stuk is functioneel
    // exact het gedrag van vóór de uitbreiding naar 7 vormen. ---
    const color = productColors.find((c) => c.id === data.colorId);
    // printColor ("Opdruk kleur", toegevoegd 16-9-2026) — zie de toelichting
    // bij colorId hierboven, dat sindsdien "Ondergrond kleur" heet.
    const printColor = productColors.find((c) => c.id === data.printColorId);
    const size = pricingData.productSizes.find((s) => s.id === data.sizeId);
    const numberFont = productFonts.find((f) => f.id === data.numberFontId);
    const line1Font = data.line1FontId
      ? productFonts.find((f) => f.id === data.line1FontId)
      : undefined;
    const line2Font = data.line2FontId
      ? productFonts.find((f) => f.id === data.line2FontId)
      : undefined;

    if (
      !color ||
      !printColor ||
      !size ||
      // 25-11-2026: maat moet bij de gekozen vorm horen en de afwerking moet
      // voor die vorm bestaan (server-side controle, niet alleen in de browser).
      size.shapeId !== shape.id ||
      !data.finish ||
      !shape.availableFinishes.includes(data.finish) ||
      !numberFont ||
      (shape.extraLines >= 1 && !line1Font) ||
      (shape.extraLines >= 2 && !line2Font)
    ) {
      return NextResponse.json(
        { error: "Onbekende vorm, kleur, maat of lettertype." },
        { status: 400 }
      );
    }

    // BUGFIX 9-9-2026: zelfde reden als bij de "oren"-tak hierboven —
    // `data.finish` kan statisch `undefined` zijn, `calculatePrice()`
    // verwacht `PlateFinish | null`. Voor deze (bestaande) vormen is
    // `data.finish` op dit punt door de superRefine-validatie in
    // createConfigurationSchema altijd al daadwerkelijk gevuld
    // ("vlak"/"gewelfd"); dit is dus puur een type-fix, geen gedragswijziging.
    const price = calculatePrice({ ...data, finish: data.finish ?? null }, pricingData);

    // Zonder een bekende prijs kan er niets bij Mollie in rekening gebracht
    // worden — anders dan vroeger (toen ging de bestelling er ook zonder
    // bekende prijs gewoon door, met "prijs op aanvraag" in de mail) is dat
    // nu geen optie meer: er moet altijd een concreet bedrag betaald worden.
    if (price === null || price.totalCents == null || price.totalCents <= 0) {
      return NextResponse.json(
        {
          error:
            "Voor deze combinatie is de prijs nog niet bekend, dus kunnen we 'm nog niet laten betalen. Gebruik het contactformulier (\"Stel een vraag\") om 'm alsnog bij ons aan te vragen.",
        },
        { status: 400 }
      );
    }
    priceTotalCentsForPayment = totalCentsForQuantity(price, Number(contact.quantity));
    {
      const changed = priceChangedResponse(expectedTotalCents, priceTotalCentsForPayment);
      if (changed) return changed;
    }

    const priceFields = {
      // Totaal voor het gekozen aantal (besluit A1, testrapport 22-11-2026).
      priceTotalCents: priceTotalCentsForPayment,
      priceColorSurchargeCents: price.colorSurchargeCents,
      priceExtraCharsCents: price.extraCharsCents,
      priceExtraCharsCount: price.extraCharsCount,
      priceFrameSurchargeCents: price.frameSurchargeCents,
      // Leveringskosten (toegevoegd 17-9-2026) — door de prijstool bepaald
      // op basis van dit product/deze maat, zie lib/configuration/pricing.ts.
      // Sinds 4-12-2026 per aantal: bij meer dan 3 borden één staffel hoger
      // (shippingForQuantity in lib/configuration/pricing.ts).
      shippingCarrierName: shippingForQuantity(price, Number(contact.quantity)).carrierName,
      shippingTierName: shippingForQuantity(price, Number(contact.quantity)).tierName,
      shippingCostCents: shippingForQuantity(price, Number(contact.quantity)).costCents,
      ...priceDetailFields(price, pricingData),
    };

    try {
      orderId = await saveOrderToDatabase({
        shapeId: shape.id,
        shapeName: shape.name,
        finish: data.finish as "vlak" | "gewelfd",
        colorId: color.id,
        colorName: color.name,
        printColorId: printColor.id,
        printColorName: printColor.name,
        earColorId: null,
        earColorName: null,
        plateColorId: null,
        plateColorName: null,
        sizeId: size.id,
        sizeName: size.name,
        numberFontId: numberFont.id,
        numberFontName: numberFont.name,
        line1FontId: line1Font?.id ?? null,
        line1FontName: line1Font?.name ?? null,
        line2FontId: line2Font?.id ?? null,
        line2FontName: line2Font?.name ?? null,
        customText: data.customText,
        extraLine1: data.extraLine1 || null,
        extraLine2: data.extraLine2 || null,
        numberPosition: data.numberPosition,
        hasFrame: data.hasFrame,
        priceSource: pricingData.bron,
        contactName: contact.name,
        contactAddress: contact.address,
        contactPostalCode: contact.postalCode,
        contactCity: contact.city,
        contactEmail: contact.email,
        contactPhone: contact.phone || null,
        quantity: contact.quantity,
        ...priceFields,
      });
    } catch (err) {
      console.error(
        "Opslaan van de (nog niet betaalde) bestelling is mislukt:",
        err instanceof Error ? err.message : err
      );
      return NextResponse.json(
        { error: "Er ging iets mis op de server. Probeer het opnieuw." },
        { status: 500 }
      );
    }
  }

  try {
    // Verplaatst naar lib/mollie/client.ts (28-9-2026, samen met "Aan de
    // klant melden" bij een verlopen betaling) zodat die logica ook door
    // app/api/orders/[id]/retry-payment/route.ts hergebruikt kan worden —
    // functioneel ongewijzigd, zie createMolliePaymentForOrder daar voor de
    // volledige toelichting (incl. de "as any"-uitleg bij de beperkte
    // betaalmethodes).
    const { checkoutUrl } = await createMolliePaymentForOrder(
      orderId,
      priceTotalCentsForPayment
    );

    return NextResponse.json({ checkoutUrl, orderId });
  } catch (err) {
    // De bestelling staat inmiddels wel al (als 'pending') in de database —
    // dat is geen probleem: zonder een geslaagde betaling gaat er nooit een
    // mail uit, en zo'n "wees" rij is onschadelijk (evt. later handmatig op
    // te ruimen). We loggen dit duidelijk, zodat het in de Vercel-
    // functielogs terug te vinden is als het vaker gebeurt.
    console.error(
      "Aanmaken van de Mollie-betaling is mislukt:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      {
        error:
          "Kon geen betaling starten. Probeer het opnieuw, of neem contact met ons op als dit blijft gebeuren.",
      },
      { status: 502 }
    );
  }
}
