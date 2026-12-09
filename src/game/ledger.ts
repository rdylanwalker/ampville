/** Ledger lines that move cash but are not profit or loss (financing). */
export const FINANCING = new Set(['Loan', 'Loan repayment', 'Debt restructuring']);

/** Operating profit of one ledger day: everything except financing. */
export function netOf(items: Record<string, number>) {
  return Object.entries(items).reduce((a, [k, v]) => (FINANCING.has(k) ? a : a + v), 0);
}
