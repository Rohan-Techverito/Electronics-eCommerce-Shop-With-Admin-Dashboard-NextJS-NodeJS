// *********************
// Role of the module: Pure, framework-free cart pricing helpers (subtotal, tax, shipping, promo codes, totals)
// Name of the module: cart-pricing.ts
// *********************

export const TAX_RATE = 0.2;
export const FLAT_SHIPPING_FEE = 5;
export const FREE_SHIPPING_THRESHOLD = 100;

export type PricingLineItem = {
  price: number;
  amount: number;
};

export type PromoDiscountType = "percent" | "flat";

export type PromoCode = {
  code: string;
  description: string;
  discountType: PromoDiscountType;
  value: number;
  minSubtotal?: number;
  expiresAt?: string;
};

export const PROMO_CODES: readonly PromoCode[] = [
  {
    code: "SAVE10",
    description: "10% off your order",
    discountType: "percent",
    value: 10,
  },
  {
    code: "SAVE20",
    description: "20% off orders of $100 or more",
    discountType: "percent",
    value: 20,
    minSubtotal: 100,
  },
  {
    code: "FLAT15",
    description: "$15 off orders of $75 or more",
    discountType: "flat",
    value: 15,
    minSubtotal: 75,
  },
  {
    code: "WELCOME25",
    description: "25% off orders of $200 or more",
    discountType: "percent",
    value: 25,
    minSubtotal: 200,
  },
  {
    code: "SPRING24",
    description: "15% off (expired)",
    discountType: "percent",
    value: 15,
    expiresAt: "2024-05-31T23:59:59.999Z",
  },
];

export type PromoValidationResult =
  | { valid: true; promo: PromoCode }
  | { valid: false; error: string };

export type CartTotals = {
  subtotal: number;
  tax: number;
  shipping: number;
  discount: number;
  total: number;
  amountToFreeShipping: number;
  freeShippingProgress: number;
  freeShippingEligible: boolean;
};

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(value: number): string {
  const rounded = roundCurrency(value);
  const sign = rounded < 0 ? "-" : "";
  return `${sign}$${Math.abs(rounded).toFixed(2)}`;
}

export function calculateLineSubtotal(item: PricingLineItem): number {
  const price = Number.isFinite(item?.price) ? item.price : 0;
  const amount = Number.isFinite(item?.amount) ? item.amount : 0;
  return roundCurrency(price * amount);
}

export function calculateSubtotal(items: readonly PricingLineItem[]): number {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const total = items.reduce((sum, item) => sum + calculateLineSubtotal(item), 0);
  return roundCurrency(total);
}

export function calculateEstimatedTax(
  subtotal: number,
  taxRate: number = TAX_RATE
): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  const safeRate = Number.isFinite(taxRate) ? Math.max(0, taxRate) : 0;
  return roundCurrency(safeSubtotal * safeRate);
}

export function calculateShippingCost(subtotal: number): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  if (safeSubtotal <= 0) return 0;
  return safeSubtotal >= FREE_SHIPPING_THRESHOLD ? 0 : FLAT_SHIPPING_FEE;
}

export function calculateAmountToFreeShipping(subtotal: number): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  return roundCurrency(Math.max(0, FREE_SHIPPING_THRESHOLD - safeSubtotal));
}

export function calculateFreeShippingProgress(subtotal: number): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  if (FREE_SHIPPING_THRESHOLD <= 0) return 100;
  if (safeSubtotal <= 0) return 0;
  return Math.min(
    100,
    Math.max(0, roundCurrency((safeSubtotal / FREE_SHIPPING_THRESHOLD) * 100))
  );
}

export function normalizePromoCode(code: string | null | undefined): string {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

export function findPromoCode(
  code: string | null | undefined
): PromoCode | undefined {
  const normalized = normalizePromoCode(code);
  if (!normalized) return undefined;
  return PROMO_CODES.find((promo) => promo.code.toUpperCase() === normalized);
}

export function validatePromoCode(
  code: string | null | undefined,
  subtotal: number,
  now: Date = new Date()
): PromoValidationResult {
  const normalized = normalizePromoCode(code);
  if (!normalized) {
    return { valid: false, error: "Enter a promo code." };
  }

  const promo = findPromoCode(normalized);
  if (!promo) {
    return { valid: false, error: `"${normalized}" is not a valid promo code.` };
  }

  if (promo.expiresAt) {
    const expiresAt = new Date(promo.expiresAt).getTime();
    if (Number.isFinite(expiresAt) && now.getTime() > expiresAt) {
      return {
        valid: false,
        error: `Promo code ${promo.code} has expired.`,
      };
    }
  }

  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  const minSubtotal = promo.minSubtotal ?? 0;
  if (safeSubtotal < minSubtotal) {
    return {
      valid: false,
      error: `Promo code ${promo.code} requires a minimum subtotal of ${formatCurrency(
        minSubtotal
      )}.`,
    };
  }

  return { valid: true, promo };
}

export function calculatePromoDiscount(
  promo: PromoCode,
  subtotal: number
): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  if (safeSubtotal <= 0) return 0;

  const minSubtotal = promo.minSubtotal ?? 0;
  if (safeSubtotal < minSubtotal) return 0;

  const rawDiscount =
    promo.discountType === "percent"
      ? safeSubtotal * (promo.value / 100)
      : promo.value;

  return roundCurrency(
    Math.min(safeSubtotal, Math.max(0, Number.isFinite(rawDiscount) ? rawDiscount : 0))
  );
}

export function calculateDiscountForCode(
  code: string | null | undefined,
  subtotal: number,
  now: Date = new Date()
): number {
  const result = validatePromoCode(code, subtotal, now);
  if (!result.valid) return 0;
  return calculatePromoDiscount(result.promo, subtotal);
}

export function calculateFinalTotal(
  subtotal: number,
  tax: number = calculateEstimatedTax(subtotal),
  shipping: number = calculateShippingCost(subtotal),
  discount: number = 0
): number {
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  const safeTax = Math.max(0, Number.isFinite(tax) ? tax : 0);
  const safeShipping = Math.max(0, Number.isFinite(shipping) ? shipping : 0);
  const safeDiscount = Math.min(
    safeSubtotal,
    Math.max(0, Number.isFinite(discount) ? discount : 0)
  );

  return Math.max(
    0,
    roundCurrency(safeSubtotal - safeDiscount + safeTax + safeShipping)
  );
}

export function calculateCartTotals(
  items: readonly PricingLineItem[],
  promoCode?: string | null,
  now: Date = new Date()
): CartTotals {
  const subtotal = calculateSubtotal(items);
  const tax = calculateEstimatedTax(subtotal);
  const shipping = calculateShippingCost(subtotal);
  const discount = promoCode
    ? calculateDiscountForCode(promoCode, subtotal, now)
    : 0;
  const total = calculateFinalTotal(subtotal, tax, shipping, discount);

  return {
    subtotal,
    tax,
    shipping,
    discount,
    total,
    amountToFreeShipping: calculateAmountToFreeShipping(subtotal),
    freeShippingProgress: calculateFreeShippingProgress(subtotal),
    freeShippingEligible: subtotal > 0 && subtotal >= FREE_SHIPPING_THRESHOLD,
  };
}
