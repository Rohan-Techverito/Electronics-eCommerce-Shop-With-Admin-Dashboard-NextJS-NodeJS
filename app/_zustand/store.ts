import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ProductInCart = {
  id: string;
  title: string;
  price: number;
  image: string;
  amount: number;
  // Stock cap for this cart line. `undefined` means the cap is unknown (lines
  // persisted before the cap existed) and no cap is enforced on that line.
  inStock?: number | undefined;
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

// Keeps a cart amount inside the stock cap of the line.
// When the cap is unknown (undefined) the requested amount is kept unchanged.
export const clampAmount = (amount: number, inStock?: number): number => {
  if (typeof inStock !== "number") {
    return amount;
  }

  return Math.max(1, Math.min(amount, inStock));
};

export const useProductStore = create<State & Actions>()(
  persist(
    (set) => ({
      products: [],
      allQuantity: 0,
      total: 0,
      addToCart: (newProduct) => {
        set((state) => {
          // A product with no stock available can never enter the cart
          if (newProduct.inStock === 0) {
            return { products: [...state.products] };
          }

          const cartItem = state.products.find(
            (item) => item.id === newProduct.id
          );

          if (!cartItem) {
            return {
              products: [
                ...state.products,
                {
                  ...newProduct,
                  amount: clampAmount(newProduct.amount, newProduct.inStock),
                },
              ],
            };
          }

          // Prefer the cap that comes with the new product, fall back to the cap
          // already stored on the line
          const stockCap =
            typeof newProduct.inStock === "number"
              ? newProduct.inStock
              : cartItem.inStock;

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? {
                    ...product,
                    amount: clampAmount(
                      product.amount + newProduct.amount,
                      stockCap
                    ),
                    inStock: stockCap,
                  }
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
            return { products: [...state.products] };
          }

          return {
            products: state.products.map((product) =>
              product.id === cartItem.id
                ? { ...product, amount: clampAmount(amount, product.inStock) }
                : product
            ),
          };
        });
      },
      setCartItemStock: (id, inStock) => {
        set((state) => {
          const cartItem = state.products.find((item) => item.id === id);

          if (!cartItem) {
            return { products: [...state.products] };
          }

          return {
            products: state.products.map((product) =>
              product.id === id ? { ...product, inStock } : product
            ),
          };
        });
      },
    }),
    {
      name: "products-storage", // name of the item in the storage (must be unique)
      storage: createJSONStorage(() => sessionStorage), // (optional) by default, 'localStorage' is used
      version: 1,
      // Carts persisted before the stock cap existed have no `inStock` on their
      // lines. Fill it with undefined (never 0) and keep every amount untouched.
      migrate: (persistedState: unknown) => {
        const persisted = (persistedState ?? {}) as {
          products?: ProductInCart[];
        };
        const products = Array.isArray(persisted.products)
          ? persisted.products
          : [];

        return {
          products: products.map((product) => ({
            ...product,
            inStock:
              typeof product?.inStock === "number"
                ? product.inStock
                : undefined,
          })),
        } as State & Actions;
      },
    }
  )
);
