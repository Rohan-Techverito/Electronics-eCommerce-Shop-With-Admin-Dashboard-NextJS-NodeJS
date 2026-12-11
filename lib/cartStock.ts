// Shared, dependency-free helpers for keeping cart quantities within stock.
// Kept free of React and store imports so components, the Zustand store, and
// checkout can all use the same rules.

export const getStockLimit = (inStock?: number): number | undefined => {
  if (typeof inStock !== "number" || !Number.isFinite(inStock)) {
    return undefined;
  }

  if (inStock <= 0) {
    return 0;
  }

  return Math.floor(inStock);
};

export const clampQuantity = (amount: number, inStock?: number): number => {
  const stockLimit = getStockLimit(inStock);
  const flooredAmount = Number.isFinite(amount) ? Math.floor(amount) : 1;
  const minimumAmount = Math.max(1, flooredAmount);

  if (stockLimit === undefined) {
    return minimumAmount;
  }

  // A 0 cap keeps the visible line at 1 so it stays removable and checkout can
  // flag it as unavailable.
  if (stockLimit <= 0) {
    return 1;
  }

  return Math.min(minimumAmount, stockLimit);
};

export const getStockViolation = (
  amount: number,
  inStock?: number
): number | null => {
  const stockLimit = getStockLimit(inStock);

  // No known cap means there is nothing to compare against.
  if (stockLimit === undefined) {
    return null;
  }

  if (stockLimit === 0) {
    return 0;
  }

  return amount > stockLimit ? stockLimit : null;
};
