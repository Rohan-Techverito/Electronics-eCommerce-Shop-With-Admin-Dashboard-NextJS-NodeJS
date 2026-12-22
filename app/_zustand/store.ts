import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  calculateDiscountForCode,
  roundCurrency,
} from "@/lib/cart-pricing";

export type CartProductAttributes = Record<string, string>;

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  inStock?: number;
  slug?: string;
  variant?: string;
  attributes?: CartProductAttributes;
};

export type AppliedPromo = {
  code: string;
  discount: number;
};

export type State = {
  products: ProductInCart[];
  allQuantity: number;
  total: number;
  appliedPromo: AppliedPromo | null;
  hasHydrated: boolean;
};

export type CartItemSyncUpdates = {
  price?: number;
  inStock?: number;
};

export type Actions = {
  addToCart: (newProduct: ProductInCart) => void;
  removeFromCart: (id: string) => void;
  updateCartAmount: (id: string, quantity: number) => void;
  setCartItemQuantity: (id: string, quantity: number) => void;
  syncCartItem: (id: string, updates: CartItemSyncUpdates) => void;
  calculateTotals: () => void;
  clearCart: () => void;
  setAppliedPromo: (promo: AppliedPromo | null) => void;
  setHasHydrated: (value: boolean) => void;
};

export type CartItemProductInput = {
  inStock?: number | null;
  slug?: string | null;
  variant?: string | null;
  attributes?: Record<string, string | number | null | undefined> | null;
  color?: string | null;
  size?: string | null;
};

export const clampQuantityToStock = (
  quantity: number,
  inStock?: number
): number => {
  const numericQuantity = Number.isFinite(quantity) ? Math.floor(quantity) : 1;
  const normalizedQuantity = Math.max(1, numericQuantity);

  if (
    typeof inStock === "number" &&
    Number.isFinite(inStock) &&
    inStock > 0
  ) {
    return Math.min(normalizedQuantity, Math.max(1, Math.floor(inStock)));
  }

  return normalizedQuantity;
};

const cleanAttributes = (
  attributes?: Record<string, unknown> | null
): CartProductAttributes | undefined => {
  if (
    !attributes ||
    typeof attributes !== "object" ||
    Array.isArray(attributes)
  ) {
    return undefined;
  }

  const cleaned: CartProductAttributes = {};

  Object.entries(attributes).forEach(([key, value]) => {
    const trimmedKey = key.trim();
    if (!trimmedKey || value === null || value === undefined) return;

    const normalizedValue = String(value).trim();
    if (!normalizedValue) return;

    cleaned[trimmedKey] = normalizedValue;
  });

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

export const buildCartItemMetadata = (product: CartItemProductInput) => {
  const attributes: CartProductAttributes = {
    ...(cleanAttributes(product.attributes) ?? {}),
  };

  if (typeof product.color === "string" && product.color.trim()) {
    attributes.color = product.color.trim();
  }
  if (typeof product.size === "string" && product.size.trim()) {
    attributes.size = product.size.trim();
  }

  const normalizedAttributes =
    Object.keys(attributes).length > 0 ? attributes : undefined;
  const explicitVariant =
    typeof product.variant === "string" ? product.variant.trim() : "";
  const fallbackVariant = [attributes.color, attributes.size]
    .filter(Boolean)
    .join(" / ");
  const variant = explicitVariant || fallbackVariant || undefined;
  const inStock =
    typeof product.inStock === "number" && Number.isFinite(product.inStock)
      ? Math.max(0, Math.floor(product.inStock))
      : undefined;
  const slug =
    typeof product.slug === "string" && product.slug.trim()
      ? product.slug.trim()
      : undefined;

  return {
    ...(inStock !== undefined ? { inStock } : {}),
    ...(slug ? { slug } : {}),
    ...(variant ? { variant } : {}),
    ...(normalizedAttributes ? { attributes: normalizedAttributes } : {}),
  };
};

const normalizeCartItem = (
  item: Partial<ProductInCart> | null | undefined
): ProductInCart | null => {
  if (
    !item ||
    item.id === undefined ||
    item.id === null ||
    String(item.id).trim() === ""
  ) {
    return null;
  }

  const price = Number(item.price);
  const amount = Number(item.amount);
  const inStock =
    typeof item.inStock === "number" && Number.isFinite(item.inStock)
      ? Math.max(0, Math.floor(item.inStock))
      : undefined;
  const attributes = cleanAttributes(
    item.attributes as Record<string, unknown> | undefined
  );
  const variant =
    typeof item.variant === "string" && item.variant.trim()
      ? item.variant.trim()
      : undefined;
  const slug =
    typeof item.slug === "string" && item.slug.trim()
      ? item.slug.trim()
      : undefined;

  return {
    id: String(item.id),
    title: typeof item.title === "string" ? item.title : "",
    price: Number.isFinite(price) ? price : 0,
    image: typeof item.image === "string" ? item.image : "",
    amount: clampQuantityToStock(
      Number.isFinite(amount) ? amount : 1,
      inStock
    ),
    ...(inStock !== undefined ? { inStock } : {}),
    ...(slug ? { slug } : {}),
    ...(variant ? { variant } : {}),
    ...(attributes ? { attributes } : {}),
  };
};

const normalizeAppliedPromo = (promo: unknown): AppliedPromo | null => {
  if (!promo || typeof promo !== "object") return null;

  const candidate = promo as Partial<AppliedPromo>;
  if (typeof candidate.code !== "string" || !candidate.code.trim()) {
    return null;
  }

  const discount = Number(candidate.discount);

  return {
    code: candidate.code.trim().toUpperCase(),
    discount: Number.isFinite(discount) ? roundCurrency(discount) : 0,
  };
};

const computeCartTotals = (products: ProductInCart[]) => {
  let allQuantity = 0;
  let total = 0;

  products.forEach((item) => {
    const amount = Number.isFinite(item.amount) ? item.amount : 0;
    const price = Number.isFinite(item.price) ? item.price : 0;
    allQuantity += amount;
    total += amount * price;
  });

  return {
    allQuantity,
    total: roundCurrency(total),
  };
};

const computeAppliedPromo = (
  promo: AppliedPromo | null,
  products: ProductInCart[]
): AppliedPromo | null => {
  if (!promo || !promo.code || products.length === 0) return null;

  const subtotal = computeCartTotals(products).total;

  return {
    code: promo.code,
    discount: calculateDiscountForCode(promo.code, subtotal),
  };
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set, get) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      appliedPromo: null,
      hasHydrated: false,
      addToCart: (newProduct) => {
        set((state) => {
          const incoming = normalizeCartItem(newProduct);
          if (!incoming) return state;

          const existing = state.products.find(
            (item) => item.id === incoming.id
          );
          let products: ProductInCart[];

          if (!existing) {
            products = [...state.products, incoming];
          } else {
            const mergedStock = incoming.inStock ?? existing.inStock;
            const mergedAmount = clampQuantityToStock(
              existing.amount + incoming.amount,
              mergedStock
            );

            products = state.products.map((item) =>
              item.id === existing.id
                ? {
                    ...item,
                    title: incoming.title || item.title,
                    price: incoming.price,
                    image: incoming.image || item.image,
                    amount: mergedAmount,
                    slug: incoming.slug ?? item.slug,
                    variant: incoming.variant ?? item.variant,
                    attributes: incoming.attributes ?? item.attributes,
                    ...(mergedStock !== undefined
                      ? { inStock: mergedStock }
                      : {}),
                  }
                : item
            );
          }

          const totals = computeCartTotals(products);

          return {
            products,
            ...totals,
            appliedPromo: computeAppliedPromo(state.appliedPromo, products),
          };
        });
      },
      clearCart: () => {
        set({
          products: [],
          allQuantity: 0,
          total: 0,
          appliedPromo: null,
        });
      },
      removeFromCart: (id) => {
        set((state) => {
          const products = state.products.filter(
            (product) => product.id !== id
          );

          if (products.length === state.products.length) return state;

          const totals = computeCartTotals(products);

          return {
            products,
            ...totals,
            appliedPromo: computeAppliedPromo(state.appliedPromo, products),
          };
        });
      },
      calculateTotals: () => {
        set((state) => {
          const totals = computeCartTotals(state.products);

          return {
            ...totals,
            appliedPromo: computeAppliedPromo(state.appliedPromo, state.products),
          };
        });
      },
      setCartItemQuantity: (id, quantity) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);
          if (!cartItem) return state;

          const nextAmount = clampQuantityToStock(quantity, cartItem.inStock);
          if (nextAmount === cartItem.amount) return state;

          const products = state.products.map((item) =>
            item.id === id ? { ...item, amount: nextAmount } : item
          );
          const totals = computeCartTotals(products);

          return {
            products,
            ...totals,
            appliedPromo: computeAppliedPromo(state.appliedPromo, products),
          };
        });
      },
      updateCartAmount: (id, quantity) => {
        get().setCartItemQuantity(id, quantity);
      },
      syncCartItem: (id, updates) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);
          if (!cartItem) return state;

          const hasPrice =
            typeof updates.price === "number" &&
            Number.isFinite(updates.price);
          const hasStock =
            typeof updates.inStock === "number" &&
            Number.isFinite(updates.inStock);
          const nextPrice = hasPrice
            ? Math.max(0, updates.price as number)
            : cartItem.price;
          const nextStock = hasStock
            ? Math.max(0, Math.floor(updates.inStock as number))
            : cartItem.inStock;
          const nextAmount = hasStock
            ? clampQuantityToStock(cartItem.amount, nextStock)
            : cartItem.amount;

          if (
            nextPrice === cartItem.price &&
            nextStock === cartItem.inStock &&
            nextAmount === cartItem.amount
          ) {
            return state;
          }

          const products = state.products.map((item) =>
            item.id === id
              ? {
                  ...item,
                  price: nextPrice,
                  amount: nextAmount,
                  ...(nextStock !== undefined
                    ? { inStock: nextStock }
                    : {}),
                }
              : item
          );
          const totals = computeCartTotals(products);

          return {
            products,
            ...totals,
            appliedPromo: computeAppliedPromo(state.appliedPromo, products),
          };
        });
      },
      setAppliedPromo: (promo) => {
        set((state) => {
          if (!promo) return { appliedPromo: null };

          const code = promo.code.trim().toUpperCase();
          if (!code) return { appliedPromo: null };

          const subtotal = computeCartTotals(state.products).total;

          return {
            appliedPromo: {
              code,
              discount: calculateDiscountForCode(code, subtotal),
            },
          };
        });
      },
      setHasHydrated: (value) => {
        set({ hasHydrated: value });
      },
    }),
    {
      name: "products-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        products: state.products,
        allQuantity: state.allQuantity,
        total: state.total,
        appliedPromo: state.appliedPromo,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<
          Pick<State, "products" | "appliedPromo">
        >;
        const products = Array.isArray(persisted.products)
          ? persisted.products
              .map(normalizeCartItem)
              .filter((item): item is ProductInCart => item !== null)
          : [];
        const totals = computeCartTotals(products);
        const appliedPromo = normalizeAppliedPromo(persisted.appliedPromo);

        return {
          ...currentState,
          products,
          ...totals,
          appliedPromo: computeAppliedPromo(appliedPromo, products),
        };
      },
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
