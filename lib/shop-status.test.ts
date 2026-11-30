import { describe, expect, it } from "vitest";
import { effectiveShopStatus, normalizeShopStatus, todayAmsterdam } from "@/lib/shop-status-rules";

// Winkelstatus (30-11-2026): zelfde regels als in de beheertool.
describe("winkelstatus", () => {
  it("rekent 'vandaag' in Nederlandse tijd", () => {
    expect(todayAmsterdam(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(todayAmsterdam(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
  });

  it("lege of kapotte opslag = open", () => {
    expect(effectiveShopStatus(null, "2026-08-01").mode).toBe("open");
    expect(effectiveShopStatus("onzin", "2026-08-01").mode).toBe("open");
    expect(normalizeShopStatus({ mode: "dicht" }).mode).toBe("open");
  });

  it("volgt de periode, begin en eind inclusief", () => {
    const s = { mode: "pauze", message: "Vakantie", startDate: "2026-08-01", endDate: "2026-08-21" };
    expect(effectiveShopStatus(s, "2026-07-31").mode).toBe("open");
    expect(effectiveShopStatus(s, "2026-08-01")).toEqual({ mode: "pauze", message: "Vakantie" });
    expect(effectiveShopStatus(s, "2026-08-21").mode).toBe("pauze");
    expect(effectiveShopStatus(s, "2026-08-22").mode).toBe("open");
  });

  it("zonder datums meteen actief; zonder melding open", () => {
    expect(effectiveShopStatus({ mode: "melding", message: "Hoi" }, "2030-01-01").mode).toBe("melding");
    expect(effectiveShopStatus({ mode: "pauze", message: "" }, "2030-01-01").mode).toBe("open");
  });
});
