/**
 * Winkelstatus (toegevoegd 30-11-2026, op verzoek van Christiaan): in de
 * beheertool (menu "Winkelstatus (vakantie)") zet je een melding op de
 * webshop of pauzeer je het bestellen, met een optionele begin- en
 * einddatum. Dit bestand bevat alleen de rekenregels (zonder database), zodat
 * ze te testen zijn; exact dezelfde regels staan in de beheertool
 * (lib/shop-status-rules.js daar). Het ophalen staat in lib/shop-status.ts.
 *
 * Standen:
 * - "open"    : geen melding, bestellen kan.
 * - "melding" : balk bovenaan elke pagina + melding in de controlestap;
 *               bestellen kan gewoon.
 * - "pauze"   : zelfde melding, maar bestellen kan niet (ook de server
 *               weigert, zie app/api/create-payment/route.ts).
 * Datums zijn inclusief en in Nederlandse tijd. Buiten de periode = open.
 */

export type ShopStatusMode = "open" | "melding" | "pauze";

export interface ShopStatusSetting {
  mode: ShopStatusMode;
  message: string;
  startDate: string; // "JJJJ-MM-DD" of ""
  endDate: string; // "JJJJ-MM-DD" of ""
}

export interface EffectiveShopStatus {
  mode: ShopStatusMode;
  message: string;
}

export const OPEN_STATUS: EffectiveShopStatus = { mode: "open", message: "" };

const MODES: ShopStatusMode[] = ["open", "melding", "pauze"];
const MAX_MESSAGE_LENGTH = 300;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Vandaag in Nederland, als "JJJJ-MM-DD". */
export function todayAmsterdam(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Maakt van wat er in de database staat (JSON) altijd een geldige instelling. */
export function normalizeShopStatus(raw: unknown): ShopStatusSetting {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    mode: MODES.includes(s.mode as ShopStatusMode) ? (s.mode as ShopStatusMode) : "open",
    message: str(s.message).trim().slice(0, MAX_MESSAGE_LENGTH),
    startDate: isRealDate(str(s.startDate)) ? str(s.startDate) : "",
    endDate: isRealDate(str(s.endDate)) ? str(s.endDate) : "",
  };
}

/** Wat de klant vandaag ziet. Zonder melding valt een stand terug op open. */
export function effectiveShopStatus(raw: unknown, today: string): EffectiveShopStatus {
  const s = normalizeShopStatus(raw);
  if (s.mode === "open") return OPEN_STATUS;
  if (s.startDate && today < s.startDate) return OPEN_STATUS;
  if (s.endDate && today > s.endDate) return OPEN_STATUS;
  if (!s.message) return OPEN_STATUS;
  return { mode: s.mode, message: s.message };
}
