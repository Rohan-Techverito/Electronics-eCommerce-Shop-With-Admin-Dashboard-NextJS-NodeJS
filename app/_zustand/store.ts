import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  inStock: number;
};

const hasStockCap = (inStock: unknown): inStock is number =>
  typeof inStock === "number" && Number.isFinite(inStock);

const clampToStock = (amount: number, inStock: unknown): number => {
  const floored = Math.max(1, Math.floor(amount));
  if (!hasStockCap(inStock)) {
    return floored;
  }
  if (inStock <= 0) {
    return 0;
  }
  return Math.min(floored, inStock);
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
          if (!cartItem) {
            if (hasStockCap(newProduct.inStock) && newProduct.inStock <= 0) {
              return { products: state.products };
            }
            const amount = clampToStock(newProduct.amount, newProduct.inStock);
            return {
              products: [...state.products, { ...newProduct, amount }],
            };
          }

          const stockCap = hasStockCap(newProduct.inStock)
            ? newProduct.inStock
            : cartItem.inStock;
          const combinedAmount = cartItem.amount + newProduct.amount;
          const amount = hasStockCap(stockCap)
            ? stockCap <= 0
              ? 0
              : Math.min(combinedAmount, stockCap)
            : combinedAmount;
          const updatedItem: ProductInCart = {
            ...cartItem,
            amount,
            inStock: stockCap as number,
          };
          return {
            products: state.products.map((product) =>
              product.id === cartItem.id ? updatedItem : product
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
            return { products: [...state.products] };
          }

          const clampedAmount = clampToStock(amount, cartItem.inStock);
          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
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
