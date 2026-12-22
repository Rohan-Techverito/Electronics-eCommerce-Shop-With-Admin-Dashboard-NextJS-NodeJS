// *********************
// Role of the component: Wishlist row rendered inside the wishlist table
// Name of the component: WishItem.tsx
// Component call: <WishItem id title price image slug stockAvailabillity />
// Input parameters: { id, title, price, image, slug, stockAvailabillity }
// Output: Single wishlist table row
// *********************

"use client";
import React from "react";
import Image from "next/image";
import Link from "next/link";
import { useWishlistStore } from "@/app/_zustand/wishlistStore";
import apiClient from "@/lib/api";
import { sanitize } from "@/lib/sanitize";

interface WishItemProps {
  id: string;
  title: string;
  price: number;
  image: string;
  slug: string;
  stockAvailabillity: number;
}

const WishItem = ({
  id,
  title,
  price,
  image,
  slug,
  stockAvailabillity,
}: WishItemProps) => {
  const { removeFromWishlist } = useWishlistStore();

  const removeItem = async () => {
    try {
      await apiClient.delete(`/api/wishlist/${id}`);
    } finally {
      removeFromWishlist(id);
    }
  };

  return (
    <tr>
      <th></th>
      <td>
        <div className="avatar">
          <div className="mask mask-squircle w-12 h-12">
            <Image
              width={48}
              height={48}
              src={image ? `/${image}` : "/product_placeholder.jpg"}
              alt={sanitize(title) || "Product image"}
              className="w-auto h-auto"
            />
          </div>
        </div>
      </td>
      <td>
        <Link href={`/product/${slug}`} className="font-bold">
          {sanitize(title)}
        </Link>
        <div className="text-sm opacity-50">${price}</div>
      </td>
      <td>
        {stockAvailabillity > 0 ? (
          <span className="badge badge-success text-white badge-sm">
            In stock
          </span>
        ) : (
          <span className="badge badge-error text-white badge-sm">
            Out of stock
          </span>
        )}
      </td>
      <td>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={removeItem}
        >
          Remove
        </button>
      </td>
    </tr>
  );
};

export default WishItem;
