import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  inStock?: number;
};

const isNumericStock = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const getStockCap = (...values: Array<number | undefined>): number => {
  for (const value of values) {
    if (isNumericStock(value)) {
      return value;
    }
  }
  return Infinity;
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
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        set((state) => {
          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );

          if (isNumericStock(newProduct.inStock) && newProduct.inStock <= 0) {
            return { products: state.products };
          }

          const stockCap = getStockCap(
            newProduct.inStock,
            cartItem?.inStock
          );
          const hasStockCap = Number.isFinite(stockCap);

          if (hasStockCap && stockCap <= 0) {
            return { products: state.products };
          }

          if (!cartItem) {
            const amount = hasStockCap
              ? Math.min(newProduct.amount, stockCap)
              : newProduct.amount;
            const cartProduct: ProductInCart = {
              ...newProduct,
              amount,
              ...(isNumericStock(newProduct.inStock)
                ? { inStock: newProduct.inStock }
                : {}),
            };
            return { products: [...state.products, cartProduct] };
          }

          const nextAmount = hasStockCap
            ? Math.min(cartItem.amount + newProduct.amount, stockCap)
            : cartItem.amount + newProduct.amount;

          return {
            products: state.products.map((product) => {
              if (product.id !== cartItem.id) {
                return product;
              }
              return {
                ...product,
                amount: nextAmount,
                ...(isNumericStock(newProduct.inStock)
                  ? { inStock: newProduct.inStock }
                  : {}),
              };
            }),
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
            const itemAmount = isNumericStock(item.inStock)
              ? Math.min(item.amount, item.inStock)
              : item.amount;
            amount += itemAmount;
            total += itemAmount * item.price;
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

          const stockCap = isNumericStock(cartItem.inStock)
            ? cartItem.inStock
            : Infinity;
          const clampedAmount = Number.isFinite(stockCap)
            ? Math.max(1, Math.min(amount, stockCap))
            : Math.max(1, amount);

          return {
            products: state.products.map((product) =>
              product.id === id
                ? { ...product, amount: clampedAmount }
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
