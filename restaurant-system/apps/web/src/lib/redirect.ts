/** Full-page navigation to another site (the payment provider's hosted checkout). A module so tests can mock it. */
export function redirectTo(url: string): void {
  window.location.assign(url);
}
