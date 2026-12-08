"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useConfigurator } from "@/lib/configuration/ConfiguratorContext";
import { useFontPreview } from "@/lib/configuration/FontPreviewContext";
import { usePricingData } from "@/lib/configuration/PricingDataContext";
import {
  productShapes,
  productColors,
  productFonts,
  productSizes as staticProductSizes,
} from "@/config/product-options";
import { isEarsShape, getEarsColorOptions } from "@/lib/configuration/shape-helpers";
import { colorWithRal } from "@/lib/configuration/colorWithRal";
import { computeAutoFit, visualCharCount } from "@/lib/configuration/text-fit";
import {
  calculatePrice,
  formatPriceCents,
  shippingForQuantity,
  totalCentsForQuantity,
} from "@/lib/configuration/pricing";
import { buildPriceLines, productPriceCents } from "@/lib/configuration/priceLines";
import {
  DEFAULT_OVAL_RATIO,
  DEFAULT_LINE_GAP_RATIO,
  DEFAULT_FONT_WEIGHT,
  EARS_AUTOFIT_FONT_KEY,
  EARS_NUMBER_FONT_STACK,
  EARS_NUMBER_FONT_WEIGHT,
  EARS_TEXT_MARGIN_RATIO,
  FONT_WEIGHT_BY_ID,
  FRAME_STROKE_WIDTH_RATIO,
  LINE_GAP_RATIO_BY_FONT,
  getContrastTextColor,
  getEarsGeometry,
  getEarsStyleForShapeId,
  getFrameBorderPath,
  getOvalFrameBorderPath,
  getScrewClearanceMarginsMm,
  computeOvalNumberSizeMm,
  measureTextWidthEm,
  measureEars22NumberWidthEm,
  earsStretchFactor,
  EARS_STRETCH_ORIGIN,
  getScrewPositions,
  getScrewRadiusMm,
  splitHouseNumberSegments,
  HOUSE_NUMBER_SUPERSCRIPT_RATIO,
  type EarsGeometry,
} from "@/lib/configuration/plate-visual";

const PREVIEW_WIDTH_PX = 260;

export function ProductPreview() {
  const { selection, quantity } = useConfigurator();
  const { override } = useFontPreview();
  const pricingData = usePricingData();
  const plateRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  // Werkelijk gerenderde breedte (in px) van het bordje-vlak zelf
  // (plateRef) — 13-9-2026, bugfix. De letterschaal hieronder (pxPerMm)
  // ging er lange tijd van uit dat het vlak altijd precies PREVIEW_WIDTH_PX
  // (260px) breed is, maar plateRef heeft geen vaste breedte: op een smaller
  // scherm/layout is het in werkelijkheid smaller. Met de vaste aanname werd
  // de tekst dan te groot berekend — met name bij één cijfer (bv. "1"), waar
  // het lettertype toch al op de maximale hoogte uitkomt — waardoor de tekst
  // over de rand van het (flex-)vlak heen liep. Een element met
  // `aspectRatio` mag van CSS zelf hoger worden dan de verhouding voorschrijft
  // zodra de inhoud niet past (min-height:auto), dus het HELE vlak werd
  // daardoor zichtbaar niet-vierkant/niet in de juiste verhouding — ook al is
  // de onderliggende mm-geometrie (getEarsGeometry/toSquareRect) wél exact
  // vierkant. Met de écht gemeten breedte hieronder klopt de letterschaal
  // altijd met het werkelijke vlak, dus loopt de tekst nooit meer over en
  // blijft de verhouding intact.
  const [measuredPlateWidthPx, setMeasuredPlateWidthPx] = useState(PREVIEW_WIDTH_PX);

  useLayoutEffect(() => {
    const plate = plateRef.current;
    if (!plate) return;
    const updateWidth = () => {
      const width = plate.getBoundingClientRect().width;
      if (width > 0) setMeasuredPlateWidthPx(width);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(plate);
    return () => observer.disconnect();
  }, []);

  // Zolang iemand met de muis boven een lettertype-optie in de dropdown
  // hangt (zie TextInput.tsx/FontPreviewContext.tsx), toont de preview
  // alvast dát lettertype voor het betreffende veld — zonder de echte
  // configurator-keuze aan te passen. Weg met de muis (of geklikt) → terug
  // naar de daadwerkelijk gekozen lettertypes hieronder.
  const previewNumberFontId =
    override?.field === "numberFontId" ? override.fontId : selection.numberFontId;
  const previewLine1FontId =
    override?.field === "line1FontId" ? override.fontId : selection.line1FontId;
  const previewLine2FontId =
    override?.field === "line2FontId" ? override.fontId : selection.line2FontId;

  const shape = productShapes.find((s) => s.id === selection.shapeId);
  const color = productColors.find((c) => c.id === selection.colorId);
  // printColor ("Opdruk kleur", toegevoegd 16-9-2026): kleur van het
  // huisnummer + eventuele tekstregels bij colorMode "single"-vormen — zie
  // de toelichting bij `textColor` hieronder.
  const printColor = productColors.find((c) => c.id === selection.printColorId);
  const size = pricingData.productSizes.find((s) => s.id === selection.sizeId);
  const price = calculatePrice(selection, pricingData);

  // "Oren"-vormen (colorMode "ears-and-plate", toegevoegd 9-9-2026) — zie
  // lib/configuration/shape-helpers.ts en lib/configuration/plate-visual.ts.
  // earColor/plateColor blijven `undefined` zolang de klant nog niets
  // gekozen heeft (bewust geen vooraf geselecteerde kleur, zie
  // ColorSelector.tsx) — de tekening hieronder valt in dat geval terug op
  // een neutrale placeholderkleur, net als de bestaande enkelvoudige
  // kleurkeuze dat al deed (`color?.hex ?? "hsl(var(--secondary))"`).
  const earsShape = isEarsShape(shape);
  const earsStyle = getEarsStyleForShapeId(shape?.id);
  const earColor = earsShape
    ? getEarsColorOptions().find((c) => c.id === selection.earColorId)
    : undefined;
  const plateColor = earsShape
    ? getEarsColorOptions().find((c) => c.id === selection.plateColorId)
    : undefined;
  // Zolang er nog geen (live-opgehaalde) maat gevonden is — voor de
  // "oren"-vormen zou dat alleen heel kort na het kiezen van de vorm kunnen
  // gebeuren, ze hebben immers maar 1 vaste maat die de reducer meteen zet,
  // zie ConfiguratorContext.tsx — valt de tekening terug op diezelfde vaste
  // maat uit de statische configuratie (niet de live-opgehaalde prijsdata),
  // puur om nooit met een verkeerde (bijv. vierkante) placeholderverhouding
  // te hoeven tekenen.
  const fallbackEarsSize =
    earsShape && shape
      ? staticProductSizes.find((s) => s.shapeId === shape.id)
      : undefined;

  // Sinds 28-8-2026 heeft elk tekstveld zijn eigen lettertype (op verzoek
  // van Christiaan — de losse stap "Lettertype" is vervallen, dat wordt nu
  // in stap 5 ("Tekst") per veld gekozen, zie TextInput.tsx). Zolang de
  // klant voor een veld nog niets gekozen heeft (bv. op een eerdere stap,
  // vóórdat stap 5 bereikt is, of simpelweg nog niet aangeklikt), valt de
  // preview terug op "Bodoni" als placeholder (op verzoek van Christiaan,
  // 29-8-2026 — was eerst "Times", daarvoor, vóór de introductie van
  // per-veld lettertypes, de inmiddels verwijderde "Modern"-placeholder).
  const previewFallbackFont = productFonts.find((f) => f.id === "bodoni");
  const numberFont =
    productFonts.find((f) => f.id === previewNumberFontId) ??
    previewFallbackFont;
  const line1Font =
    productFonts.find((f) => f.id === previewLine1FontId) ??
    previewFallbackFont;
  const line2Font =
    productFonts.find((f) => f.id === previewLine2FontId) ??
    previewFallbackFont;

  const isOval = shape?.id === "ovaal";
  const fallbackFontFamily = "var(--font-fraunces), Georgia, serif";
  // Vaste typografie voor de "oren"-vormen (geen lettertypekeuze, zie
  // EARS_NUMBER_FONT_STACK in plate-visual.ts) — overschrijft de
  // klant-gekozen/placeholder-lettertypes hieronder voor die 3 vormen.
  const numberFontFamily = earsShape
    ? EARS_NUMBER_FONT_STACK
    : numberFont?.cssFamily ?? fallbackFontFamily;
  const line1FontFamily = line1Font?.cssFamily ?? fallbackFontFamily;
  const line2FontFamily = line2Font?.cssFamily ?? fallbackFontFamily;

  const hasLine1 = (shape?.extraLines ?? 0) >= 1;
  const hasLine2 = (shape?.extraLines ?? 0) >= 2;
  // De "gewelfd"-glansoverlay hieronder hoort alleen bij vormen die
  // daadwerkelijk een vlak/gewelfd-keuze kennen (ProductShape.hasFinishChoice).
  // Voor de "oren"-vormen (hasFinishChoice: false) is `selection.finish`
  // altijd `null` — `null !== "vlak"` zou hier zonder deze voorwaarde ten
  // onrechte als "gewelfd" gelezen worden, dus voor die vormen expliciet
  // `false`.
  const isCurved = shape?.hasFinishChoice ? selection.finish !== "vlak" : false;

  // Afmetingen van het bordje (in mm, zoals gekozen bij "Maat"). Nog geen
  // maat gekozen? Dan een neutrale placeholder — voor een ovaal bordje al
  // met de juiste ovale verhouding (zie DEFAULT_OVAL_RATIO hierboven), voor
  // een "oren"-vorm de vaste maat van die vorm (fallbackEarsSize
  // hierboven), voor de andere vormen gewoon 100×100, puur om de preview al
  // iets te laten tonen.
  const plateWidth =
    size?.width ?? fallbackEarsSize?.width ?? (isOval ? 100 * DEFAULT_OVAL_RATIO : 100);
  const plateHeight = size?.height ?? fallbackEarsSize?.height ?? 100;
  const ratio = plateWidth / plateHeight;

  const PLACEHOLDER_FILL = "hsl(var(--secondary))";
  // Bij de "oren"-vormen zijn er 2 losse kleuren (oren + vlak) — de
  // tekstkleur wordt, op verzoek, altijd op basis van de PLAAT-kleur bepaald
  // (niet de oren-kleur), zie getEarsGeometry-toelichting/instructie.
  const plateFill = earsShape
    ? plateColor?.hex ?? PLACEHOLDER_FILL
    : color?.hex ?? PLACEHOLDER_FILL;
  const earFill = earColor?.hex ?? PLACEHOLDER_FILL;
  // Dun zwart lijntje om het kader/de oren heen wanneer de gekozen
  // oren-kleur (bijna) wit is (12-9-2026, verzoek Christiaan): zonder dat
  // lijntje vallen de oren tegen de lichte "mat" achter de preview (zie
  // hieronder) helemaal weg. `getContrastTextColor` (hierboven al gebruikt
  // voor de tekstkleur) geeft toevallig precies deze luminantie-toets: die
  // levert een DONKERE tekstkleur op zodra de achtergrond licht genoeg is
  // — dat hergebruiken we hier dus als "is deze oren-kleur licht?"-check,
  // i.p.v. een aparte lijst met kleur-id's bij te houden die bij een
  // toekomstige nieuwe (bijna) witte kleur weer vergeten zou kunnen worden.
  const earNeedsOutline = earsShape && getContrastTextColor(earFill) === "#1a1a1a";
  // Tekstkleur (huisnummer + eventuele tekstregels): sinds 16-9-2026 (op
  // verzoek van Christiaan) niet langer automatisch berekend op basis van
  // het contrast met de achtergrond, maar de daadwerkelijk gekozen
  // "Opdruk kleur" zelf — bij "oren"-vormen is dat `earColor` (geldt daar
  // ook al voor de oren zelf, zie earFill hierboven), bij de overige vormen
  // het nieuwe `printColor` (ColorSelector.tsx). Nog geen opdrukkleur
  // gekozen? Dan blijft dit `undefined` (net als voorheen), zodat de tekst
  // terugvalt op de gewone (via CSS overgeërfde) tekstkleur.
  const textColor = earsShape ? earColor?.hex : printColor?.hex;
  const earsGeometry: EarsGeometry | null =
    earsShape && earsStyle ? getEarsGeometry(earsStyle, plateWidth, plateHeight) : null;

  const numberText = selection.customText || "12";
  const line1Text = selection.extraLine1 || "Voorbeeldtekst";
  const line2Text = selection.extraLine2 || "Voorbeeldtekst";

  let numberFontSize = 34;
  // Verticale uitrekking van het huisnummer op de oren-vormen (1 = geen).
  let earsStretch = 1;
  let line1FontSize = 14;
  let line2FontSize = 14;

  // De automatische tekstgrootte-berekening liep tot nu toe pas zodra er
  // een echte maat gekozen was (stap 4, "Maat") — daarvóór (bv. op stap 1,
  // "Vorm") stond het voorbeeldcijfer "12" op een vaste, kleine
  // placeholdergrootte (34px). Op verzoek van Christiaan (29-8-2026: "het
  // getal 12 mag ook meteen zo groot zijn zoals die later in de preview
  // komt te staan") loopt deze berekening nu altijd, ook vóórdat een maat
  // gekozen is — met dezelfde placeholder-afmetingen (plateWidth/
  // plateHeight hierboven) die de bordjestekening zelf ook al gebruikt
  // zolang er nog geen maat is. Zodra een echte maat gekozen wordt, geven
  // plateWidth/plateHeight gewoon de echte afmetingen door, dus voor de
  // stappen ná "Maat" verandert er niets.
  {
    // Hoeveel marge er minstens vrij moet blijven zodat de tekst niet over
    // de schroefjes heen loopt — berekend uit de werkelijke positie/grootte
    // van de schroefjes hierboven (screwPositions/screwRadius worden verderop
    // met dezelfde formules bepaald). Rechthoekig bordje: 4 schroefjes in de
    // hoeken, dus zowel horizontaal als verticaal marge nodig. Ovaal bordje:
    // 2 schroefjes op de langste as (dus horizontaal bij een liggende ovaal,
    // verticaal bij een staande) — op de korte as staan ze in het midden,
    // dus daar is geen extra marge nodig (gemeld door Christiaan, 19-8-2026,
    // n.a.v. "88888" op een ovaal bordje dat de gaatjes overschreef).
    // Vierde argument (hasFrame): als het optionele kader aan staat, houdt
    // getScrewClearanceMarginsMm er ook rekening mee dat de tekst niet krap
    // tegen de kaderlijn aan mag komen (29-8-2026).
    //
    // "Oren"-vormen rekenen dit anders uit: de tekst staat gecentreerd in
    // het MIDDENVLAK (earsGeometry.innerRect), niet in het volledige
    // (bredere/hogere) canvas — dat middenvlak is dus smaller/lager dan
    // plateWidth/plateHeight (het kader eromheen, incl. de puntige oren bij
    // "horizontaal"/"verticaal", steekt erbuiten uit). Bij alle 3 stijlen
    // zitten de bevestigingsgaten IN dat kader, dus altijd BUITEN het
    // middenvlak (zie getEarsGeometry) — er is dan geen aparte
    // schroef-marge nodig, computeAutoFit's eigen basismarge (MARGIN_RATIO
    // in text-fit.ts) volstaat voor alle 3.
    let fitWidthMm = plateWidth;
    let fitHeightMm = plateHeight;
    let minMarginXMm = 0;
    let minMarginYMm = 0;
    let autoFitNumberFontId: string | null | undefined = numberFont?.id;

    if (earsShape && earsGeometry) {
      fitWidthMm = earsGeometry.innerRect.widthMm;
      fitHeightMm = earsGeometry.innerRect.heightMm;
      autoFitNumberFontId = EARS_AUTOFIT_FONT_KEY;
      // "vier-hoeken" gebruikte hier tot 12-9-2026 ook
      // getScrewClearanceMarginsMm — dat was fout: die berekent de marge
      // die nodig is om de schroeven vanaf de RAND VAN HET HELE BORDJE vrij
      // te houden, maar computeAutoFit hieronder krijgt al de kleinere
      // innerRect-afmeting (dus al ingesprongen met de volledige
      // kaderdikte, die zelf ook al ruim genoeg is om de schroeven —
      // sinds 12-9-2026 in het kader, niet meer op het vlak, zie
      // getEarsGeometry — vrij te houden). Die twee marges bij elkaar
      // opgeteld maakte het cijfer nodeloos klein (gemeld door Christiaan).
      // Bij "vier-hoeken" zitten de gaten dus, net als bij
      // "horizontaal"/"verticaal", altijd al BUITEN het middenvlak —
      // computeAutoFit's eigen basismarge (MARGIN_RATIO in text-fit.ts)
      // volstaat voor alle 3 stijlen.
    } else {
      const margins = getScrewClearanceMarginsMm(
        isOval,
        plateWidth,
        plateHeight,
        selection.hasFrame
      );
      minMarginXMm = margins.minMarginXMm;
      minMarginYMm = margins.minMarginYMm;
    }

    const fitInput: Parameters<typeof computeAutoFit>[0] = {
      widthMm: fitWidthMm,
      heightMm: fitHeightMm,
      numberChars: visualCharCount(numberText),
      line1Chars: hasLine1 ? visualCharCount(line1Text) : null,
      line2Chars: hasLine2 ? visualCharCount(line2Text) : null,
      minMarginXMm,
      minMarginYMm,
      // Kleinere basismarge voor de 3 "oren"-vormen, zie
      // EARS_TEXT_MARGIN_RATIO (plate-visual.ts) — bij de 4 oorspronkelijke
      // vormen ongewijzigd (blijft de standaard MARGIN_RATIO in
      // text-fit.ts).
      ...(earsShape ? { baseMarginRatio: EARS_TEXT_MARGIN_RATIO } : {}),
      numberFontId: autoFitNumberFontId,
      line1FontId: line1Font?.id,
      line2FontId: line2Font?.id,
      // Gemeten tekstbreedtes (23-11-2026). Voor de "oren"-vormen sinds
      // 2-12-2026 alleen de breedte van het huisnummer, met de smallere
      // cijfers van Oud Hollands Klassiek (zie measureEars22NumberWidthEm in
      // plate-visual.ts) — anders werd het nummer onnodig klein.
      // Sinds 4-12-2026: Oud Hollands Klassiek 2.2, cijfers én letters.
      ...(earsShape
        ? { numberWidthEm: measureEars22NumberWidthEm(numberText) }
        : {
            numberWidthEm: measureTextWidthEm(numberText, numberFont?.id, true),
            line1WidthEm: hasLine1 ? measureTextWidthEm(line1Text, line1Font?.id) : null,
            line2WidthEm: hasLine2 ? measureTextWidthEm(line2Text, line2Font?.id) : null,
          }),
    };
    const fit = computeAutoFit(fitInput);
    // Oren-vormen: hoe groot zou het nummer zijn als alleen de HOOGTE telde?
    // Verschil = ruimte om het nummer verticaal uit te rekken (zie
    // earsStretchFactor in plate-visual.ts).
    if (earsShape) {
      const heightFit = computeAutoFit({ ...fitInput, numberWidthEm: 0.3 });
      earsStretch = earsStretchFactor(fit.numberSizeMm, heightFit.numberSizeMm);
    }
    // pxPerMm zet mm-coördinaten (dezelfde schaal als het middenvlak/de
    // oren, plateWidth) om naar px — op basis van de WERKELIJK gerenderde
    // breedte van het vlak (measuredPlateWidthPx, zie hierboven), niet een
    // vaste aanname. Zo blijft de tekst altijd precies binnen het vlak
    // passen, ongeacht de daadwerkelijke schermbreedte.
    const pxPerMm = measuredPlateWidthPx / plateWidth;
    // Ovaal bord zonder extra regels: eigen berekening die het hele
    // letterbeeld binnen de kaderellips houdt, vrij van de inkepingen rond
    // de schroefjes (23-11-2026) — zie computeOvalNumberSizeMm.
    numberFontSize =
      isOval && !earsShape && !hasLine1 && !hasLine2
        ? computeOvalNumberSizeMm(plateWidth, plateHeight, numberText, numberFont?.id) * pxPerMm
        : fit.numberSizeMm * pxPerMm;
    line1FontSize = fit.line1SizeMm ? fit.line1SizeMm * pxPerMm : line1FontSize;
    line2FontSize = fit.line2SizeMm ? fit.line2SizeMm * pxPerMm : line2FontSize;
  }

  // Regelafstand boven een regel — sinds elk tekstveld een eigen
  // lettertype kan hebben, hoort de regelafstand bóven een regel bij het
  // lettertype van de regel DAARBOVEN (dat lettertype bepaalt hoeveel
  // "lucht" er van nature onder de tekst zit, zie LINE_GAP_RATIO_BY_FONT in
  // plate-visual.ts). Hieronder per node vastgelegd welk lettertype-id
  // erbij hoort, zodat de juiste regelafstand-verhouding gebruikt kan
  // worden bij het samenstellen van de uiteindelijke volgorde hieronder.
  const numberGapRatio = earsShape
    ? LINE_GAP_RATIO_BY_FONT[EARS_AUTOFIT_FONT_KEY] ?? DEFAULT_LINE_GAP_RATIO
    : LINE_GAP_RATIO_BY_FONT[numberFont?.id ?? ""] ?? DEFAULT_LINE_GAP_RATIO;
  const line1GapRatio =
    LINE_GAP_RATIO_BY_FONT[line1Font?.id ?? ""] ?? DEFAULT_LINE_GAP_RATIO;
  const line2GapRatio =
    LINE_GAP_RATIO_BY_FONT[line2Font?.id ?? ""] ?? DEFAULT_LINE_GAP_RATIO;

  // fontWeight: 700 (vet) op preview-tekst — zo lijkt de preview meer op
  // een echt geëmailleerd bordje, waar het nummer altijd dik/opvallend
  // gedrukt is (zie referentiefoto van Christiaan, 19-8-2026). Sinds
  // 31-8-2026 (toevoeging "Commercial Script"/Pinyon Script, dat geen vette
  // variant heeft) niet meer hardcoded 700, maar per lettertype opgezocht
  // via FONT_WEIGHT_BY_ID (plate-visual.ts) — voor alle andere lettertypes
  // blijft dat gewoon 700 (DEFAULT_FONT_WEIGHT), dus geen gedragsverandering
  // daar.
  // whiteSpace: "nowrap" op elke regel: de auto-fit-berekening hierboven
  // schat de tekenbreedte per lettertype in (CHAR_WIDTH_RATIO_BY_FONT in
  // text-fit.ts) — dat is een inschatting, geen exacte lettertypemeting.
  // Op sommige toestellen (met name iPhone/iPad bleek dit, 28-8-2026)
  // rendert eenzelfde lettertype net iets breder dan op een laptop,
  // waardoor een tekstregel zonder deze regel soms over 2 regels
  // uiteenviel in plaats van 1. Met nowrap blijft een regel ALTIJD 1 regel
  // — in het (zeldzame) geval dat de tekst toch iets te breed uitvalt,
  // steekt die dan liever een klein stukje buiten het bordje uit dan dat
  // hij in tweeën splitst.
  // Letters achter het huisnummer (bv. de "A" in "12A") worden sinds
  // 25-9-2026 kleiner en boven uitgelijnd weergegeven (superscript) — zuiver
  // presentatie, zie splitHouseNumberSegments/HOUSE_NUMBER_SUPERSCRIPT_RATIO
  // in plate-visual.ts. Cijfers blijven ongewijzigd op numberFontSize; een
  // huisnummer zonder letters (bv. "12") levert altijd 1 segment op en ziet
  // er dus exact zo uit als voorheen. display:flex/alignItems:flex-start op
  // de buitenste span zorgt ervoor dat het kleinere lettersegment met zijn
  // bovenkant uitlijnt met de bovenkant van de cijfers — dezelfde techniek
  // als in de e-mailafbeelding (plate-preview-image.tsx), zodat beide er
  // hetzelfde uitzien.
  const numberSegments = splitHouseNumberSegments(numberText);
  // Oren-vormen (4-12-2026, Oud Hollands Klassiek 2.2): het huisnummer staat
  // als ÉÉN gewone tekst in het font, precies zoals ingevoerd ("25a", "25A",
  // "007b"). De letters zitten in het font zelf al kleiner en verhoogd, dus
  // hier geen aparte verkleining of verschuiving. fontKerning "normal": de
  // kerning uit het font zorgt dat bij "25a" de 2 en 5 dichter bij elkaar
  // staan en de a meer ruimte krijgt; een losse "25" blijft gelijk.
  const numberNode = earsShape ? (
    <span
      key="number"
      className="leading-none"
      data-testid="ears-number"
      style={{
        fontFamily: numberFontFamily,
        fontSize: `${numberFontSize}px`,
        fontWeight: EARS_NUMBER_FONT_WEIGHT,
        fontKerning: "normal",
        fontVariantLigatures: "none",
        // Zelfde opbouw als vóór 2.2 (flex + één binnen-span), zodat een
        // losse "25" exact gelijk blijft.
        whiteSpace: "pre",
        display: "flex",
        alignItems: "baseline",
        ...(earsStretch > 1
          ? { transform: `scaleY(${earsStretch})`, transformOrigin: EARS_STRETCH_ORIGIN }
          : {}),
      }}
    >
      <span>{numberText}</span>
    </span>
  ) : (
    <span
      key="number"
      className="leading-none"
      style={{
        fontFamily: numberFontFamily,
        fontSize: `${numberFontSize}px`,
        fontWeight: FONT_WEIGHT_BY_ID[numberFont?.id ?? ""] ?? DEFAULT_FONT_WEIGHT,
        whiteSpace: "nowrap",
        display: "flex",
        alignItems: "flex-start",
      }}
    >
      {numberSegments.map((segment, index) =>
        segment.isLetters ? (
          <span key={index} style={{ fontSize: `${HOUSE_NUMBER_SUPERSCRIPT_RATIO}em` }}>
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </span>
  );
  const line1Node = hasLine1 ? (
    <span
      key="line1"
      className="leading-none"
      style={{
        fontFamily: line1FontFamily,
        fontSize: `${line1FontSize}px`,
        fontWeight: FONT_WEIGHT_BY_ID[line1Font?.id ?? ""] ?? DEFAULT_FONT_WEIGHT,
        whiteSpace: "nowrap",
      }}
    >
      {line1Text}
    </span>
  ) : null;
  const line2Node = hasLine2 ? (
    <span
      key="line2"
      className="leading-none"
      style={{
        fontFamily: line2FontFamily,
        fontSize: `${line2FontSize}px`,
        fontWeight: FONT_WEIGHT_BY_ID[line2Font?.id ?? ""] ?? DEFAULT_FONT_WEIGHT,
        whiteSpace: "nowrap",
      }}
    >
      {line2Text}
    </span>
  ) : null;

  const extraLineCount = (hasLine1 ? 1 : 0) + (hasLine2 ? 1 : 0);
  let orderedNodes: (JSX.Element | null)[];
  let orderedSizes: number[];
  // Gapratio per node in de volgorde hieronder — de marge BOVEN een regel
  // gebruikt de gapratio van de regel ERBOVEN (dat lettertype bepaalt hoe
  // veel "lucht" er van nature onder die tekst zit), zie de toelichting bij
  // numberGapRatio/line1GapRatio/line2GapRatio hierboven.
  let orderedGapRatios: number[];
  if (extraLineCount === 0) {
    orderedNodes = [numberNode];
    orderedSizes = [numberFontSize];
    orderedGapRatios = [numberGapRatio];
  } else if (extraLineCount === 1) {
    orderedNodes = selection.numberPosition === "end" ? [line1Node, numberNode] : [numberNode, line1Node];
    orderedSizes =
      selection.numberPosition === "end"
        ? [line1FontSize, numberFontSize]
        : [numberFontSize, line1FontSize];
    orderedGapRatios =
      selection.numberPosition === "end"
        ? [line1GapRatio, numberGapRatio]
        : [numberGapRatio, line1GapRatio];
  } else if (selection.numberPosition === "middle") {
    orderedNodes = [line1Node, numberNode, line2Node];
    orderedSizes = [line1FontSize, numberFontSize, line2FontSize];
    orderedGapRatios = [line1GapRatio, numberGapRatio, line2GapRatio];
  } else if (selection.numberPosition === "end") {
    orderedNodes = [line1Node, line2Node, numberNode];
    orderedSizes = [line1FontSize, line2FontSize, numberFontSize];
    orderedGapRatios = [line1GapRatio, line2GapRatio, numberGapRatio];
  } else {
    orderedNodes = [numberNode, line1Node, line2Node];
    orderedSizes = [numberFontSize, line1FontSize, line2FontSize];
    orderedGapRatios = [numberGapRatio, line1GapRatio, line2GapRatio];
  }

  const nodesWithSpacing = orderedNodes
    .map((node, index) =>
      node
        ? {
            node,
            marginTop:
              index === 0 ? 0 : orderedSizes[index - 1] * orderedGapRatios[index - 1],
          }
        : null
    )
    .filter(Boolean) as { node: JSX.Element; marginTop: number }[];

  useLayoutEffect(() => {
    const plate = plateRef.current;
    const text = textRef.current;
    if (!plate || !text) return;

    text.style.transform = "translateY(0px)";
    const plateRect = plate.getBoundingClientRect();
    const textRect = text.getBoundingClientRect();
    const plateCenterY = plateRect.top + plateRect.height / 2;
    const textCenterY = textRect.top + textRect.height / 2;
    const delta = plateCenterY - textCenterY;
    text.style.transform = `translateY(${delta}px)`;
  });

  // Positie (als verhouding 0–1) en straal van de schroefjes — zie
  // lib/configuration/plate-visual.ts (ook gebruikt voor de
  // voorbeeldafbeelding in de bevestigingsmail, zodat beide weergaves altijd
  // hetzelfde tonen).
  const screwPositions = getScrewPositions(isOval, plateWidth, plateHeight);
  const screwRadius = getScrewRadiusMm(plateWidth, plateHeight);

  return (
    <div className="lg:sticky lg:top-10">
      <p className="mb-3 text-center text-xs uppercase tracking-widest text-muted-foreground lg:text-left">
        Live preview
      </p>

      <div className="mx-auto w-full max-w-[180px] lg:max-w-[260px]">
        {/* Lichte "mat" rond ALLEEN het bordje zelf, bij de 3 "oren"-vormen
            (12-9-2026, feedback Christiaan: tegen het donkere thema van de
            site was nauwelijks te zien waar de preview begon, vooral bij
            een zwart kader/vlak) — dezelfde lichte kleur als kleuroptie
            "Wit" (zie productColors), met wat padding eromheen. Bewust een
            APARTE, kleinere wrapper dan de buitenste hierboven (i.p.v. de
            witte achtergrond op die buitenste te zetten): anders liep de
            witte achtergrond door tot onder de specificatielijst/
            totaalprijs/disclaimer eronder (gemeld door Christiaan,
            12-9-2026) — die horen op de gewone (donkere) paginaondergrond
            te blijven staan, alleen het bordje zelf krijgt de lichte mat.
            De 4 oorspronkelijke vormen vullen hun canvas al vrijwel
            volledig en hebben dit niet nodig. */}
        <div
          style={
            earsShape
              ? { backgroundColor: "#F7F5F0", borderRadius: "20px", padding: "14px" }
              : undefined
          }
        >
        <div
          ref={plateRef}
          className="relative flex flex-col items-center justify-center p-7 text-center shadow-[0_20px_35px_rgba(0,0,0,0.35)] transition-all duration-300"
          style={{
            aspectRatio: ratio,
            // Oren-vormen (2-12-2026): het bordje houdt ALTIJD zijn eigen
            // verhouding. Zonder minHeight 0 mag een element met
            // aspectRatio van CSS hoger worden zodra de inhoud (het
            // huisnummer, 1 em hoog + de p-7-binnenruimte) niet past —
            // dan werd het vlak bij hoge cijfers (bv. "4") niet meer
            // vierkant. De binnenruimte is hier niet nodig: de tekstgrootte
            // houdt al rekening met het middenvlak (computeAutoFit).
            ...(earsShape ? { minHeight: 0, padding: 0 } : {}),
            borderRadius: isOval ? "50%" : "12px",
            color: textColor,
            // De configurator-achtergrond zet een text-shadow op de
            // buitenste inhoud-wrapper (leesbaarheid over de achtergrondfoto,
            // zie app/configurator/layout.tsx) — dat is een "inherited"
            // CSS-eigenschap en kwam daardoor ook op het huisnummer/de
            // tekstregels van het bordje zelf terecht. Dat oogt niet als een
            // echt geëmailleerd bordje (15-9-2026, feedback Christiaan) —
            // hier expliciet uitgezet zodat de preview-tekst weer vlak
            // (schaduwloos) blijft, ongeacht wat de omliggende pagina doet.
            textShadow: "none",
          }}
        >
          {/* Het "geëmailleerde plaatje" zelf: achtergrond en de 4
              schroefjes, getekend als SVG — zodat het op elke maat en vorm
              (rechthoekig of ovaal) er als een echt bordje uitziet. Een
              sierrand/kaderlijn wordt alleen getekend als de klant de
              kaderoptie heeft aangevinkt (zie "opties"-stap,
              components/configurator/OptionsSelector.tsx) — tot 25-8-2026
              stond hier bewust nooit een kaderlijn (op eerder verzoek van
              Christiaan, 19-8-2026), maar dat is met deze nieuwe, optionele
              keuze achterhaald. */}
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox={`0 0 ${plateWidth} ${plateHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {earsShape && earsGeometry ? (
              // "Oren"-vormen: doorlopend kader (kleur = earColor, incl. de
              // puntige oren bij "horizontaal"/"verticaal") met daarin het
              // middenvlak (kleur = plateColor) — zie getEarsGeometry
              // (lib/configuration/plate-visual.ts) voor de (bewust
              // schematische, maar op de aangeleverde productfoto's
              // gebaseerde) geometrie. Bevestigingsgaten: "vier-hoeken"
              // krijgt dezelfde "schroefje"-tekening (cirkel + kleiner
              // cirkeltje + streepje) als de bestaande rechthoekige/ovale
              // vormen; "horizontaal"/"verticaal" krijgt een kaal,
              // schroefloos ophangoog (op de foto's zijn dat lege gaten).
              //
              // Achtergrondkaart (12-9-2026, feedback Christiaan): bij
              // "horizontaal"/"verticaal" laat de puntige kadervorm de
              // hoeken van de canvas onbedekt (transparant) — zonder deze
              // rechthoekige achtergrond val je daar zo tegen de (donkere)
              // paginaeachtergrond, waardoor je nauwelijks ziet waar de
              // preview begint, zeker bij een zwart kader. Vaste lichte
              // kleur (zelfde als kleuroptie "Wit", zie productColors) i.p.v.
              // een thema-afhankelijke kleur, want het thema van de site is
              // zelf donker.
              <>
                <rect
                  x={0}
                  y={0}
                  width={plateWidth}
                  height={plateHeight}
                  rx={plateWidth * 0.04}
                  fill="#F7F5F0"
                />
                <path
                  d={earsGeometry.framePath}
                  fillRule="evenodd"
                  fill={earFill}
                  stroke={earNeedsOutline ? "#1a1a1a" : "none"}
                  strokeWidth={
                    earNeedsOutline ? Math.min(plateWidth, plateHeight) * 0.008 : 0
                  }
                />
                {/* De 4 uitstekende hoekblokjes van "vier-hoeken" (toegevoegd
                    17-9-2026, n.a.v. een foto van het echte bordje "59") —
                    bewust als losse rechthoeken getekend, NA framePath maar
                    VÓÓR het middenvlak, zie de toelichting bij `cornerTabs`
                    in lib/configuration/plate-visual.ts. Leeg bij
                    "horizontaal"/"verticaal" (die tekenen hun puntige oren al
                    als onderdeel van framePath zelf). */}
                {earsGeometry.cornerTabs.map((tab, index) => (
                  <rect
                    key={`tab-${index}`}
                    x={tab.xMm}
                    y={tab.yMm}
                    width={tab.widthMm}
                    height={tab.heightMm}
                    rx={tab.radiusMm}
                    fill={earFill}
                    stroke={earNeedsOutline ? "#1a1a1a" : "none"}
                    // Lijndikte t.o.v. het BLOKJE zelf (tab.widthMm), niet t.o.v.
                    // het hele bordje zoals bij framePath hierboven — bevestigd
                    // door Christiaan (screenshots, 17-9-2026) bij een (bijna)
                    // witte oren-kleur: de hele-bordje-verhouding (0.008) gaf op
                    // dit kleine blokje een veel te dikke lijn, die het schroefje
                    // (dat zelf ook al klein is, zie EARS_CORNER_TAB_HOLE_RADIUS_
                    // RATIO in plate-visual.ts) leek te raken/overschrijden.
                    strokeWidth={earNeedsOutline ? tab.widthMm * 0.07 : 0}
                  />
                ))}
                <rect
                  x={earsGeometry.innerRect.xMm}
                  y={earsGeometry.innerRect.yMm}
                  width={earsGeometry.innerRect.widthMm}
                  height={earsGeometry.innerRect.heightMm}
                  rx={earsGeometry.innerRect.radiusMm}
                  fill={plateFill}
                />
                {earsGeometry.holes.map((hole, index) =>
                  hole.style === "screw" ? (
                    <g key={`hole-${index}`}>
                      <circle
                        cx={hole.xMm}
                        cy={hole.yMm}
                        r={hole.radiusMm}
                        fill="#8f8f8f"
                        stroke="#4d4d4d"
                        strokeWidth={hole.radiusMm * 0.14}
                      />
                      <circle cx={hole.xMm} cy={hole.yMm} r={hole.radiusMm * 0.55} fill="#c9c9c9" />
                      <line
                        x1={hole.xMm - hole.radiusMm * 0.4}
                        y1={hole.yMm}
                        x2={hole.xMm + hole.radiusMm * 0.4}
                        y2={hole.yMm}
                        stroke="#4d4d4d"
                        strokeWidth={hole.radiusMm * 0.18}
                        transform={`rotate(${(index * 37) % 90} ${hole.xMm} ${hole.yMm})`}
                      />
                    </g>
                  ) : (
                    <circle
                      key={`hole-${index}`}
                      cx={hole.xMm}
                      cy={hole.yMm}
                      r={hole.radiusMm}
                      fill="#2b2b2b"
                      stroke="#000000"
                      strokeWidth={hole.radiusMm * 0.1}
                    />
                  )
                )}
              </>
            ) : (
              <>
                {isOval ? (
                  <ellipse
                    cx={plateWidth / 2}
                    cy={plateHeight / 2}
                    rx={plateWidth / 2}
                    ry={plateHeight / 2}
                    fill={plateFill}
                  />
                ) : (
                  <rect
                    x={0}
                    y={0}
                    width={plateWidth}
                    height={plateHeight}
                    rx={plateWidth * 0.04}
                    fill={plateFill}
                  />
                )}

                {screwPositions.map(([xr, yr], index) => {
                  const cx = plateWidth * xr;
                  const cy = plateHeight * yr;
                  return (
                    <g key={index}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={screwRadius}
                        fill="#8f8f8f"
                        stroke="#4d4d4d"
                        strokeWidth={screwRadius * 0.14}
                      />
                      <circle cx={cx} cy={cy} r={screwRadius * 0.55} fill="#c9c9c9" />
                      <line
                        x1={cx - screwRadius * 0.4}
                        y1={cy}
                        x2={cx + screwRadius * 0.4}
                        y2={cy}
                        stroke="#4d4d4d"
                        strokeWidth={screwRadius * 0.18}
                        transform={`rotate(${(index * 37) % 90} ${cx} ${cy})`}
                      />
                    </g>
                  );
                })}

                {selection.hasFrame && (
                  <path
                    d={
                      isOval
                        ? getOvalFrameBorderPath(plateWidth, plateHeight)
                        : getFrameBorderPath(plateWidth, plateHeight)
                    }
                    fill="none"
                    stroke={textColor}
                    strokeWidth={
                      Math.min(plateWidth, plateHeight) * FRAME_STROKE_WIDTH_RATIO
                    }
                  />
                )}
              </>
            )}
          </svg>

          <div ref={textRef} className="relative z-10 flex w-full flex-col items-center">
            {nodesWithSpacing.map(({ node, marginTop }) => (
              <div key={node.key} style={{ marginTop: `${marginTop}px` }}>
                {node}
              </div>
            ))}
          </div>

          {isCurved && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                borderRadius: isOval ? "50%" : "12px",
                background: "linear-gradient(135deg, rgba(255,255,255,0.35), transparent 45%)",
              }}
              aria-hidden="true"
            />
          )}
        </div>
        </div>

        {/* B2: op mobiel alleen bordje + totaalprijs (compact), de lijst
            met keuzes staat daar al in de stappen zelf. */}
        <dl className="mt-5 hidden space-y-1.5 text-xs lg:block">
          <div className="flex justify-between border-b border-border/60 pb-1.5">
            <dt className="text-muted-foreground">Vorm</dt>
            <dd className="text-foreground">{shape?.name ?? "—"}</dd>
          </div>
          {shape?.hasFinishChoice && (
            <div className="flex justify-between border-b border-border/60 pb-1.5">
              <dt className="text-muted-foreground">Afwerking</dt>
              <dd className="text-foreground">
                {selection.finish === "vlak" ? "Facet" : selection.finish === "gewelfd" ? "Gewelfd" : "—"}
              </dd>
            </div>
          )}
          {/* Alle vormen hebben sinds 16-9-2026 twee kleurkeuzes: eerst
              "Ondergrond kleur", dan "Opdruk kleur" — bij "oren"-vormen
              (colorMode "ears-and-plate", 9-9-2026) is dat plateColor/
              earColor, bij de overige vormen colorId/printColorId. Zie
              ColorSelector.tsx. */}
          {earsShape ? (
            <>
              <div className="flex justify-between border-b border-border/60 pb-1.5">
                <dt className="text-muted-foreground">Ondergrond kleur</dt>
                <dd className="text-foreground">{colorWithRal(plateColor)}</dd>
              </div>
              <div className="flex justify-between border-b border-border/60 pb-1.5">
                <dt className="text-muted-foreground">Opdruk kleur</dt>
                <dd className="text-foreground">{colorWithRal(earColor)}</dd>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between border-b border-border/60 pb-1.5">
                <dt className="text-muted-foreground">Ondergrond kleur</dt>
                <dd className="text-foreground">{colorWithRal(color)}</dd>
              </div>
              <div className="flex justify-between border-b border-border/60 pb-1.5">
                <dt className="text-muted-foreground">Opdruk kleur</dt>
                <dd className="text-foreground">{colorWithRal(printColor)}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Maat</dt>
            <dd className="text-foreground">{size?.name ?? "—"}</dd>
          </div>
          {/* Lettertype huisnummer: alleen tonen bij vormen mét
              lettertypekeuze (ProductShape.hasFontChoice) — de 3
              "oren"-vormen kennen bewust geen lettertypekeuze (vaste
              typografie, zie EARS_NUMBER_FONT_STACK in plate-visual.ts). */}
          {shape?.hasFontChoice && (
            <div className="flex justify-between border-t border-border/60 pt-1.5">
              <dt className="text-muted-foreground">Lettertype huisnummer</dt>
              <dd className="text-foreground">
                {productFonts.find((f) => f.id === previewNumberFontId)?.name ?? "—"}
              </dd>
            </div>
          )}
          {hasLine1 && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Lettertype tekstregel 1</dt>
              <dd className="text-foreground">
                {productFonts.find((f) => f.id === previewLine1FontId)?.name ?? "—"}
              </dd>
            </div>
          )}
          {hasLine2 && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Lettertype tekstregel 2</dt>
              <dd className="text-foreground">
                {productFonts.find((f) => f.id === previewLine2FontId)?.name ?? "—"}
              </dd>
            </div>
          )}
          {selection.hasFrame && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Kader</dt>
              <dd className="text-foreground">Ja</dd>
            </div>
          )}
        </dl>

        {/* Prijsopbouw per stuk, incl. btw (25-11-2026, verbouwing
            prijsstructuur) — alleen als er een geldige prijs is; zelfde
            regels als in de controlestap (lib/configuration/priceLines.ts).
            Net als de keuzelijst hierboven alleen op grotere schermen (B2). */}
        {price && (
          <dl className="mt-4 hidden space-y-1 text-xs lg:block">
            {buildPriceLines(price, earsShape).map((line) => (
              <div key={line.label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{line.label}</dt>
                <dd className="whitespace-nowrap text-foreground">{formatPriceCents(line.cents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-border/60 pt-1 font-medium">
              <dt className="text-foreground">Totaal productprijs (per stuk)</dt>
              <dd className="whitespace-nowrap text-foreground">{formatPriceCents(productPriceCents(price))}</dd>
            </div>
          </dl>
        )}

        <div className="mt-4 flex items-center justify-between gap-3 rounded-sm border border-border/60 bg-card px-3 py-3 lg:px-4">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">
            {quantity > 1 ? `Totaal (${quantity} stuks)` : "Totaalprijs"}
          </span>
          {/* 8-10-2026, op verzoek van Christiaan: "Prijs op aanvraag"
              (in plaats van een streepje) zodra het gekozen bordje echt
              geen bekende prijs heeft (prijs 0/onbekend). Zolang er nog
              niets gekozen is (geen vorm, nog geen maat, of nog geen
              afwerking bij vormen die dat kennen), blijft het streepje
              staan — dan is "op aanvraag" nog niet van toepassing. Vormen
              met een vaste maat (de "oren"-vormen) hebben direct na de
              vormkeuze al een maat, dus daar verschijnt het meteen. */}
          <span
            className={
              price
                ? "text-lg font-semibold text-foreground"
                : "text-sm font-semibold text-foreground"
            }
          >
            {price
              ? formatPriceCents(totalCentsForQuantity(price, quantity))
              : shape && size && (!shape.hasFinishChoice || selection.finish)
                ? "Prijs op aanvraag"
                : "—"}
          </span>
        </div>
        {/* B3 (testrapport 22-11-2026): laten zien dat de verzendkosten al
            in de totaalprijs zitten. */}
        {price && (
          <p className="mt-1 text-center text-xs text-muted-foreground">
            incl. btw en {formatPriceCents(shippingForQuantity(price, quantity).costCents)} verzending
            {shippingForQuantity(price, quantity).carrierName
              ? ` (${shippingForQuantity(price, quantity).carrierName})`
              : ""}
          </p>
        )}

        {/* Subtiele disclaimer, op verzoek van Christiaan (9-9-2026, later
            diezelfde dag verplaatst naar hier — helemaal onder de prijs — in
            plaats van direct onder de live preview): elk bordje wordt met de
            hand gemaakt, dus het eindresultaat kan op detailniveau licht
            afwijken van deze (digitale) preview — bewust klein/gedempt
            gehouden, geen waarschuwing die de aandacht trekt. Zelfde tekst
            als in de klantbevestigingsmail, zie
            lib/email/templates/customer-confirmation.ts. */}
        <p className="mt-3 hidden text-center text-[10px] italic leading-snug text-muted-foreground/70 lg:block">
          Elk exemplaar wordt met de hand vervaardigd. Tijdens dit proces
          verfijnen onze makers uw ontwerp op basis van hun vakkennis en de
          mogelijkheden van het materiaal en gereedschap. Daarbij zorgen zij
          voor een nauwkeurige uitlijning van het eindresultaat.
        </p>

        {/* Aparte, korte disclaimer over schermkleuren (toegevoegd
            17-9-2026, op verzoek van Christiaan, i.h.k.v. de nieuwe FAQ) —
            bewust NIET samengevoegd met de handwerk-disclaimer hierboven,
            die woordelijk gelijk moet blijven aan de klantbevestigingsmail
            (zie de toelichting daarboven). Zelfde punt staat uitgebreider in
            de FAQ (vraag "Wordt mijn bordje precies hetzelfde als de
            preview?"). */}
        <p className="mt-1 hidden text-center text-[10px] italic leading-snug text-muted-foreground/70 lg:block">
          Kleuren kunnen op een beeldscherm iets afwijken van het
          uiteindelijke product.
        </p>
      </div>
    </div>
  );
}
