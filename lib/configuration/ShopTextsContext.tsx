"use client";

import { createContext, useContext, type ReactNode } from "react";
import { OPEN_STATUS, type EffectiveShopStatus } from "@/lib/shop-status-rules";

/**
 * Teksten uit de beheertool die in de configurator getoond worden
 * (toegevoegd 26-11-2026): de verwachte levertijd — exact dezelfde zin als
 * in de bevestigingsmail en op de bedankpagina (lib/shop-texts.ts,
 * getExpectedDeliveryText). Wordt server-side opgehaald in
 * app/configurator/layout.tsx.
 *
 * Sinds 30-11-2026 ook de winkelstatus (melding/bestelpauze uit de
 * beheertool, zie lib/shop-status.ts) voor de controlestap.
 */
interface ShopTexts {
  expectedDeliveryText: string | null;
  shopStatus: EffectiveShopStatus;
}

const ShopTextsContext = createContext<ShopTexts>({
  expectedDeliveryText: null,
  shopStatus: OPEN_STATUS,
});

export function ShopTextsProvider({
  expectedDeliveryText,
  shopStatus,
  children,
}: {
  expectedDeliveryText: string | null;
  shopStatus: EffectiveShopStatus;
  children: ReactNode;
}) {
  return (
    <ShopTextsContext.Provider value={{ expectedDeliveryText, shopStatus }}>
      {children}
    </ShopTextsContext.Provider>
  );
}

export function useShopTexts(): ShopTexts {
  return useContext(ShopTextsContext);
}
