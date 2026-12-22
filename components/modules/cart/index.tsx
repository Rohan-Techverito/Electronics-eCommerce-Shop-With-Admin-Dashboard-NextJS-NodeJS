// *********************
// Role of the module: Cart summary page module
// Name of the module: components/modules/cart/index.tsx
// *********************

"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { AppliedPromo, useProductStore } from "@/app/_zustand/store";
import CartEmptyState from "@/components/CartEmptyState";
import CartErrorBanner from "@/components/CartErrorBanner";
import CartLineItem from "@/components/CartLineItem";
import CartOrderSummary from "@/components/CartOrderSummary";
import { useCartSync } from "@/hooks/useCartSync";

export const CartModule = () => {
  const [isMounted, setIsMounted] = useState(false);
  const {
    products,
    allQuantity,
    appliedPromo,
    hasHydrated,
    removeFromCart,
    setAppliedPromo,
  } = useProductStore();
  const {
    issuesByItemId,
    blockingIssues,
    hasBlockingIssues,
    isSyncing,
    retry,
  } = useCartSync();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted || !hasHydrated) {
    return (
      <div
        className="mt-12 animate-pulse rounded-lg border border-gray-200 bg-gray-50 p-8"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="h-5 w-40 rounded bg-gray-200" />
        <div className="mt-6 space-y-4">
          <div className="h-24 rounded bg-gray-200" />
          <div className="h-24 rounded bg-gray-200" />
        </div>
        <span className="sr-only">Loading your cart...</span>
      </div>
    );
  }

  if (products.length === 0) {
    return <CartEmptyState />;
  }

  const handleRemoveItem = (id: string) => {
    removeFromCart(id);
    toast.success("Product removed from the cart");
  };

  const handleApplyPromo = (promo: AppliedPromo) => {
    setAppliedPromo(promo);
    toast.success(`Promo code ${promo.code} applied`);
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    toast.success("Promo code removed");
  };

  const blockingMessages = Array.from(
    new Set(blockingIssues.map((issue) => issue.message))
  );

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600">
          {allQuantity} {allQuantity === 1 ? "item" : "items"} in your cart
        </p>
      </div>

      {blockingMessages.length > 0 ? (
        <div className="mt-4">
          <CartErrorBanner
            messages={blockingMessages}
            isSyncing={isSyncing}
            onRetry={retry}
          />
        </div>
      ) : null}

      <div className="mt-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-12 xl:gap-x-16">
        <section aria-labelledby="cart-heading" className="lg:col-span-7">
          <h2 id="cart-heading" className="sr-only">
            Items in your shopping cart
          </h2>

          <ul
            role="list"
            className="divide-y divide-gray-200 border-b border-t border-gray-200"
          >
            {products.map((product) => (
              <CartLineItem
                key={product.id}
                product={product}
                issues={issuesByItemId[product.id] ?? []}
                onRemove={handleRemoveItem}
              />
            ))}
          </ul>
        </section>

        <CartOrderSummary
          products={products}
          appliedPromo={appliedPromo}
          onApplyPromo={handleApplyPromo}
          onRemovePromo={handleRemovePromo}
          hasBlockingIssues={hasBlockingIssues}
          blockingIssueMessages={blockingMessages}
          isSyncing={isSyncing}
        />
      </div>
    </div>
  );
};
