import { getPool } from "@/lib/mysql/client";
import {
  OPEN_STATUS,
  effectiveShopStatus,
  todayAmsterdam,
  type EffectiveShopStatus,
} from "@/lib/shop-status-rules";

/**
 * Haalt de winkelstatus op (30-11-2026) uit de tabel "shop_texts", sleutel
 * "shop_status" (JSON), die de beheertool vult. Rekenregels: zie
 * lib/shop-status-rules.ts.
 *
 * Gooit NOOIT een fout: is de database niet bereikbaar, bestaat de tabel of
 * de rij nog niet, of staat er iets onleesbaars, dan geldt "open". Een
 * storing hier mag de webshop nooit onbereikbaar maken.
 *
 * Voor de pagina's wordt het resultaat per server-instantie ~30 seconden
 * onthouden (de root-layout vraagt het bij elke pagina op). De
 * bestelcontrole in app/api/create-payment gebruikt { fresh: true }, zodat
 * een pauze daar direct geldt.
 */
const CACHE_MS = 30_000;
let cache: { raw: unknown; at: number } | null = null;

async function readRaw(fresh: boolean): Promise<unknown> {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.raw;
  const db = getPool();
  const [rows] = (await db.execute(
    "SELECT text_value FROM shop_texts WHERE text_key = ? LIMIT 1",
    ["shop_status"]
  )) as unknown as [Array<{ text_value: string | null }>, unknown];
  const value = Array.isArray(rows) && rows.length > 0 ? rows[0].text_value : null;
  let raw: unknown = null;
  if (value) {
    try {
      raw = JSON.parse(value);
    } catch {
      raw = null;
    }
  }
  cache = { raw, at: Date.now() };
  return raw;
}

export async function getShopStatus(
  options: { fresh?: boolean } = {}
): Promise<EffectiveShopStatus> {
  try {
    const raw = await readRaw(Boolean(options.fresh));
    return effectiveShopStatus(raw, todayAmsterdam());
  } catch (err) {
    console.error(
      "Ophalen van de winkelstatus is mislukt, de webshop blijft open:",
      err instanceof Error ? err.message : err
    );
    return OPEN_STATUS;
  }
}

/** De vaste foutmelding als er tijdens een pauze toch besteld wordt. */
export function orderingPausedMessage(message: string): string {
  return `${message} Bestellen is op dit moment niet mogelijk.`.trim();
}
