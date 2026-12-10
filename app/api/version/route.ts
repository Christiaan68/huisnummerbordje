import { NextResponse } from "next/server";
import { currentBuildVersion } from "@/lib/build-version";

// Welke versie van de webshop staat er nu online? (10-12-2026) Gebruikt door
// components/layout/VersionCheck.tsx: wijkt dit af van de versie van de
// geopende pagina (bv. een tabblad dat de browser uit zijn geheugen
// terugzette), dan herlaadt de pagina zichzelf.
//
// deploymentHost/canonicalHost: elke versie op Vercel heeft ook een eigen,
// vast adres (bv. huisnummerbordje-abc123xyz-christiaan2.vercel.app) dat
// ALTIJD die oude versie blijft tonen. Wie zo'n adres open heeft, wordt
// doorgestuurd naar het adres dat altijd de nieuwste versie toont: het
// domein van de echte site, of in een testversie het vaste adres van de
// branch (met "git-testomgeving" erin).
export const dynamic = "force-dynamic";

export async function GET() {
  const canonicalHost =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || null
      : process.env.VERCEL_BRANCH_URL || null;
  return NextResponse.json(
    {
      version: currentBuildVersion(),
      deploymentHost: process.env.VERCEL_URL || null,
      canonicalHost,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
