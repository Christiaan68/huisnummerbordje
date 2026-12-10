import type { Metadata } from "next";
import {
  Inter,
  Fraunces,
  UnifrakturCook,
  Bodoni_Moda,
  Saira_Stencil_One,
  Tinos,
  Roboto_Condensed,
  Pinyon_Script,
} from "next/font/google";
import localFont from "next/font/local";
import Script from "next/script";
import { cookies } from "next/headers";
import "./globals.css";
import { ConsentProvider } from "@/components/consent/ConsentProvider";
import { ConsentBanner } from "@/components/consent/ConsentBanner";
import { ConsentPreferencesModal } from "@/components/consent/ConsentPreferencesModal";
import { CONSENT_COOKIE_NAME, parseConsentCookie } from "@/lib/consent/consent";
import { ShopStatusBanner } from "@/components/layout/ShopStatusBanner";
import { VersionCheck } from "@/components/layout/VersionCheck";
import { getShopStatus } from "@/lib/shop-status";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
});

// De 6 lettertypes hieronder zijn de volledige huidige lijst uit
// config/product-options.ts (`productFonts`) — de eerste 5 op 28-8-2026
// toegevoegd op verzoek van Christiaan, ter vervanging van de
// oorspronkelijke 4 systeemlettertypes ("Klassiek"/Georgia, "Modern"/
// Helvetica, "Industrieel"/Bebas Neue, "Elegant"/Playfair Display), die
// dezelfde dag weer verwijderd zijn. Voor een deel ervan was het gevraagde
// lettertype zelf niet (gratis) beschikbaar; in dat geval wordt hieronder
// een gratis Google Font gebruikt die er in stijl dicht bij komt — de
// klant ziet in de configurator gewoon de gevraagde naam (zie
// config/product-options.ts), niet de naam van het vervangende lettertype:
// - "Fette Fraktur" (Duitse gotische druletter) → UnifrakturCook, enige
//   vetgedrukte ("fette") blackletter-google font.
// - "Bodoni" → Bodoni Moda, een moderne Google Fonts-eigen doorontwikkeling
//   van Bodoni's originele 18e-eeuwse ontwerp (geen vervanger nodig, dit IS
//   in feite een Bodoni-lettertype).
// - "Colonel" → Saira Stencil One, gekozen (i.o.m. Christiaan, na overleg
//   over Colonel's betaalde 205TF-licentie) als gratis vervanger met een
//   vergelijkbare strakke, geometrische stencil-uitstraling.
// - "Times" → Tinos, Google's gratis, metrisch compatibele vervanger voor
//   Times New Roman.
// - "Schwitserland Schmal" → Roboto Condensed, als gratis vervanger voor
//   een smal/condensed "Zwitsers" schriftbeeld (vergelijkbaar met het
//   type letter dat eerder "Industrieel"/Bebas Neue invulde, maar dan
//   condensed in plaats van extra-condensed/all-caps).
// - "Commercial Script" (31-8-2026 toegevoegd) → Pinyon Script, een
//   sierlijk, verbonden Google Font in de stijl van een handgeschreven
//   "commercial script"-kalligrafie (net als de vorige 3 vervangingen: de
//   klant ziet de naam "Commercial Script", niet "Pinyon Script"). OFL-
//   gelicentieerd (net als alle andere Google Fonts hier), gecontroleerd
//   via Googles eigen "google/fonts"-repository op GitHub. Bijzonderheid:
//   Pinyon Script bestaat bij Google Fonts alleen in het gewicht Regular
//   (400) — er is geen vette (700) variant, in tegenstelling tot de
//   andere 5 lettertypes. Daarom hieronder ook alleen weight: "400"
//   opgevraagd; de plekken waar de preview/e-mailafbeelding normaal altijd
//   vet (700) tekent, houden voor dit ene lettertype rekening met die
//   uitzondering — zie FONT_WEIGHT_BY_ID in lib/configuration/plate-visual.ts.
//
// Al deze 6 lettertypes worden HIER zelf gehost via next/font/google —
// dezelfde fontbestanden worden dus zowel in de live preview als in de
// e-mailafbeelding gebruikt (zie lib/email/plate-preview-image.tsx), in
// tegenstelling tot de oude "Klassiek"/"Modern" waar de e-mailafbeelding
// nog een apart vervangend lettertype nodig had omdat die twee zelf
// systeemlettertypes waren.
const unifrakturCook = UnifrakturCook({
  subsets: ["latin"],
  weight: "700",
  variable: "--font-fette-fraktur",
  display: "swap",
});

const bodoniModa = Bodoni_Moda({
  subsets: ["latin"],
  variable: "--font-bodoni",
  display: "swap",
});

const sairaStencilOne = Saira_Stencil_One({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-colonel",
  display: "swap",
});

const tinos = Tinos({
  subsets: ["latin"],
  weight: "700",
  variable: "--font-times",
  display: "swap",
});

const robotoCondensed = Roboto_Condensed({
  subsets: ["latin"],
  weight: "700",
  variable: "--font-roboto-condensed",
  display: "swap",
});

// Pinyon Script bestaat bij Google Fonts alleen in gewicht 400 (Regular) —
// zie de toelichting hierboven. next/font/google zou een foutmelding geven
// bij het opvragen van een niet-bestaand gewicht (bv. "700"), vandaar hier
// bewust alleen "400".
const pinyonScript = Pinyon_Script({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-commercial-script",
  display: "swap",
});

// "Oud Hollands Klassiek 2.2" (4-12-2026, op verzoek van Christiaan; was
// 2.0 sinds 2-12-2026) — ALLEEN voor het huisnummer op de 3 "oren"-vormen
// in de live preview (zie EARS_NUMBER_FONT_STACK in
// lib/configuration/plate-visual.ts). Versie 2.2 bevat 0-9, A-Z, a-z en de
// spatie; de letters staan in het font zelf al kleiner en verhoogd naast de
// cijfers (typ gewoon "25a"). De cijfers zijn gelijk aan 2.0. Kerning staat
// aan op het bord (fontKerning "normal" in ProductPreview.tsx): daardoor
// komen bij "25a" de 2 en 5 dichter bij elkaar, een losse "25" blijft gelijk.
// De e-mailafbeelding tekent hetzelfde font als contouren (zie
// lib/email/oud-hollands-klassiek-22-glyphs.ts).
// weight "100 900": het bestand heeft alleen Regular, maar de preview tekent
// de oren-cijfers op gewicht 700 — met dit bereik gebruikt de browser het
// bestand zoals het is, zonder nagemaakte (synthetische) vette versie.
// adjustFontFallback: false, zodat Next.js geen eigen vervanglettertype
// berekent.
const oudHollandsKlassiek = localFont({
  src: "./fonts/OudHollandsKlassiek22-Regular.woff2",
  variable: "--font-oud-hollands-klassiek",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    // Bewust ZONDER de spatie (U+0020): de browser haalt de regelmaten
    // (basislijn) uit het eerste font dat een spatie bevat. Met de spatie
    // erin zou het nummer een paar pixels verschuiven t.o.v. 2.0; zonder
    // blijft een losse "25" exact gelijk. Spaties zijn in een huisnummer op
    // de oren-vormen niet toegestaan (houseNumberEarsSchema).
    { prop: "unicode-range", value: "U+0030-0039, U+0041-005A, U+0061-007A" },
  ],
});

export const metadata: Metadata = {
  title: "Geëmailleerde Huisnummerborden | Duurzaam. Opvallend. Authentiek.",
  description:
    "Ontwerp jouw eigen gepersonaliseerde geëmailleerde Huisnummerbord. Duurzaam, opvallend en authentiek — gemaakt om jarenlang mee te gaan.",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Server-side gelezen, zodat er bij een bezoeker die al eerder een
  // cookiekeuze maakte geen flits van de cookiebanner ontstaat (zie
  // components/consent/ConsentProvider.tsx voor de volledige toelichting).
  const consentCookieRaw = cookies().get(CONSENT_COOKIE_NAME)?.value ?? null;
  const initialAnalyticsGranted =
    parseConsentCookie(consentCookieRaw)?.analytics === true;
  // Winkelstatus uit de beheertool (30-11-2026): melding/bestelpauze,
  // bijvoorbeeld tijdens een vakantie. Valt bij een storing terug op "open".
  const shopStatus = await getShopStatus();

  return (
    <html
      lang="nl"
      className={`${inter.variable} ${fraunces.variable} ${unifrakturCook.variable} ${bodoniModa.variable} ${sairaStencilOne.variable} ${tinos.variable} ${robotoCondensed.variable} ${pinyonScript.variable} ${oudHollandsKlassiek.variable}`}
    >
      <body className="min-h-screen font-sans antialiased">
        {/* Google Consent Mode — standaardstatus, toegevoegd 27-8-2026 in
            het kader van de AVG/cookie-aanpassing (zie
            claude/project-tijdlijn.md). Moet vóór alle andere scripts
            draaien, vandaar strategy="beforeInteractive": zet alle vier
            de consent-signalen standaard op 'denied' vóórdat de
            Google Analytics-tag (hieronder, via ConsentProvider) ook
            maar de kans krijgt om te initialiseren. Geeft een reeds
            bekende toestemming (uit de cookie hierboven) meteen door,
            zodat een terugkerende bezoeker die eerder al akkoord ging
            gewoon meteen gemeten wordt. */}
        <Script id="consent-default" strategy="beforeInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){ window.dataLayer.push(arguments); }
            window.gtag = gtag;
            gtag('consent', 'default', {
              analytics_storage: 'denied',
              ad_storage: 'denied',
              ad_user_data: 'denied',
              ad_personalization: 'denied',
              wait_for_update: 500
            });
            ${
              initialAnalyticsGranted
                ? "gtag('consent', 'update', { analytics_storage: 'granted' });"
                : ""
            }
          `}
        </Script>

        <ConsentProvider initialConsentRaw={consentCookieRaw}>
          <ShopStatusBanner status={shopStatus} />
          {/* "relative": het menu (Header, absoluut gepositioneerd) komt zo
              onder de winkelstatus-balk in plaats van eroverheen. */}
          <div className="relative">{children}</div>
          <ConsentBanner />
          <ConsentPreferencesModal />
          <VersionCheck />
        </ConsentProvider>
      </body>
    </html>
  );
}
