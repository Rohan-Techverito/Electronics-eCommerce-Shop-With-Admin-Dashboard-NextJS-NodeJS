import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { clampQuantity, getStockLimit } from "@/lib/cartStock";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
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
  setCartItemStock: (id: string, inStock: number) => void;
  calculateTotals: () => void;
  clearCart: () => void;
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        const stockLimit = getStockLimit(newProduct.inStock);

        // Never add a product when the available stock is unknown or empty.
        if (stockLimit === undefined || stockLimit <= 0) {
          return;
        }

        set((state) => {
          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );

          if (!cartItem) {
            return {
              products: [
                ...state.products,
                {
                  ...newProduct,
                  amount: clampQuantity(newProduct.amount, stockLimit),
                  inStock: stockLimit,
                },
              ],
            };
          }

          const requestedAmount = cartItem.amount + newProduct.amount;
          const nextAmount = clampQuantity(requestedAmount, stockLimit);

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? { ...product, amount: nextAmount, inStock: stockLimit }
                : product
            ),
          };
        });
      },
      clearCart: () => {
        set((state: any) => {
          
          return {
            products: [],
            allQuantity: 0,
            total: 0,
          };
        });
      },
      removeFromCart: (id) => {
        set((state) => {
          state.products = state.products.filter(
            (product: ProductInCart) => product.id !== id
          );
          return { products: state.products };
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
      updateCartAmount: (id, amount) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);

          if (!cartItem) {
            return { products: state.products };
          }

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? { ...product, amount: clampQuantity(amount, product.inStock) }
                : product
            ),
          };
        });
      },
      setCartItemStock: (id, inStock) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);

          if (!cartItem) {
            return { products: state.products };
          }

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id ? { ...product, inStock } : product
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
