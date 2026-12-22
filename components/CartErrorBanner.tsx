// *********************
// Role of the component: Banner that surfaces blocking cart sync errors
// Name of the component: CartErrorBanner.tsx
// *********************

import { FaTriangleExclamation } from "react-icons/fa6";

type CartErrorBannerProps = {
  title?: string;
  messages: string[];
  isSyncing?: boolean;
  onRetry?: () => void;
};

const CartErrorBanner = ({
  title = "Please review your cart",
  messages,
  isSyncing = false,
  onRetry,
}: CartErrorBannerProps) => {
  if (messages.length === 0) return null;

  return (
    <div
      role="alert"
      className="mb-6 rounded-md border border-red-200 bg-red-50 p-4"
    >
      <div className="flex items-start gap-3">
        <FaTriangleExclamation
          className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-600"
          aria-hidden="true"
        />
        <div className="flex-1">
          <h2 className="text-sm font-semibold text-red-800">{title}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700">
            {messages.map((message, index) => (
              <li key={`${message}-${index}`}>{message}</li>
            ))}
          </ul>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              disabled={isSyncing}
              className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSyncing ? "Checking..." : "Retry stock check"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default CartErrorBanner;
