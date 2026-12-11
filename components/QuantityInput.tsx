// *********************
// Role of the component: Quantity input for incrementing and decrementing product quantity on the single product page
// Name of the component: QuantityInput.tsx
// Developer: Aleksandar Kuzmanovic
// Version: 1.0
// Component call: <QuantityInput quantityCount={quantityCount} setQuantityCount={setQuantityCount} />
// Input parameters: QuantityInputProps interface
// Output: one number input and two buttons
// *********************

"use client";

import React from "react";
import { FaPlus } from "react-icons/fa6";
import { FaMinus } from "react-icons/fa6";
import { clampQuantity, getStockLimit } from "@/lib/cartStock";

interface QuantityInputProps {
  quantityCount: number;
  setQuantityCount: React.Dispatch<React.SetStateAction<number>>;
  max?: number;
}

const QuantityInput = ({quantityCount, setQuantityCount, max} : QuantityInputProps) => {
  const stockLimit = getStockLimit(max);
  const atMax = stockLimit !== undefined && quantityCount >= stockLimit;

  const handleQuantityChange = (actionName: string): void => {
    if (actionName === "plus") {
      if (atMax) {
        return;
      }
      setQuantityCount((current) => clampQuantity(current + 1, stockLimit));
    } else if (actionName === "minus" && quantityCount > 1) {
      setQuantityCount((current) => clampQuantity(current - 1, stockLimit));
    }
  };

  return (
    <div className="flex items-center gap-x-4 max-[500px]:justify-center">
      <p className="text-xl">Quantity: </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex justify-center items-center border"
          onClick={() => handleQuantityChange("minus")}
        >
          <FaMinus />
        </button>

        <input
          type="number"
          id="Quantity"
          disabled={true}
          value={quantityCount}
          className="h-10 w-24 rounded border-gray-200 sm:text-sm"
        />

        <button
          type="button"
          disabled={atMax}
          className="size-10 leading-10 text-gray-600 transition hover:opacity-75 flex justify-center items-center border disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => handleQuantityChange("plus")}
        >
          <FaPlus />
        </button>
      </div>
    </div>
  );
};

export default QuantityInput;
