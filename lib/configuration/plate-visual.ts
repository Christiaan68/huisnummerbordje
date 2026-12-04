// Gedeelde geometrie- en kleurlogica voor de visuele weergave van een
// bordje. Wordt gebruikt door zowel de live preview in de configurator
// (components/configurator/ProductPreview.tsx) als de serverside
// voorbeeldafbeelding die in de bevestigingsmail aan de klant wordt
// meegestuurd (lib/email/plate-preview-image.tsx).
//
// Bewust op één plek gehouden: dit is precies de logica die op 19-8-2026 is
// aangepast omdat tekst op een ovaal bordje (vanaf 3 tekens, vooral bij het
// lettertype "Klassiek") over de schroefjes heen kon lopen. Als deze logica
// dubbel had gestaan (client + server), was de kans groot dat een latere
// aanpassing maar op één plek was doorgevoerd en de twee weergaves weer uit
// elkaar waren gaan lopen.

// Rechthoekige vormen: positie van de schroefgaatjes, meermaals bijgesteld
// op verzoek van Christiaan op 28-8-2026 (was oorspronkelijk 0.11, toen
// 0.085; een tussentijdse poging om "precies halverwege kader en hoek" te
// zitten (0,0239) duwde het gaatje bij langwerpige maten als 105×210 over
// de korte bordjesrand heen en is teruggedraaid). Deze verhouding stuurt
// ALLEEN de schroefpositie zelf (en de tekst-veiligheidsmarge eromheen,
// zie getScrewClearanceMarginsMm) — sinds de laatste aanpassing NIET meer
// de kaderlijn: die gebruikt hieronder een eigen, vaste verhouding
// (FRAME_CORNER_ANCHOR_RATIO) zodat het kader onveranderd blijft staan,
// ook als de schroefpositie hierna weer verschuift. Bij deze waarde blijft
// er dus automatisch nóg meer ruimte tot het kader over dan voorheen (het
// gaatje komt dichter bij de hoek, het kader blijft op zijn plek).
export const SCREW_INSET_RATIO = 0.065;

// Ovale vorm: de schroefpositie staat sinds 23-11-2026 onderaan dit bestand
// (getOvalScrewOffsetMm), samen met het ovale kader en de tekstgrootte.

// Placeholder-verhouding (breedte/hoogte) voor een ovaal bordje zolang er
// nog geen maat gekozen is — zie ProductPreview.tsx voor de toelichting.
export const DEFAULT_OVAL_RATIO = 1.4;

// Op verzoek van Christiaan op 28-8-2026 gehalveerd (was 0.045) — de
// schroefgaatjes in alle previews (live configurator + bevestigingsmail)
// oogden te groot. Omdat dit de enige plek is waar de schroefstraal
// vandaan komt, werkt dit automatisch door in de tekst-marges
// (getScrewClearanceMarginsMm) en de kaderlijn-hoekbogen
// (getFrameBorderPath) — die blijven daardoor kloppen bij de nieuwe,
// kleinere schroefjes.
const SCREW_RADIUS_RATIO = 0.0225; // van min(breedte, hoogte) van het bordje
const SCREW_CLEARANCE_BUFFER_MM = 3;

// Extra ruimte tussen tekst en kaderlijn wanneer het optionele kader
// (getFrameBorderPath / getOvalFrameBorderPath, zie verderop) aan staat. Op
// verzoek van Christiaan (29-8-2026, n.a.v. een foto uit de bevestigingsmail
// waarop de tekst nog "krap" tegen het kader stond): de marge hierboven
// (getScrewClearanceMarginsMm) houdt alleen rekening met vrije doorgang bij
// de schroefjes, niet met het kader zelf. Deze extra marge komt daar apart
// bovenop zodra er een kader gekozen is, zodat er ook visueel merkbaar meer
// lucht tussen tekst en kaderlijn overblijft. Bewust als verhouding (i.p.v.
// een vast aantal mm) zodat de extra ruimte meeschaalt met de bordjesmaat.
const FRAME_TEXT_EXTRA_MARGIN_RATIO = 0.02; // van min(breedte, hoogte)

export function getContrastTextColor(hex: string): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? "#1a1a1a" : "#f7f5f0";
}

export function getScrewRadiusMm(widthMm: number, heightMm: number): number {
  return Math.min(widthMm, heightMm) * SCREW_RADIUS_RATIO;
}

/**
 * Schroefposities als verhouding (0 t/m 1) van de breedte/hoogte van het
 * bordje. Rechthoekig bordje: 4 schroefjes, één in elke hoek. Ovaal bordje:
 * 2 schroefjes, aan de langste uiteinden (op de langste as — besloten door
 * Christiaan op 19-8-2026).
 */
export function getScrewPositions(
  isOval: boolean,
  widthMm: number,
  heightMm: number
): [number, number][] {
  if (isOval) {
    // 23-11-2026: schroefjes dicht bij de rand, vlak naast de kaderlijn —
    // zoals op Christiaans foto van een echt ovaal bord ("Familie GRUL").
    const off = getOvalScrewOffsetMm(widthMm, heightMm);
    return widthMm >= heightMm
      ? [
          [off / widthMm, 0.5],
          [1 - off / widthMm, 0.5],
        ]
      : [
          [0.5, off / heightMm],
          [0.5, 1 - off / heightMm],
        ];
  }
  return [
    [SCREW_INSET_RATIO, SCREW_INSET_RATIO],
    [1 - SCREW_INSET_RATIO, SCREW_INSET_RATIO],
    [SCREW_INSET_RATIO, 1 - SCREW_INSET_RATIO],
    [1 - SCREW_INSET_RATIO, 1 - SCREW_INSET_RATIO],
  ];
}

/**
 * Minimale marge (in mm) die vrijgehouden moet worden zodat de automatisch
 * berekende tekstgrootte (zie computeAutoFit in text-fit.ts) niet over de
 * schroefjes heen loopt — en, als `hasFrame` meegegeven is, ook niet krap
 * tegen de kaderlijn aan komt te staan (zie FRAME_TEXT_EXTRA_MARGIN_RATIO
 * hierboven).
 */
export function getScrewClearanceMarginsMm(
  isOval: boolean,
  widthMm: number,
  heightMm: number,
  hasFrame = false
): { minMarginXMm: number; minMarginYMm: number } {
  const screwRadiusMm = getScrewRadiusMm(widthMm, heightMm);
  const frameExtraMm = hasFrame
    ? Math.min(widthMm, heightMm) * FRAME_TEXT_EXTRA_MARGIN_RATIO
    : 0;

  if (isOval) {
    const longAxisIsWidth = widthMm >= heightMm;
    const axisMarginMm =
      getOvalScrewOffsetMm(widthMm, heightMm) +
      screwRadiusMm +
      SCREW_CLEARANCE_BUFFER_MM +
      frameExtraMm;
    // Op de korte as zitten bij een ovaal bordje geen schroefjes, dus was
    // die marge altijd 0 — maar de ovale kaderlijn loopt daar wél omheen
    // (zie getOvalFrameBorderPath), dus bij een kader alsnog de extra marge
    // op de korte as aanhouden.
    return longAxisIsWidth
      ? { minMarginXMm: axisMarginMm, minMarginYMm: frameExtraMm }
      : { minMarginXMm: frameExtraMm, minMarginYMm: axisMarginMm };
  }

  return {
    minMarginXMm:
      widthMm * SCREW_INSET_RATIO +
      screwRadiusMm +
      SCREW_CLEARANCE_BUFFER_MM +
      frameExtraMm,
    minMarginYMm:
      heightMm * SCREW_INSET_RATIO +
      screwRadiusMm +
      SCREW_CLEARANCE_BUFFER_MM +
      frameExtraMm,
  };
}

// Sierrand ("kader") — optionele extra op het bordje (toegevoegd 25-8-2026,
// n.a.v. voorbeeldfoto's van Christiaan). Aanvankelijk alleen voor
// rechthoekige vormen (niet "ovaal"), maar sinds 28-8-2026 ook beschikbaar
// voor de ovale vorm — zie getOvalFrameBorderPath verderop in dit bestand.
//
// Dit pad is meermaals herzien op basis van Christiaans feedback en foto's
// van een echt bordje ("172"), voordat de vorm klopte. De doorbraak kwam
// door een scherpe rechte-hoek-foto pixel voor pixel op te meten: de
// kaderlijn bij elke hoek is een cirkelboog met de HOEK VAN HET BORDJE ZELF
// als middelpunt (dus niet — zoals eerdere pogingen aannamen — een boog
// rond het schroefje, en ook niet een gewone afgeronde rechthoekhoek). De
// rechte stukken lopen vlak langs de rand (dicht bij de rand, dus duidelijk
// buiten de schroefjes) tot ze deze cirkel (met straal groot genoeg om het
// schroefje ruim te omvatten) raken, buigen dan met die boog naar binnen —
// om het schroefje heen, dat net als de bordjeshoek zelf "binnen" die boog
// blijft staan, dus buiten het kader — en weer terug naar de volgende
// rechte zijde. Dat geeft precies de karakteristieke "inkeping" bij elk
// schroefje die op de foto's te zien is.
export const FRAME_STROKE_WIDTH_RATIO = 0.014; // lijndikte, t.o.v. min(breedte, hoogte)

// Afstand van de rechte kaderlijn tot de bordjesrand, t.o.v. min(breedte,
// hoogte) — bewust klein, want de kaderlijn moet langs de rechte zijden
// duidelijk dichter bij de rand lopen dan bij de hoeken, waar de boog juist
// naar binnen buigt om het schroefje heen.
const FRAME_EDGE_INSET_RATIO = 0.03;

// Extra marge rond het schroefje (als veelvoud van de schroefstraal) die de
// hoekboog minimaal moet vrijhouden, bovenop de schroefstraal zelf.
const FRAME_CORNER_MARGIN_TO_SCREW_RATIO = 0.5;

// Vaste referentie-verhouding voor de kaderlijn-hoekboog (rechthoekig) —
// bewust LOS van SCREW_INSET_RATIO gehouden sinds 28-8-2026, op verzoek
// van Christiaan ("de gaatjes moeten iets verder de hoek in, maar het
// kader moet ongewijzigd blijven"). Dit is dezelfde waarde als de vorige
// SCREW_INSET_RATIO (0,085): de kaderlijn ziet er dus nog exact zo uit als
// daarvoor, ook al zit het schroefgaatje er nu dichter bij de hoek. Omdat
// deze afstand groter is dan de daadwerkelijke (nieuwe) schroefafstand tot
// de hoek, blijft de boog het schroefje sowieso ruim vrijlaten — het kader
// hoeft dus niet "mee te bewegen" met de schroefpositie om veilig te
// blijven.
const FRAME_CORNER_ANCHOR_RATIO = 0.085;

/**
 * Bouwt het SVG-pad voor de kaderlijn, in dezelfde mm-coördinaten als de
 * rest van de bordjestekening. De lijn loopt vlak langs de rand van het
 * bordje (dus buiten de schroefjes) en buigt bij elke hoek met een boog om
 * de bordjeshoek naar binnen en weer terug — groot genoeg om het schroefje
 * in die hoek vrij te laten, zoals op Christiaans foto's van een echt
 * bordje. Wordt gebruikt door zowel de live preview (ProductPreview.tsx) als
 * de voorbeeldafbeelding in de bevestigingsmail (plate-preview-image.tsx) —
 * zie de toelichting bovenaan dit bestand over waarom dit soort logica op
 * één plek hoort te staan.
 */
export function getFrameBorderPath(widthMm: number, heightMm: number): string {
  const minDim = Math.min(widthMm, heightMm);
  const fi = minDim * FRAME_EDGE_INSET_RATIO;
  const screwRadius = getScrewRadiusMm(widthMm, heightMm);

  // Straal van de hoekboog, gemeten vanaf de bordjeshoek zelf. Gebruikt
  // bewust FRAME_CORNER_ANCHOR_RATIO in plaats van de (huidige)
  // SCREW_INSET_RATIO, zodat het kader een vaste vorm houdt onafhankelijk
  // van waar het schroefgaatje precies staat — zie de toelichting bij
  // FRAME_CORNER_ANCHOR_RATIO hierboven. Deze afstand is ruim genoeg om
  // het daadwerkelijke (dichter bij de hoek geplaatste) schroefje sowieso
  // vrij te laten.
  const cornerToScrewDist =
    FRAME_CORNER_ANCHOR_RATIO * Math.hypot(widthMm, heightMm);
  let r =
    cornerToScrewDist +
    screwRadius +
    screwRadius * FRAME_CORNER_MARGIN_TO_SCREW_RATIO;

  // Veiligheidsgrens: het punt waar de rechte lijn de boog raakt ("knee")
  // mag niet voorbij het midden van de kortste zijde komen, anders zouden
  // twee hoekbogen elkaar overlappen.
  const maxHalf = Math.min(widthMm, heightMm) / 2 - fi - 1;
  if (maxHalf > 0) {
    r = Math.min(r, Math.hypot(maxHalf, fi));
  }
  const knee = Math.sqrt(Math.max(r * r - fi * fi, 0));

  return [
    `M ${knee} ${fi}`,
    `L ${widthMm - knee} ${fi}`,
    `A ${r} ${r} 0 0 0 ${widthMm - fi} ${knee}`,
    `L ${widthMm - fi} ${heightMm - knee}`,
    `A ${r} ${r} 0 0 0 ${widthMm - knee} ${heightMm - fi}`,
    `L ${knee} ${heightMm - fi}`,
    `A ${r} ${r} 0 0 0 ${fi} ${heightMm - knee}`,
    `L ${fi} ${knee}`,
    `A ${r} ${r} 0 0 0 ${knee} ${fi}`,
    `Z`,
  ].join(" ");
}

/**
 * Bouwt het SVG-pad voor de kaderlijn van een OVAAL bord. Sinds 23-11-2026
 * (foto "Familie GRUL" van Christiaan) met een inkeping (halve cirkel naar
 * binnen) rond elk schroefje, net als bij het rechthoekige kader. Zie
 * getOvalFrameGeometry onderaan dit bestand.
 */
export function getOvalFrameBorderPath(
  widthMm: number,
  heightMm: number
): string {
  // 23-11-2026 (op verzoek van Christiaan, foto "Familie GRUL"): de ovale
  // kaderlijn loopt vlak langs de rand en buigt bij elk schroefje met een
  // halve cirkel naar binnen om het schroefje heen — net als de hoeken van
  // het rechthoekige kader. Opgebouwd voor een liggend ovaal; bij een
  // staand ovaal worden x en y verwisseld (spiegeling, dus de
  // draairichting van de bogen keert om).
  const portrait = heightMm > widthMm;
  const W = portrait ? heightMm : widthMm;
  const H = portrait ? widthMm : heightMm;
  const g = getOvalFrameGeometry(W, H);
  const { cx, cy, rx, ry, notchR, screwDx, t0 } = g;
  const xs = rx * Math.cos(t0);
  const ys = ry * Math.sin(t0);
  const pLT: [number, number] = [cx - xs, cy - ys];
  const pRT: [number, number] = [cx + xs, cy - ys];
  const pRB: [number, number] = [cx + xs, cy + ys];
  const pLB: [number, number] = [cx - xs, cy + ys];
  // Gaat de inkeping verder dan een halve cirkel? (snijpunten liggen aan de
  // buitenkant van het schroefje)
  const notchLarge = xs > screwDx ? 1 : 0;

  const pt = ([x, y]: [number, number]) => (portrait ? `${y} ${x}` : `${x} ${y}`);
  const sw = (flag: number) => (portrait ? 1 - flag : flag);
  const er = portrait ? `${ry} ${rx}` : `${rx} ${ry}`;

  return [
    `M ${pt(pLT)}`,
    `A ${er} 0 0 ${sw(1)} ${pt(pRT)}`,
    `A ${notchR} ${notchR} 0 ${notchLarge} ${sw(0)} ${pt(pRB)}`,
    `A ${er} 0 0 ${sw(1)} ${pt(pLB)}`,
    `A ${notchR} ${notchR} 0 ${notchLarge} ${sw(0)} ${pt(pLT)}`,
    `Z`,
  ].join(" ");
}

// Verhouding tussen de regelafstand (marge boven een regel) en de
// fontgrootte van de regel erboven — verschilt per lettertype omdat het
// "leeg oogverticaal ruimte"-gevoel van een schreefletter anders is dan bij
// een strak, condensed lettertype.
//
// Deze waarden (huidige volledige lettertypelijst, zie
// config/product-options.ts) zijn een eerste, beredeneerde inschatting —
// blackletter/hoog-contrast-schreefletter → ruim, geometrische stencil-/
// condensed letter → krap — nog NIET visueel gecontroleerd in de
// configurator. Dit is de eerste plek om bij te stellen als de
// regelafstand bij één van deze in de praktijk niet goed oogt. (De 4
// eerdere waarden voor de op 28-8-2026 wéér verwijderde lettertypes
// classic/elegant/modern/industrial zijn met die lettertypes meeverwijderd.)
// "commercial-script" (31-8-2026 toegevoegd) heeft bewust een hogere
// waarde dan alle andere: een verbonden schrijfletter zoals Pinyon Script
// heeft van nature veel meer "lucht" nodig door de lussen/uithalen die
// onder en boven de basislijn uitsteken (vergelijkbaar met, maar nog iets
// ruimer dan, de blackletter "fette-fraktur").
// 15-9-2026 (feedback Christiaan: mag best iets dichter op elkaar staan) —
// alle waarden hieronder met zo'n 35% verkleind t.o.v. de oorspronkelijke
// inschatting. De onderlinge verhouding (blackletter/verbonden schrijfletter
// ruimer, geometrisch/condensed krapper) blijft bewust hetzelfde, alleen
// het geheel staat nu dichter op elkaar.
export const LINE_GAP_RATIO_BY_FONT: Record<string, number> = {
  "fette-fraktur": 0.13,
  bodoni: 0.1,
  colonel: 0.04,
  times: 0.07,
  "schwitserland-schmal": 0.04,
  "commercial-script": 0.14,
  // "ears-fixed-serif": geen door de klant kiesbaar lettertype, zie
  // EARS_AUTOFIT_FONT_KEY verderop in dit bestand — sinds 12-9-2026 zelfde
  // waarde als "bodoni" hierboven, want EARS_NUMBER_FONT_STACK IS nu het
  // Bodoni-lettertype (was eerder op "times"/Georgia gebaseerd).
  "ears-fixed-serif": 0.1,
};
export const DEFAULT_LINE_GAP_RATIO = 0.05;

// 16-9-2026: hier heeft even een LINE_HEIGHT_RATIO_BY_FONT-tabel gestaan
// (per lettertype een kleinere waarde dan 1, om het huisnummer nog groter
// te laten uitvallen zodra de HOOGTE i.p.v. de breedte de beperkende
// factor is). Diezelfde dag teruggedraaid — gemeld door Christiaan met
// screenshots: een vierkant bordje ("210×210") werd bij bepaalde
// lettertypes NIET meer vierkant in de preview. Oorzaak: de berekende
// fontgrootte (numberSizeMm) bepaalt niet alleen hoeveel ruimte de
// "inkt" van het cijfer inneemt, maar ook de CSS-regelbox zelf
// (line-height:1 → boxhoogte = fontgrootte) — en die regelbox telt gewoon
// mee in hoe hoog het bordje-element (`aspectRatio` in ProductPreview.tsx)
// wordt. Een fontgrootte groter dan de beschikbare hoogte (zoals deze
// tabel opzettelijk toestond, om de "lucht" boven/onder het cijfer te
// benutten) duwde de regelbox dus over de eigen bordjeshoogte heen, en
// het bordje-element werd daardoor hoger dan zijn eigen aspect-ratio
// voorschrijft — bij vierkante maten dus niet meer vierkant. De veilige
// aanname (fontgrootte = beschikbare hoogte, dus GEEN vergroting op basis
// van de inkt/box-verhouding) is daarom hier gehouden; zie
// `computeAutoFit` in text-fit.ts, die nu weer met een vaste
// LINE_HEIGHT_RATIO = 1 rekent, zoals vóór deze tussentijdse wijziging.

// Lettergewicht per lettertype-optie, gebruikt door zowel de live preview
// (ProductPreview.tsx) als de e-mailafbeelding (plate-preview-image.tsx,
// via FONT_CONFIG_BY_ID daar) om te bepalen hoe vet de tekst getekend
// wordt. Toegevoegd op 31-8-2026, samen met "Commercial Script": alle 5
// eerdere lettertypes tekenen preview-tekst altijd vet (700, zie de
// toelichting bij numberNode in ProductPreview.tsx), maar het Google Font
// achter "Commercial Script" (Pinyon Script) bestaat alleen in gewicht 400
// (Regular) — een vette variant bestaat er niet. Onbekend/leeg → de
// standaardwaarde (700, hetzelfde gedrag als vóór deze toevoeging).
export const FONT_WEIGHT_BY_ID: Record<string, number> = {
  "commercial-script": 400,
};
export const DEFAULT_FONT_WEIGHT = 700;

// ---------------------------------------------------------------------
// "Oren"-vormen (colorMode "ears-and-plate", toegevoegd 9-9-2026) — zie
// types/product.ts en config/product-options.ts voor de achtergrond: 3
// vormen in jaren-30-stijl met bevestigingsogen ("oren-2-horizontaal",
// "oren-2-verticaal", "oren-4-hoeken"), elk met een eigen vaste maat, geen
// lettertypekeuze en 2 losse verplichte kleuren (oren + vlak).
//
// BEWUSTE VEREENVOUDIGING: de geometrie hieronder is GEEN pixel-exacte
// reproductie van de aangeleverde productfoto's (die hebben sierlijke,
// organische oor-contouren, vergelijkbaar met een klassiek gietijzeren
// naamplaatje). Net zoals de rest van dit bestand voor de 4 oorspronkelijke
// vormen al een vereenvoudigd schema tekent (een rechthoek/ellips met
// effen schroefstipjes, geen fotorealistische reliëftekening), tekenen de
// functies hieronder de oren als een net, herkenbaar trapezium met een rond
// bevestigingsgat erin — géén poging tot een exacte contour. Dat is
// voldoende voor een live voorbeeld/bevestigingsmail; het echte, definitieve
// uiterlijk zit in de fysieke productfoto's elders op de site.
// ---------------------------------------------------------------------

export type EarsStyle = "horizontaal" | "verticaal" | "vier-hoeken";

// Koppelt een vorm-id (zie config/product-options.ts) aan de bijbehorende
// EarsStyle — op één plek gehouden zodat zowel de live preview
// (ProductPreview.tsx, die alleen het vorm-object bij de hand heeft) als de
// e-mailafbeelding (plate-preview-image.tsx / de code die renderPlatePreviewPng
// aanroept, die zelf niet per se het vorm-object importeert) dezelfde
// koppeling gebruiken.
export const EARS_STYLE_BY_SHAPE_ID: Record<string, EarsStyle> = {
  "oren-2-horizontaal": "horizontaal",
  "oren-2-verticaal": "verticaal",
  "oren-4-hoeken": "vier-hoeken",
};

export function getEarsStyleForShapeId(
  shapeId: string | null | undefined
): EarsStyle | null {
  if (!shapeId) return null;
  return EARS_STYLE_BY_SHAPE_ID[shapeId] ?? null;
}

// Hoever een oor voorbij de hoofdrechthoek uitsteekt, als fractie van
// min(breedte, hoogte) van het HELE bordje (dus incl. de oren zelf — de
// vaste maten uit config/product-options.ts, bijv. 130×100mm, zijn de
// buitenmaat van het complete bordje MET oren, niet van het middenvlak
// alleen). Bij "vier-hoeken" wordt deze waarde niet gebruikt (geen
// uitstekende oren daar, zie getEarsGeometry).
// Verkleind (12-9-2026, feedback Christiaan: middenvlak te klein/te veel
// marge t.o.v. de aangeleverde productfoto's) van 0.22 naar 0.19.
//
// Nogmaals verkleind (24-9-2026, feedback Christiaan n.a.v. "vier-hoeken",
// die hij inmiddels "heel goed" vond: het middenvlak bij "horizontaal"/
// "verticaal" moest daar ook veel dichter naar de randen komen, zonder te
// overschrijden en vierkant te blijven). Bij "horizontaal"/"verticaal" is
// het middenvlak een VIERKANT (toSquareRect), dus de kortste zijde van het
// bordje (bij 130×100mm: de hoogte, 100mm) bepaalt hoe groot dat vierkant
// maximaal kan worden — dat maximum (min(breedte,hoogte) - 2×
// EARS_FRAME_THICKNESS_RATIO) wordt pas daadwerkelijk gehaald als de
// resterende (langere) as breed genoeg is om diezelfde vierkante maat +
// kaderrand te herbergen NAAST de twee oren. Met de oude 0.19 ging daar
// 2× 19% van de kortste zijde aan oren-uitsteeksel vanaf — te veel om dat
// maximum te halen, dus werd het vierkant zelf (niet alleen zijn marge)
// kleiner dan nodig. Bij 0.13 blijft er over de hele reeks bordjesmaten
// (130×100/100×130mm) ruim voldoende buitenmaat over voor het vierkant op
// zijn maximale grootte, mét een kaderrand rond het vierkant die nooit
// dunner wordt dan bij "vier-hoeken" — het vierkant kan dus nooit over de
// schuine oor-rand heen steken. De oren zelf blijven een duidelijk
// herkenbare punt houden (13% i.p.v. 19% van de kortste zijde), maar
// worden wel wat korter dan voorheen; mocht dat nu te kort ogen t.o.v. de
// productfoto's, is dit de ene plek om opnieuw bij te stellen.
//
// Iets vergroot (24-9-2026, vervolgfeedback Christiaan: aan de kant zonder
// oren zat het middenvlak te dicht op de buitenrand, en aan de kant met de
// oren moesten de oren juist dichter bij het middenvlak komen — met de
// uitdrukkelijke eis dat hoek en lengte van de oren gelijk zouden blijven).
// Bij uitzoeken bleek dat wiskundig niet allebei tegelijk te kunnen zonder
// de oorlengte aan te passen: bij een vaste oorlengte is de marge aan de
// oor-kant ALTIJD exact (breedte − 2×oorlengte − hoogte)/2 groter dan de
// marge aan de kant zonder oren (bij 130×100mm en de toenmalige 13mm:
// (130−26−100)/2 = 2mm groter, hoe je de kaderdikte ook instelt — zie
// EARS_FRAME_THICKNESS_RATIO). Om de marge aan BEIDE kanten weer gelijk te
// trekken (en dus effectief kleiner aan de oor-kant, groter aan de andere
// kant) moet die 2mm verschil ergens vandaan komen: hier opgelost door de
// oren een fractie langer te maken (13mm → 15mm, zodat 130−2×15−100 = 0,
// oftewel geen verschil meer tussen de twee kanten). Dit is dus een héél
// kleine (2mm) afwijking van "oorlengte moet gelijk blijven" — voorgelegd
// aan Christiaan met een gerenderde vergelijking (variant B/C tegenover de
// oude 13mm), die dit bevestigde als goede oplossing ("C is goed").
const EARS_PROTRUSION_RATIO = 0.15;

// Breedte van een oor waar het de hoofdrechthoek raakt ("basis"), als
// fractie van de DWARSAFMETING (bij horizontale oren: de hoogte van het
// bordje; bij verticale oren: de breedte).
const EARS_BASE_WIDTH_RATIO = 0.34;

// Het oor loopt taps toe naar de punt — breedte bij de punt als fractie van
// de basisbreedte hierboven (dus < 1: smaller bij de punt dan bij de
// hoofdrechthoek, als een eenvoudige bevestigingslip).
const EARS_TIP_WIDTH_RATIO = 0.55;

// Afstand van het bevestigingsgat tot de PUNT van het oor, als fractie van
// de uitsteeklengte (EARS_PROTRUSION_RATIO hierboven) — "op een vaste
// afstand van de punt", zoals gevraagd.
const EARS_HOLE_TIP_INSET_RATIO = 0.45;

// Radius van de afgeronde hoeken van de hoofdrechthoek — zelfde verhouding
// als de bestaande rechthoekige vorm gebruikt (zie ProductPreview.tsx,
// `rx={plateWidth * 0.04}` bij de vormen "nummer"/"nummer-1regel"/
// "nummer-2regels"), zodat het middenvlak van een "oren"-bordje er
// consistent met die vormen uitziet.
const EARS_MAIN_RECT_CORNER_RADIUS_RATIO = 0.04;

// Dikte van het omlijstende kader (earColor) rond het middenvlak, als
// fractie van min(breedte, hoogte) van het HELE bordje — toegevoegd n.a.v.
// vergelijking met de aangeleverde productfoto's: daarop loopt de
// oren-kleur als een doorlopend kader om de hele plaat (niet alleen als
// losse oor-tabjes), en groeien de oren daar organisch uit voort.
// Verkleind (12-9-2026, zelfde feedback) van 0.07 naar 0.025 — op de foto's
// is dit kader een dunne rand, geen brede lijst.
//
// Nogmaals verkleind (24-9-2026, feedback Christiaan n.a.v. een met de hand
// getekende rode lijn op een screenshot van "verticaal", vlak bij de hoek
// waar het oor begint: "moet het oor korter bij het vlak beginnen met oor
// zijn"). Via AskUserQuestion is dit stapsgewijs vastgesteld: de oorlengte
// zelf (EARS_PROTRUSION_RATIO) bleek al goed ("A: huidig" bevestigd) — het
// ging dus niet om de punt van het oor, maar om de kaderrand rond het
// middenvlak, die bij "horizontaal"/"verticaal" (anders dan bij
// "vier-hoeken", zie EARS_CORNER_FRAME_RING_RATIO) in de hoeken bij de oren
// extra breed oogt (diagonale afstand van de scherpe buitenhoek tot de
// afgeronde binnenhoek is langer dan de loodrechte kaderdikte elders).
// Getest met een 3-weg vergelijking (2,5% "huidig" / 1,2% "dunner" / ~0%
// "minimaal"); Christiaan koos 1,2% ("D"), met de expliciete eis dat het
// vierkant de buitenrand nooit mag raken. Bij 1,2% houdt het vierkant (via
// toSquareRect, begrensd door de kortste zijde min 2× deze kaderdikte) over
// de hele reeks bordjesmaten ruim voldoende marge tot de buitenrand — de
// eis blijft dus gegarandeerd, ook al is de rand nu smaller.
//
// Weer vergroot (24-9-2026, samen met EARS_PROTRUSION_RATIO hierboven, zie
// de toelichting daar): nu de oorlengte is aangepast zodat de marge aan
// beide kanten van het middenvlak precies gelijk is, is de kaderdikte hier
// ook verruimd van 1,2% naar 2,0% (van 1,2mm naar 2,0mm bij 130×100/
// 100×130mm) — dit lost de klacht "middenvlak te dicht op de rand aan de
// kant zonder oren" op, en omdat de marge nu aan beide kanten identiek is,
// wordt de oor-kant tegelijk krapper (van 3,2mm naar 2,0mm) in plaats van
// ruimer — precies de gevraagde richting. Bevestigd door Christiaan via
// een gerenderde 3-weg vergelijking (variant C, "allebei").
const EARS_FRAME_THICKNESS_RATIO = 0.02;

// "Vier-hoeken"-stijl: op verzoek van Christiaan, n.a.v. een foto van het
// echte bordje "59", kreeg deze stijl op 17-9-2026 eerst losse, uitstekende
// hoekblokjes ("oren") met de schroef erin. Na een aantal rondes bleek dat
// niet te werken: het blokje-met-piepklein-gaatje oogde als een los
// aanhangsel aan de rand (Christiaan: "Je hebt een apart vierkantje aan de
// rand hangen met een piepklein schroefgaatje"). De blokjes zijn daarom
// weer verwijderd (cornerTabs is bij deze stijl nu altijd leeg) en de
// schroef staat weer los van zo'n blokje, in de kaderring zelf — zie de
// toelichting bij de schroefgaatjes-constanten hieronder.
const EARS_CORNER_MAIN_BODY_INSET_RATIO = 0.05; // inspringing van het rechte-randen-hoofdvlak t.o.v. de ware rand
// Verkleind 17-9-2026 (van 0.09 naar 0.035), op verzoek van Christiaan na het
// vergelijken van de eerste versie met de foto van het echte bordje ("59"):
// de kaderrand was te dik, waardoor het middenvlak te ver van de rand af
// stond. Een dunnere ring schuift het middenvlak dichter naar de rand (maar
// blijft, per ontwerp, altijd een zichtbare kaderrand houden — het middenvlak
// komt dus nooit tót of over de ware rand).
// Nogmaals verkleind 17-9-2026 (van 0.035 naar 0.02), op verzoek van
// Christiaan na nóg een keer vergelijken met de foto van "59": het
// middenvlak mocht nog dichter naar de rand — met behoud van een zichtbare
// kaderrand (komt dus nooit tót of over de rand).
const EARS_CORNER_FRAME_RING_RATIO = 0.02; // dikte van de kaderrand, van het hoofdvlak tot het middenvlak
const EARS_CORNER_INNER_RADIUS_RATIO = 0.12; // afronding van het middenvlak, t.o.v. zijn eigen kortste zijde
// Schroefstraal bij "vier-hoeken": als verhouding van de gewone, vaste
// schroefstraal (getScrewRadiusMm) die de rechthoekige vormen gebruiken —
// op verzoek van Christiaan (17-9-2026) "iets groter, zoals bij de andere
// huisnummerbordjes". Niet 1:1 diezelfde straal, want de kaderring is hier
// veel dunner (zie EARS_CORNER_FRAME_RING_RATIO); bij de volle, gewone
// straal zou het gaatje alsnog de kaderlijn of de vlaklijn raken. Deze
// verhouding is zo gekozen dat er, gemeten vanaf het middelpunt van het
// gaatje (zie holeOffsetMm in getEarsGeometry) tot aan beide lijnen, ruim
// een millimeter vrije, niet-rakende ruimte overblijft.
const EARS_CORNER_HOLE_RADIUS_SCREW_RATIO = 0.7;

/**
 * Bouwt een gesloten SVG-(sub)pad voor een rechthoek met afgeronde hoeken —
 * los stuk gereedschap zodat we zowel de buiten- als de binnencontour van
 * het kader als los subpad in één `d`-string (evenodd) kunnen combineren
 * (een <rect> met `rx` kan niet in zo'n gecombineerde string worden
 * ingevoegd).
 */
function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r === 0) {
    return `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;
  }
  return [
    `M ${x + r} ${y}`,
    `L ${x + width - r} ${y}`,
    `A ${r} ${r} 0 0 1 ${x + width} ${y + r}`,
    `L ${x + width} ${y + height - r}`,
    `A ${r} ${r} 0 0 1 ${x + width - r} ${y + height}`,
    `L ${x + r} ${y + height}`,
    `A ${r} ${r} 0 0 1 ${x} ${y + height - r}`,
    `L ${x} ${y + r}`,
    `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
    `Z`,
  ].join(" ");
}

/**
 * Dwingt een rechthoek af tot een vierkant, gecentreerd binnen dezelfde
 * ruimte — op verzoek van Christiaan (12-9-2026): "het vlak waar de
 * cijfers/letters in staan, moet ten alle tijden vierkant blijven" bij de
 * 3 "oren"-vormen. "horizontaal"/"verticaal" hebben een niet-vierkante
 * bordjesmaat (130×100 resp. 100×130mm), dus zonder deze stap zou het
 * middenvlak daar een niet-vierkante rechthoek worden — de kortste zijde
 * (breedte of hoogte) bepaalt de zijde van het vierkant, en de overgebleven
 * ruimte op de andere as komt aan weerszijden gelijk terecht bij het kader
 * (earColor), niet bij het middenvlak (plateColor). Bij "vier-hoeken" is
 * de rechthoek altijd al vierkant (vaste maat 160×160mm), dus daar heeft
 * dit geen effect.
 */
function toSquareRect<T extends { xMm: number; yMm: number; widthMm: number; heightMm: number }>(
  rect: T
): T {
  const side = Math.min(rect.widthMm, rect.heightMm);
  return {
    ...rect,
    xMm: rect.xMm + (rect.widthMm - side) / 2,
    yMm: rect.yMm + (rect.heightMm - side) / 2,
    widthMm: side,
    heightMm: side,
  };
}

export interface EarHoleGeometry {
  xMm: number;
  yMm: number;
  radiusMm: number;
  /**
   * "screw" tekent een zichtbare schroefkop (zoals de bestaande
   * rechthoekige vorm) — hoort bij "vier-hoeken", waar de foto's een
   * vastgeschroefd plaatje tonen. "plain" tekent een kaal, leeg
   * bevestigingsoog zonder schroefkop — hoort bij de oren van
   * "horizontaal"/"verticaal" (op de aangeleverde productfoto's zijn dat
   * lege ophangogen, geen zichtbare schroeven).
   */
  style: "screw" | "plain";
}

export interface EarsGeometry {
  /**
   * Het zichtbare middenvlak (plateColor) — een VIERKANT (zie
   * toSquareRect) met licht afgeronde hoeken, altijd gecentreerd binnen
   * de eigenlijke (mogelijk niet-vierkante) beschikbare ruimte.
   */
  innerRect: {
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
    radiusMm: number;
  };
  /**
   * Het omlijstende kader (earColor) als ÉÉN aaneengesloten SVG-pad
   * (evenodd fill-rule: buitencontour + binnencontour van `innerRect` als
   * "gat"), inclusief de puntige oren bij "horizontaal"/"verticaal". Bij
   * "vier-hoeken" is dit een gewone kaderring rond de hele rechthoek.
   *
   * Dit verving (12-9-2026, n.a.v. vergelijking met de aangeleverde
   * productfoto's) de eerdere aanpak met losse, zwevende oor-tabjes op een
   * smaller middenvlak: op de foto's loopt de oren-kleur namelijk als een
   * doorlopend kader om de HELE plaat (ook bij "vier-hoeken", waar dat
   * kader eerder helemaal ontbrak), en groeien de oren daar organisch uit
   * voort in plaats van als los aanhangsel.
   */
  framePath: string;
  /**
   * De 4 uitstekende hoekblokjes bij "vier-hoeken" (toegevoegd 17-9-2026) —
   * losse, afgeronde vierkantjes (earColor), elk met de schroef in het
   * midden, die net buiten `framePath`'s hoofdvlak uitsteken tot vlak bij de
   * ware rand van het bordje. Bewust GEEN onderdeel van `framePath` zelf
   * (dat zou een gecombineerd evenodd-pad met overlappende deelpaden geven,
   * met het risico op een onbedoeld "gat" waar blokje en hoofdvlak
   * overlappen) — worden in plaats daarvan als eigen, losse vorm getekend,
   * vóór het middenvlak (innerRect) maar ná `framePath`. Leeg bij
   * "horizontaal"/"verticaal": die 2 stijlen tekenen hun puntige oren al
   * rechtstreeks als onderdeel van `framePath` zelf.
   */
  cornerTabs: { xMm: number; yMm: number; widthMm: number; heightMm: number; radiusMm: number }[];
  /** Bevestigingsgaten (in de oren, of bij "vier-hoeken" in het midden van elk hoekblokje). */
  holes: EarHoleGeometry[];
}

/**
 * Bouwt de schematische geometrie (middenvlak + omlijstend kader +
 * bevestigingsgaten) voor één van de 3 "oren"-vormen, in dezelfde
 * mm-coördinaten als de rest van dit bestand (viewBox/canvas van 0 tot
 * widthMm/heightMm — zie ProductPreview.tsx en plate-preview-image.tsx).
 * Wordt door beide gebruikt, zodat de live preview en de e-mailafbeelding
 * nooit uit elkaar kunnen lopen (zie de toelichting bovenaan dit bestand).
 *
 * - "horizontaal"/"verticaal": het kader loopt door tot een punt aan de
 *   linker-/rechter- resp. boven-/onderkant (een langgerekte zeshoek), met
 *   een bevestigingsoog in elke punt. Omdat widthMm/heightMm de buitenmaat
 *   van het HELE bordje (incl. de punten) zijn, ligt het middenvlak
 *   (innerRect) hier smaller/lager dan de volledige canvas — precies zo
 *   veel ingesprongen als de punten uitsteken (EARS_PROTRUSION_RATIO) plus
 *   de kaderdikte (EARS_FRAME_THICKNESS_RATIO).
 * - "vier-hoeken": geen puntige oren, gewoon een kaderring rond de volledige
 *   rechthoek (widthMm × heightMm, met dezelfde afgeronde hoeken als de
 *   bestaande rechthoekige vorm), met 4 zichtbare schroeven dicht bij de
 *   hoeken — hiervoor wordt bewust dezelfde `getScrewPositions`/
 *   `getScrewRadiusMm` hergebruikt die de 4 hoekschroefjes van de bestaande
 *   rechthoekige vorm bepaalt (zelfde `SCREW_INSET_RATIO`), in plaats van
 *   een eigen, aparte hoekverhouding te verzinnen.
 */
export function getEarsGeometry(
  earsStyle: EarsStyle,
  widthMm: number,
  heightMm: number
): EarsGeometry {
  const outerRadiusMm =
    Math.min(widthMm, heightMm) * EARS_MAIN_RECT_CORNER_RADIUS_RATIO;
  const holeRadiusMm = getScrewRadiusMm(widthMm, heightMm);

  if (earsStyle === "vier-hoeken") {
    const minDim = Math.min(widthMm, heightMm);

    // Rechte-randen-hoofdvlak: lichtjes ingesprongen t.o.v. de ware rand
    // (EARS_CORNER_MAIN_BODY_INSET_RATIO) — de hoekblokjes hieronder steken
    // daar zo dadelijk voorbij uit, dat geeft het "oren die uitsteken"-effect
    // dat op Christiaans foto van het echte bordje ("59") te zien is.
    const mainBodyInsetMm = minDim * EARS_CORNER_MAIN_BODY_INSET_RATIO;
    const mainBodyRadiusMm = minDim * EARS_MAIN_RECT_CORNER_RADIUS_RATIO;

    // Middenvlak: net zo ver ingesprongen dat de kaderrand (frameRingMm)
    // overal even dik is — zelfde basisidee als de andere 2 "oren"-stijlen
    // (EARS_FRAME_THICKNESS_RATIO), maar hier als eigen verhouding omdat het
    // hoofdvlak zelf ook al is ingesprongen.
    const frameRingMm = minDim * EARS_CORNER_FRAME_RING_RATIO;
    const innerInsetMm = mainBodyInsetMm + frameRingMm;
    const innerRadiusMm =
      Math.min(widthMm - 2 * innerInsetMm, heightMm - 2 * innerInsetMm) *
      EARS_CORNER_INNER_RADIUS_RATIO;
    // toSquareRect: bij "vier-hoeken" (altijd 160×160mm) heeft dit geen
    // effect (al vierkant) — zie de toelichting bij toSquareRect hierboven.
    const innerRect = toSquareRect({
      xMm: innerInsetMm,
      yMm: innerInsetMm,
      widthMm: widthMm - 2 * innerInsetMm,
      heightMm: heightMm - 2 * innerInsetMm,
      radiusMm: innerRadiusMm,
    });

    // De losse hoekblokjes ("oren") zijn op verzoek van Christiaan
    // (17-9-2026, n.a.v. de schroefgaatjes-discussie hieronder) weer
    // verwijderd: hij vond het blokje-met-piepklein-gaatje eruitzien als
    // een los aanhangsel aan de rand. `cornerTabs` blijft als leeg array
    // bestaan (net als bij "horizontaal"/"verticaal") zodat ProductPreview
    // .tsx/plate-preview-image.tsx niets hoeven te weten van dit verschil —
    // ze tekenen gewoon 0 blokjes.
    const cornerTabs: EarsGeometry["cornerTabs"] = [];

    // Schroefgaatjes: liggen op de diagonaal van elke hoek, in de kaderring
    // zelf (dus niet meer "in een blokje", zie hierboven) — net als bij de
    // gewone rechthoekige vorm (getScrewPositions/getScrewRadiusMm), maar
    // met een eigen positie/straal omdat de kaderring hier veel dunner is
    // dan bij die vorm (zie EARS_CORNER_FRAME_RING_RATIO) en de gewone,
    // vaste schroefstraal (getScrewRadiusMm) hier straal over de kaderlijn
    // of de vlaklijn heen zou steken. In plaats daarvan: het punt waar de
    // buitenkant van het hoofdvlak (mainBodyInsetMm/mainBodyRadiusMm) de
    // hoek-diagonaal kruist, en het punt waar de rand van het middenvlak
    // (innerInsetMm/innerRadiusMm) diezelfde diagonaal kruist — het gaatje
    // komt precies in het midden daartussen, met een straal die aan beide
    // kanten ruim marge overlaat (bevestigd door Christiaan, 17-9-2026, met
    // een rode stip op een ingezoomde hoek-screenshot: “niet de zwarte
    // lijnen raken of overschrijden”).
    const mainBodyDiagMm =
      mainBodyInsetMm + mainBodyRadiusMm * (1 - Math.SQRT1_2);
    const fieldDiagMm = innerInsetMm + innerRadiusMm * (1 - Math.SQRT1_2);
    const holeOffsetMm = (mainBodyDiagMm + fieldDiagMm) / 2;
    // "Iets groter, zoals bij de andere bordjes" (Christiaan, 17-9-2026) —
    // dichter bij getScrewRadiusMm (de vaste schroefstraal van de overige
    // vormen) dan de vorige, kleinere straal, maar met een eigen, kleinere
    // verhouding omdat de beschikbare ruimte hier (zie hierboven) simpelweg
    // kleiner is dan bij die andere vormen.
    const holeRadiusMm = getScrewRadiusMm(widthMm, heightMm) * EARS_CORNER_HOLE_RADIUS_SCREW_RATIO;
    const holes: EarHoleGeometry[] = [
      [holeOffsetMm, holeOffsetMm],
      [widthMm - holeOffsetMm, holeOffsetMm],
      [holeOffsetMm, heightMm - holeOffsetMm],
      [widthMm - holeOffsetMm, heightMm - holeOffsetMm],
    ].map(([xMm, yMm]) => ({
      xMm,
      yMm,
      radiusMm: holeRadiusMm,
      style: "screw",
    }));

    return {
      innerRect,
      framePath: [
        roundedRectPath(
          mainBodyInsetMm,
          mainBodyInsetMm,
          widthMm - 2 * mainBodyInsetMm,
          heightMm - 2 * mainBodyInsetMm,
          mainBodyRadiusMm
        ),
        roundedRectPath(
          innerRect.xMm,
          innerRect.yMm,
          innerRect.widthMm,
          innerRect.heightMm,
          innerRect.radiusMm
        ),
      ].join(" "),
      cornerTabs,
      holes,
    };
  }

  const frameMm = Math.min(widthMm, heightMm) * EARS_FRAME_THICKNESS_RATIO;
  const innerRadiusMm = Math.max(outerRadiusMm - frameMm, outerRadiusMm * 0.3);
  const protrusionMm = Math.min(widthMm, heightMm) * EARS_PROTRUSION_RATIO;
  const holeDistanceFromTipMm = protrusionMm * EARS_HOLE_TIP_INSET_RATIO;

  if (earsStyle === "horizontaal") {
    // Kader loopt door tot een punt links/rechts, in het midden van de
    // linker-/rechterrand.
    const shoulderLeftMm = protrusionMm;
    const shoulderRightMm = widthMm - protrusionMm;
    const midY = heightMm / 2;

    // toSquareRect: 130×100mm is geen vierkante bordjesmaat, dus zonder dit
    // zou het middenvlak een niet-vierkante rechthoek worden — zie de
    // toelichting bij toSquareRect hierboven.
    const innerRect = toSquareRect({
      xMm: shoulderLeftMm + frameMm,
      yMm: frameMm,
      widthMm: shoulderRightMm - shoulderLeftMm - 2 * frameMm,
      heightMm: heightMm - 2 * frameMm,
      radiusMm: innerRadiusMm,
    });

    const outerPath = [
      `M ${shoulderLeftMm} 0`,
      `L ${shoulderRightMm} 0`,
      `L ${widthMm} ${midY}`,
      `L ${shoulderRightMm} ${heightMm}`,
      `L ${shoulderLeftMm} ${heightMm}`,
      `L 0 ${midY}`,
      `Z`,
    ].join(" ");

    return {
      innerRect,
      framePath: [
        outerPath,
        roundedRectPath(
          innerRect.xMm,
          innerRect.yMm,
          innerRect.widthMm,
          innerRect.heightMm,
          innerRect.radiusMm
        ),
      ].join(" "),
      cornerTabs: [],
      holes: [
        { xMm: holeDistanceFromTipMm, yMm: midY, radiusMm: holeRadiusMm, style: "plain" },
        {
          xMm: widthMm - holeDistanceFromTipMm,
          yMm: midY,
          radiusMm: holeRadiusMm,
          style: "plain",
        },
      ],
    };
  }

  // "verticaal" — kader loopt door tot een punt boven/onder, in het midden
  // van de boven-/onderrand.
  const shoulderTopMm = protrusionMm;
  const shoulderBottomMm = heightMm - protrusionMm;
  const midX = widthMm / 2;

  // toSquareRect: 100×130mm is geen vierkante bordjesmaat, dus zonder dit
  // zou het middenvlak een niet-vierkante rechthoek worden — zie de
  // toelichting bij toSquareRect hierboven.
  const innerRect = toSquareRect({
    xMm: frameMm,
    yMm: shoulderTopMm + frameMm,
    widthMm: widthMm - 2 * frameMm,
    heightMm: shoulderBottomMm - shoulderTopMm - 2 * frameMm,
    radiusMm: innerRadiusMm,
  });

  const outerPath = [
    `M ${midX} 0`,
    `L ${widthMm} ${shoulderTopMm}`,
    `L ${widthMm} ${shoulderBottomMm}`,
    `L ${midX} ${heightMm}`,
    `L 0 ${shoulderBottomMm}`,
    `L 0 ${shoulderTopMm}`,
    `Z`,
  ].join(" ");

  return {
    innerRect,
    framePath: [
      outerPath,
      roundedRectPath(
        innerRect.xMm,
        innerRect.yMm,
        innerRect.widthMm,
        innerRect.heightMm,
        innerRect.radiusMm
      ),
    ].join(" "),
    cornerTabs: [],
    holes: [
      { xMm: midX, yMm: holeDistanceFromTipMm, radiusMm: holeRadiusMm, style: "plain" },
      {
        xMm: midX,
        yMm: heightMm - holeDistanceFromTipMm,
        radiusMm: holeRadiusMm,
        style: "plain",
      },
    ],
  };
}

// Vaste typografie voor de 3 "oren"-vormen — er is voor deze vormen bewust
// GEEN lettertypekeuze voor de klant (ProductShape.hasFontChoice: false,
// zie types/product.ts/config/product-options.ts). Op verzoek van
// Christiaan (12-9-2026) is dit vaste lettertype hetzelfde als het al
// bestaande, door de klant kiesbare "Bodoni"-lettertype van de 4
// oorspronkelijke vormen (Bodoni Moda, zie de "bodoni"-regel in
// productFonts/config/product-options.ts en de font-declaratie in
// app/layout.tsx) — dus GEEN apart systeem-lettertype meer. `var(--font-
// bodoni)` is dezelfde CSS-variabele die productFonts voor "bodoni"
// gebruikt en staat al globaal beschikbaar (app/layout.tsx); Georgia/serif
// blijven als terugval voor het geval die variabele onverhoopt ontbreekt.
//
// 2-12-2026 (op verzoek van Christiaan): de CIJFERS op deze 3 vormen staan
// nu in "Oud Hollands Klassiek 2.0" (var(--font-oud-hollands-klassiek), zie
// app/layout.tsx). Dat lettertype geldt alleen voor 0-9 (unicode-
// range), dus letters in bv. "25A" vallen vanzelf terug op Bodoni Moda en
// houden hun bestaande weergave. Deze CSS-stack geldt voor de live preview
// (ProductPreview.tsx); de e-mailafbeelding (lib/email/plate-preview-
// image.tsx) laadt hetzelfde lettertype sinds 2-12-2026 apart (.ttf).
// 4-12-2026: de live preview gebruikt nu "Oud Hollands Klassiek 2.2" voor
// het hele huisnummer, ook de letters (zie measureEars22NumberWidthEm). De
// EARS_LETTER_*-waarden hieronder gelden alleen nog voor de
// e-mailafbeelding (2.0).
export const EARS_NUMBER_FONT_STACK =
  "var(--font-oud-hollands-klassiek), var(--font-bodoni), Georgia, serif";
export const EARS_NUMBER_FONT_WEIGHT = 700;

// Synthetische "lettertype-id" — bestaat niet in productFonts (dat zou een
// door de klant kiesbaar lettertype suggereren) — puur om computeAutoFit
// (text-fit.ts) en de regelafstand hieronder een op EARS_NUMBER_FONT_STACK
// afgestemde teken-/regelverhouding te laten gebruiken in plaats van de
// algemene standaardwaarde. Zie CHAR_WIDTH_RATIO_BY_FONT in text-fit.ts
// (teken-breedteverhouding) en LINE_GAP_RATIO_BY_FONT hieronder
// (regelafstand) — sinds 12-9-2026 dezelfde waarden als "bodoni" zelf (zie
// daar), want EARS_NUMBER_FONT_STACK IS nu het Bodoni-lettertype.
export const EARS_AUTOFIT_FONT_KEY = "ears-fixed-serif";

// Kleinere basismarge-verhouding voor computeAutoFit (text-fit.ts) bij de 3
// "oren"-vormen — op verzoek van Christiaan (12-9-2026: "cijfers en letters
// mogen nog groter, maar niet de rand van het vlak raken"). De standaard
// MARGIN_RATIO (0.09) in text-fit.ts is afgestemd op de 4 oorspronkelijke
// vormen, waar de tekst in het VOLLEDIGE bordje staat; bij de "oren"-vormen
// staat de tekst al in het kleinere middenvlak (binnen het kader, zie
// getEarsGeometry) — daar mag dus een kleinere marge, en dat maakt het
// huisnummer navenant groter, zonder de rand van het middenvlak te raken.
export const EARS_TEXT_MARGIN_RATIO = 0.04;

// Superscript-weergave van letters achter een huisnummer (bv. "12A" →
// cijfers "12" gewoon groot, letter "A" kleiner en boven uitgelijnd) —
// toegevoegd 25-9-2026 op verzoek van Christiaan. Zuiver presentatie: de
// opgeslagen/verzonden tekst (customText) blijft altijd de volledige,
// platte string ("12A") — dit splitst alleen de tekst in cijfer-/
// letterreeksen zodat elke renderer (ProductPreview.tsx,
// plate-preview-image.tsx, ConfigurationSummary.tsx, PaymentIssueContact.tsx)
// zelf de bijpassende JSX/HTML voor de superscript-weergave kan opbouwen —
// vandaar hier alleen de splitsing zelf (geen JSX), want de renderers
// verschillen te veel in opbouw (React-DOM met Tailwind, Satori met alleen
// inline "display:flex", en kale HTML-strings) om één gedeelde
// weergavefunctie voor te schrijven.
export interface HouseNumberSegment {
  text: string;
  isLetters: boolean;
}

export function splitHouseNumberSegments(text: string): HouseNumberSegment[] {
  const matches = text.match(/[0-9]+|[^0-9]+/g);
  if (!matches) return [{ text, isLetters: false }];
  return matches.map((segment) => ({
    text: segment,
    isLetters: !/[0-9]/.test(segment),
  }));
}

// Lettergrootte van de superscript-letters t.o.v. de cijfers (bv. bij "12A"
// wordt de "A" 62% van de cijfergrootte) — gebruikt door zowel de live
// preview als de e-mailafbeelding, zodat beide er hetzelfde uitzien.
export const HOUSE_NUMBER_SUPERSCRIPT_RATIO = 0.62;

// Bewust NIET gebruikt in de "Huisnummer"-tekstregel van de 4
// e-mailsjablonen (lib/email/templates/*.ts): op verzoek van Christiaan
// (25-9-2026) toont die regel daar altijd gewoon platte tekst ("12A") —
// alleen de meegestuurde voorbeeldafbeelding van het bordje (hierboven,
// plate-preview-image.tsx) toont de letter(s) als superscript. Er stond
// hier eerder ook een `formatHouseNumberHtml()`-helper (native <sup> in de
// e-mail-HTML) — die is om diezelfde reden weer verwijderd.


// ---------------------------------------------------------------------------
// Ovaal bord: kader, schroefjes en tekstgrootte (23-11-2026, op verzoek van
// Christiaan: kader zoals op de foto, tekst zo groot mogelijk met genoeg
// ruimte tot het kader, en ook een rij brede letters (WWWWW) moet passen).
// ---------------------------------------------------------------------------

// Afstand van het schroefje (midden) tot de rand op de lange as, t.o.v.
// min(breedte, hoogte). Iets meer dan de kaderlijn (FRAME_EDGE_INSET_RATIO
// 0,03), zodat het schroefje net binnen de kaderlijn valt en de inkeping
// er netjes omheen loopt.
const OVAL_SCREW_OFFSET_RATIO = 0.036;
// Straal van de inkeping rond het schroefje, als veelvoud van de schroefstraal.
const OVAL_NOTCH_RADIUS_FACTOR = 2.1;
// Vrije ruimte tussen tekst en kaderlijn (ook zonder kader aangehouden,
// zodat de tekst met en zonder kader even groot is), t.o.v. min(b, h).
const OVAL_TEXT_GAP_RATIO = 0.05;

export function getOvalScrewOffsetMm(widthMm: number, heightMm: number): number {
  return Math.min(widthMm, heightMm) * OVAL_SCREW_OFFSET_RATIO;
}

/** Geometrie van het ovale kader voor een LIGGEND ovaal (W ≥ H). */
function getOvalFrameGeometry(W: number, H: number) {
  const minDim = Math.min(W, H);
  const fi = minDim * FRAME_EDGE_INSET_RATIO;
  const cx = W / 2;
  const cy = H / 2;
  const rx = W / 2 - fi;
  const ry = H / 2 - fi;
  const screwR = getScrewRadiusMm(W, H);
  const notchR = screwR * OVAL_NOTCH_RADIUS_FACTOR;
  // afstand van het midden tot het schroefje, langs de lange as
  const screwDx = W / 2 - getOvalScrewOffsetMm(W, H);
  // Snijpunt kaderellips ↔ inkepingscirkel (rechter schroefje), via
  // bisectie op de ellipshoek t (0 = rechter top van de ellips).
  const dist = (t: number) => Math.hypot(rx * Math.cos(t) - screwDx, ry * Math.sin(t));
  let lo = 0;
  let hi = Math.PI / 2;
  if (dist(lo) >= notchR) {
    // inkeping raakt de kaderlijn niet (kan niet bij de huidige verhoudingen)
    hi = 1e-6;
  } else {
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (dist(mid) < notchR) lo = mid;
      else hi = mid;
    }
  }
  return { minDim, fi, cx, cy, rx, ry, notchR, screwDx, t0: hi };
}

// Gemeten letterbeelden (23-11-2026, in de browser gemeten met de echte
// webfonts), als fractie van de lettergrootte:
// - digit/W/M/letter: breedte per teken (letter = overige letters, ruim);
// - halfH: halve hoogte van het letterbeeld t.o.v. het midden van de regel
//   (incl. kleine verschuiving tussen regelmidden en letterbeeld);
// - overhang: extra breedte die buiten de tekenbreedte uitsteekt (script).
interface FontBox {
  digit: number;
  W: number;
  M: number;
  letter: number;
  halfH: number;
  overhang: number;
}
const FONT_BOX_BY_ID: Record<string, FontBox> = {
  bodoni: { digit: 0.6, W: 1.12, M: 0.92, letter: 0.8, halfH: 0.44, overhang: 0.02 },
  "fette-fraktur": { digit: 0.48, W: 0.88, M: 0.93, letter: 0.75, halfH: 0.41, overhang: 0.02 },
  colonel: { digit: 0.68, W: 1.0, M: 0.89, letter: 0.75, halfH: 0.38, overhang: 0.02 },
  times: { digit: 0.5, W: 1.0, M: 0.95, letter: 0.75, halfH: 0.35, overhang: 0.02 },
  "schwitserland-schmal": { digit: 0.51, W: 0.75, M: 0.77, letter: 0.6, halfH: 0.38, overhang: 0.02 },
  "commercial-script": { digit: 0.58, W: 0.98, M: 1.0, letter: 0.85, halfH: 0.51, overhang: 0.2 },
};
const DEFAULT_FONT_BOX: FontBox = { digit: 0.62, W: 1.12, M: 1.0, letter: 0.85, halfH: 0.45, overhang: 0.05 };

// Breedte per teken (in 1/1000 van de lettergrootte), 23-11-2026 in de
// browser gemeten met de echte webfonts, voor de tekens in MEASURED_CHARS.
const MEASURED_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,-'&/()";
const CHAR_WIDTHS_BY_FONT: Record<string, string> = {
  "bodoni": "801,710,725,770,644,619,769,806,431,545,780,631,915,783,775,686,775,755,605,699,740,801,1120,808,749,626,580,638,527,638,533,412,640,628,327,335,647,364,893,628,567,638,638,495,452,369,629,570,827,585,601,486,659,494,599,570,639,535,609,539,599,609,250,259,277,359,259,861,528,374,376",
  "fette-fraktur": "686,708,527,632,593,499,719,601,519,548,706,569,921,671,794,633,789,703,720,616,687,602,877,677,657,593,450,428,383,411,388,271,474,436,229,234,347,271,659,454,422,460,430,396,438,283,478,458,630,408,477,379,505,359,535,501,480,481,466,481,467,459,244,247,245,415,169,520,684,274,298",
  "colonel": "687,670,568,680,616,576,660,716,330,425,683,541,885,716,698,645,698,674,612,581,690,663,996,678,633,618,558,578,465,578,557,437,578,588,299,299,576,299,857,588,572,578,578,425,498,427,586,551,846,566,588,534,660,402,614,610,654,628,662,576,676,662,260,330,330,379,300,739,429,374,374",
  "times": "722,667,722,722,667,611,778,778,389,500,778,667,944,722,778,611,778,722,556,667,722,722,1000,722,722,667,500,556,444,556,444,333,500,556,278,333,556,278,833,556,500,556,556,444,389,333,556,500,722,500,500,444,500,500,500,500,500,500,500,500,500,500,250,250,250,333,278,833,278,333,333",
  "schwitserland-schmal": "597,561,570,565,491,476,585,614,270,490,553,479,758,612,604,568,604,553,540,542,571,578,750,560,542,530,471,495,460,496,479,328,503,492,252,245,478,252,742,492,498,495,497,331,454,307,492,449,633,452,445,452,505,505,505,505,505,505,505,505,505,505,230,291,245,361,162,579,332,323,324",
  "commercial-script": "795,797,628,792,485,612,527,853,651,596,843,750,935,724,548,629,702,857,514,550,504,502,841,851,630,779,418,384,334,441,323,333,449,443,222,188,420,223,701,509,367,421,455,333,291,209,432,396,563,442,444,339,563,389,621,593,730,584,607,512,540,590,246,197,181,337,185,772,285,336,412",
};
const parsedWidths: Record<string, Map<string, number>> = {};
function widthMapFor(fontId: string | null | undefined): Map<string, number> | null {
  if (!fontId || !(fontId in CHAR_WIDTHS_BY_FONT)) return null;
  if (!parsedWidths[fontId]) {
    const values = CHAR_WIDTHS_BY_FONT[fontId].split(",").map(Number);
    const map = new Map<string, number>();
    Array.from(MEASURED_CHARS).forEach((ch, i) => map.set(ch, values[i] / 1000));
    parsedWidths[fontId] = map;
  }
  return parsedWidths[fontId];
}

function charWidth(box: FontBox, char: string, map: Map<string, number> | null): number {
  if (map) {
    const direct = map.get(char);
    if (direct !== undefined) return direct;
    // é → e, Ü → U, enz.
    const base = char.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const viaBase = map.get(base);
    if (viaBase !== undefined) return viaBase;
    // onbekend teken: ruim rekenen (zo breed als een W)
    return map.get("W") ?? box.W;
  }
  if (/[0-9]/.test(char)) return box.digit;
  if (char === "W" || char === "w") return box.W;
  if (char === "M" || char === "m") return box.M;
  return box.letter;
}

/**
 * Breedte van een tekst in "em" (× lettergrootte = breedte), op basis van de
 * gemeten tekenbreedtes per lettertype (23-11-2026). Bij het huisnummer
 * (superscriptLetters) tellen letters als superscript mee
 * (HOUSE_NUMBER_SUPERSCRIPT_RATIO), zoals ze ook getoond worden.
 */
export function measureTextWidthEm(
  text: string,
  fontId: string | null | undefined,
  superscriptLetters = false
): number {
  const box = (fontId && FONT_BOX_BY_ID[fontId]) || DEFAULT_FONT_BOX;
  const map = widthMapFor(fontId);
  let width = box.overhang;
  const segments = superscriptLetters
    ? splitHouseNumberSegments(text)
    : [{ text, isLetters: false }];
  for (const seg of segments) {
    const scale = superscriptLetters && seg.isLetters ? HOUSE_NUMBER_SUPERSCRIPT_RATIO : 1;
    for (const ch of seg.text) width += charWidth(box, ch, map) * scale;
  }
  return width;
}

// Breedte (in em) van het huisnummer op de 3 "oren"-vormen in de LIVE
// PREVIEW (2-12-2026). De cijfers staan daar in "Oud Hollands Klassiek
// 2.0" (zie EARS_NUMBER_FONT_STACK), die veel smaller is dan Bodoni; met de
// vaste Bodoni-verhouding ("ears-fixed-serif" in text-fit.ts) werd het
// nummer daardoor onnodig klein. Cijferbreedtes hieronder zijn de echte
// tekenbreedtes uit het fontbestand (app/fonts/OudHollandsKlassiek2-
// Regular.woff2, in 1/1000 em). Letters/andere tekens worden nog steeds in
// Bodoni getoond (als superscript), dus die tellen met de gemeten Bodoni-
// breedtes mee. Gebruikt door de live preview én (sinds 2-12-2026) de
// e-mailafbeelding.
const EARS_DIGIT_WIDTHS: Record<string, number> = {
  "0": 0.437, "1": 0.29, "2": 0.413, "3": 0.428, "4": 0.447,
  "5": 0.442, "6": 0.399, "7": 0.427, "8": 0.441, "9": 0.398,
};
// Kleine veiligheidsmarge tegen renderverschillen tussen browsers (zelfde
// gedachte als de 4% bij CHAR_WIDTH_RATIO_BY_FONT in text-fit.ts).
const EARS_WIDTH_SAFETY = 1.04;
// Grootte van letters achter het huisnummer (bv. de "A" in "25A") op de 3
// "oren"-vormen, t.o.v. de cijfergrootte — 2-12-2026 op verzoek van
// Christiaan ("de letters mogen groter") groter dan de algemene
// HOUSE_NUMBER_SUPERSCRIPT_RATIO (0.62). Live preview én e-mailafbeelding;
// de borden zonder oren houden 0.62.
export const EARS_LETTER_RATIO = 0.8;
// Plaatsing van die letters (2-12-2026, na een test in Safari): de letter
// staat op dezelfde basislijn als de cijfers (alignItems "baseline") en wordt
// daarna precies zo ver omhoog geschoven dat de bovenkant van de letter
// gelijk ligt met de bovenkant van de cijfers. Zo hangt de plaatsing niet
// meer af van hoe een browser (of de e-mailrenderer) de regelhoogte van twee
// verschillende lettertypes berekent — dat verschilde tussen Chrome, Safari
// en de e-mailafbeelding. Letters staan expliciet in Bodoni Moda.
// Cijferhoogte Oud Hollands Klassiek: 0,74 em; hoofdletterhoogte Bodoni
// Moda: ±0,764 em (gemeten uit de fontbestanden).
// Langgerekt huisnummer op de oren-vormen (2-12-2026, op verzoek van
// Christiaan): is het nummer door de BREEDTE beperkt (bv. "25A", "1234"),
// dan blijft er boven en onder ruimte over. Het hele nummer wordt dan
// verticaal uitgerekt (scaleY) tot het de hoogte net zo vult als een kort
// nummer, met deze bovengrens zodat de cijfers niet vervormd ogen.
// 2-12-2026 (tweede stap, "ook de 4 mag uitgerekter"): niet alleen brede
// nummers, maar elk nummer wordt uitgerekt tot de CIJFERS (inkt, 0,74 em)
// EARS_FILL van de beschikbare hoogte vullen — ook een enkel cijfer.
export const EARS_MAX_STRETCH = 1.6;
const EARS_FILL = 0.95;
export function earsStretchFactor(widthLimitedSizeMm: number, heightLimitedSizeMm: number): number {
  if (!(widthLimitedSizeMm > 0)) return 1;
  const wanted = (EARS_FILL * heightLimitedSizeMm) / (EARS_DIGIT_HEIGHT_EM * widthLimitedSizeMm);
  return Math.min(EARS_MAX_STRETCH, Math.max(1, wanted));
}
// Uitrekken vanuit het midden van de cijfers (niet het midden van de
// regelhoogte): de cijfers lopen van 0,08 tot 0,82 em, midden ±45%.
export const EARS_STRETCH_ORIGIN = "50% 45%";
export const EARS_LETTER_FONT_STACK = "var(--font-bodoni), Georgia, serif";
export const EARS_DIGIT_HEIGHT_EM = 0.74;
const BODONI_CAP_HEIGHT_EM = 0.764;
/** Verschuiving omhoog van de letter, in em van de LETTERgrootte. */
export const EARS_LETTER_RAISE_EM =
  (EARS_DIGIT_HEIGHT_EM - EARS_LETTER_RATIO * BODONI_CAP_HEIGHT_EM) / EARS_LETTER_RATIO;
export function measureEarsNumberWidthEm(text: string): number {
  const bodoniBox = FONT_BOX_BY_ID.bodoni;
  const bodoniMap = widthMapFor("bodoni");
  let width = bodoniBox.overhang;
  for (const seg of splitHouseNumberSegments(text)) {
    for (const ch of seg.text) {
      const digit = EARS_DIGIT_WIDTHS[ch];
      width +=
        digit !== undefined
          ? digit
          : charWidth(bodoniBox, ch, bodoniMap) *
            (seg.isLetters ? EARS_LETTER_RATIO : 1);
    }
  }
  return width * EARS_WIDTH_SAFETY;
}

// Live preview van de 3 "oren"-vormen sinds 4-12-2026: het hele huisnummer
// (cijfers én letters) staat in "Oud Hollands Klassiek 2.2" (zie
// app/layout.tsx). De letters zitten in het font al kleiner en verhoogd,
// dus géén aparte verkleining/verschuiving meer in de preview. Breedtes
// hieronder komen uit source/glyphs.json van versie 2.2 (in em). De
// cijfers zijn gelijk aan 2.0 (EARS_DIGIT_WIDTHS). Kerning tussen cijfers
// telt — net als vóór 2.2 — niet mee, zodat een losse "25" exact even groot
// blijft. Na een cijfer krijgt een letter in het font extra ruimte (±0,06
// em); die telt wel mee (EARS22_DIGIT_TO_LETTER_GAP, ruim genomen). De
// bestelmail-afbeelding gebruikt nog measureEarsNumberWidthEm (2.0).
const EARS22_LETTER_WIDTHS: Record<string, number> = {
  A: 0.292, B: 0.262, C: 0.22, D: 0.26, E: 0.26, F: 0.256, G: 0.262, H: 0.289, I: 0.152,
  J: 0.211, K: 0.297, L: 0.254, M: 0.345, N: 0.286, O: 0.238, P: 0.257, Q: 0.265, R: 0.3,
  S: 0.241, T: 0.263, U: 0.269, V: 0.28, W: 0.401, X: 0.277, Y: 0.261, Z: 0.234,
  a: 0.248, b: 0.237, c: 0.202, d: 0.238, e: 0.2, f: 0.167, g: 0.249, h: 0.259, i: 0.137,
  j: 0.162, k: 0.259, l: 0.137, m: 0.373, n: 0.259, o: 0.208, p: 0.238, q: 0.239, r: 0.196,
  s: 0.212, t: 0.159, u: 0.259, v: 0.227, w: 0.352, x: 0.25, y: 0.237, z: 0.203,
  " ": 0.25,
};
const EARS22_DIGIT_TO_LETTER_GAP = 0.062;
export function measureEars22NumberWidthEm(text: string): number {
  const bodoniBox = FONT_BOX_BY_ID.bodoni;
  const bodoniMap = widthMapFor("bodoni");
  let width = bodoniBox.overhang;
  let prev = "";
  for (const ch of text) {
    const digit = EARS_DIGIT_WIDTHS[ch];
    const letter = EARS22_LETTER_WIDTHS[ch];
    if (digit !== undefined) width += digit;
    else if (letter !== undefined) {
      width += letter;
      if (EARS_DIGIT_WIDTHS[prev] !== undefined && ch !== " ") width += EARS22_DIGIT_TO_LETTER_GAP;
    } else {
      // Teken dat niet in 2.2 zit: de browser valt terug op Bodoni Moda.
      width += charWidth(bodoniBox, ch, bodoniMap);
    }
    prev = ch;
  }
  return width * EARS_WIDTH_SAFETY;
}

/**
 * Lettergrootte (mm) van het huisnummer op een OVAAL bord, zo groot
 * mogelijk zodat het hele letterbeeld (rechthoek om de tekst) binnen de
 * kaderellips valt, met OVAL_TEXT_GAP_RATIO ruimte tot de kaderlijn en vrij
 * van de inkepingen rond de schroefjes. Letters na/zonder cijfers worden
 * als superscript (HOUSE_NUMBER_SUPERSCRIPT_RATIO) getoond en zo ook
 * meegerekend. Wordt gebruikt door de live preview én de e-mailafbeelding.
 */
export function computeOvalNumberSizeMm(
  widthMm: number,
  heightMm: number,
  text: string,
  fontId: string | null | undefined
): number {
  const box = (fontId && FONT_BOX_BY_ID[fontId]) || DEFAULT_FONT_BOX;
  const shown = text || "12";
  const hasDigits = /[0-9]/.test(shown);
  const widthFactor = measureTextWidthEm(shown, fontId, true);
  const halfHFactor = box.halfH * (hasDigits ? 1 : HOUSE_NUMBER_SUPERSCRIPT_RATIO);

  const portrait = heightMm > widthMm;
  const W = portrait ? heightMm : widthMm;
  const H = portrait ? widthMm : heightMm;
  const geo = getOvalFrameGeometry(W, H);
  const stroke = geo.minDim * FRAME_STROKE_WIDTH_RATIO;
  const gap = geo.minDim * OVAL_TEXT_GAP_RATIO;
  // vrije ellips binnen de kaderlijn
  const a = geo.rx - stroke / 2 - gap; // lange as
  const b = geo.ry - stroke / 2 - gap; // korte as
  // vrij van de inkepingen: tot hier mag de tekst langs de lange as reiken
  const notchLimit = geo.screwDx - geo.notchR - stroke / 2 - gap;

  // Tekstrechthoek: halve breedte s·wf/2, halve hoogte s·hf. Bij een staand
  // ovaal ligt de lange as verticaal.
  const halfAlongLong = portrait ? halfHFactor : widthFactor / 2;
  const halfAlongShort = portrait ? widthFactor / 2 : halfHFactor;
  const sEllipse =
    1 / Math.sqrt((halfAlongLong / a) ** 2 + (halfAlongShort / b) ** 2);
  const sNotch = notchLimit / halfAlongLong;
  const size = Math.min(sEllipse, sNotch);
  return Math.max(5, Math.floor(size * 10) / 10);
}
