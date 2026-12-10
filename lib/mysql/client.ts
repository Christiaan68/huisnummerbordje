import mysql from "mysql2/promise";
import {
  amsterdamYear,
  formatCreditNoteNumber,
  formatInvoiceNumber,
  startCounterForYear,
} from "@/lib/invoice/invoice-number";

/**
 * Verbinding met de MySQL-database (TiDB Cloud) waarin elke bestelling
 * bewaard wordt, al vanaf het moment dat de klant naar Mollie doorgestuurd
 * wordt (zie app/api/create-payment/route.ts en app/api/mollie-webhook/
 * route.ts, sinds 29-8-2026).
 *
 * Gebruikt een "pool" (een klein aantal herbruikbare verbindingen) in
 * plaats van voor elk verzoek een nieuwe verbinding te openen. De pool
 * staat op een module-niveau variabele, zodat "warme" serverfuncties (die
 * Vercel soms hergebruikt tussen verzoeken) 'm kunnen hergebruiken in
 * plaats van er telkens een nieuwe te maken.
 */
let pool: mysql.Pool | null = null;

export function getPool(): mysql.Pool {
  if (pool) return pool;

  const host = process.env.TIDB_HOST;
  const user = process.env.TIDB_USER;
  const password = process.env.TIDB_PASSWORD;
  // Toegevoegd 30-9-2026 (aparte testomgeving): in een Vercel "Preview" (een
  // testversie van een andere branch dan main — Vercel zet VERCEL_ENV dan op
  // "preview") wordt de aparte testdatabase uit TIDB_TEST_DATABASE gebruikt,
  // als die is ingesteld. Zo komen testbestellingen nooit in de echte
  // orderlijst terecht. Op de echte site (VERCEL_ENV = "production") en zonder
  // TIDB_TEST_DATABASE verandert er niets: dan geldt gewoon TIDB_DATABASE.
  const database =
    (process.env.VERCEL_ENV === "preview" && process.env.TIDB_TEST_DATABASE) ||
    process.env.TIDB_DATABASE;

  if (!host || !user || !password || !database) {
    throw new Error(
      "TIDB_HOST, TIDB_USER, TIDB_PASSWORD of TIDB_DATABASE ontbreekt in de environment variables."
    );
  }

  pool = mysql.createPool({
    host,
    port: process.env.TIDB_PORT ? Number(process.env.TIDB_PORT) : 4000,
    user,
    password,
    database,
    // TiDB Cloud staat alleen beveiligde (TLS-)verbindingen toe, en gebruikt
    // een publiek vertrouwd certificaat (Let's Encrypt) — er is dus géén
    // los certificaatbestand nodig, alleen deze regel.
    ssl: { minVersion: "TLSv1.2" },
    // Klein aantal verbindingen tegelijk: dit project heeft geen hoog
    // verkeer, en een kleine pool voorkomt onnodig veel losse verbindingen
    // vanuit de (mogelijk meerdere, tegelijk actieve) serverfuncties van
    // Vercel. TiDB Cloud's gratis Starter-cluster staat tot 400 gelijktijdige
    // verbindingen toe — hier blijven we daar ruim onder.
    connectionLimit: 3,
    maxIdle: 3,
    // Verbindingen die te lang stil hebben gestaan, worden actief gesloten
    // in plaats van "hangend" te blijven — TiDB Cloud sluit langdurig
    // inactieve verbindingen aan hun kant ook al af.
    idleTimeout: 60_000,
  });

  return pool;
}

export interface NewOrderRow {
  shapeId: string;
  shapeName: string;
  finish: "vlak" | "gewelfd";
  // colorId/colorName: de ENE kleur voor de 4 oorspronkelijke vormen
  // (colorMode "single"). Sinds 9-9-2026 (uitbreiding naar 7 vormen, zie
  // config/product-options.ts) `string | null` in plaats van verplicht
  // `string`: voor de 3 nieuwe "oren"-vormen (colorMode "ears-and-plate")
  // worden deze twee juist NULL meegegeven, en zijn earColorId/earColorName/
  // plateColorId/plateColorName hieronder gevuld — nooit allebei tegelijk.
  // Zie database/mysql/orders-schema.sql (migratie 9-9-2026) voor de
  // bijbehorende ALTER TABLE die color_id/color_name NULL-baar maakt.
  colorId: string | null;
  colorName: string | null;
  // printColorId/printColorName ("Opdruk kleur", toegevoegd 16-9-2026):
  // tweede, verplichte kleur naast colorId/colorName ("Ondergrond kleur")
  // hierboven, alleen voor colorMode "single"-vormen — blijft `null` voor de
  // 3 "oren"-vormen. Zie database/mysql/orders-schema.sql (migratie
  // 16-9-2026) voor de eenmalige ALTER TABLE die deze 2 nieuwe kolommen
  // toevoegt.
  printColorId: string | null;
  printColorName: string | null;
  // earColorId/earColorName/plateColorId/plateColorName: TWEE losse,
  // allebei verplichte kleuren (oren + vlak) voor de 3 nieuwe "oren"-vormen
  // (colorMode "ears-and-plate", toegevoegd 9-9-2026) — uit de aparte
  // kleurenlijst productColorsOren (config/product-options.ts), nooit uit
  // dezelfde lijst als colorId/colorName. Blijven `null` voor de 4
  // oorspronkelijke vormen. Zie database/mysql/orders-schema.sql (migratie
  // 9-9-2026) voor de eenmalige ALTER TABLE die deze 4 nieuwe, optionele
  // kolommen toevoegt.
  earColorId: string | null;
  earColorName: string | null;
  plateColorId: string | null;
  plateColorName: string | null;
  sizeId: string;
  sizeName: string;
  // Sinds 28-8-2026 heeft elk tekstveld zijn eigen lettertype (zie
  // types/configuration.ts). De database-kolommen heten nog steeds
  // font_id/font_name (zie saveOrderToDatabase hieronder) — dat blijft zo
  // om geen bestaande, al bevestigde bestellingen in de tabel te hoeven
  // hernoemen; ze bevatten voortaan gewoon het lettertype van het
  // HUISNUMMER. line1FontId/line1FontName en line2FontId/line2FontName
  // zijn nieuwe, optionele kolommen (alleen gevuld als de gekozen vorm die
  // tekstregel heeft) — zie database/mysql/orders-schema.sql voor de
  // eenmalige ALTER TABLE-migratie die daarvoor nodig was.
  //
  // De 3 "oren"-vormen (toegevoegd 9-9-2026) kennen geen lettertypekeuze
  // (hasFontChoice: false, zie types/product.ts) — numberFontId/
  // numberFontName blijven voor die vormen bewust `""` (leeg), in plaats
  // van deze twee kolommen ook NULL-baar te maken: dat zou de bestaande
  // NOT NULL-eis op font_id/font_name voor alle andere (bestaande) vormen
  // onnodig verzwakken voor een verandering die alleen de 3 nieuwe vormen
  // raakt. Eigen keuze — zie het rapport van deze wijziging.
  numberFontId: string;
  numberFontName: string;
  line1FontId: string | null;
  line1FontName: string | null;
  line2FontId: string | null;
  line2FontName: string | null;
  customText: string;
  extraLine1: string | null;
  extraLine2: string | null;
  numberPosition: "start" | "middle" | "end";
  hasFrame: boolean;
  priceTotalCents: number | null;
  priceColorSurchargeCents: number;
  priceExtraCharsCents: number;
  priceExtraCharsCount: number;
  priceFrameSurchargeCents: number;
  // Leveringskosten (toegevoegd 17-9-2026) — vervoerder + verzendstaffel +
  // prijs, volledig bepaald door de prijsbeheeromgeving op basis van het
  // gekozen product/maat (zie lib/configuration/pricing.ts). `null` kan in
  // de praktijk niet voorkomen op het moment dat een bestelling hier
  // opgeslagen wordt: app/api/create-payment/route.ts blokkeert de
  // betaling al eerder als er geen (geldige) koppeling is (zie
  // calculatePrice — "prijs op aanvraag"-pad) — toch hier `| null`
  // getypeerd, voor het (zeldzame) geval van een heel oude bestelling of
  // een toekomstige aanroeper die dit veld nog niet meegeeft.
  shippingCarrierName: string | null;
  shippingTierName: string | null;
  shippingCostCents: number | null;
  priceSource: "prijstool" | "reservekopie";
  // Prijsopbouw op het moment van bestellen (toegevoegd 25-11-2026,
  // verbouwing prijsstructuur) — zie database/mysql/orders-schema.sql,
  // migratie 25-11-2026. Allemaal per stuk, incl. btw. Bij oude
  // bestellingen zijn deze kolommen leeg (NULL).
  priceModel: "vast" | "inkoop";
  priceListVersion: number | null;
  priceBoardCents: number;
  priceColor1SurchargeCents: number | null;
  priceColor2SurchargeCents: number | null;
  priceExtraCharUnitCents: number;
  priceVatPct: number | null;
  contactName: string;
  contactAddress: string;
  contactPostalCode: string;
  contactCity: string;
  contactEmail: string;
  contactPhone: string | null;
  quantity: string;
}

/**
 * Slaat een configuratie (bestelling) op in de MySQL-database.
 *
 * Sinds de invoering van Mollie (29-8-2026) gebeurt dit AL zodra de klant
 * naar de betaalpagina van Mollie doorgestuurd wordt (zie
 * app/api/create-payment/route.ts) — dus nog vóór er daadwerkelijk betaald
 * is. De nieuwe kolom payment_status staat dan op 'pending' (de standaard-
 * waarde, zie database/mysql/orders-schema.sql). Pas zodra Mollie via de
 * webhook (app/api/mollie-webhook/route.ts) een gelukte betaling bevestigt,
 * gaan de bevestigingsmails ook echt uit en wordt de rij op 'paid' gezet
 * (zie markOrderAsPaid hieronder). Vóór Mollie gebeurde dit allemaal in één
 * keer, ná het versturen van de mails — vandaar dat deze functie nu (in
 * tegenstelling tot vroeger) het nieuw aangemaakte rij-id teruggeeft: dat
 * id is nodig om de bestelling later, bij de webhook, weer terug te vinden.
 */
export async function saveOrderToDatabase(order: NewOrderRow): Promise<number> {
  const db = getPool();
  const [result] = (await db.execute(
    `INSERT INTO configurations (
      shape_id, shape_name, finish, color_id, color_name,
      print_color_id, print_color_name,
      ear_color_id, ear_color_name, plate_color_id, plate_color_name,
      size_id, size_name,
      font_id, font_name, line1_font_id, line1_font_name, line2_font_id, line2_font_name,
      custom_text, extra_line_1, extra_line_2, number_position,
      has_frame,
      price_total_cents, price_color_surcharge_cents, price_extra_chars_cents,
      price_extra_chars_count, price_frame_surcharge_cents,
      shipping_carrier_name, shipping_tier_name, shipping_cost_cents,
      price_source,
      price_model, price_list_version, price_board_cents,
      price_color1_surcharge_cents, price_color2_surcharge_cents,
      price_extra_char_unit_cents, price_vat_pct,
      contact_name, contact_address, contact_postal_code, contact_city,
      contact_email, contact_phone, quantity
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      order.shapeId,
      order.shapeName,
      order.finish,
      order.colorId,
      order.colorName,
      order.printColorId,
      order.printColorName,
      order.earColorId,
      order.earColorName,
      order.plateColorId,
      order.plateColorName,
      order.sizeId,
      order.sizeName,
      order.numberFontId,
      order.numberFontName,
      order.line1FontId,
      order.line1FontName,
      order.line2FontId,
      order.line2FontName,
      order.customText,
      order.extraLine1,
      order.extraLine2,
      order.numberPosition,
      order.hasFrame,
      order.priceTotalCents,
      order.priceColorSurchargeCents,
      order.priceExtraCharsCents,
      order.priceExtraCharsCount,
      order.priceFrameSurchargeCents,
      order.shippingCarrierName,
      order.shippingTierName,
      order.shippingCostCents,
      order.priceSource,
      order.priceModel,
      order.priceListVersion,
      order.priceBoardCents,
      order.priceColor1SurchargeCents,
      order.priceColor2SurchargeCents,
      order.priceExtraCharUnitCents,
      order.priceVatPct,
      order.contactName,
      order.contactAddress,
      order.contactPostalCode,
      order.contactCity,
      order.contactEmail,
      order.contactPhone,
      order.quantity,
    ]
  )) as unknown as [{ insertId: number }, unknown];
  return result.insertId;
}

/**
 * Zet, meteen na het aanmaken van de betaling bij Mollie (zie
 * app/api/create-payment/route.ts), Mollie's eigen kenmerk van de betaling
 * op de net aangemaakte bestelling — zodat de webhook straks, als Mollie
 * alleen dat kenmerk teruggeeft, de bijbehorende bestelling kan terugvinden.
 *
 * mollieCreatedAt (toegevoegd 19-9-2026, voor "Order handmatig bevestigen"
 * in het beheertool): Mollie's eigen `payment.createdAt` — het moment
 * waarop Mollie de betaalopdracht heeft aangemaakt/ontvangen, NIET hetzelfde
 * als de kolom `created_at` hierboven (die wordt door onze eigen server
 * gezet, vóórdat deze functie ooit wordt aangeroepen — zie het uitgebreide
 * onderzoek in database/mysql/orders-schema.sql, migratie 19-9-2026). Wordt
 * hier bewust als `Date` verwacht (niet Mollie's ruwe ISO-8601-tekst) — de
 * `mysql2`-driver zet een `Date`-object correct om naar het datumformaat dat
 * de database verwacht; Mollie's tekstvorm ("2026-09-19T17:54:25.000Z")
 * zou de database anders als een ongeldige datum kunnen afwijzen. De
 * aanroeper doet dus `new Date(payment.createdAt)` vóór het aanroepen van
 * deze functie. Optioneel gehouden (een aanroeper die het niet heeft, mag
 * deze functie nog steeds gebruiken — dan blijft mollie_created_at leeg, en
 * verschijnt de handmatige-bevestigingsknop voor die order later terecht
 * niet, zie lib/mollie/manualConfirmEligibility.ts).
 */
/**
 * Koppelt een (nieuwe) Mollie-betaling aan een bestelling. Zet daarbij
 * BEWUST ook payment_status terug op 'pending' (en payment_failure_reason
 * leeg) — nodig sinds "Alsnog betalen" (retry-payment/route.ts, 28-9-2026):
 * daar wordt voor een bestelling die al op 'expired' stond een HELE NIEUWE
 * Mollie-betaling aangemaakt, en zonder deze terugzet bleef de bestelling in
 * onze database gewoon op 'expired' staan totdat de webhook van de nieuwe
 * betaling binnenkwam — met als gevolg dat de klant, meteen na het (gelukt)
 * betalen, via de bedankt-pagina alsnog "Betaling niet gelukt" te zien kreeg
 * (gefixt 28-9-2026, gemeld door Christiaan na een eigen testbestelling).
 * Voor de EERSTE betaalpoging van een bestelling (create-payment/route.ts)
 * verandert dit niets: payment_status staat dan al op 'pending'.
 */
export async function setOrderMolliePaymentId(
  orderId: number,
  molliePaymentId: string,
  mollieCreatedAt?: Date | null
): Promise<void> {
  const db = getPool();
  await db.execute(
    "UPDATE configurations SET mollie_payment_id = ?, mollie_created_at = ?, payment_status = 'pending', payment_failure_reason = NULL WHERE id = ?",
    [molliePaymentId, mollieCreatedAt ?? null, orderId]
  );
}

/**
 * Zet een bestelling op 'paid' zodra Mollie (via de webhook) een gelukte
 * betaling bevestigt, en registreert het moment daarvan.
 *
 * paymentMethodName/paymentBankName (toegevoegd 16-9-2026, op verzoek van
 * Christiaan) komen rechtstreeks van Mollie (zie getPaymentMethodLabel/
 * getBankName in lib/mollie/client.ts) en worden bewaard zodat het
 * beheertool ze in het orderoverzicht kan tonen — banknaam is optioneel
 * (`null` als Mollie 'm niet meegeeft, bv. bij creditcard).
 *
 * molliePaidAt (toegevoegd 19-9-2026, voor "Order handmatig bevestigen"):
 * Mollie's eigen `payment.paidAt`, als `Date` (zie de toelichting bij
 * mollieCreatedAt/setOrderMolliePaymentId hierboven voor waarom een `Date`
 * i.p.v. Mollie's ruwe ISO-tekst). Dit is BEWUST een aparte kolom naast de
 * bestaande `paid_at = NOW()` hieronder — `paid_at` blijft ongewijzigd
 * "wanneer onze applicatie deze rij heeft bijgewerkt" (voor het geval daar
 * elders al op vertrouwd wordt), `mollie_paid_at` is Mollie's eigen,
 * onafhankelijk bepaalde moment van "betaald".
 */
export async function markOrderAsPaid(
  orderId: number,
  molliePaymentId: string,
  paymentMethodName?: string | null,
  paymentBankName?: string | null,
  molliePaidAt?: Date | null
): Promise<void> {
  const db = getPool();
  await db.execute(
    "UPDATE configurations SET payment_status = 'paid', mollie_payment_id = ?, paid_at = NOW(), mollie_paid_at = ?, payment_method_name = ?, payment_bank_name = ? WHERE id = ?",
    [molliePaymentId, molliePaidAt ?? null, paymentMethodName ?? null, paymentBankName ?? null, orderId]
  );
}

/**
 * Zet een bestelling op 'failed'/'expired'/'canceled' zodra Mollie (via de
 * webhook) zo'n eindstatus bevestigt. Er gaan in deze gevallen nooit
 * bevestigingsmails uit.
 *
 * paymentMethodName/paymentBankName/paymentFailureReason (toegevoegd
 * 16-9-2026, zie markOrderAsPaid hierboven): dezelfde herkomst (Mollie
 * zelf, via lib/mollie/client.ts). paymentFailureReason blijft `null` als
 * Mollie zelf geen reden meegeeft — er wordt hier nooit een reden verzonnen.
 */
export async function updateOrderPaymentStatus(
  orderId: number,
  status: "failed" | "expired" | "canceled",
  molliePaymentId: string,
  paymentMethodName?: string | null,
  paymentBankName?: string | null,
  paymentFailureReason?: string | null
): Promise<void> {
  const db = getPool();
  await db.execute(
    "UPDATE configurations SET payment_status = ?, mollie_payment_id = ?, payment_method_name = ?, payment_bank_name = ?, payment_failure_reason = ? WHERE id = ?",
    [
      status,
      molliePaymentId,
      paymentMethodName ?? null,
      paymentBankName ?? null,
      paymentFailureReason ?? null,
      orderId,
    ]
  );
}

export interface OrderRow {
  id: number;
  shape_id: string;
  shape_name: string;
  finish: "vlak" | "gewelfd";
  // Sinds 9-9-2026 (uitbreiding naar 7 vormen) `string | null` — zie
  // NewOrderRow hierboven voor de volledige toelichting: NULL voor de 3
  // "oren"-vormen (colorMode "ears-and-plate"), die in plaats daarvan
  // ear_color_id/ear_color_name/plate_color_id/plate_color_name gebruiken.
  color_id: string | null;
  color_name: string | null;
  print_color_id: string | null;
  print_color_name: string | null;
  ear_color_id: string | null;
  ear_color_name: string | null;
  plate_color_id: string | null;
  plate_color_name: string | null;
  size_id: string;
  size_name: string;
  font_id: string;
  font_name: string;
  line1_font_id: string | null;
  line1_font_name: string | null;
  line2_font_id: string | null;
  line2_font_name: string | null;
  custom_text: string;
  extra_line_1: string | null;
  extra_line_2: string | null;
  number_position: "start" | "middle" | "end";
  has_frame: number;
  price_total_cents: number | null;
  price_color_surcharge_cents: number;
  price_extra_chars_cents: number;
  price_extra_chars_count: number;
  price_frame_surcharge_cents: number;
  // Leveringskosten (toegevoegd 17-9-2026) — zie de toelichting bij
  // NewOrderRow hierboven.
  shipping_carrier_name: string | null;
  shipping_tier_name: string | null;
  shipping_cost_cents: number | null;
  price_source: "prijstool" | "reservekopie";
  // Toegevoegd 25-11-2026 — NULL bij bestellingen van daarvoor.
  price_model?: "vast" | "inkoop" | null;
  price_list_version?: number | null;
  price_board_cents?: number | null;
  price_color1_surcharge_cents?: number | null;
  price_color2_surcharge_cents?: number | null;
  price_extra_char_unit_cents?: number | null;
  price_vat_pct?: string | number | null;
  contact_name: string;
  contact_address: string;
  contact_postal_code: string;
  contact_city: string;
  contact_email: string;
  contact_phone: string | null;
  quantity: string;
  status: string;
  payment_status: "pending" | "paid" | "failed" | "expired" | "canceled";
  mollie_payment_id: string | null;
  paid_at: string | null;
  // Toegevoegd 16-9-2026: zie markOrderAsPaid/updateOrderPaymentStatus
  // hierboven — blijven `null` zolang een bestelling nog 'pending' is.
  payment_method_name: string | null;
  payment_bank_name: string | null;
  payment_failure_reason: string | null;
  created_at: string;
  // Toegevoegd 19-9-2026, voor "Order handmatig bevestigen" (zie
  // database/mysql/orders-schema.sql, migratie 19-9-2026, voor de volledige
  // toelichting waarom dit NIET hetzelfde is als created_at/paid_at
  // hierboven). mollie_created_at/mollie_paid_at blijven `null` voor elke
  // order van vóór deze wijziging, en voor een order die nooit betaald is.
  mollie_created_at: string | null;
  mollie_paid_at: string | null;
  manually_confirmed_at: string | null;
  manually_confirmed_by: string | null;
  // Toegevoegd 28-9-2026, voor "Aan de klant melden" (verlopen betaling) in
  // het beheertool — zie claimExpiredNotification hieronder. Blijven `null`
  // zolang een klant nog niet over een verlopen betaling gemaild is.
  expired_notified_at: string | null;
  expired_notified_by: string | null;
  // Toegevoegd 10-12-2026 (factuur): zie assignInvoiceNumber hieronder.
  // Leeg bij bestellingen van daarvoor en bij niet-betaalde bestellingen.
  invoice_number?: string | null;
  invoice_date?: string | Date | null;
  // Toegevoegd 10-12-2026 (creditnota): zie assignCreditNoteNumber hieronder.
  // Leeg zolang er voor deze bestelling geen creditnota is gemaakt.
  credit_note_number?: string | null;
  credit_note_date?: string | Date | null;
  credit_note_by?: string | null;
  credit_note_sent_at?: string | Date | null;
}

/**
 * Haalt één bestelling op basis van het rij-id op — gebruikt door de
 * webhook (om de volledige configuratie terug te vinden zodra Mollie een
 * betaling bevestigt) en door de bedankpagina (om te tonen of de betaling
 * gelukt is). Geeft `null` terug als het id niet bestaat, in plaats van een
 * fout te gooien — de aanroeper beslist dan zelf hoe dat getoond wordt.
 */
export async function getOrderById(orderId: number): Promise<OrderRow | null> {
  const db = getPool();
  const [rows] = (await db.execute(
    "SELECT * FROM configurations WHERE id = ? LIMIT 1",
    [orderId]
  )) as unknown as [OrderRow[], unknown];
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Zet een bestelling op "handmatig bevestigd", op verzoek van een beheerder
 * (zie app/api/admin/resend-order-emails/route.ts) — toegevoegd 19-9-2026.
 *
 * BEWUST een voorwaardelijke UPDATE (`WHERE manually_confirmed_at IS NULL`)
 * in plaats van eerst te lezen en dan pas te schrijven: dat voorkomt dat
 * twee (bijna) gelijktijdige aanvragen voor dezelfde order allebei de
 * "nog niet bevestigd"-controle doorstaan vóórdat de één 'm al bevestigd
 * heeft (een klassieke race condition). Het aantal daadwerkelijk
 * aangepaste rijen (`affectedRows`) vertelt de aanroeper of DEZE aanvraag
 * degene was die de bevestiging heeft "gewonnen" — bij 0 aangepaste rijen
 * was een andere (eerdere) aanvraag net iets sneller, en mag de aanroeper
 * geen mails versturen.
 */
export async function confirmOrderManually(
  orderId: number,
  confirmedBy: string
): Promise<boolean> {
  const db = getPool();
  const [result] = (await db.execute(
    "UPDATE configurations SET manually_confirmed_at = NOW(), manually_confirmed_by = ? WHERE id = ? AND manually_confirmed_at IS NULL",
    [confirmedBy, orderId]
  )) as unknown as [{ affectedRows: number }, unknown];
  return result.affectedRows > 0;
}

/**
 * Zet een bestelling op "klant gemeld over verlopen betaling", op verzoek
 * van een beheerder (zie app/api/admin/report-expired-order/route.ts) —
 * toegevoegd 28-9-2026. Exact hetzelfde patroon als confirmOrderManually
 * hierboven: een voorwaardelijke UPDATE (`WHERE expired_notified_at IS
 * NULL`) i.p.v. eerst lezen en dan pas schrijven, zodat twee (bijna)
 * gelijktijdige aanvragen voor dezelfde order nooit allebei een mail
 * versturen — bij 0 aangepaste rijen was een andere aanvraag net iets
 * sneller, en mag de aanroeper geen mail versturen.
 */
export async function claimExpiredNotification(
  orderId: number,
  notifiedBy: string
): Promise<boolean> {
  const db = getPool();
  const [result] = (await db.execute(
    "UPDATE configurations SET expired_notified_at = NOW(), expired_notified_by = ? WHERE id = ? AND expired_notified_at IS NULL",
    [notifiedBy, orderId]
  )) as unknown as [{ affectedRows: number }, unknown];
  return result.affectedRows > 0;
}

export interface ManualConfirmationLogEntry {
  orderId: number;
  molliePaymentId: string | null;
  mollieCreatedAt: Date | null;
  molliePaidAt: Date | null;
  delaySeconds: number | null;
  confirmedBy: string;
  internalEmailSent: boolean;
  customerEmailSent: boolean;
  errorMessage: string | null;
  // mollieStatusAtConfirmation (toegevoegd 28-9-2026, voor "Toch mails
  // versturen" — zie forceConfirmOrderWithoutMolliePaid hieronder en
  // app/api/admin/force-confirm-order/route.ts): optioneel, blijft leeg bij
  // de gewone handmatige bevestiging (resend-order-emails/route.ts, waar de
  // betaling bij Mollie altijd al 'paid' is). Registreert bij een bewuste
  // overschrijving wat de status bij Mollie zelf op dat moment was (bv.
  // 'open'), zodat dat achteraf in de auditlog te zien blijft.
  mollieStatusAtConfirmation?: string | null;
}

/**
 * Registreert een handmatige-bevestigingspoging in de aparte auditlogtabel
 * (zie database/mysql/orders-schema.sql, migratie 19-9-2026) — los van
 * confirmOrderManually hierboven, zodat er ook een logregel ontstaat als de
 * bevestiging zelf wel lukt, maar één (of beide) mails niet.
 *
 * Bevat bewust GEEN klantgegevens (naam/adres/e-mail) — die staan al bij de
 * order zelf; hier alleen wat nodig is om de actie achteraf te controleren.
 */
export async function insertManualConfirmationLog(
  entry: ManualConfirmationLogEntry
): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO manual_confirmation_log (
      order_id, mollie_payment_id, mollie_created_at, mollie_paid_at,
      delay_seconds, confirmed_by, internal_email_sent, customer_email_sent,
      error_message, mollie_status_at_confirmation
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.orderId,
      entry.molliePaymentId,
      entry.mollieCreatedAt,
      entry.molliePaidAt,
      entry.delaySeconds,
      entry.confirmedBy,
      entry.internalEmailSent,
      entry.customerEmailSent,
      entry.errorMessage,
      entry.mollieStatusAtConfirmation ?? null,
    ]
  );
}

/**
 * "Wel orderbevestiging sturen" (de bewuste HANDMATIGE OVERSCHRIJVING, zie
 * app/api/admin/force-confirm-order/route.ts voor de volledige toelichting)
 * — een beheerder bevestigt hiermee een bestelling die bij Mollie nog GEEN
 * eindstatus heeft (dus niet 'paid', 'failed', 'expired' of 'canceled'),
 * bijvoorbeeld omdat de klant aantoonbaar buiten Mollie om betaald heeft.
 *
 * Gebruikt bewust dezelfde kolommen (en dezelfde voorwaardelijke UPDATE, om
 * dubbel bevestigen bij een race condition te voorkomen) als
 * confirmOrderManually hierboven — het is dezelfde "handmatig bevestigd"-
 * markering, alleen de aanroepende route controleert vooraf een ander soort
 * voorwaarde (bij confirmOrderManually: Mollie zegt al 'paid'; hier: Mollie
 * zegt dat nog niet). Een eigen naam op de aanroepplek maakt dat verschil
 * daar duidelijk leesbaar, ook al is de database-actie zelf identiek.
 */
export async function forceConfirmOrderWithoutMolliePaid(
  orderId: number,
  confirmedBy: string
): Promise<boolean> {
  return confirmOrderManually(orderId, confirmedBy);
}

/**
 * E-mailadres van een bestelling corrigeren (toegevoegd 26-11-2026, besluit
 * Christiaan: een klant die een verkeerd adres intypt en wel betaalt, krijgt
 * anders nooit een bevestiging). Het oorspronkelijke adres blijft bewaard in
 * email_original (alleen de eerste keer), met wie en wanneer — zie
 * database/mysql/orders-schema.sql, migratie 26-11-2026. Verder verandert er
 * niets aan de bestelling (prijzen en configuratie blijven ongewijzigd).
 */
export async function correctOrderEmail(
  orderId: number,
  newEmail: string,
  correctedBy: string
): Promise<boolean> {
  const db = getPool();
  const [result] = (await db.execute(
    `UPDATE configurations
       SET email_original = COALESCE(email_original, contact_email),
           contact_email = ?,
           email_corrected_at = NOW(),
           email_corrected_by = ?
     WHERE id = ?`,
    [newEmail, correctedBy, orderId]
  )) as unknown as [{ affectedRows: number }, unknown];
  return result.affectedRows === 1;
}

/**
 * Factuurnummer voor een bestelling (toegevoegd 10-12-2026). Doorlopend en
 * zonder gaten (zie lib/invoice/invoice-number.ts):
 * - heeft de bestelling al een nummer, dan komt precies dat nummer terug
 *   (een opnieuw verstuurde bevestiging krijgt dus dezelfde factuur);
 * - anders wordt in één databasetransactie de teller van het jaar met 1
 *   opgehoogd EN het nummer bij de bestelling gezet. Mislukt iets, dan wordt
 *   alles teruggedraaid — er gaat dan geen nummer verloren;
 * - twee gelijktijdige aanvragen wachten op elkaar (FOR UPDATE), zodat een
 *   nummer nooit twee keer wordt uitgedeeld.
 * Wordt alleen aangeroepen voor betaalde (of handmatig bevestigde)
 * bestellingen, vlak voordat de bevestiging met factuur wordt verstuurd.
 */
let invoiceCountersEnsured = false;

class OrderNotFoundError extends Error {}

export async function assignInvoiceNumber(
  orderId: number
): Promise<{ invoiceNumber: string; invoiceDate: Date }> {
  const db = getPool();
  if (!invoiceCountersEnsured) {
    await db.query(
      "CREATE TABLE IF NOT EXISTS invoice_counters (invoice_year INT PRIMARY KEY, last_number INT NOT NULL)"
    );
    invoiceCountersEnsured = true;
  }

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = (await conn.query(
        "SELECT invoice_number, invoice_date FROM configurations WHERE id = ? FOR UPDATE",
        [orderId]
      )) as unknown as [{ invoice_number: string | null; invoice_date: Date | string | null }[], unknown];
      if (!rows.length) throw new OrderNotFoundError(`Bestelling #${orderId} bestaat niet.`);
      if (rows[0].invoice_number) {
        await conn.commit();
        return {
          invoiceNumber: rows[0].invoice_number,
          invoiceDate: rows[0].invoice_date ? new Date(rows[0].invoice_date) : new Date(),
        };
      }

      const now = new Date();
      const year = amsterdamYear(now);
      await conn.query(
        "INSERT IGNORE INTO invoice_counters (invoice_year, last_number) VALUES (?, ?)",
        [year, startCounterForYear(year)]
      );
      const [counter] = (await conn.query(
        "SELECT last_number FROM invoice_counters WHERE invoice_year = ? FOR UPDATE",
        [year]
      )) as unknown as [{ last_number: number }[], unknown];
      const next = Number(counter[0].last_number) + 1;
      await conn.query("UPDATE invoice_counters SET last_number = ? WHERE invoice_year = ?", [next, year]);
      const invoiceNumber = formatInvoiceNumber(year, next);
      await conn.query(
        "UPDATE configurations SET invoice_number = ?, invoice_date = ? WHERE id = ? AND invoice_number IS NULL",
        [invoiceNumber, now, orderId]
      );
      await conn.commit();
      return { invoiceNumber, invoiceDate: now };
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        /* niets: de verbinding wordt hieronder vrijgegeven */
      }
      if (err instanceof OrderNotFoundError) throw err;
      lastError = err;
      console.error(
        `Factuurnummer voor bestelling #${orderId}: poging ${attempt} mislukt:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      conn.release();
    }
    await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error("Factuurnummer kon niet worden toegekend.");
}

/**
 * Creditnotanummer voor een bestelling (toegevoegd 10-12-2026, besluit
 * Christiaan): een creditnota wordt HANDMATIG gemaakt vanuit de beheertool
 * (zie app/api/admin/create-credit-note/route.ts) en crediteert altijd de
 * VOLLEDIGE factuur. Eigen doorlopende reeks (2026-C1012, ...), zelfde
 * aanpak als assignInvoiceNumber hierboven:
 * - heeft de bestelling al een creditnota, dan komt die terug (created:
 *   false) en wordt er geen nieuw nummer uitgedeeld;
 * - anders worden in één transactie de teller opgehoogd en het nummer, de
 *   datum en de naam van de beheerder bij de bestelling gezet;
 * - een bestelling zonder factuurnummer krijgt nooit een creditnota.
 */
let creditNoteCountersEnsured = false;

export class CreditNoteNotAllowedError extends Error {}

export async function assignCreditNoteNumber(
  orderId: number,
  createdBy: string
): Promise<{ creditNoteNumber: string; creditNoteDate: Date; created: boolean }> {
  const db = getPool();
  if (!creditNoteCountersEnsured) {
    await db.query(
      "CREATE TABLE IF NOT EXISTS credit_note_counters (credit_year INT PRIMARY KEY, last_number INT NOT NULL)"
    );
    creditNoteCountersEnsured = true;
  }

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = (await conn.query(
        "SELECT invoice_number, credit_note_number, credit_note_date FROM configurations WHERE id = ? FOR UPDATE",
        [orderId]
      )) as unknown as [
        { invoice_number: string | null; credit_note_number: string | null; credit_note_date: Date | string | null }[],
        unknown,
      ];
      if (!rows.length) throw new OrderNotFoundError(`Bestelling #${orderId} bestaat niet.`);
      if (!rows[0].invoice_number) {
        throw new CreditNoteNotAllowedError(
          `Bestelling #${orderId} heeft geen factuur, dus er kan geen creditnota voor worden gemaakt.`
        );
      }
      if (rows[0].credit_note_number) {
        await conn.commit();
        return {
          creditNoteNumber: rows[0].credit_note_number,
          creditNoteDate: rows[0].credit_note_date ? new Date(rows[0].credit_note_date) : new Date(),
          created: false,
        };
      }

      const now = new Date();
      const year = amsterdamYear(now);
      await conn.query(
        "INSERT IGNORE INTO credit_note_counters (credit_year, last_number) VALUES (?, ?)",
        [year, startCounterForYear(year)]
      );
      const [counter] = (await conn.query(
        "SELECT last_number FROM credit_note_counters WHERE credit_year = ? FOR UPDATE",
        [year]
      )) as unknown as [{ last_number: number }[], unknown];
      const next = Number(counter[0].last_number) + 1;
      await conn.query("UPDATE credit_note_counters SET last_number = ? WHERE credit_year = ?", [next, year]);
      const creditNoteNumber = formatCreditNoteNumber(year, next);
      await conn.query(
        "UPDATE configurations SET credit_note_number = ?, credit_note_date = ?, credit_note_by = ? WHERE id = ? AND credit_note_number IS NULL",
        [creditNoteNumber, now, createdBy, orderId]
      );
      await conn.commit();
      return { creditNoteNumber, creditNoteDate: now, created: true };
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        /* niets: de verbinding wordt hieronder vrijgegeven */
      }
      if (err instanceof OrderNotFoundError || err instanceof CreditNoteNotAllowedError) throw err;
      lastError = err;
      console.error(
        `Creditnotanummer voor bestelling #${orderId}: poging ${attempt} mislukt:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      conn.release();
    }
    await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error("Creditnotanummer kon niet worden toegekend.");
}

/** Legt vast dat de creditnota naar de klant is gemaild (10-12-2026). */
export async function markCreditNoteSent(orderId: number): Promise<void> {
  const db = getPool();
  await db.execute("UPDATE configurations SET credit_note_sent_at = NOW() WHERE id = ?", [orderId]);
}
