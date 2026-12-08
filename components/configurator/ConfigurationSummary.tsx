"use client";

import { useConfigurator } from "@/lib/configuration/ConfiguratorContext";
import { usePricingData } from "@/lib/configuration/PricingDataContext";
import { buildPriceLines, productPriceCents, type PriceLine } from "@/lib/configuration/priceLines";
import { useShopTexts } from "@/lib/configuration/ShopTextsContext";
import {
  productShapes,
  productColors,
  productFonts,
} from "@/config/product-options";
import { getEarsColorOptions, isEarsShape } from "@/lib/configuration/shape-helpers";
import {
  calculatePrice,
  formatPriceCents,
  shippingForQuantity,
  totalCentsForQuantity,
  type PriceBreakdown,
} from "@/lib/configuration/pricing";
import { buildOrderLabel } from "@/lib/configuration/orderLabel";
import { colorWithRal } from "@/lib/configuration/colorWithRal";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-border py-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{value}</dd>
    </div>
  );
}

// Prijsopbouw per stuk, incl. btw (25-11-2026) — zelfde regels als onder de
// preview (lib/configuration/priceLines.ts).
function PriceLineRows({ lines, total }: { lines: PriceLine[]; total: number }) {
  return (
    <>
      {lines.map((line) => (
        <Row key={line.label} label={line.label} value={formatPriceCents(line.cents)} />
      ))}
      <Row label="Totaal productprijs (per stuk)" value={formatPriceCents(total)} />
    </>
  );
}

// Verwachte levertijd (26-11-2026, op verzoek van Christiaan): dezelfde zin
// als in de bevestigingsmail aan de klant, onder het overzicht.
function DeliveryNote() {
  const { expectedDeliveryText } = useShopTexts();
  if (!expectedDeliveryText) return null;
  return (
    <div className="mt-4 rounded-sm border border-border/60 bg-card px-4 py-3 text-sm">
      <p className="font-medium text-foreground">Verwachte levertijd</p>
      <p className="mt-1 text-muted-foreground">{expectedDeliveryText}</p>
    </div>
  );
}

// Verzending en totaal bij het ingevulde aantal (8-12-2026): verzendkosten één
// keer per bestelling, bij meer dan 3 stuks de volgende staffel. Bij aantal 1
// is dit gelijk aan de prijs per stuk.
function ShippingAndTotalRows({ price, quantity }: { price: PriceBreakdown | null; quantity: number }) {
  if (!price) {
    return <Row label="Totaalprijs (incl. btw)" value="Prijs op aanvraag" />;
  }
  const shipping = shippingForQuantity(price, quantity);
  return (
    <>
      <Row
        label={shipping.carrierName ? `Verzending (${shipping.carrierName})` : "Verzending"}
        value={formatPriceCents(shipping.costCents)}
      />
      <Row
        label={quantity > 1 ? `Totaalprijs (incl. btw, ${quantity} stuks)` : "Totaalprijs (incl. btw)"}
        value={formatPriceCents(totalCentsForQuantity(price, quantity))}
      />
    </>
  );
}

export function ConfigurationSummary() {
  const { selection, quantity } = useConfigurator();
  const pricingData = usePricingData();

  const shape = productShapes.find((s) => s.id === selection.shapeId);
  const earsShape = isEarsShape(shape);
  const size = pricingData.productSizes.find((s) => s.id === selection.sizeId);
  const price = calculatePrice(selection, pricingData);

  const orderLabel = shape ? buildOrderLabel(shape, selection.numberPosition) : undefined;

  if (earsShape) {
    // "Oren"-vormen (colorMode "ears-and-plate", nieuw 9-9-2026): vaste
    // maat, 2 losse kleuren (oren + vlak) i.p.v. 1, geen afwerking-,
    // lettertype- of kaderregel — die keuzes bestaan voor deze vormen niet
    // (zie types/product.ts, capability-vlaggen).
    const earsColors = getEarsColorOptions();
    const earColor = earsColors.find((c) => c.id === selection.earColorId);
    const plateColor = earsColors.find((c) => c.id === selection.plateColorId);

    return (
      <>
      <dl>
        <Row label="Vorm" value={shape?.name ?? "—"} />
        <Row label="Maat" value={size?.name ?? "—"} />
        <Row label="Ondergrond kleur" value={colorWithRal(plateColor)} />
        <Row label="Opdruk kleur" value={colorWithRal(earColor)} />
        <Row label="Huisnummer" value={selection.customText || "—"} />
        {orderLabel && <Row label="Volgorde" value={orderLabel} />}
        {price && <PriceLineRows lines={buildPriceLines(price, true)} total={productPriceCents(price)} />}
        <ShippingAndTotalRows price={price} quantity={quantity} />
      </dl>
      <DeliveryNote />
      </>
    );
  }

  // colorMode "single" — de 4 oorspronkelijke vormen + het ovale model.
  // Sinds 16-9-2026: twee kleuren, "Ondergrond kleur" (colorId) en "Opdruk
  // kleur" (printColorId) — zie ColorSelector.tsx.
  const color = productColors.find((c) => c.id === selection.colorId);
  const printColor = productColors.find((c) => c.id === selection.printColorId);
  const numberFont = productFonts.find((f) => f.id === selection.numberFontId);
  const line1Font = productFonts.find((f) => f.id === selection.line1FontId);
  const line2Font = productFonts.find((f) => f.id === selection.line2FontId);

  const hasLine1 = (shape?.extraLines ?? 0) >= 1;
  const hasLine2 = (shape?.extraLines ?? 0) >= 2;

  return (
    <>
    <dl>
      <Row label="Vorm" value={shape?.name ?? "—"} />
      <Row
        label="Afwerking"
        value={
          selection.finish === "vlak"
            ? "Facet"
            : selection.finish === "gewelfd"
              ? "Gewelfd"
              : "—"
        }
      />
      <Row label="Ondergrond kleur" value={colorWithRal(color)} />
      <Row label="Opdruk kleur" value={colorWithRal(printColor)} />
      <Row label="Maat" value={size?.name ?? "—"} />
      <Row label="Huisnummer" value={selection.customText || "—"} />
      <Row label="Lettertype huisnummer" value={numberFont?.name ?? "—"} />
      {hasLine1 && (
        <>
          <Row label="Tekstregel 1" value={selection.extraLine1 || "—"} />
          <Row label="Lettertype tekstregel 1" value={line1Font?.name ?? "—"} />
        </>
      )}
      {hasLine2 && (
        <>
          <Row label="Tekstregel 2" value={selection.extraLine2 || "—"} />
          <Row label="Lettertype tekstregel 2" value={line2Font?.name ?? "—"} />
        </>
      )}
      {orderLabel && <Row label="Volgorde" value={orderLabel} />}
      <Row
        label="Kader"
        value={
          selection.hasFrame ? (price ? "Ja" : "Ja – prijs op aanvraag") : "Nee"
        }
      />
      {price && <PriceLineRows lines={buildPriceLines(price, false)} total={productPriceCents(price)} />}
      <ShippingAndTotalRows price={price} quantity={quantity} />
    </dl>
    <DeliveryNote />
    </>
  );
}
