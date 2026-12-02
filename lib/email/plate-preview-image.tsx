import { ImageResponse } from "next/og";
import { computeAutoFit, visualCharCount } from "@/lib/configuration/text-fit";
import { loadGoogleFont } from "@/lib/email/google-fonts";
import { OUD_HOLLANDS_KLASSIEK_TTF_BASE64 } from "@/lib/email/fonts-oud-hollands-klassiek";
import {
  DEFAULT_LINE_GAP_RATIO,
  EARS_AUTOFIT_FONT_KEY,
  EARS_TEXT_MARGIN_RATIO,
  FRAME_STROKE_WIDTH_RATIO,
  LINE_GAP_RATIO_BY_FONT,
  getContrastTextColor,
  getEarsGeometry,
  getFrameBorderPath,
  getOvalFrameBorderPath,
  getScrewClearanceMarginsMm,
  computeOvalNumberSizeMm,
  measureTextWidthEm,
  measureEarsNumberWidthEm,
  EARS_LETTER_RATIO,
  earsStretchFactor,
  getScrewPositions,
  getScrewRadiusMm,
  splitHouseNumberSegments,
  HOUSE_NUMBER_SUPERSCRIPT_RATIO,
  type EarsStyle,
} from "@/lib/configuration/plate-visual";

// Welk (vrij te gebruiken) Google Font er voor elk lettertype-optie in de
// e-mailafbeelding gebruikt wordt, en met welk gewicht (zie ProductPreview:
// preview-tekst is normaal altijd vet/700 — behalve "Commercial Script",
// zie hieronder).
//
// Alle 6 huidige lettertype-opties ("Fette Fraktur", "Bodoni", "Colonel",
// "Times", "Schwitserland Schmal", "Commercial Script" — zie
// config/product-options.ts) zijn zelf al Google Fonts, en worden ook al op
// de site zelf via next/font/google geladen (zie app/layout.tsx voor de
// precieze koppeling en de toelichting waarom dit — voor een deel ervan —
// vervangende lettertypes zijn, o.a. voor het betaalde Colonel/205TF).
// Daardoor is hier geen aparte substitutie nodig zoals vroeger bij de
// inmiddels verwijderde "Klassiek"/"Modern" (systeemlettertypes Georgia/
// Helvetica, niet los als bestand herverspreidbaar — zie
// lib/email/google-fonts.ts): dezelfde fontbestanden als in de live preview
// worden hier gewoon opnieuw opgehaald.
// "Commercial Script" (Pinyon Script) bestaat bij Google Fonts alleen in
// gewicht 400 (Regular), vandaar hier weight: 400 in plaats van 700 zoals
// bij de meeste andere lettertypes.
// `next/og` (Satori) accepts alleen deze specifieke lettergewichten voor
// `fonts[].weight` — een gewoon "number" is daar net te breed voor
// (TypeScript strict mode accepteert dat niet), vandaar deze letterlijke
// unie in plaats van `number`.
type SatoriFontWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;

const FONT_CONFIG_BY_ID: Record<
  string,
  { googleFamily: string; weight: SatoriFontWeight }
> = {
  "fette-fraktur": { googleFamily: "UnifrakturCook", weight: 700 },
  bodoni: { googleFamily: "Bodoni Moda", weight: 700 },
  colonel: { googleFamily: "Saira Stencil One", weight: 400 },
  times: { googleFamily: "Tinos", weight: 700 },
  "schwitserland-schmal": { googleFamily: "Roboto Condensed", weight: 700 },
  "commercial-script": { googleFamily: "Pinyon Script", weight: 400 },
};
const FALLBACK_FONT_WEIGHT: SatoriFontWeight = 700;
const EARS_DIGIT_FONT_NAME = "Oud Hollands Klassiek";
// Correctie voor de letter achter het huisnummer op de oren-vormen, in em
// van de cijfergrootte, gemeten in de e-mailrenderer (2-12-2026): zonder
// correctie stond de letter iets te laag en te ver van het cijfer.
const EARS_LETTER_SHIFT_UP_EM = 0.025;
const EARS_LETTER_PULL_LEFT_EM = 0.031;

export interface PlatePreviewImageInput {
  // `isOval` blijft bestaan voor achterwaartse compatibiliteit met de
  // bestaande aanroep (sendOrderEmails.ts) en bepaalt, als `shapeKind` niet
  // is meegegeven, of dit een ovaal of rechthoekig bordje is — precies het
  // gedrag van vóór 9-9-2026. `shapeKind` (nieuw, 9-9-2026) is de eigenlijke
  // bron van waarheid en voegt een 3e mogelijkheid toe: "ears" voor de 3
  // nieuwe "oren"-vormen (colorMode "ears-and-plate", zie
  // types/product.ts). Nooit allebei tegenstrijdig invullen; als
  // `shapeKind` ontbreekt, wordt hij hieronder afgeleid uit `isOval`.
  isOval: boolean;
  shapeKind?: "rect" | "oval" | "ears";
  // Verplicht als shapeKind "ears" is — welke van de 3 "oren"-varianten
  // (zie getEarsGeometry in lib/configuration/plate-visual.ts).
  earsStyle?: EarsStyle;
  isCurved: boolean;
  isFramed: boolean;
  widthMm: number;
  heightMm: number;
  // Kleur van het bordje bij shapeKind "rect"/"oval" (bestaand gedrag). Bij
  // shapeKind "ears" is dit een fallback: als earColorHex/plateColorHex
  // hieronder niet zijn meegegeven, wordt colorHex voor beide gebruikt —
  // zodat een aanroeper die deze 2 nieuwe velden nog niet doorgeeft (bv.
  // omdat de bestel-/e-mailpijplijn voor de "oren"-vormen nog niet volledig
  // is aangesloten) toch een bruikbare (eenkleurige) afbeelding krijgt in
  // plaats van een crash of een lege plek.
  colorHex: string;
  // printColorHex ("Opdruk kleur", toegevoegd 16-9-2026): tekstkleur
  // (huisnummer + eventuele tekstregels) bij shapeKind "rect"/"oval" — zie
  // de toelichting bij `textColor` verderop. Ontbreekt hij (bv. een oude
  // aanroeper die dit veld nog niet doorgeeft), dan valt de afbeelding terug
  // op het oude contrast-met-de-achtergrond-gedrag.
  printColorHex?: string;
  // Losse kleuren voor shapeKind "ears" (colorMode "ears-and-plate", zie
  // types/configuration.ts: earColorId/plateColorId). Zie colorHex
  // hierboven voor het terugvalgedrag als deze ontbreken.
  earColorHex?: string;
  plateColorHex?: string;
  // Sinds 28-8-2026 heeft elk tekstveld zijn eigen lettertype (zie
  // lib/configuration/text-fit.ts / ProductPreview.tsx) — dus 3 losse
  // velden in plaats van 1 fontId voor het hele bordje. Bij shapeKind
  // "ears" wordt numberFontId genegeerd (er is bewust geen lettertypekeuze
  // voor deze vormen, zie EARS_NUMBER_FONT_STACK in plate-visual.ts) — mag
  // dus voor die vormen leeg blijven.
  numberFontId: string;
  line1FontId?: string | null;
  line2FontId?: string | null;
  numberText: string;
  line1Text?: string | null;
  line2Text?: string | null;
  numberPosition: "start" | "middle" | "end";
}

// Breedte van het bordje in de gegenereerde afbeelding, in pixels — ruim
// genoeg voor een scherpe weergave in de e-mail (die zelf 560px breed is,
// zie lib/email/templates/customer-confirmation.ts), maar niet zo groot dat
// de e-mail nodeloos zwaar wordt.
const PLATE_PX_WIDTH = 380;
const CANVAS_PAD_PX = 36;
const CANVAS_BG = "#f4f1ea";

/**
 * Genereert een PNG-voorbeeldafbeelding van het geconfigureerde bordje,
 * voor gebruik als (cid-)bijlage in de bevestigingsmail aan de klant — zie
 * lib/email/sendOrderEmails.ts (sinds 29-8-2026; daarvoor stond dit
 * rechtstreeks in het inmiddels verwijderde app/api/send-email/route.ts).
 * Gebruikt dezelfde geometrie
 * (schroefposities/-marges) en dezelfde automatische tekstgrootte als de
 * live preview in de configurator (components/configurator/ProductPreview.tsx),
 * via lib/configuration/plate-visual.ts en lib/configuration/text-fit.ts,
 * zodat de klant in de e-mail exact ziet wat hij/zij in de configurator
 * heeft samengesteld.
 *
 * Het lettertype wordt bij elke aanroep live bij Google Fonts opgehaald
 * (zie lib/email/google-fonts.ts) — dat vereist dat de server (Vercel)
 * internettoegang heeft, wat in productie het geval is. Lukt het ophalen
 * onverwacht niet (bv. Google Fonts tijdelijk onbereikbaar), dan valt de
 * afbeelding terug op het standaardlettertype van de renderer in plaats van
 * de hele afbeelding te laten mislukken — vorm, kleur, tekst, tekstgrootte
 * en schroefposities blijven dan alsnog kloppen, alleen het lettertype
 * wijkt in dat uitzonderingsgeval af.
 */
export async function renderPlatePreviewPng(
  input: PlatePreviewImageInput
): Promise<Buffer> {
  const {
    isOval,
    isCurved: isCurvedInput,
    isFramed,
    widthMm,
    heightMm,
    colorHex,
    printColorHex,
    earColorHex,
    plateColorHex,
    numberFontId,
    line1FontId,
    line2FontId,
    numberText,
    line1Text,
    line2Text,
    numberPosition,
  } = input;

  // shapeKind is de eigenlijke bron van waarheid (zie PlatePreviewImageInput
  // hierboven) — als een aanroeper 'm (nog) niet meegeeft, afgeleid uit het
  // bestaande `isOval` (achterwaartse compatibiliteit, exact het gedrag van
  // vóór 9-9-2026).
  const shapeKind = input.shapeKind ?? (isOval ? "oval" : "rect");
  const isEars = shapeKind === "ears";
  // Kleur van het middenvlak/oren bij een "oren"-bordje — valt terug op
  // colorHex (zie de toelichting bij PlatePreviewImageInput) als de
  // aanroeper de 2 losse kleuren nog niet doorgeeft.
  const plateFillHex = isEars ? plateColorHex ?? colorHex : colorHex;
  const earFillHex = isEars ? earColorHex ?? colorHex : colorHex;
  // Dun zwart lijntje om het kader/de oren heen bij een (bijna) witte
  // oren-kleur — zelfde reden en aanpak als in ProductPreview.tsx (zonder
  // dat lijntje vallen de oren tegen CANVAS_BG, ook een lichte kleur, weg).
  const earNeedsOutline = isEars && getContrastTextColor(earFillHex) === "#1a1a1a";

  const ratio = widthMm / heightMm;
  const plateWidthPx = PLATE_PX_WIDTH;
  const plateHeightPx = Math.round(PLATE_PX_WIDTH / ratio);
  const pxPerMm = plateWidthPx / widthMm;

  // Tekstkleur (huisnummer + eventuele tekstregels): sinds 16-9-2026 (net
  // als in ProductPreview.tsx) de daadwerkelijk gekozen "Opdruk kleur" zelf,
  // i.p.v. automatisch berekend contrast met de achtergrond — bij een
  // "oren"-bordje is dat earFillHex (geldt daar ook al voor de oren zelf),
  // bij "rect"/"oval" printColorHex. Ontbreekt printColorHex (oude
  // aanroeper), dan valt dit terug op het oude contrast-gedrag.
  const textColor = isEars
    ? earFillHex
    : printColorHex ?? getContrastTextColor(plateFillHex);
  const screwPositions = isEars ? [] : getScrewPositions(isOval, widthMm, heightMm);
  const screwRadiusPx = getScrewRadiusMm(widthMm, heightMm) * pxPerMm;

  // Net als in ProductPreview.tsx (9-9-2026): de "gewelfd"-glansoverlay
  // hoort niet bij de "oren"-vormen (die kennen geen vlak/gewelfd-begrip) —
  // ongeacht wat de aanroeper voor `isCurved` meegeeft, hier altijd `false`
  // voor shapeKind "ears".
  const isCurved = isEars ? false : isCurvedInput;

  // Geometrie van het middenvlak + oren/hoekgaten (alleen bij shapeKind
  // "ears") — dezelfde functie als de live preview (ProductPreview.tsx),
  // zie lib/configuration/plate-visual.ts. `input.earsStyle` MOET gezet
  // zijn als shapeKind "ears" is (de aanroeper bepaalt welke van de 3
  // varianten dit is); zonder geldige earsStyle wordt er, defensief, geen
  // oren-tekening gemaakt (dan blijft het bordje leeg i.p.v. te crashen —
  // zie de aanroeper voor hoe earsStyle wordt meegegeven).
  const earsGeometry =
    isEars && input.earsStyle
      ? getEarsGeometry(input.earsStyle, widthMm, heightMm)
      : null;

  const hasLine1 = Boolean(line1Text && line1Text.length > 0);
  const hasLine2 = Boolean(line2Text && line2Text.length > 0);

  // Vierde argument (hasFrame): als het optionele kader aan staat, houdt
  // getScrewClearanceMarginsMm er ook rekening mee dat de tekst niet krap
  // tegen de kaderlijn aan mag komen (29-8-2026).
  //
  // "Oren"-vormen: zelfde aanpak als ProductPreview.tsx — de tekst wordt
  // gecentreerd in het (smallere/lagere) middenvlak, niet in het volledige
  // widthMm×heightMm-canvas. Bij alle 3 stijlen zitten de bevestigingsgaten
  // IN het kader eromheen, dus altijd BUITEN het middenvlak (zie
  // getEarsGeometry) — er is dan geen aparte schroef-marge nodig,
  // computeAutoFit's eigen basismarge volstaat voor alle 3.
  let fitWidthMm = widthMm;
  let fitHeightMm = heightMm;
  let minMarginXMm = 0;
  let minMarginYMm = 0;
  let autoFitNumberFontId: string = numberFontId;

  if (isEars && earsGeometry) {
    fitWidthMm = earsGeometry.innerRect.widthMm;
    fitHeightMm = earsGeometry.innerRect.heightMm;
    autoFitNumberFontId = EARS_AUTOFIT_FONT_KEY;
    // "vier-hoeken" gebruikte hier tot 12-9-2026 ook
    // getScrewClearanceMarginsMm — verwijderd om dezelfde reden als in
    // ProductPreview.tsx (zie de toelichting daar): dat telde de
    // schroefmarge dubbel op (eerst al verwerkt in de kaderdikte/
    // innerRect, dan nogmaals hier), waardoor het cijfer nodeloos klein
    // werd. Bij "vier-hoeken" zitten de gaten, net als bij
    // "horizontaal"/"verticaal", altijd al BUITEN het middenvlak —
    // computeAutoFit's eigen basismarge volstaat voor alle 3 stijlen.
  } else {
    const margins = getScrewClearanceMarginsMm(isOval, widthMm, heightMm, isFramed);
    minMarginXMm = margins.minMarginXMm;
    minMarginYMm = margins.minMarginYMm;
  }

  const fitInput: Parameters<typeof computeAutoFit>[0] = {
    widthMm: fitWidthMm,
    heightMm: fitHeightMm,
    numberChars: visualCharCount(numberText),
    line1Chars: hasLine1 ? visualCharCount(line1Text as string) : null,
    line2Chars: hasLine2 ? visualCharCount(line2Text as string) : null,
    minMarginXMm,
    minMarginYMm,
    // Kleinere basismarge voor de 3 "oren"-vormen, zie EARS_TEXT_MARGIN_RATIO
    // (plate-visual.ts) en dezelfde toelichting in ProductPreview.tsx.
    ...(isEars ? { baseMarginRatio: EARS_TEXT_MARGIN_RATIO } : {}),
    numberFontId: autoFitNumberFontId,
    line1FontId,
    line2FontId,
    // Gemeten tekstbreedtes (23-11-2026). Voor de "oren"-vormen sinds
    // 2-12-2026 de breedte met de smalle cijfers van Oud Hollands Klassiek,
    // precies zoals in de live preview (ProductPreview.tsx).
    ...(isEars
      ? { numberWidthEm: measureEarsNumberWidthEm(numberText) }
      : {
          numberWidthEm: measureTextWidthEm(numberText, numberFontId, true),
          line1WidthEm: hasLine1 ? measureTextWidthEm(line1Text as string, line1FontId) : null,
          line2WidthEm: hasLine2 ? measureTextWidthEm(line2Text as string, line2FontId) : null,
        }),
  };
  const fit = computeAutoFit(fitInput);
  // Oren-vormen: verticale uitrekking van het huisnummer als de breedte de
  // beperking is — zelfde als de live preview (earsStretchFactor).
  const earsStretch = isEars
    ? earsStretchFactor(
        fit.numberSizeMm,
        computeAutoFit({ ...fitInput, numberWidthEm: 0.3 }).numberSizeMm
      )
    : 1;

  // Ovaal bord zonder extra regels: eigen berekening die het hele
  // letterbeeld binnen de kaderellips houdt (23-11-2026), zie
  // computeOvalNumberSizeMm in plate-visual.ts — zelfde als de live preview.
  const numberSizePx =
    shapeKind === "oval" && !hasLine1 && !hasLine2
      ? computeOvalNumberSizeMm(widthMm, heightMm, numberText, numberFontId) * pxPerMm
      : fit.numberSizeMm * pxPerMm;
  const line1SizePx = fit.line1SizeMm ? fit.line1SizeMm * pxPerMm : 0;
  const line2SizePx = fit.line2SizeMm ? fit.line2SizeMm * pxPerMm : 0;

  // Lettertypes ophalen bij Google Fonts (zie FONT_CONFIG_BY_ID hierboven)
  // — 1 keer per UNIEK lettertype-id, ook als bv. huisnummer en tekstregel
  // 1 hetzelfde lettertype hebben. Lukt het ophalen voor een lettertype
  // niet, dan valt ALLEEN dat tekstveld terug op het standaardlettertype
  // van de renderer, de rest van de afbeelding blijft gewoon kloppen — zie
  // de toelichting bovenaan dit bestand.
  //
  // Bij shapeKind "ears" is er bewust GEEN door de klant kiesbaar
  // lettertype (vaste typografie) — maar dat vaste lettertype IS zelf wel
  // een Google Font (Bodoni Moda, zie EARS_NUMBER_FONT_STACK in
  // plate-visual.ts en FONT_CONFIG_BY_ID.bodoni hierboven), dus die moet
  // hier alsnog opgehaald worden (12-9-2026: hiervoor gebeurde dat expres
  // niet, met als onbedoeld gevolg dat de e-mailafbeelding terugviel op
  // Satori's eigen standaardlettertype i.p.v. Bodoni Moda). Die 3 vormen
  // hebben zelf geen tekstregels, dus hasLine1/hasLine2 zijn voor hen
  // altijd false — vandaar de aparte `isEars`-tak hieronder i.p.v. gewoon
  // numberFontId toe te voegen aan de normale lijst.
  const uniqueFontIds = isEars
    ? ["bodoni"]
    : Array.from(
        new Set(
          [numberFontId, hasLine1 ? line1FontId : null, hasLine2 ? line2FontId : null].filter(
            (id): id is string => Boolean(id)
          )
        )
      );

  const fonts: {
    name: string;
    data: ArrayBuffer;
    weight: SatoriFontWeight;
    style: "normal";
  }[] = [];
  const resolvedByFontId = new Map<
    string,
    { fontFamily: string; fontWeight: SatoriFontWeight }
  >();

  for (const id of uniqueFontIds) {
    const fontConfig = FONT_CONFIG_BY_ID[id];
    if (!fontConfig) continue;
    try {
      const data = await loadGoogleFont(fontConfig.googleFamily, fontConfig.weight);
      fonts.push({
        name: fontConfig.googleFamily,
        data,
        weight: fontConfig.weight,
        style: "normal",
      });
      resolvedByFontId.set(id, {
        fontFamily: fontConfig.googleFamily,
        fontWeight: fontConfig.weight,
      });
    } catch (fontError) {
      console.error(
        `Ophalen van lettertype "${fontConfig.googleFamily}" voor de e-mailafbeelding is mislukt, dat tekstveld valt terug op het standaardlettertype:`,
        fontError instanceof Error ? fontError.message : fontError
      );
    }
  }

  // 2-12-2026: de CIJFERS op de 3 "oren"-vormen staan, net als in de live
  // preview, in "Oud Hollands Klassiek 2.0" (ingebakken .ttf, zie
  // lib/email/fonts-oud-hollands-klassiek.ts). Letters blijven Bodoni Moda
  // (hierboven opgehaald). Geregistreerd op gewicht 700 omdat de oren-
  // regel op 700 getekend wordt; het bestand zelf heeft maar 1 gewicht.
  let earsDigitFontFamily: string | undefined;
  if (isEars) {
    try {
      const buf = Buffer.from(OUD_HOLLANDS_KLASSIEK_TTF_BASE64, "base64");
      fonts.push({
        name: EARS_DIGIT_FONT_NAME,
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        weight: 700,
        style: "normal",
      });
      earsDigitFontFamily = EARS_DIGIT_FONT_NAME;
    } catch (fontError) {
      console.error(
        "Laden van Oud Hollands Klassiek voor de e-mailafbeelding is mislukt, cijfers vallen terug op Bodoni Moda:",
        fontError instanceof Error ? fontError.message : fontError
      );
    }
  }

  // Letters op de oren-vormen expliciet in Bodoni Moda (niet geërfd), zodat
  // de renderer elk stukje met het juiste lettertype meet en tekent.
  const earsLetterFontFamily = isEars
    ? resolvedByFontId.get("bodoni")?.fontFamily
    : undefined;

  function resolveFont(id: string | null | undefined) {
    if (!id) return { fontFamily: undefined, fontWeight: FALLBACK_FONT_WEIGHT };
    const resolved = resolvedByFontId.get(id);
    return resolved
      ? { fontFamily: resolved.fontFamily, fontWeight: resolved.fontWeight }
      : { fontFamily: undefined, fontWeight: FALLBACK_FONT_WEIGHT };
  }

  function gapRatioFor(id: string | null | undefined): number {
    return id != null && id in LINE_GAP_RATIO_BY_FONT
      ? LINE_GAP_RATIO_BY_FONT[id]
      : DEFAULT_LINE_GAP_RATIO;
  }

  type Line = {
    text: string;
    sizePx: number;
    fontFamily: string | undefined;
    fontWeight: SatoriFontWeight;
    // Regelafstand BOVEN deze regel — hoort bij het lettertype van de
    // regel ERBOVEN, zie de toelichting bij dezelfde aanpak in
    // ProductPreview.tsx.
    gapRatio: number;
  };
  // (2-12-2026: de CIJFERS op de oren-vormen worden hieronder, per segment,
  // in Oud Hollands Klassiek getekend — zie earsDigitFontFamily; deze
  // regel-instelling geldt daar nog voor de letters.)
  // Bij shapeKind "ears" altijd de vaste typografie (Bodoni Moda, zie
  // EARS_NUMBER_FONT_STACK in plate-visual.ts) i.p.v. een door de klant
  // gekozen lettertype — maar WEL via resolveFont("bodoni") opgehaald (zie
  // uniqueFontIds hierboven), want Satori kan niet overweg met de
  // CSS-custom-property-syntax van EARS_NUMBER_FONT_STACK
  // ("var(--font-bodoni), Georgia, serif") — dat werkt alleen in de
  // browser (ProductPreview.tsx). EARS_NUMBER_FONT_WEIGHT (700) komt
  // toevallig overeen met FONT_CONFIG_BY_ID.bodoni.weight, maar we nemen
  // hier bewust het gewicht dat ook daadwerkelijk is opgehaald.
  const numberLine: Line = isEars
    ? {
        text: numberText,
        sizePx: numberSizePx,
        ...resolveFont("bodoni"),
        gapRatio: gapRatioFor(EARS_AUTOFIT_FONT_KEY),
      }
    : {
        text: numberText,
        sizePx: numberSizePx,
        ...resolveFont(numberFontId),
        gapRatio: gapRatioFor(numberFontId),
      };
  const line1: Line | null = hasLine1
    ? {
        text: line1Text as string,
        sizePx: line1SizePx,
        ...resolveFont(line1FontId),
        gapRatio: gapRatioFor(line1FontId),
      }
    : null;
  const line2: Line | null = hasLine2
    ? {
        text: line2Text as string,
        sizePx: line2SizePx,
        ...resolveFont(line2FontId),
        gapRatio: gapRatioFor(line2FontId),
      }
    : null;

  const extraLineCount = (hasLine1 ? 1 : 0) + (hasLine2 ? 1 : 0);
  let orderedLines: Line[];
  if (extraLineCount === 0) {
    orderedLines = [numberLine];
  } else if (extraLineCount === 1) {
    orderedLines =
      numberPosition === "end"
        ? [line1 as Line, numberLine]
        : [numberLine, line1 as Line];
  } else if (numberPosition === "middle") {
    orderedLines = [line1 as Line, numberLine, line2 as Line];
  } else if (numberPosition === "end") {
    orderedLines = [line1 as Line, line2 as Line, numberLine];
  } else {
    orderedLines = [numberLine, line1 as Line, line2 as Line];
  }

  const plateBorderRadius = isOval ? "50%" : Math.round(plateWidthPx * 0.04);
  const canvasWidth = plateWidthPx + CANVAS_PAD_PX * 2;
  const canvasHeight = plateHeightPx + CANVAS_PAD_PX * 2;

  const response = new ImageResponse(
    (
      <div
        style={{
          width: canvasWidth,
          height: canvasHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: CANVAS_BG,
        }}
      >
        <div
          style={{
            position: "relative",
            display: "flex",
            width: plateWidthPx,
            height: plateHeightPx,
            alignItems: "center",
            justifyContent: "center",
            // Bij shapeKind "ears" komt de kleur NIET van deze ene
            // achtergrond (er zijn 2 losse kleuren, oren + vlak) maar van de
            // overlay-SVG hieronder (mainRect + oor-paden) — deze
            // achtergrond blijft dan transparant, zodat CANVAS_BG er "achter
            // vandaan" zichtbaar blijft op de plekken waar geen middenvlak/
            // oor getekend wordt (bv. de hoeken van het canvas bij
            // "horizontaal"/"verticaal", zie getEarsGeometry).
            backgroundColor: isEars ? "transparent" : plateFillHex,
            borderRadius: plateBorderRadius,
          }}
        >
          {isEars && earsGeometry && (
            // "Oren"-vormen: doorlopend kader (earFillHex, incl. de puntige
            // oren bij "horizontaal"/"verticaal") + middenvlak (plateFillHex)
            // erbovenop, getekend met dezelfde getEarsGeometry-functie en
            // dus dezelfde geometrie als de live preview
            // (components/configurator/ProductPreview.tsx) — zie
            // lib/configuration/plate-visual.ts.
            <svg
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: plateWidthPx,
                height: plateHeightPx,
              }}
              viewBox={`0 0 ${widthMm} ${heightMm}`}
            >
              <path
                d={earsGeometry.framePath}
                fillRule="evenodd"
                fill={earFillHex}
                stroke={earNeedsOutline ? "#1a1a1a" : "none"}
                strokeWidth={earNeedsOutline ? Math.min(widthMm, heightMm) * 0.008 : 0}
              />
              {/* De 4 uitstekende hoekblokjes van "vier-hoeken" (toegevoegd
                  17-9-2026) — zelfde tekenvolgorde/reden als de live preview
                  (ProductPreview.tsx), zie de toelichting bij `cornerTabs` in
                  lib/configuration/plate-visual.ts. Leeg bij
                  "horizontaal"/"verticaal". */}
              {earsGeometry.cornerTabs.map((tab, index) => (
                <rect
                  key={`tab-${index}`}
                  x={tab.xMm}
                  y={tab.yMm}
                  width={tab.widthMm}
                  height={tab.heightMm}
                  rx={tab.radiusMm}
                  fill={earFillHex}
                  stroke={earNeedsOutline ? "#1a1a1a" : "none"}
                  // Lijndikte t.o.v. het blokje zelf i.p.v. het hele bordje —
                  // zelfde fix/toelichting als ProductPreview.tsx (17-9-2026).
                  strokeWidth={earNeedsOutline ? tab.widthMm * 0.07 : 0}
                />
              ))}
              <rect
                x={earsGeometry.innerRect.xMm}
                y={earsGeometry.innerRect.yMm}
                width={earsGeometry.innerRect.widthMm}
                height={earsGeometry.innerRect.heightMm}
                rx={earsGeometry.innerRect.radiusMm}
                fill={plateFillHex}
              />
            </svg>
          )}

          {screwPositions.map(([xr, yr], index) => (
            <div
              key={index}
              style={{
                position: "absolute",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                left: plateWidthPx * xr - screwRadiusPx,
                top: plateHeightPx * yr - screwRadiusPx,
                width: screwRadiusPx * 2,
                height: screwRadiusPx * 2,
                borderRadius: "50%",
                backgroundColor: "#8f8f8f",
              }}
            >
              <div
                style={{
                  display: "flex",
                  width: screwRadiusPx * 1.1,
                  height: screwRadiusPx * 1.1,
                  borderRadius: "50%",
                  backgroundColor: "#c9c9c9",
                }}
              />
            </div>
          ))}

          {isEars &&
            earsGeometry &&
            earsGeometry.holes.map((hole, index) => {
              const holeRadiusPx = hole.radiusMm * pxPerMm;
              if (hole.style === "plain") {
                // Kaal, schroefloos ophangoog — hoort bij "horizontaal"/
                // "verticaal" (op de aangeleverde productfoto's zijn dat
                // lege gaten, geen zichtbare schroeven).
                return (
                  <div
                    key={index}
                    style={{
                      position: "absolute",
                      left: hole.xMm * pxPerMm - holeRadiusPx,
                      top: hole.yMm * pxPerMm - holeRadiusPx,
                      width: holeRadiusPx * 2,
                      height: holeRadiusPx * 2,
                      borderRadius: "50%",
                      backgroundColor: "#2b2b2b",
                    }}
                  />
                );
              }
              return (
                <div
                  key={index}
                  style={{
                    position: "absolute",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    left: hole.xMm * pxPerMm - holeRadiusPx,
                    top: hole.yMm * pxPerMm - holeRadiusPx,
                    width: holeRadiusPx * 2,
                    height: holeRadiusPx * 2,
                    borderRadius: "50%",
                    backgroundColor: "#8f8f8f",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      width: holeRadiusPx * 1.1,
                      height: holeRadiusPx * 1.1,
                      borderRadius: "50%",
                      backgroundColor: "#c9c9c9",
                    }}
                  />
                </div>
              );
            })}

          {isFramed && !isEars && (
            <svg
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: plateWidthPx,
                height: plateHeightPx,
              }}
              viewBox={`0 0 ${widthMm} ${heightMm}`}
            >
              <path
                d={
                  isOval
                    ? getOvalFrameBorderPath(widthMm, heightMm)
                    : getFrameBorderPath(widthMm, heightMm)
                }
                fill="none"
                stroke={textColor}
                strokeWidth={Math.min(widthMm, heightMm) * FRAME_STROKE_WIDTH_RATIO}
              />
            </svg>
          )}

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {orderedLines.map((line, index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  // Letters achter het huisnummer (bv. de "A" in "12A")
                  // worden, net als in de live preview (ProductPreview.tsx),
                  // kleiner en met hun bovenkant uitgelijnd getoond
                  // (superscript) — zuiver presentatie, zie
                  // splitHouseNumberSegments/HOUSE_NUMBER_SUPERSCRIPT_RATIO
                  // in plate-visual.ts. Alleen de huisnummer-regel splitst
                  // ooit in meerdere segmenten; line1/line2 blijven altijd 1
                  // stuk platte tekst. Satori (next/og) heeft geen
                  // vertical-align, vandaar deze flex-aanpak i.p.v. de
                  // eenvoudigere CSS die in een gewone browser zou volstaan.
                  alignItems: "flex-start",
                  ...(line === numberLine && isEars && earsStretch > 1
                    ? {
                        // Satori negeert transformOrigin en rekt uit vanuit
                        // het midden van de regel-box; de cijfers zitten
                        // daar niet precies in het midden. Gemeten
                        // (2-12-2026): midden van de cijfers ligt 0,127 em
                        // (alleen cijfers) of 0,047 em (met letters) onder
                        // het box-midden — met translateY gecompenseerd,
                        // zodat de uitgerekte cijfers precies midden in
                        // het vlak staan.
                        transform: `translateY(${
                          -earsStretch *
                          line.sizePx *
                          (/[^0-9]/.test(line.text) ? 0.047 : 0.127)
                        }px) scaleY(${earsStretch})`,
                      }
                    : {}),
                  marginTop:
                    index === 0
                      ? 0
                      : orderedLines[index - 1].sizePx * orderedLines[index - 1].gapRatio,
                  fontSize: line.sizePx,
                  fontFamily: line.fontFamily,
                  fontWeight: line.fontWeight,
                  lineHeight: 1,
                  color: textColor,
                  // Zelfde reden als in ProductPreview.tsx (de live preview,
                  // 28-8-2026): de auto-fit-berekening is een inschatting,
                  // geen exacte lettertypemeting — whiteSpace "nowrap"
                  // voorkomt dat een tekstregel in de e-mailafbeelding ooit
                  // over 2 regels uiteenvalt.
                  whiteSpace: "nowrap",
                }}
              >
                {line === numberLine
                  ? splitHouseNumberSegments(line.text).map((segment, segIndex) =>
                      segment.isLetters ? (
                        <div
                          key={segIndex}
                          style={{
                            display: "flex",
                            // Oren-vormen: grotere letters (EARS_LETTER_RATIO,
                            // 2-12-2026), zelfde als de live preview.
                            fontSize:
                              line.sizePx *
                              (isEars ? EARS_LETTER_RATIO : HOUSE_NUMBER_SUPERSCRIPT_RATIO),
                            // Oren-vormen: bovenkant van de letter gelijk
                            // met de bovenkant van de cijfers, net als de
                            // live preview. De e-mailrenderer (Satori) kent
                            // geen basislijn-uitlijning; daarom hier een
                            // gemeten correctie t.o.v. "flex-start"
                            // (2-12-2026, zie EARS_LETTER_SHIFT_UP_EM).
                            ...(isEars && earsLetterFontFamily
                              ? {
                                  fontFamily: earsLetterFontFamily,
                                  marginTop: -line.sizePx * EARS_LETTER_SHIFT_UP_EM,
                                  marginLeft: -line.sizePx * EARS_LETTER_PULL_LEFT_EM,
                                }
                              : {}),
                          }}
                        >
                          {segment.text}
                        </div>
                      ) : (
                        <div
                          key={segIndex}
                          style={{
                            display: "flex",
                            // Oren-vormen: cijfers in Oud Hollands Klassiek.
                            ...(isEars && earsDigitFontFamily
                              ? { fontFamily: earsDigitFontFamily }
                              : {}),
                          }}
                        >
                          {segment.text}
                        </div>
                      )
                    )
                  : line.text}
              </div>
            ))}
          </div>

          {isCurved && (
            <div
              style={{
                position: "absolute",
                display: "flex",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                borderRadius: plateBorderRadius,
                backgroundImage:
                  "linear-gradient(135deg, rgba(255,255,255,0.35), rgba(255,255,255,0) 45%)",
              }}
            />
          )}
        </div>
      </div>
    ),
    {
      width: canvasWidth,
      height: canvasHeight,
      fonts,
    }
  );

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
