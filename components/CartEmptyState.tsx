// *********************
// Role of the component: Empty cart state with a link back to browsing
// Name of the component: CartEmptyState.tsx
// *********************

import Link from "next/link";
import { FaCartShopping } from "react-icons/fa6";

const CartEmptyState = () => {
  return (
    <div className="mt-12 rounded-lg border border-gray-200 bg-gray-50 px-6 py-16 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white text-blue-600 shadow-sm">
        <FaCartShopping className="h-7 w-7" aria-hidden="true" />
      </div>
      <h2 className="mt-5 text-xl font-semibold text-gray-900">
        Your cart is empty
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-gray-600">
        Looks like you haven&apos;t added any products yet. Browse the shop to
        find something you like.
      </p>
      <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <Link
          href="/shop"
          className="inline-flex items-center justify-center rounded-md bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          Continue shopping
        </Link>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-md border border-gray-300 bg-white px-5 py-3 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          Back to home
        </Link>
      </div>
    </div>
  );
};

export default CartEmptyState;
