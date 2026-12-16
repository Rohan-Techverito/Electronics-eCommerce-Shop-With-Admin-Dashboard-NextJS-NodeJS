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
import React, { useEffect, useState } from "react";
import { FaPlus } from "react-icons/fa6";
import { FaMinus } from "react-icons/fa6";

const QuantityInputCart = ({ product } : { product: ProductInCart }) => {
  const { products, updateCartAmount, calculateTotals } = useProductStore();
  const currentProduct =
    products.find((item) => item.id === product.id) ?? product;
  const storedAmount = currentProduct.amount;
  const hasStockLimit =
    typeof currentProduct.inStock === "number" &&
    Number.isFinite(currentProduct.inStock);
  const inStock = hasStockLimit ? currentProduct.inStock : undefined;
  const [quantityCount, setQuantityCount] = useState<number>(storedAmount);
  const isAtStockLimit =
    hasStockLimit && inStock !== undefined && quantityCount >= inStock;

  useEffect(() => {
    setQuantityCount(storedAmount);
  }, [storedAmount]);

  const handleQuantityChange = (actionName: string): void => {
    if (actionName === "plus") {
      if (hasStockLimit && inStock !== undefined && quantityCount >= inStock) {
        return;
      }

      const nextQuantity = hasStockLimit && inStock !== undefined
        ? Math.min(quantityCount + 1, inStock)
        : quantityCount + 1;
      if (nextQuantity === quantityCount) {
        return;
      }

      setQuantityCount(nextQuantity);
      updateCartAmount(product.id, nextQuantity);
      calculateTotals();

      
    } else if (actionName === "minus" && quantityCount > 1) {
      const nextQuantity = Math.max(1, quantityCount - 1);
      setQuantityCount(nextQuantity);
      updateCartAmount(product.id, nextQuantity);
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
          disabled={isAtStockLimit}
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={() => handleQuantityChange("plus")}
        >
          <FaPlus />
        </button>
      </div>
      {isAtStockLimit && (
        <p className="mt-1 text-xs text-orange-600">Only {inStock} left</p>
      )}
    </div>
  );
};

export default QuantityInputCart;
