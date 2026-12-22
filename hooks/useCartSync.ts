// *********************
// Role of the hook: Sync cart items against the latest product data from the API
// Name of the hook: useCartSync.ts
// *********************

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import apiClient from "@/lib/api";
import { formatCurrency } from "@/lib/cart-pricing";
import { useProductStore } from "@/app/_zustand/store";

export const LOW_STOCK_THRESHOLD = 5;

export type CartSyncIssueType =
  | "out-of-stock"
  | "low-stock"
  | "pricing-sync"
  | "fetch-error";

export type CartSyncIssue = {
  itemId: string;
  type: CartSyncIssueType;
  message: string;
  blocking: boolean;
  latestPrice?: number;
  latestStock?: number;
};

export type CartSyncResult = {
  issuesByItemId: Record<string, CartSyncIssue[]>;
  issues: CartSyncIssue[];
  blockingIssues: CartSyncIssue[];
  hasBlockingIssues: boolean;
  isSyncing: boolean;
  retry: () => void;
};

export const useCartSync = (): CartSyncResult => {
  const products = useProductStore((state) => state.products);
  const syncCartItem = useProductStore((state) => state.syncCartItem);
  const productIdsKey = products
    .map((product) => product.id)
    .filter(Boolean)
    .sort()
    .join("|");

  const [issuesByItemId, setIssuesByItemId] = useState<
    Record<string, CartSyncIssue[]>
  >({});
  const [isSyncing, setIsSyncing] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const runTokenRef = useRef(0);

  const retry = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  useEffect(() => {
    const runToken = ++runTokenRef.current;
    const cartProducts = useProductStore.getState().products;

    if (cartProducts.length === 0) {
      setIsSyncing(false);
      setIssuesByItemId({});
      return;
    }

    const ids = Array.from(
      new Set(cartProducts.map((product) => product.id).filter(Boolean))
    );

    if (ids.length === 0) {
      setIsSyncing(false);
      setIssuesByItemId({});
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setIsSyncing(true);

    const run = async () => {
      const collected: Record<string, CartSyncIssue[]> = {};

      const addIssue = (
        itemId: string,
        issue: Omit<CartSyncIssue, "itemId">
      ) => {
        const fullIssue: CartSyncIssue = { ...issue, itemId };
        collected[itemId] = collected[itemId]
          ? [...collected[itemId], fullIssue]
          : [fullIssue];
      };

      try {
        await Promise.all(
          ids.map(async (id) => {
            const cartItem = useProductStore
              .getState()
              .products.find((item) => item.id === id);

            if (!cartItem) return;

            try {
              const response = await apiClient.get(
                `/api/products/${encodeURIComponent(id)}`,
                {
                  signal: controller.signal,
                  cache: "no-store",
                }
              );

              if (!response.ok) {
                throw new Error(
                  `Product sync failed with status ${response.status}`
                );
              }

              const latest = await response.json();

              if (cancelled || runToken !== runTokenRef.current) return;

              const current = useProductStore
                .getState()
                .products.find((item) => item.id === id);

              if (!current) return;

              const rawPrice = Number(latest?.price);
              const hasLatestPrice =
                latest?.price !== undefined &&
                latest?.price !== null &&
                Number.isFinite(rawPrice);
              const rawStock = Number(latest?.inStock);
              const hasLatestStock =
                latest?.inStock !== undefined &&
                latest?.inStock !== null &&
                Number.isFinite(rawStock);
              const latestStock = hasLatestStock
                ? Math.max(0, Math.floor(rawStock))
                : undefined;

              const priceChanged =
                hasLatestPrice && rawPrice !== current.price;
              const stockChanged =
                latestStock !== undefined &&
                latestStock !== current.inStock;
              const previousAmount = current.amount;

              if (priceChanged || stockChanged) {
                syncCartItem(id, {
                  ...(priceChanged ? { price: rawPrice } : {}),
                  ...(stockChanged && latestStock !== undefined
                    ? { inStock: latestStock }
                    : {}),
                });
              }

              const effectiveStock =
                latestStock !== undefined ? latestStock : current.inStock;

              if (effectiveStock === 0) {
                addIssue(id, {
                  type: "out-of-stock",
                  blocking: true,
                  message:
                    "This item is out of stock. Remove it from your cart to continue to checkout.",
                  latestStock: 0,
                  ...(hasLatestPrice ? { latestPrice: rawPrice } : {}),
                });
              } else if (effectiveStock !== undefined && effectiveStock > 0) {
                if (previousAmount > effectiveStock) {
                  addIssue(id, {
                    type: "low-stock",
                    blocking: false,
                    message: `Only ${effectiveStock} left in stock. Quantity was adjusted to ${effectiveStock}.`,
                    latestStock: effectiveStock,
                  });
                } else if (effectiveStock <= LOW_STOCK_THRESHOLD) {
                  addIssue(id, {
                    type: "low-stock",
                    blocking: false,
                    message: `Low stock: only ${effectiveStock} left.`,
                    latestStock: effectiveStock,
                  });
                }
              }

              if (priceChanged) {
                addIssue(id, {
                  type: "pricing-sync",
                  blocking: false,
                  message: `Price updated from ${formatCurrency(
                    current.price
                  )} to ${formatCurrency(rawPrice)}.`,
                  latestPrice: rawPrice,
                });
              }
            } catch (error) {
              if (cancelled || runToken !== runTokenRef.current) return;
              if (error instanceof Error && error.name === "AbortError") {
                return;
              }

              addIssue(id, {
                type: "fetch-error",
                blocking: false,
                message:
                  "We couldn't verify the latest price and stock for this item. You can still continue to checkout.",
              });
            }
          })
        );

        if (cancelled || runToken !== runTokenRef.current) return;
        setIssuesByItemId(collected);
      } finally {
        if (!cancelled && runToken === runTokenRef.current) {
          setIsSyncing(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [productIdsKey, refreshToken, syncCartItem]);

  const issues = Object.values(issuesByItemId).flat();
  const blockingIssues = issues.filter((issue) => issue.blocking);

  return {
    issuesByItemId,
    issues,
    blockingIssues,
    hasBlockingIssues: blockingIssues.length > 0,
    isSyncing,
    retry,
  };
};

export default useCartSync;
