import apiClient from "./api";

export type StockLevel = {
  id: string;
  inStock: number;
};

type StockResponse = {
  items?: StockLevel[];
};

// Reads the current stock level of the given products.
// Products the server does not know are absent from the returned map, so a
// missing key means "unknown product" and a value of 0 means "none left".
export const fetchStockLevels = async (
  ids: string[]
): Promise<Record<string, number>> => {
  if (ids.length === 0) {
    return {};
  }

  const response = await apiClient.get(
    `/api/product-stock?ids=${encodeURIComponent(ids.join(","))}`
  );

  if (!response.ok) {
    throw new Error(`Failed to read stock levels (${response.status})`);
  }

  const data: StockResponse = await response.json();
  const stockLevels: Record<string, number> = {};

  (data.items ?? []).forEach((item) => {
    stockLevels[item.id] = item.inStock;
  });

  return stockLevels;
};
