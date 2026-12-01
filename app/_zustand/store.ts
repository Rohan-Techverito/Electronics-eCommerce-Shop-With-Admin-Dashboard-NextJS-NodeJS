import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  // Optional so carts persisted before stock tracking still hydrate safely.
  inStock?: number;
};

export type State = {
  products: ProductInCart[];
  allQuantity: number;
  total: number;
};

export type AddToCartResult = {
  added: number;
  capped: boolean;
};

export type Actions = {
  addToCart: (newProduct: ProductInCart) => AddToCartResult;
  removeFromCart: (id: string) => void;
  updateCartAmount: (id: string, quantity: number) => void;
  syncCartStock: (stockById: Record<string, number>) => void;
  calculateTotals: () => void;
  clearCart: () => void;
};

// Normalizes a stock value: finite, floored and never negative.
// Returns undefined when no usable stock value is available.
export const normalizeStock = (stock: unknown): number | undefined => {
  if (typeof stock !== "number" || !Number.isFinite(stock)) {
    return undefined;
  }

  return Math.max(0, Math.floor(stock));
};

// Keeps a cart quantity at or above 1 and, when stock is known, at or below it.
export const clampQuantity = (quantity: number, inStock?: number): number => {
  const normalizedQuantity = Number.isFinite(quantity) ? Math.floor(quantity) : 1;
  const minimumQuantity = Math.max(1, normalizedQuantity);
  const normalizedStock = normalizeStock(inStock);

  if (normalizedStock === undefined) {
    return minimumQuantity;
  }

  return Math.min(minimumQuantity, normalizedStock);
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        const result: AddToCartResult = { added: 0, capped: false };
        const requestedAmount = Number.isFinite(newProduct.amount)
          ? Math.floor(newProduct.amount)
          : 0;

        if (requestedAmount <= 0) {
          return result;
        }

        const incomingStock = normalizeStock(newProduct.inStock);

        set((state) => {
          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );

          if (!cartItem) {
            if (incomingStock !== undefined && incomingStock <= 0) {
              result.capped = true;
              return { products: state.products };
            }

            const amount =
              incomingStock === undefined
                ? requestedAmount
                : Math.min(requestedAmount, incomingStock);

            result.added = amount;
            result.capped = amount < requestedAmount;

            const newLine: ProductInCart = {
              id: newProduct.id,
              title: newProduct.title,
              price: newProduct.price,
              image: newProduct.image,
              amount,
              ...(incomingStock !== undefined ? { inStock: incomingStock } : {}),
            };

            return { products: [...state.products, newLine] };
          }

          const latestStock =
            incomingStock !== undefined
              ? incomingStock
              : normalizeStock(cartItem.inStock);

          if (latestStock !== undefined && latestStock <= 0) {
            result.capped = true;
            return { products: state.products };
          }

          const desiredAmount = cartItem.amount + requestedAmount;
          const amount =
            latestStock === undefined
              ? desiredAmount
              : Math.min(desiredAmount, latestStock);

          result.added = Math.max(0, amount - cartItem.amount);
          result.capped = result.capped || amount < desiredAmount;

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? {
                    ...product,
                    amount,
                    ...(latestStock !== undefined
                      ? { inStock: latestStock }
                      : {}),
                  }
                : product
            ),
          };
        });

        return result;
      },
      clearCart: () => {
        set(() => ({
          products: [],
          allQuantity: 0,
          total: 0,
        }));
      },
      removeFromCart: (id) => {
        set((state) => ({
          products: state.products.filter((product) => product.id !== id),
        }));
      },

      calculateTotals: () => {
        set((state) => {
          let amount = 0;
          let total = 0;
          state.products.forEach((item) => {
            amount += item.amount;
            total += item.amount * item.price;
          });

          return {
            products: state.products,
            allQuantity: amount,
            total: total,
          };
        });
      },
      updateCartAmount: (id, amount) => {
        if (!Number.isFinite(amount)) {
          return;
        }

        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);

          if (!cartItem) {
            return { products: state.products };
          }

          const normalizedStock = normalizeStock(cartItem.inStock);

          // Cannot sell a product that has no stock left.
          if (normalizedStock !== undefined && normalizedStock <= 0) {
            return { products: state.products };
          }

          const nextAmount = clampQuantity(amount, normalizedStock);

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? { ...product, amount: nextAmount }
                : product
            ),
          };
        });
      },
      syncCartStock: (stockById) => {
        set((state) => {
          let changed = false;

          const products = state.products.map((product) => {
            const nextStock = normalizeStock(stockById[product.id]);

            if (nextStock === undefined || nextStock === product.inStock) {
              return product;
            }

            changed = true;

            return { ...product, inStock: nextStock };
          });

          return changed ? { products } : { products: state.products };
        });
      },
    }),
    {
      name: "products-storage", // name of the item in the storage (must be unique)
      storage: createJSONStorage(() => sessionStorage), // (optional) by default, 'localStorage' is used
      version: 2,
      migrate: (persistedState) => {
        const state = persistedState as Partial<State> | undefined;

        if (!state || !Array.isArray(state.products)) {
          return persistedState as unknown as State & Actions;
        }

        return {
          ...state,
          products: state.products.map((product) => ({
            ...product,
            inStock: normalizeStock(product.inStock),
          })),
        } as unknown as State & Actions;
      },
    }
  )
);
