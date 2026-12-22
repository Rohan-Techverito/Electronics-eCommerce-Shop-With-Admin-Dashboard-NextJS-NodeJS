// *********************
// Role of the component: Quantity input for incrementing and decrementing product quantity on the cart page
// Name of the component: QuantityInputCart.tsx
// Developer: Aleksandar Kuzmanovic
// Version: 2.0
// Component call: <QuantityInputCart product={product} />
// Input parameters: { product: ProductInCart }
// Output: one number input and two buttons with stock-aware controls
// *********************

"use client";
import { ProductInCart, useProductStore } from "@/app/_zustand/store";
import React from "react";
import { FaPlus } from "react-icons/fa6";
import { FaMinus } from "react-icons/fa6";

const QuantityInputCart = ({ product }: { product: ProductInCart }) => {
  const storeItem = useProductStore((state) =>
    state.products.find((item) => item.id === product.id)
  );
  const setCartItemQuantity = useProductStore(
    (state) => state.setCartItemQuantity
  );

  const currentItem = storeItem ?? product;
  const quantity = currentItem.amount;
  const stockLimit =
    typeof currentItem.inStock === "number" &&
    Number.isFinite(currentItem.inStock)
      ? Math.max(0, Math.floor(currentItem.inStock))
      : undefined;
  const outOfStock = stockLimit === 0;
  const atStockLimit =
    stockLimit !== undefined && stockLimit > 0 && quantity >= stockLimit;
  const atMinimum = quantity <= 1;
  const incrementDisabled = outOfStock || atStockLimit;

  const handleQuantityChange = (actionName: "plus" | "minus"): void => {
    if (actionName === "plus") {
      if (incrementDisabled) return;

      const nextQuantity =
        stockLimit !== undefined
          ? Math.min(quantity + 1, stockLimit)
          : quantity + 1;

      if (nextQuantity !== quantity) {
        setCartItemQuantity(product.id, nextQuantity);
      }
    } else if (!atMinimum) {
      setCartItemQuantity(product.id, quantity - 1);
    }
  };

  const decrementTitle = atMinimum
    ? "Minimum quantity is 1"
    : "Decrease quantity";
  const incrementTitle = outOfStock
    ? "This item is out of stock"
    : atStockLimit
    ? `Maximum available stock reached (${stockLimit})`
    : "Increase quantity";

  return (
    <div>
      <label htmlFor={`quantity-${product.id}`} className="sr-only">
        Quantity
      </label>

      <div className="flex items-center justify-center rounded border border-gray-200 w-32">
        <button
          type="button"
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => handleQuantityChange("minus")}
          disabled={atMinimum}
          aria-label={`Decrease quantity of ${product.title}`}
          title={decrementTitle}
        >
          <FaMinus />
        </button>

        <input
          type="number"
          id={`quantity-${product.id}`}
          disabled={true}
          value={quantity}
          readOnly
          aria-live="polite"
          className="h-10 w-16 border-transparent text-center [-moz-appearance:_textfield] sm:text-sm [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
        />

        <button
          type="button"
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => handleQuantityChange("plus")}
          disabled={incrementDisabled}
          aria-label={
            atStockLimit
              ? `Maximum available stock (${stockLimit}) reached`
              : `Increase quantity of ${product.title}`
          }
          title={incrementTitle}
        >
          <FaPlus />
        </button>
      </div>

      {outOfStock ? (
        <p role="status" className="mt-1 text-xs font-medium text-red-600">
          Out of stock
        </p>
      ) : atStockLimit ? (
        <p role="status" className="mt-1 text-xs font-medium text-amber-600">
          Maximum available stock reached ({stockLimit})
        </p>
      ) : null}
    </div>
  );
};

export default QuantityInputCart;
