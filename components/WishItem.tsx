"use client";

import Image from "next/image";
import Link from "next/link";
import { FaTrashCan } from "react-icons/fa6";
import { deleteWishItem } from "@/app/actions";
import { useWishlistStore } from "@/app/_zustand/wishlistStore";

type WishItemProps = {
  id: string;
  title: string;
  price: number;
  image: string;
  slug: string;
  stockAvailabillity: number;
};

const WishItem = ({
  id,
  title,
  price,
  image,
  slug,
  stockAvailabillity,
}: WishItemProps) => {
  const { removeFromWishlist } = useWishlistStore();

  const remove = () => {
    void deleteWishItem(id);
    removeFromWishlist(id);
  };

  return (
    <tr>
      <th>
        <button
          type="button"
          aria-label={`Remove ${title} from wishlist`}
          className="text-red-500"
          onClick={remove}
        >
          <FaTrashCan />
        </button>
      </th>
      <td>
        <Link href={`/product/${slug}`}>
          <Image
            src={image ? `/${image}` : "/product_placeholder.jpg"}
            alt={title}
            width={70}
            height={70}
            className="mx-auto"
          />
        </Link>
      </td>
      <td>
        <Link href={`/product/${slug}`} className="font-medium">
          {title}
        </Link>
        <div className="caption">${price}</div>
      </td>
      <td>{stockAvailabillity > 0 ? "In stock" : "Out of stock"}</td>
      <td>
        <Link href={`/product/${slug}`} className="btn btn-sm">
          View
        </Link>
      </td>
    </tr>
  );
};

export default WishItem;
