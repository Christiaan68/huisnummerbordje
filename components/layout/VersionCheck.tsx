"use client";

import { useEffect } from "react";

/**
 * Altijd de nieuwste versie van de webshop (toegevoegd 10-12-2026, op verzoek
 * van Christiaan; zelfde idee als public/version-check.js in de beheertool).
 *
 * Een browser (vooral Safari, ook op de telefoon) zet een eerder geopend
 * tabblad vaak terug zoals het was, met de OUDE versie van de site, zonder de
 * pagina opnieuw op te halen. Daarom vraagt dit onderdeel bij het openen, en
 * bij elke terugkeer naar het tabblad, welke versie er online staat
 * (/api/version) en vergelijkt dat met de versie waarmee deze pagina gebouwd
 * is. Wijkt het af, dan herlaadt de pagina zichzelf. De keuzes in de
 * configurator blijven bewaard (die staan in de browser, sessionStorage).
 *
 * Veiligheden:
 * - herladen gebeurt hoogstens één keer per nieuwe versie per tabblad (zo
 *   kan het nooit blijven herladen als er iets niet klopt);
 * - is de bezoeker iets aan het invullen (een veld met getypte tekst), dan
 *   wordt bij terugkeer naar het tabblad NIET herladen;
 * - staat er een vast versie-adres van Vercel open, dan gaat de bezoeker
 *   naar het adres met de nieuwste versie (zie app/api/version/route.ts).
 */
const BUILD_VERSION = process.env.NEXT_PUBLIC_BUILD_VERSION || "lokaal";
const RELOAD_KEY = "versie-herladen-voor";

function hasTypedInput(): boolean {
  const fields = Array.from(document.querySelectorAll("input, textarea")) as (
    | HTMLInputElement
    | HTMLTextAreaElement
  )[];
  return fields.some((f) => {
    if (f instanceof HTMLInputElement && ["checkbox", "radio", "hidden", "button", "submit"].includes(f.type)) {
      return false;
    }
    return f.value !== f.defaultValue;
  });
}

export function VersionCheck() {
  useEffect(() => {
    let busy = false;
    let lastCheck = 0;

    async function check(isFirst: boolean) {
      if (busy) return;
      if (!isFirst && Date.now() - lastCheck < 30_000) return;
      busy = true;
      lastCheck = Date.now();
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          version?: string | null;
          deploymentHost?: string | null;
          canonicalHost?: string | null;
        };
        const here = window.location.hostname;
        if (data.deploymentHost && data.canonicalHost && here === data.deploymentHost && data.canonicalHost !== here) {
          const { pathname, search, hash } = window.location;
          window.location.replace(`https://${data.canonicalHost}${pathname}${search}${hash}`);
          return;
        }
        if (!data.version || data.version === "lokaal" || BUILD_VERSION === "lokaal") return;
        if (data.version === BUILD_VERSION) return;
        let already: string | null = null;
        try {
          already = sessionStorage.getItem(RELOAD_KEY);
        } catch {
          already = null;
        }
        if (already === data.version) return;
        if (!isFirst && hasTypedInput()) return;
        try {
          sessionStorage.setItem(RELOAD_KEY, data.version);
        } catch {
          return; // zonder geheugen geen herladen: anders kan het blijven herladen
        }
        window.location.reload();
      } catch {
        /* geen verbinding: volgende keer opnieuw */
      } finally {
        busy = false;
      }
    }

    void check(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check(false);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check(true);
    };
    const onFocus = () => void check(false);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  return null;
}
