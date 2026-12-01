"use client";

// *********************
// Role of the component: Component that displays all orders on admin dashboard page
// Name of the component: AdminOrders.tsx
// Developer: Aleksandar Kuzmanovic
// Version: 1.0
// Component call: <AdminOrders />
// Input parameters: No input parameters
// Output: Paged, filterable table with all orders
// *********************

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import apiClient from "@/lib/api";

const ORDER_STATUS_OPTIONS = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

const DEFAULT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

type OrderStatus = (typeof ORDER_STATUS_OPTIONS)[number];

const isOrderStatus = (value: string): value is OrderStatus =>
  (ORDER_STATUS_OPTIONS as readonly string[]).includes(value);

const AdminOrders = () => {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const urlSearch = searchParams.get("search") ?? "";
  const rawStatus = searchParams.get("status") ?? "";
  const status = isOrderStatus(rawStatus) ? rawStatus : "";
  const rawPage = searchParams.get("page");
  const parsedPage = rawPage === null ? 1 : Number(rawPage);
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const [searchInput, setSearchInput] = useState(urlSearch);
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Keep the input in sync when the URL changes (reload, back/forward, pagination).
  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  // Single place that writes the list state into the URL.
  const updateQuery = useCallback(
    (next: { search?: string; status?: string; page?: number }) => {
      const params = new URLSearchParams(searchParams.toString());

      const nextSearch = next.search !== undefined ? next.search : urlSearch;
      const nextStatus = next.status !== undefined ? next.status : status;
      const filtersChanged = next.search !== undefined || next.status !== undefined;
      const nextPage = filtersChanged ? 1 : next.page ?? page;

      if (nextSearch) {
        params.set("search", nextSearch);
      } else {
        params.delete("search");
      }

      if (nextStatus) {
        params.set("status", nextStatus);
      } else {
        params.delete("status");
      }

      params.set("page", String(Math.max(1, nextPage)));

      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, page, router, searchParams, status, urlSearch]
  );

  // Debounce free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    if (searchInput.trim() === urlSearch) {
      return;
    }

    const timer = setTimeout(() => {
      updateQuery({ search: searchInput.trim(), page: 1 });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput, updateQuery, urlSearch]);

  useEffect(() => {
    const controller = new AbortController();

    const fetchOrders = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("pageSize", String(DEFAULT_PAGE_SIZE));
        if (urlSearch) {
          params.set("search", urlSearch);
        }
        if (status) {
          params.set("status", status);
        }

        const response = await apiClient.get(`/api/orders?${params.toString()}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          let message = `Failed to load orders (${response.status})`;
          try {
            const body = await response.json();
            if (body?.error) {
              const details = body?.details;
              let detailsText = "";
              if (typeof details === "string") {
                detailsText = details;
              } else if (Array.isArray(details)) {
                detailsText = details
                  .map((detail: unknown) =>
                    typeof detail === "string"
                      ? detail
                      : (detail as { message?: string })?.message ?? ""
                  )
                  .filter(Boolean)
                  .join(", ");
              }
              message = detailsText ? `${body.error}: ${detailsText}` : body.error;
            }
          } catch {
            // Ignore a non-JSON error body and keep the generic message.
          }
          throw new Error(message);
        }

        const data = await response.json();
        setOrders(Array.isArray(data?.orders) ? data.orders : []);
        setTotal(Number(data?.total) || 0);
        setCurrentPage(Number(data?.page) || page);
        setPageSize(Number(data?.pageSize) || DEFAULT_PAGE_SIZE);
        setTotalPages(Number(data?.totalPages) || 0);
      } catch (fetchError) {
        if ((fetchError as { name?: string })?.name === "AbortError") {
          return;
        }
        setOrders([]);
        setError(
          fetchError instanceof Error ? fetchError.message : "Failed to load orders"
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    fetchOrders();

    return () => controller.abort();
  }, [page, retryToken, status, urlSearch]);

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateQuery({ search: searchInput.trim(), page: 1 });
  };

  const handleStatusChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    updateQuery({ status: event.target.value, page: 1 });
  };

  const goToPreviousPage = () => {
    updateQuery({ page: Math.max(1, currentPage - 1) });
  };

  const goToNextPage = () => {
    updateQuery({ page: currentPage + 1 });
  };

  const previousDisabled = isLoading || currentPage <= 1;
  const nextDisabled = isLoading || totalPages === 0 || currentPage >= totalPages;

  const emptyState = useMemo(
    () => (
      <tr>
        <td colSpan={7} className="text-center py-8 opacity-60">
          No orders found.
        </td>
      </tr>
    ),
    []
  );

  return (
    <div className="xl:ml-5 w-full max-xl:mt-5 ">
      <h1 className="text-3xl font-semibold text-center mb-5">All orders</h1>

      <div className="flex flex-wrap items-end gap-4 mb-4">
        <form onSubmit={handleSearchSubmit} className="flex items-end gap-2">
          <label className="form-control w-full max-w-xs">
            <div className="label">
              <span className="label-text">Search</span>
            </div>
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Order ID, name or email"
              className="input input-bordered input-sm w-full"
            />
          </label>
          <button type="submit" className="btn btn-sm">
            Search
          </button>
        </form>

        <label className="form-control w-full max-w-xs">
          <div className="label">
            <span className="label-text">Status</span>
          </div>
          <select
            value={status}
            onChange={handleStatusChange}
            className="select select-bordered select-sm w-full"
          >
            <option value="">All statuses</option>
            {ORDER_STATUS_OPTIONS.map((orderStatus) => (
              <option key={orderStatus} value={orderStatus}>
                {orderStatus}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div role="alert" className="alert alert-error mb-4">
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setRetryToken((token) => token + 1)}
          >
            Retry
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="table table-md table-pin-cols">
          {/* head */}
          <thead>
            <tr>
              <th>
                <label>
                  <input type="checkbox" className="checkbox" />
                </label>
              </th>
              <th>Order ID</th>
              <th>Name and country</th>
              <th>Status</th>
              <th>Subtotal</th>
              <th>Date</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="text-center py-8">
                  <span className="loading loading-spinner loading-lg"></span>
                </td>
              </tr>
            ) : orders.length === 0 ? (
              emptyState
            ) : (
              orders.map((order) => (
                <tr key={order?.id}>
                  <th>
                    <label>
                      <input type="checkbox" className="checkbox" />
                    </label>
                  </th>

                  <td>
                    <div>
                      <p className="font-bold">#{order?.id}</p>
                    </div>
                  </td>

                  <td>
                    <div className="flex items-center gap-5">
                      <div>
                        <div className="font-bold">{order?.name}</div>
                        <div className="text-sm opacity-50">{order?.country}</div>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span className="badge badge-success text-white badge-sm">
                      {order?.status}
                    </span>
                  </td>

                  <td>
                    <p>${order?.total}</p>
                  </td>

                  <td>{new Date(Date.parse(order?.dateTime)).toDateString()}</td>
                  <th>
                    <Link
                      href={`/admin/orders/${order?.id}`}
                      className="btn btn-ghost btn-xs"
                    >
                      details
                    </Link>
                  </th>
                </tr>
              ))
            )}
          </tbody>
          {/* foot */}
          <tfoot>
            <tr>
              <th></th>
              <th>Order ID</th>
              <th>Name and country</th>
              <th>Status</th>
              <th>Subtotal</th>
              <th>Date</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
        <p className="text-sm opacity-70">
          Page {currentPage} of {Math.max(totalPages, 1)} · {total} orders ·{" "}
          {pageSize} per page
        </p>
        <div className="join">
          <button
            type="button"
            className="btn btn-sm join-item"
            onClick={goToPreviousPage}
            disabled={previousDisabled}
          >
            Previous
          </button>
          <button
            type="button"
            className="btn btn-sm join-item"
            onClick={goToNextPage}
            disabled={nextDisabled}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminOrders;
