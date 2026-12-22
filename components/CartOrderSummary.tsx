// *********************
// Role of the component: Order summary for the cart summary page
// Name of the component: CartOrderSummary.tsx
// *********************

"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AppliedPromo, ProductInCart } from "@/app/_zustand/store";
import {
  calculateCartTotals,
  calculatePromoDiscount,
  formatCurrency,
  validatePromoCode,
} from "@/lib/cart-pricing";

type CartOrderSummaryProps = {
  products: ProductInCart[];
  appliedPromo: AppliedPromo | null;
  onApplyPromo: (promo: AppliedPromo) => void;
  onRemovePromo: () => void;
  hasBlockingIssues: boolean;
  blockingIssueMessages?: string[];
  isSyncing?: boolean;
};

const CartOrderSummary = ({
  products,
  appliedPromo,
  onApplyPromo,
  onRemovePromo,
  hasBlockingIssues,
  blockingIssueMessages = [],
  isSyncing = false,
}: CartOrderSummaryProps) => {
  const [promoInput, setPromoInput] = useState("");
  const [promoError, setPromoError] = useState<string | null>(null);

  const totals = calculateCartTotals(products, appliedPromo?.code ?? null);
  const appliedPromoValidation = appliedPromo
    ? validatePromoCode(appliedPromo.code, totals.subtotal)
    : null;
  const appliedPromoDescription = appliedPromoValidation?.valid
    ? appliedPromoValidation.promo.description
    : null;
  const appliedPromoError =
    appliedPromoValidation && !appliedPromoValidation.valid
      ? appliedPromoValidation.error
      : null;

  const handleApplyPromo = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const result = validatePromoCode(promoInput, totals.subtotal);
    if (!result.valid) {
      setPromoError(result.error);
      return;
    }

    const discount = calculatePromoDiscount(result.promo, totals.subtotal);
    setPromoError(null);
    setPromoInput("");
    onApplyPromo({ code: result.promo.code, discount });
  };

  const handleRemovePromo = () => {
    setPromoError(null);
    setPromoInput("");
    onRemovePromo();
  };

  const blockingMessage =
    blockingIssueMessages[0] ||
    "Some items in your cart are out of stock. Remove them to continue to checkout.";

  return (
    <section
      aria-labelledby="summary-heading"
      className="mt-16 rounded-lg bg-gray-50 px-4 py-6 sm:p-6 lg:col-span-5 lg:mt-0 lg:p-8"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="summary-heading" className="text-lg font-medium text-gray-900">
          Order summary
        </h2>
        {isSyncing ? (
          <span
            className="text-xs text-gray-500"
            role="status"
            aria-live="polite"
          >
            Checking stock...
          </span>
        ) : null}
      </div>

      <dl className="mt-6 space-y-4">
        <div className="flex items-center justify-between">
          <dt className="text-sm text-gray-600">Subtotal</dt>
          <dd className="text-sm font-medium text-gray-900">
            {formatCurrency(totals.subtotal)}
          </dd>
        </div>

        <div className="flex items-center justify-between border-t border-gray-200 pt-4">
          <dt className="text-sm text-gray-600">Estimated tax</dt>
          <dd className="text-sm font-medium text-gray-900">
            {formatCurrency(totals.tax)}
          </dd>
        </div>

        <div className="flex items-center justify-between border-t border-gray-200 pt-4">
          <dt className="text-sm text-gray-600">Shipping estimate</dt>
          <dd className="text-sm font-medium text-gray-900">
            {totals.shipping === 0 ? "Free" : formatCurrency(totals.shipping)}
          </dd>
        </div>

        {totals.discount > 0 ? (
          <div className="flex items-center justify-between border-t border-gray-200 pt-4">
            <dt className="text-sm text-gray-600">
              Discount{appliedPromo ? ` (${appliedPromo.code})` : ""}
            </dt>
            <dd className="text-sm font-medium text-green-700">
              -{formatCurrency(totals.discount)}
            </dd>
          </div>
        ) : null}

        <div className="flex items-center justify-between border-t border-gray-200 pt-4">
          <dt className="text-base font-medium text-gray-900">Order total</dt>
          <dd className="text-base font-semibold text-gray-900">
            {formatCurrency(totals.total)}
          </dd>
        </div>
      </dl>

      {products.length > 0 ? (
        <div className="mt-6 rounded-md border border-gray-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-sm">
            <p
              className={
                totals.freeShippingEligible
                  ? "font-medium text-green-700"
                  : "text-gray-700"
              }
            >
              {totals.freeShippingEligible
                ? "You qualify for free shipping!"
                : `Add ${formatCurrency(
                    totals.amountToFreeShipping
                  )} more to qualify for free shipping.`}
            </p>
            <span className="text-xs font-medium text-gray-500">
              {Math.round(totals.freeShippingProgress)}%
            </span>
          </div>
          <div
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200"
            role="progressbar"
            aria-label="Free shipping progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(totals.freeShippingProgress)}
          >
            <div
              className="h-full rounded-full bg-blue-600 transition-all"
              style={{ width: `${totals.freeShippingProgress}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="mt-6">
        <h3 className="text-sm font-medium text-gray-900">Promo code</h3>

        {appliedPromo ? (
          <div
            className={`mt-2 rounded-md border p-3 ${
              appliedPromoError
                ? "border-amber-200 bg-amber-50"
                : "border-green-200 bg-green-50"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p
                  className={`text-sm font-semibold ${
                    appliedPromoError ? "text-amber-800" : "text-green-800"
                  }`}
                >
                  {appliedPromo.code}
                </p>
                {appliedPromoDescription ? (
                  <p className="text-xs text-green-700">
                    {appliedPromoDescription}
                  </p>
                ) : null}
                {appliedPromoError ? (
                  <p
                    role="alert"
                    className="mt-1 text-xs font-medium text-amber-800"
                  >
                    {appliedPromoError}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={handleRemovePromo}
                className="flex-shrink-0 text-xs font-semibold text-gray-600 underline transition hover:text-gray-900"
              >
                Remove
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleApplyPromo} className="mt-2 space-y-2">
            <label htmlFor="promo-code" className="sr-only">
              Promo code
            </label>
            <div className="flex gap-2">
              <input
                id="promo-code"
                name="promo-code"
                type="text"
                value={promoInput}
                onChange={(event) => {
                  setPromoInput(event.target.value);
                  if (promoError) setPromoError(null);
                }}
                placeholder="Enter promo code"
                autoComplete="off"
                aria-invalid={Boolean(promoError)}
                aria-describedby={promoError ? "promo-code-error" : undefined}
                className="block w-full rounded-md border-gray-300 text-sm shadow-sm focus:border-blue-500 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="flex-shrink-0 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                Apply
              </button>
            </div>
            {promoError ? (
              <p
                id="promo-code-error"
                role="alert"
                className="text-sm font-medium text-red-600"
              >
                {promoError}
              </p>
            ) : null}
          </form>
        )}
      </div>

      {products.length > 0 ? (
        hasBlockingIssues ? (
          <div className="mt-6 space-y-2">
            <button
              type="button"
              disabled
              aria-disabled="true"
              title={blockingMessage}
              className="block w-full cursor-not-allowed rounded-md bg-gray-300 px-4 py-3 text-base font-semibold text-gray-500 shadow-sm"
            >
              Continue to Checkout
            </button>
            <p role="alert" className="text-sm font-medium text-red-600">
              {blockingMessage}
            </p>
          </div>
        ) : (
          <div className="mt-6">
            <Link
              href="/checkout"
              className="block w-full rounded-md bg-blue-600 px-4 py-3 text-center text-base font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              Continue to Checkout
            </Link>
            <p className="mt-2 text-center text-xs text-gray-500">
              Your cart is saved on this device.
            </p>
          </div>
        )
      ) : null}
    </section>
  );
};

export default CartOrderSummary;
