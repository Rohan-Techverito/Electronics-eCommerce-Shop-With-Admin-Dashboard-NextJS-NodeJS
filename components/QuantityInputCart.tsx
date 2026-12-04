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
import { ProductInCart, useProductStore } from "@/app/_zustand/store";
import React from "react";
import { FaPlus } from "react-icons/fa6";
import { FaMinus } from "react-icons/fa6";

const QuantityInputCart = ({ product } : { product: ProductInCart }) => {
  const { updateCartAmount, calculateTotals } = useProductStore();

  // The store is the single source of truth for the amount, so the value shown
  // here can never diverge from it after the store clamps to the stock cap
  const quantityCount = product.amount;
  const isAtCap =
    typeof product.inStock === "number" && quantityCount >= product.inStock;

  const handleQuantityChange = (actionName: string): void => {
    if (actionName === "plus") {
      if (isAtCap) {
        return;
      }
      updateCartAmount(product.id, quantityCount + 1);
      calculateTotals();

      
    } else if (actionName === "minus" && quantityCount !== 1) {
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
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:opacity-40"
          onClick={() => handleQuantityChange("plus")}
          disabled={isAtCap}
        >
          <FaPlus />
        </button>
      </div>

      {isAtCap && (
        <p className="stock-cap-notice">Only {product.inStock} left</p>
      )}
    </div>
  );
};

export default QuantityInputCart;
