"use client"

import {
  getCartStockIssues,
  useProductStore,
} from "@/app/_zustand/store";
import toast from "react-hot-toast";
import Image from "next/image"
import Link from "next/link";
import { FaCheck, FaCircleQuestion, FaTriangleExclamation, FaXmark } from "react-icons/fa6";
import QuantityInputCart from "@/components/QuantityInputCart";
import { sanitize } from "@/lib/sanitize";
import { useEffect } from "react";
import apiClient from "@/lib/api";

export const CartModule = () => {

  const { products, removeFromCart, calculateTotals, total, updateCartStock } =
    useProductStore();

  const stockIssues = getCartStockIssues(products);
  const stockIssueById = new Map(
    stockIssues.map((issue) => [issue.product.id, issue])
  );
  const hasStockIssue = stockIssues.length > 0;
  const productIdsKey = products.map((product) => product.id).join(",");

  // Refresh live stock from the server when the cart loads or its items change.
  useEffect(() => {
    if (!productIdsKey) return;
    let cancelled = false;
    const currentProducts = useProductStore.getState().products;

    const refreshStock = async () => {
      await Promise.all(
        currentProducts.map(async (product) => {
          try {
            const response = await apiClient.get(`/api/products/${product.id}`);
            if (!response.ok) return;
            const data = await response.json();
            if (!cancelled && data && typeof data.inStock === "number") {
              updateCartStock(product.id, data.inStock);
            }
          } catch (error) {
            console.error(
              `Failed to refresh stock for product ${product.id}`,
              error
            );
          }
        })
      );
    };

    refreshStock();

    return () => {
      cancelled = true;
    };
  }, [productIdsKey, updateCartStock]);

  const handleRemoveItem = (id: string) => {
    removeFromCart(id);
    calculateTotals();
    toast.success("Product removed from the cart");
  };
  return (

    <form className="mt-12 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-12 xl:gap-x-16">
      <section aria-labelledby="cart-heading" className="lg:col-span-7">
        <h2 id="cart-heading" className="sr-only">
          Items in your shopping cart
        </h2>

        <ul
          role="list"
          className="divide-y divide-gray-200 border-b border-t border-gray-200"
        >
          {products.map((product) => {
            const stockIssue = stockIssueById.get(product.id);
            const isOutOfStock = stockIssue?.outOfStock ?? false;
            const isOverStock = stockIssue?.overStock ?? false;

            return (
            <li key={product.id} className="flex py-6 sm:py-10">
              <div className="flex-shrink-0">
                <Image
                  width={192}
                  height={192}
                  src={product?.image ? `/${product.image}` : "/product_placeholder.jpg"}
                  alt="laptop image"
                  className="h-24 w-24 rounded-md object-cover object-center sm:h-48 sm:w-48"
                />
              </div>

              <div className="ml-4 flex flex-1 flex-col justify-between sm:ml-6">
                <div className="relative pr-9 sm:grid sm:grid-cols-2 sm:gap-x-6 sm:pr-0">
                  <div>
                    <div className="flex justify-between">
                      <h3 className="text-sm">
                        <Link
                          href={`#`}
                          className="font-medium text-gray-700 hover:text-gray-800"
                        >
                          {sanitize(product.title)}
                        </Link>
                      </h3>
                    </div>
                    {/* <div className="mt-1 flex text-sm">
                        <p className="text-gray-500">{product.color}</p>
                        {product.size ? (
                          <p className="ml-4 border-l border-gray-200 pl-4 text-gray-500">{product.size}</p>
                        ) : null}
                      </div> */}
                    <p className="mt-1 text-sm font-medium text-gray-900">
                      ${product.price}
                    </p>
                  </div>

                  <div className="mt-4 sm:mt-0 sm:pr-9">
                    <QuantityInputCart product={product} />
                    <div className="absolute right-0 top-0">
                      <button
                        onClick={() => handleRemoveItem(product.id)}
                        type="button"
                        className="-m-2 inline-flex p-2 text-gray-400 hover:text-gray-500"
                      >
                        <span className="sr-only">Remove</span>
                        <FaXmark className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {isOutOfStock ? (
                  <p className="mt-4 flex space-x-2 text-sm text-red-600">
                    <FaTriangleExclamation
                      className="h-5 w-5 flex-shrink-0 text-red-500"
                      aria-hidden="true"
                    />
                    <span>Out of stock - please remove this item</span>
                  </p>
                ) : isOverStock ? (
                  <p className="mt-4 flex space-x-2 text-sm text-red-600">
                    <FaTriangleExclamation
                      className="h-5 w-5 flex-shrink-0 text-red-500"
                      aria-hidden="true"
                    />
                    <span>
                      Only {product.stock} left in stock - reduce quantity to
                      continue
                    </span>
                  </p>
                ) : (
                  <p className="mt-4 flex space-x-2 text-sm text-gray-700">
                    <FaCheck
                      className="h-5 w-5 flex-shrink-0 text-green-500"
                      aria-hidden="true"
                    />
                    <span>In stock</span>
                  </p>
                )}
              </div>
            </li>
            );
          })}
        </ul>
      </section>

      {/* Order summary */}
      <section
        aria-labelledby="summary-heading"
        className="mt-16 rounded-lg bg-gray-50 px-4 py-6 sm:p-6 lg:col-span-5 lg:mt-0 lg:p-8"
      >
        <h2
          id="summary-heading"
          className="text-lg font-medium text-gray-900"
        >
          Order summary
        </h2>

        <dl className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <dt className="text-sm text-gray-600">Subtotal</dt>
            <dd className="text-sm font-medium text-gray-900">
              ${total}
            </dd>
          </div>
          <div className="flex items-center justify-between border-t border-gray-200 pt-4">
            <dt className="flex items-center text-sm text-gray-600">
              <span>Shipping estimate</span>
              <a
                href="#"
                className="ml-2 flex-shrink-0 text-gray-400 hover:text-gray-500"
              >
                <span className="sr-only">
                  Learn more about how shipping is calculated
                </span>
                <FaCircleQuestion
                  className="h-5 w-5"
                  aria-hidden="true"
                />
              </a>
            </dt>
            <dd className="text-sm font-medium text-gray-900">$5.00</dd>
          </div>
          <div className="flex items-center justify-between border-t border-gray-200 pt-4">
            <dt className="flex text-sm text-gray-600">
              <span>Tax estimate</span>
              <a
                href="#"
                className="ml-2 flex-shrink-0 text-gray-400 hover:text-gray-500"
              >
                <span className="sr-only">
                  Learn more about how tax is calculated
                </span>
                <FaCircleQuestion
                  className="h-5 w-5"
                  aria-hidden="true"
                />
              </a>
            </dt>
            <dd className="text-sm font-medium text-gray-900">
              ${total / 5}
            </dd>
          </div>
          <div className="flex items-center justify-between border-t border-gray-200 pt-4">
            <dt className="text-base font-medium text-gray-900">
              Order total
            </dt>
            <dd className="text-base font-medium text-gray-900">
              ${total === 0 ? 0 : Math.round(total + total / 5 + 5)}
            </dd>
          </div>
        </dl>
        {products.length > 0 && (
          <div className="mt-6">
            {hasStockIssue ? (
              <>
                <button
                  type="button"
                  disabled
                  className="block flex justify-center items-center w-full uppercase bg-gray-100 px-4 py-3 text-base border border-gray-300 font-bold text-gray-400 shadow-sm cursor-not-allowed"
                >
                  <span>Checkout</span>
                </button>
                <p className="mt-2 text-sm text-red-600">
                  Some items in your cart are out of stock or exceed the
                  available stock. Please update the quantities to continue.
                </p>
              </>
            ) : (
              <Link
                href="/checkout"
                className="block flex justify-center items-center w-full uppercase bg-white px-4 py-3 text-base border border-black border-gray-300 font-bold text-blue-600 shadow-sm hover:bg-black hover:bg-gray-100 focus:outline-none focus:ring-2"
              >
                <span>Checkout</span>
              </Link>
            )}
          </div>
        )}
      </section>
    </form>

  )

}
