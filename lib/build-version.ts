// Versie van de webshop (toegevoegd 10-12-2026, "altijd de nieuwste versie").
// Dezelfde uitkomst tijdens het bouwen (vastgelegd in de pagina, via
// next.config.mjs) en op de server (app/api/version/route.ts): de git-commit
// waar Vercel deze versie van gebouwd heeft. Lokaal: "lokaal".
export function currentBuildVersion(): string {
  return process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "lokaal";
}
