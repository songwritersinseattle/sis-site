const currencyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** Formats a cents amount (as stored in eventTierSettings.price etc.) as USD, e.g. 2000 -> "$20.00". */
export function formatCents(cents: number): string {
  return currencyFormat.format(cents / 100);
}
