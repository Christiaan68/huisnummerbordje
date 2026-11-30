import type { EffectiveShopStatus } from "@/lib/shop-status-rules";

/**
 * Balk bovenaan elke pagina met de melding uit de beheertool (winkelstatus,
 * 30-11-2026), bijvoorbeeld tijdens een vakantie. Staat in de normale
 * paginastroom (niet zwevend), zodat het menu en de pagina eronder komen.
 * Bij de stand "open" wordt er niets getoond.
 */
export function ShopStatusBanner({ status }: { status: EffectiveShopStatus }) {
  if (status.mode === "open" || !status.message) return null;
  return (
    <div
      role="status"
      className="relative z-30 bg-primary px-6 py-3 text-center text-sm text-primary-foreground"
    >
      <p className="mx-auto max-w-4xl">
        {status.message}
        {status.mode === "pauze" && (
          <span className="font-medium"> Bestellen is op dit moment niet mogelijk.</span>
        )}
      </p>
    </div>
  );
}
