import Link from "next/link";
import { Fragment, type ReactNode } from "react";

/**
 * Link-token voor FAQ-antwoorden (toegevoegd 30-11-2026, op verzoek van
 * Christiaan): "{{contactformulier}}" in een antwoord wordt in de webshop
 * het woord "contactformulier" als link naar het contactformulier
 * (/contact/vraag). Bijvoorbeeld: "Stuur ons je vraag via het
 * {{contactformulier}}."
 *
 * resolveFaqTokens (lib/faq/resolveTokens.ts) laat dit token bewust staan
 * (onbekende tokens blijven ongemoeid); pas hier, bij het tonen, wordt het
 * een echte link. De lijst met tokens in de beheertool staat in lib/faq.js
 * daar (TOKEN_HELP).
 */
export const CONTACT_FORM_TOKEN = "{{contactformulier}}";

export function renderFaqAnswer(text: string): ReactNode {
  const parts = text.split(CONTACT_FORM_TOKEN);
  if (parts.length === 1) return text;
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <Link
          href="/contact/vraag"
          className="text-foreground underline underline-offset-4 hover:text-primary"
        >
          contactformulier
        </Link>
      )}
      {part}
    </Fragment>
  ));
}
