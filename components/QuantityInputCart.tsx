// *********************
// Role of the component: Quantity input for incrementing and decrementing product quantity on the cart page
// Name of the component: QuantityInputCart.tsx
// Developer: Aleksandar Kuzmanovic
// Version: 1.0
// Component call: <QuantityInputCart product={product} />
// Input parameters: { product: ProductInCart }
// Output: one number input and two buttons
// *********************

"use client";
import {
  ProductInCart,
  normalizeStock,
  useProductStore,
} from "@/app/_zustand/store";
import React from "react";
import { FaPlus } from "react-icons/fa6";
import { FaMinus } from "react-icons/fa6";

const QuantityInputCart = ({ product } : { product: ProductInCart }) => {
  const { updateCartAmount, calculateTotals } = useProductStore();
  // Read the amount straight from the store so clamping is reflected immediately.
  const quantityCount = useProductStore(
    (state) =>
      state.products.find((item) => item.id === product.id)?.amount ??
      product.amount
  );
  const inStock = normalizeStock(product.inStock);
  const isPlusDisabled = inStock !== undefined && quantityCount >= inStock;

  const handleQuantityChange = (actionName: string): void => {
    if (actionName === "plus") {
      if (isPlusDisabled) {
        return;
      }

      updateCartAmount(product.id, quantityCount + 1);
      calculateTotals();
    } else if (actionName === "minus" && quantityCount > 1) {
      updateCartAmount(product.id, quantityCount - 1);
      calculateTotals();
    }
  };

  return (
    <div>
      <label htmlFor="Quantity" className="sr-only">
        {" "}
        Quantity{" "}
      </label>

      <div className="flex items-center justify-center rounded border border-gray-200 w-32">
        <button
          type="button"
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center"
          onClick={() => handleQuantityChange("minus")}
        >
          <FaMinus />
        </button>

        <input
          type="number"
          id="Quantity"
          disabled={true}
          value={quantityCount}
          className="h-10 w-16 border-transparent text-center [-moz-appearance:_textfield] sm:text-sm [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
        />

        <button
          type="button"
          disabled={isPlusDisabled}
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:opacity-50"
          onClick={() => handleQuantityChange("plus")}
        >
          <FaPlus />
        </button>
      </div>

      {inStock !== undefined && inStock > 0 && quantityCount >= inStock && (
        <p className="mt-1 text-sm text-amber-600">Only {inStock} left</p>
      )}

      {inStock !== undefined && quantityCount > inStock && (
        <p className="mt-1 text-sm text-red-600">
          {inStock === 0
            ? "This item is out of stock, please remove it from your cart."
            : "Your cart contains more than the available stock, please reduce the quantity."}
        </p>
      )}
    </div>
  );
};

export default QuantityInputCart;
