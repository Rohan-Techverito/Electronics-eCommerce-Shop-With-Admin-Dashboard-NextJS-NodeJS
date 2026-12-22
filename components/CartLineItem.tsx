// *********************
// Role of the component: Single line item in the cart summary page
// Name of the component: CartLineItem.tsx
// *********************

"use client";

import Image from "next/image";
import Link from "next/link";
import { FaXmark } from "react-icons/fa6";
import QuantityInputCart from "@/components/QuantityInputCart";
import { ProductInCart } from "@/app/_zustand/store";
import { calculateLineSubtotal, formatCurrency } from "@/lib/cart-pricing";
import { sanitize } from "@/lib/sanitize";
import type { CartSyncIssue } from "@/hooks/useCartSync";

type CartLineItemProps = {
  product: ProductInCart;
  issues?: CartSyncIssue[];
  onRemove: (id: string) => void;
};

const getImageSrc = (image?: string): string => {
  if (!image) return "/product_placeholder.jpg";
  if (image.startsWith("/") || /^https?:\/\//i.test(image)) return image;
  return `/${image}`;
};

const CartLineItem = ({
  product,
  issues = [],
  onRemove,
}: CartLineItemProps) => {
  const title = sanitize(product.title);
  const variant = product.variant?.trim();
  const attributeEntries = product.attributes
    ? Object.entries(product.attributes).filter(
        ([, value]) => typeof value === "string" && value.trim().length > 0
      )
    : [];
  const productHref = product.slug
    ? `/product/${encodeURIComponent(product.slug)}`
    : null;
  const lineSubtotal = calculateLineSubtotal(product);

  return (
    <li className="flex flex-col gap-4 py-6 sm:flex-row sm:py-10">
      <div className="flex-shrink-0">
        <Image
          width={192}
          height={192}
          src={getImageSrc(product.image)}
          alt={title || "Product image"}
          className="h-24 w-24 rounded-md object-cover object-center sm:h-32 sm:w-32"
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-medium text-gray-900">
              {productHref ? (
                <Link
                  href={productHref}
                  className="hover:text-blue-600 hover:underline"
                >
                  {title || "Product"}
                </Link>
              ) : (
                title || "Product"
              )}
            </h3>

            {variant ? (
              <p className="mt-1 text-sm text-gray-600">Variant: {variant}</p>
            ) : null}

            {attributeEntries.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {attributeEntries.map(([key, value]) => (
                  <span
                    key={key}
                    className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700"
                  >
                    <span className="capitalize">{sanitize(key)}</span>
                    <span className="mx-1 text-gray-400">:</span>
                    {sanitize(value)}
                  </span>
                ))}
              </div>
            ) : null}

            <p className="mt-2 text-sm text-gray-600">
              Unit price:{" "}
              <span className="font-medium text-gray-900">
                {formatCurrency(product.price)}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onRemove(product.id)}
            className="-m-2 inline-flex flex-shrink-0 p-2 text-gray-400 transition hover:text-red-600"
            aria-label={`Remove ${title || "product"} from cart`}
            title="Remove item"
          >
            <FaXmark className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <QuantityInputCart product={product} />
            {typeof product.inStock === "number" ? (
              product.inStock > 0 ? (
                <p className="mt-1 text-xs text-gray-500">
                  In stock ({product.inStock} available)
                </p>
              ) : (
                <p className="mt-1 text-xs font-medium text-red-600">
                  Out of stock
                </p>
              )
            ) : null}
          </div>

          <div className="text-right">
            <p className="text-xs uppercase tracking-wide text-gray-500">
              Line subtotal
            </p>
            <p className="text-base font-semibold text-gray-900">
              {formatCurrency(lineSubtotal)}
            </p>
          </div>
        </div>

        {issues.length > 0 ? (
          <div className="mt-3 space-y-1">
            {issues.map((issue, index) => (
              <p
                key={`${issue.type}-${index}`}
                role={issue.blocking ? "alert" : "status"}
                className={
                  issue.blocking
                    ? "text-sm font-medium text-red-600"
                    : issue.type === "low-stock"
                    ? "text-sm text-amber-700"
                    : "text-sm text-gray-600"
                }
              >
                {issue.message}
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
};

export default CartLineItem;
