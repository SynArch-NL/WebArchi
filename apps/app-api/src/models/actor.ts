/**
 * The single actor of WebArchi until users are worked out (decision H): the provenance of every
 * change names it, and the app-api sends it to HealthyData as `x-on-behalf-of` (ADR-0015), so that
 * HealthyData's audit line and WebArchi's provenance name the same actor. The OIDC subject
 * replaces it in iteration 20.
 */
export function localActorIri(baseIri: string): string {
  return `${baseIri}actor/local`;
}
