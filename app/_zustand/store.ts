import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  // Available stock from the product record. Optional so carts persisted
  // before stock tracking still load; undefined means "unknown" until refreshed.
  stock?: number;
};

export type CartStockIssue = {
  product: ProductInCart;
  stock: number;
  overStock: boolean;
  outOfStock: boolean;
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
  updateCartStock: (id: string, stock: number) => void;
  calculateTotals: () => void;
  clearCart: () => void;
};

const getKnownStock = (stock?: number): number | undefined =>
  typeof stock === "number" && Number.isFinite(stock)
    ? Math.max(0, Math.floor(stock))
    : undefined;

const computeTotals = (products: ProductInCart[]) => {
  let allQuantity = 0;
  let total = 0;
  products.forEach((item) => {
    allQuantity += item.amount;
    total += item.amount * item.price;
  });
  return { allQuantity, total };
};

// Reports cart items whose quantity exceeds the available stock or that are out of stock.
export const getCartStockIssues = (
  products: ProductInCart[]
): CartStockIssue[] => {
  const issues: CartStockIssue[] = [];
  products.forEach((product) => {
    const stock = getKnownStock(product.stock);
    if (stock === undefined) return;
    const overStock = product.amount > stock;
    const outOfStock = stock <= 0;
    if (overStock || outOfStock) {
      issues.push({ product, stock, overStock, outOfStock });
    }
  });
  return issues;
};

export const hasCartStockIssue = (products: ProductInCart[]): boolean =>
  getCartStockIssues(products).length > 0;

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        const incomingStock = getKnownStock(newProduct.stock);

        // Products with no available stock are ignored.
        if (incomingStock !== undefined && incomingStock <= 0) {
          return;
        }

        set((state) => {
          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );
          const stock =
            incomingStock !== undefined
              ? incomingStock
              : getKnownStock(cartItem?.stock);

          if (stock !== undefined && stock <= 0) {
            return {};
          }

          let products: ProductInCart[];

          if (!cartItem) {
            const requestedAmount = Math.max(
              1,
              Math.floor(newProduct.amount) || 1
            );
            const amount =
              stock !== undefined
                ? Math.min(requestedAmount, stock)
                : newProduct.amount;
            products = [
              ...state.products,
              {
                ...newProduct,
                ...(stock !== undefined ? { stock } : {}),
                amount,
              },
            ];
          } else {
            const requestedAmount = cartItem.amount + newProduct.amount;
            const amount =
              stock !== undefined
                ? Math.min(Math.max(1, Math.floor(requestedAmount) || 1), stock)
                : requestedAmount;
            products = state.products.map((product) =>
              product.id === cartItem.id
                ? {
                    ...product,
                    ...(stock !== undefined ? { stock } : {}),
                    amount,
                  }
                : product
            );
          }

          return { products, ...computeTotals(products) };
        });
      },
      clearCart: () => {
        set(() => ({
          products: [],
          allQuantity: 0,
          total: 0,
        }));
      },
      removeFromCart: (id) => {
        set((state) => {
          const products = state.products.filter(
            (product: ProductInCart) => product.id !== id
          );
          return { products, ...computeTotals(products) };
        });
      },

      calculateTotals: () => {
        set((state) => ({
          products: state.products,
          ...computeTotals(state.products),
        }));
      },
      updateCartAmount: (id, amount) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);
          if (!cartItem) {
            return {};
          }

          const stock = getKnownStock(cartItem.stock);
          const requestedAmount = Math.max(1, Math.floor(amount) || 1);
          const clampedAmount =
            stock !== undefined
              ? Math.min(requestedAmount, Math.max(1, stock))
              : requestedAmount;

          const products = state.products.map((product) =>
            product.id === cartItem.id
              ? { ...product, amount: clampedAmount }
              : product
          );

          return { products, ...computeTotals(products) };
        });
      },
      updateCartStock: (id, stock) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);
          if (!cartItem) {
            return {};
          }

          const normalizedStock = getKnownStock(stock);
          if (normalizedStock === undefined) {
            return {};
          }

          const minAmount = Math.max(1, normalizedStock);
          const products = state.products.map((product) =>
            product.id === cartItem.id
              ? {
                  ...product,
                  stock: normalizedStock,
                  amount: Math.min(product.amount, minAmount),
                }
              : product
          );

          return { products, ...computeTotals(products) };
        });
      },
    }),
    {
      name: "products-storage", // name of the item in the storage (must be unique)
      storage: createJSONStorage(() => sessionStorage), // (optional) by default, 'localStorage' is used
    }
  )
);
