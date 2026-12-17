// *********************
// Role of the component: Buy Now button that adds product to the cart and redirects to the checkout page
// Name of the component: BuyNowSingleProductBtn.tsx
// Developer: Aleksandar Kuzmanovic
// Version: 1.0
// Component call: <BuyNowSingleProductBtn product={product} quantityCount={quantityCount} />
// Input parameters: SingleProductBtnProps interface
// Output: Button with buy now functionality
// *********************

"use client";
import { useProductStore } from "@/app/_zustand/store";
import React from "react";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";

const BuyNowSingleProductBtn = ({
  product,
  quantityCount,
}: SingleProductBtnProps) => {
  const router = useRouter();
  const { addToCart, calculateTotals, products } = useProductStore();
  const inStock = Number(product?.inStock) || 0;
  const cartItem = products.find((item) => item.id === product?.id.toString());
  const remainingStock = Math.max(inStock - (cartItem?.amount || 0), 0);
  const isDisabled = inStock <= 0 || remainingStock <= 0;

  const handleAddToCart = () => {
    if (inStock <= 0) {
      toast.error("This product is out of stock");
      return;
    }

    if (remainingStock <= 0) {
      toast.error(
        `You already have all available stock of ${product.title} in your cart`
      );
      return;
    }

    if (quantityCount > remainingStock) {
      toast.error(`Only ${remainingStock} more available in stock for ${product.title}`);
      return;
    }

    addToCart({
      id: product?.id.toString(),
      title: product?.title,
      price: product?.price,
      image: product?.mainImage,
      amount: quantityCount,
      stock: inStock,
    });
    calculateTotals();
    toast.success("Product added to the cart");
    router.push("/checkout");
  };
  return (
    <button
      onClick={handleAddToCart}
      disabled={isDisabled}
      className="btn w-[200px] text-lg border border-blue-500 hover:border-blue-500 border-1 font-normal bg-blue-500 text-white hover:bg-white hover:scale-110 hover:text-blue-500 transition-all uppercase ease-in max-[500px]:w-full disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-500 disabled:hover:text-white disabled:hover:scale-100"
    >
      Buy Now
    </button>
  );
};

export default BuyNowSingleProductBtn;
