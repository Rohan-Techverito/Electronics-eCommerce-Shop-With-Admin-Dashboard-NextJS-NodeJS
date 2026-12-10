import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  // Optional so carts persisted before stock tracking still hydrate.
  inStock?: number;
};

export type State = {
  products: ProductInCart[];
  allQuantity: number;
  total: number;
};

export type Actions = {
  addToCart: (newProduct: ProductInCart) => void;
  removeFromCart: (id: string) => void;
  updateCartAmount: (id: string, quantity: number) => void;
  calculateTotals: () => void;
  clearCart: () => void;
  setProductStock: (id: string, inStock: number) => void;
};

const toStock = (value: unknown): number | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        set((state) => {
          const requestedAmount = Number(newProduct.amount);

          // Ignore invalid requests and never add an out-of-stock product.
          if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
            return { products: state.products };
          }

          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );

          // Prefer the freshly supplied stock, otherwise honour the stock that
          // was previously stored on the line.
          const cap =
            toStock(newProduct.inStock) ??
            (cartItem ? toStock(cartItem.inStock) : undefined);

          // Never add a product that is already out of stock.
          if (cap !== undefined && cap <= 0) {
            return { products: state.products };
          }

          if (!cartItem) {
            const amount =
              cap !== undefined ? Math.min(requestedAmount, cap) : requestedAmount;

            return {
              products: [
                ...state.products,
                { ...newProduct, amount, ...(cap !== undefined ? { inStock: cap } : {}) },
              ],
            };
          }

          const nextAmount =
            cap !== undefined
              ? Math.min(cartItem.amount + requestedAmount, cap)
              : cartItem.amount + requestedAmount;

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? {
                    ...product,
                    amount: nextAmount,
                    ...(cap !== undefined ? { inStock: cap } : {}),
                  }
                : product
            ),
          };
        });
      },
      clearCart: () => {
        set(() => {
          return {
            products: [],
            allQuantity: 0,
            total: 0,
          };
        });
      },
      removeFromCart: (id) => {
        set((state) => {
          return {
            products: state.products.filter(
              (product: ProductInCart) => product.id !== id
            ),
          };
        });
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
      updateCartAmount: (id, quantity) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);
          const requestedAmount = Number(quantity);

          if (!cartItem || !Number.isFinite(requestedAmount)) {
            return { products: state.products };
          }

          const cap = toStock(cartItem.inStock);
          const nextAmount =
            cap !== undefined
              ? Math.max(1, Math.min(requestedAmount, cap))
              : requestedAmount;

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? { ...product, amount: nextAmount }
                : product
            ),
          };
        });
      },
      setProductStock: (id, inStock) => {
        set((state) => {
          const nextStock = toStock(inStock);

          if (nextStock === undefined) {
            return { products: state.products };
          }

          const normalisedStock = Math.max(0, nextStock);

          return {
            products: state.products.map((product) =>
              product.id === id
                ? {
                    ...product,
                    inStock: normalisedStock,
                    amount: Math.min(product.amount, normalisedStock),
                  }
                : product
            ),
          };
        });
      },
    }),
    {
      name: "products-storage", // name of the item in the storage (must be unique)
      storage: createJSONStorage(() => sessionStorage), // (optional) by default, 'localStorage' is used
    }
  )
);
