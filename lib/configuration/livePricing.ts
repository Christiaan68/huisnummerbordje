import {
  productSizes as staticProductSizes,
  globalPricingOptions as staticGlobalPricingOptions,
} from "@/config/product-options";
import type { ProductSize, SaleFinishPrices } from "@/types/product";

/**
 * Koppelt de product-ID's van de prijsbeheeromgeving (bijvoorbeeld "1105105")
 * aan de product-ID's van deze webshop (bijvoorbeeld "nummer-105x105"). Deze
 * twee systemen gebruiken andere ID's voor hetzelfde product; deze
 * koppeltabel is op 15-8-2026 met de hand opgesteld op basis van de
 * afmetingen/vorm van elk product.
 *
 * LET OP voor een volgende wijziging: als er ooit een NIEUW product wordt
 * toegevoegd in de prijsbeheeromgeving, moet hier een regel bij komen —
 * anders wordt de prijs van dat nieuwe product niet automatisch opgehaald
 * (de webshop laat het gewoon weg / gebruikt de reservekopie-waarde als die
 * er is, maar synchroniseert niet vanzelf een compleet nieuw product).
 */
const PRIJSTOOL_ID_NAAR_WEBSHOP_ID: Record<string, string> = {
  "1105105": "nummer-105x105",
  "1105120": "nummer-105x120",
  "1105148": "nummer-105x148",
  "1105210": "nummer-105x210",
  "1148148": "nummer-148x148",
  "1148210": "nummer-148x210",
  "1210210": "nummer-210x210",
  "11210297": "nummer-210x297",
  "2148148": "1regel-148x148",
  "2148210": "1regel-148x210",
  "2210210": "1regel-210x210",
  "2210297": "1regel-210x297",
  "2250200": "1regel-250x200",
  "3148148": "2regels-148x148",
  "3148210": "2regels-148x210",
  "3210210": "2regels-210x210",
  "3210297": "2regels-210x297",
  "3250200": "2regels-250x200",
  "4105150": "ovaal-105x150",
  "4125175": "ovaal-125x175",
  "4143183": "ovaal-143x183",
  "4160210": "ovaal-160x210",
  "4220300": "ovaal-220x300",

  // De 3 nieuwe "oren"-maten (jaren-30-stijl met bevestigingsogen,
  // toegevoegd 9-9-2026 — zie config/product-options.ts). Christiaan heeft
  // deze 3 producten op 9-9-2026 aangemaakt in de prijsbeheeromgeving; de
  // id's hieronder komen rechtstreeks uit dat scherm (bevestigd via
  // screenshot, herkenbaar aan de afmetingen in het id, bv. "5130100" =
  // 130 × 100 mm). Zodra Christiaan bij zo'n product een basisprijs invult
  // (via het "basePriceVlak"-veld, zie de toelichting bij
  // priceFlatCents/priceCurvedCents in config/product-options.ts — deze 3
  // vormen kennen geen vlak/gewelfd-onderscheid, dus alleen dat veld vullen)
  // en publiceert, wordt die prijs automatisch opgehaald; tot die tijd blijft
  // het gewoon "prijs op aanvraag" (basePriceVlak nog 0/leeg → priceFlatCents
  // wordt dan null, zie de afhandeling hieronder).
  "5130100": "oren-2-horizontaal-130x100",
  "6100130": "oren-2-verticaal-100x130",
  "6160160": "oren-4-hoeken-160x160",
};

// Welke prijsberekening de beheertool gepubliceerd heeft (25-11-2026):
// "vast" = de oude vaste verkoopprijzen + vaste kleurmeerprijs; "inkoop" = de
// nieuwe berekening (bordprijs en kleurmeerprijs per kleur per product,
// kant-en-klaar uit de beheertool, zie ProductSize.sale).
export type PricingModel = "vast" | "inkoop";

export interface PricingData {
  productSizes: ProductSize[];
  globalPricingOptions: typeof staticGlobalPricingOptions & {
    pricingModel: PricingModel;
    // Btw-percentage uit de beheertool (alleen ter vastlegging bij een
    // bestelling; alle prijzen zijn al incl. btw). null = onbekend.
    vatPct: number | null;
  };
  // Versienummer van de gepubliceerde prijslijst (voor de bestelling).
  priceListVersion: number | null;
}

export interface LivePricingData extends PricingData {
  // "prijstool" = live opgehaald bij de online prijsbeheeromgeving.
  // "reservekopie" = de vaste waarden uit config/product-options.ts, omdat
  // het live ophalen niet lukte (of niet is ingesteld).
  bron: "prijstool" | "reservekopie";
}

interface PrijstoolProduct {
  id: string;
  basePriceVlak: number;
  basePriceGewelfd: number;
  defaultMaxChars: number;
  // Leveringskosten (toegevoegd 17-9-2026) — zie de toelichting bij
  // ProductSize.shippingCostCents (types/product.ts). Optioneel gehouden
  // (niet verplicht in isValidPrijstoolResponse hieronder) zodat een
  // oudere versie van de prijstool die deze velden nog niet teruggeeft de
  // webshop niet laat crashen — ontbreken ze, dan is er gewoon nog geen
  // verzendkoppeling (`null`), net als bij een net nieuw product.
  shippingCarrierName?: string | null;
  shippingTierName?: string | null;
  shippingCostCents?: number | null;
  // Eén staffel hoger bij meer dan 3 borden (4-12-2026), zie
  // ProductSize.shippingStepUpCostCents. Ontbreekt bij een oudere prijstool.
  shippingStepUpTierName?: string | null;
  shippingStepUpCostCents?: number | null;
  // Nieuwe berekening (25-11-2026), zie ProductSize.sale.
  sale?: {
    vlak: SaleFinishPrices | null;
    gewelfd: SaleFinishPrices | null;
  } | null;
}

interface PrijstoolResponse {
  version?: number;
  products: PrijstoolProduct[];
  globalOptions: {
    extraCharPrice: number;
    colorPrice: number;
    // Nog steeds nodig als terugval hieronder (zie framePrice), voor het
    // geval de prijstool nog een oudere versie draait zonder framePrice.
    specialCharPrice: number;
    // Meerprijs kaderrand — sinds 27-8-2026 een eigen, apart winkelbreed
    // prijsveld in de prijstool ("Meerprijs kader"), niet meer gekoppeld
    // aan "Meerprijs speciale tekens". Optioneel gemaakt (niet verplicht in
    // isValidPrijstoolResponse) zodat een oudere versie van de prijstool
    // die dit veld nog niet teruggeeft de webshop niet laat crashen — zie
    // de terugval op specialCharPrice hieronder.
    framePrice?: number;
    pricingModel?: PricingModel;
    vatPct?: number | null;
  };
}

function isValidSaleFinish(v: unknown): v is SaleFinishPrices | null {
  if (v === null) return true;
  if (!v || typeof v !== "object") return false;
  const f = v as Record<string, unknown>;
  if (!Number.isInteger(f.boardCents) || (f.boardCents as number) <= 0) return false;
  if (!f.colorSurchargeCentsByColorId || typeof f.colorSurchargeCentsByColorId !== "object") {
    return false;
  }
  return Object.values(f.colorSurchargeCentsByColorId as Record<string, unknown>).every(
    (c) => Number.isInteger(c) && (c as number) >= 0
  );
}

function isValidPrijstoolResponse(data: unknown): data is PrijstoolResponse {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  if (!Array.isArray(d.products)) return false;
  if (!d.globalOptions || typeof d.globalOptions !== "object") return false;
  const go = d.globalOptions as Record<string, unknown>;
  if (typeof go.extraCharPrice !== "number") return false;
  if (typeof go.colorPrice !== "number") return false;
  if (typeof go.specialCharPrice !== "number") return false;
  if (go.framePrice !== undefined && typeof go.framePrice !== "number") return false;
  if (go.pricingModel !== undefined && go.pricingModel !== "vast" && go.pricingModel !== "inkoop") {
    return false;
  }
  // Nieuwe berekening: elk product moet geldige verkoopbedragen hebben
  // (of `null` per uitvoering = prijs op aanvraag) — anders liever niets
  // tonen dan een verkeerde prijs.
  if (go.pricingModel === "inkoop") {
    for (const p of d.products as Record<string, unknown>[]) {
      const sale = p.sale as Record<string, unknown> | null | undefined;
      if (!sale || typeof sale !== "object") return false;
      if (!isValidSaleFinish(sale.vlak) || !isValidSaleFinish(sale.gewelfd)) return false;
    }
  }
  return true;
}

// Als de prijzen niet live opgehaald kunnen worden (besluit B6, 25-11-2026):
// GEEN terugval meer op de oude vaste prijzen uit config/product-options.ts
// (die waren verouderd). Alle bordprijzen en verzendkosten worden "onbekend",
// zodat de configurator "Prijs op aanvraag" toont en bestellen niet mogelijk
// is (calculatePrice geeft dan null; create-payment weigert). Productnamen,
// maten en max. karakters blijven gewoon beschikbaar.
function reservekopie(): LivePricingData {
  return {
    productSizes: staticProductSizes.map((size) => ({
      ...size,
      priceFlatCents: null,
      priceCurvedCents: null,
      shippingCarrierName: null,
      shippingTierName: null,
      shippingCostCents: null,
      sale: null,
    })),
    globalPricingOptions: { ...staticGlobalPricingOptions, pricingModel: "vast", vatPct: null },
    priceListVersion: null,
    bron: "reservekopie",
  };
}

// Testversie (Vercel Preview, 25-11-2026): de testwebshop haalt zijn prijzen
// bij de TEST-beheertool als PRIJSTOOL_TEST_API_URL is ingesteld (alleen
// Preview), net als TIDB_TEST_DATABASE. Op de echte site verandert er niets.
function prijstoolBaseUrl(): string | undefined {
  if (process.env.VERCEL_ENV === "preview" && process.env.PRIJSTOOL_TEST_API_URL) {
    return process.env.PRIJSTOOL_TEST_API_URL;
  }
  return process.env.PRIJSTOOL_API_URL;
}

/**
 * Haalt de actuele prijzen op bij de online prijsbeheeromgeving
 * (huisnummerbordjes-prijsbeheer-web). Wordt aangeroepen bij elk bezoek aan
 * de configurator en bij elke bestelling (server-side, dus nooit door de
 * klant te beïnvloeden).
 *
 * Lukt het ophalen niet (prijstool onbereikbaar, te traag, verkeerde
 * instellingen, of onverwachte gegevens), dan valt deze functie ALTIJD
 * terug op de vaste reservekopie uit config/product-options.ts — de webshop
 * blijft dus altijd werken en toont nooit een kapotte pagina aan een klant,
 * ook niet als de prijstool er even uit ligt.
 */
export async function getLivePricingData(): Promise<LivePricingData> {
  const baseUrl = prijstoolBaseUrl();
  const apiKey = process.env.PRIJSTOOL_API_KEY;

  if (!baseUrl || !apiKey) {
    console.warn(
      "PRIJSTOOL_API_URL of PRIJSTOOL_API_KEY ontbreekt in de environment variables — " +
        "de webshop gebruikt de vaste reservekopie van de prijzen."
    );
    return reservekopie();
  }

  try {
    const controller = new AbortController();
    // Timeout omhoog van 4 naar 8 seconden (26-9-2026, n.a.v. meldingen van
    // Christiaan dat de kaderprijs soms de vaste reservekopie-waarde
    // (€10,00) liet zien i.p.v. de actuele prijs uit de prijstool, en de
    // totaalprijs dan "—" toonde). In de Vercel-logs stond hierbij telkens
    // "This operation was aborted" — dat is deze eigen timeout die
    // toesloeg, niet een echte fout van de prijstool zelf. Vermoedelijke
    // oorzaak: een "cold start" van de (weinig bezochte) prijstool-functie
    // op Vercel, die af en toe iets langer dan 4 seconden nodig heeft om op
    // te starten en te antwoorden. 8 seconden geeft daar meer ruimte voor,
    // ten koste van een iets langere wachttijd voor de bezoeker in het
    // (zeldzame) geval dat de prijstool écht onbereikbaar is.
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    let res: Response;
    try {
      res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/v1/prices`, {
        headers: { "x-api-key": apiKey },
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      console.error(
        `Prijstool gaf status ${res.status} terug bij het ophalen van de prijzen — ` +
          "de webshop gebruikt de vaste reservekopie van de prijzen."
      );
      return reservekopie();
    }

    const data: unknown = await res.json();
    if (!isValidPrijstoolResponse(data)) {
      console.error(
        "Prijstool gaf onverwachte gegevens terug — " +
          "de webshop gebruikt de vaste reservekopie van de prijzen."
      );
      return reservekopie();
    }

    const prijzenPerWebshopId = new Map<string, PrijstoolProduct>();
    for (const product of data.products) {
      const webshopId = PRIJSTOOL_ID_NAAR_WEBSHOP_ID[product.id];
      if (webshopId) prijzenPerWebshopId.set(webshopId, product);
    }

    const mergedProductSizes: ProductSize[] = staticProductSizes.map((size) => {
      const live = prijzenPerWebshopId.get(size.id);
      if (!live) return size;
      return {
        ...size,
        // In de prijstool betekent basePriceVlak = 0 "niet van toepassing"
        // (bijvoorbeeld bij ovale vormen, die alleen gewelfd bestaan) —
        // dat vertalen we hier naar `null`, net als in de reservekopie.
        priceFlatCents:
          live.basePriceVlak === 0 ? null : Math.round(live.basePriceVlak * 100),
        priceCurvedCents: Math.round(live.basePriceGewelfd * 100),
        defaultMaxChars: live.defaultMaxChars,
        // Leveringskosten (toegevoegd 17-9-2026): rechtstreeks overgenomen
        // van de prijstool — die heeft de koppeling met de vervoerder/
        // verzendstaffel al opgelost (en `null` gemaakt bij een ontbrekende
        // of kapotte koppeling, zie lib/carriers.js daar). Er wordt hier
        // bewust NIETS zelf "verzonnen" of op 0 gezet.
        shippingCarrierName: live.shippingCarrierName ?? null,
        shippingTierName: live.shippingTierName ?? null,
        shippingCostCents: live.shippingCostCents ?? null,
        shippingStepUpTierName: live.shippingStepUpTierName ?? null,
        shippingStepUpCostCents: live.shippingStepUpCostCents ?? null,
        sale: live.sale ?? null,
      };
    });
    const pricingModel: PricingModel = data.globalOptions.pricingModel === "inkoop" ? "inkoop" : "vast";

    return {
      productSizes: mergedProductSizes,
      globalPricingOptions: {
        ...staticGlobalPricingOptions,
        extraCharPriceCents: Math.round(data.globalOptions.extraCharPrice * 100),
        colorSurchargeCents: Math.round(data.globalOptions.colorPrice * 100),
        // Sinds 27-8-2026 het eigen "framePrice"-veld ("Meerprijs kader") uit
        // de prijstool. Draait de prijstool nog een oudere versie zonder dat
        // veld, dan valt dit terug op specialCharPrice — exact het oude
        // gedrag — zodat de kaderprijs nooit ineens op 0 of kapot komt te
        // staan tussen het deployen van de prijstool en de webshop in.
        frameSurchargeCents: Math.round(
          (data.globalOptions.framePrice ?? data.globalOptions.specialCharPrice) * 100
        ),
        pricingModel,
        vatPct: typeof data.globalOptions.vatPct === "number" ? data.globalOptions.vatPct : null,
      },
      priceListVersion: typeof data.version === "number" ? data.version : null,
      bron: "prijstool",
    };
  } catch (err) {
    console.error(
      "Kon de actuele prijzen niet ophalen bij de prijstool — " +
        "de webshop gebruikt de vaste reservekopie van de prijzen.",
      err instanceof Error ? err.message : err
    );
    return reservekopie();
  }
}
