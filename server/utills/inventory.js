// Shared inventory helpers.
//
// All stock mutations must be executed inside a Prisma interactive transaction
// (the `tx` argument). The conditional updates below are what make concurrent
// orders safe: an update only succeeds while the product still has enough
// stock, so two shoppers can never take the same units.

class StockConflictError extends Error {
  constructor(unavailableProducts, message = null) {
    const conflicts = Array.isArray(unavailableProducts)
      ? unavailableProducts
      : [unavailableProducts];

    const detail = conflicts
      .map((item) => `${item.title || item.productId} (requested ${item.requested}, available ${item.available})`)
      .join('; ');

    super(message || `Insufficient stock for: ${detail}`);
    this.name = 'StockConflictError';
    this.unavailableProducts = conflicts;
    this.conflicts = conflicts;

    // Convenience accessors for single-product callers.
    if (conflicts.length > 0) {
      this.productId = conflicts[0].productId;
      this.title = conflicts[0].title;
      this.requested = conflicts[0].requested;
      this.available = conflicts[0].available;
    }
  }
}

function invalidLineItem(message) {
  const error = new Error(message);
  error.name = 'InvalidLineItemError';
  error.statusCode = 400;
  return error;
}

/**
 * Normalize a list of order lines.
 *
 * Accepts `productId` or `id` and `quantity`, `amount`, or `qty`. Duplicate
 * product ids are merged, quantities must be positive integers, and the result
 * is sorted by product id so every transaction locks products in the same
 * deterministic order.
 */
function normalizeLineItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const merged = new Map();

  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw invalidLineItem('Each order item must be an object');
    }

    const productId = item.productId || item.id;
    if (!productId || typeof productId !== 'string') {
      throw invalidLineItem('Each order item requires a productId');
    }

    const rawQuantity = item.quantity !== undefined
      ? item.quantity
      : item.amount !== undefined
        ? item.amount
        : item.qty;

    if (rawQuantity === undefined || rawQuantity === null || typeof rawQuantity === 'boolean') {
      throw invalidLineItem(`A valid quantity is required for product ${productId}`);
    }

    const quantity = Number(rawQuantity);
    if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity <= 0) {
      throw invalidLineItem(`Quantity for product ${productId} must be a positive integer`);
    }

    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }

  return Array.from(merged.entries())
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
}

/**
 * Reserve stock for every line inside the supplied transaction.
 *
 * Each line is a single conditional `updateMany`; when no row is updated the
 * product no longer has enough stock. Conflicts are collected (so the caller
 * can name every unavailable product) and then thrown, which rolls back any
 * decrements already made by this transaction.
 */
async function reserveStock(tx, lineItems) {
  const lines = normalizeLineItems(lineItems);
  const unavailableProducts = [];

  for (const line of lines) {
    const result = await tx.product.updateMany({
      where: {
        id: line.productId,
        inStock: { gte: line.quantity },
      },
      data: {
        inStock: { decrement: line.quantity },
      },
    });

    if (!result || result.count === 0) {
      const product = await tx.product.findUnique({
        where: { id: line.productId },
        select: { id: true, title: true, inStock: true },
      });

      unavailableProducts.push({
        productId: line.productId,
        title: product ? product.title : line.productId,
        requested: line.quantity,
        available: product ? product.inStock : 0,
      });
    }
  }

  if (unavailableProducts.length > 0) {
    throw new StockConflictError(unavailableProducts);
  }

  return lines;
}

/**
 * Return reserved stock for every line inside the supplied transaction.
 */
async function releaseStock(tx, lineItems) {
  const lines = normalizeLineItems(lineItems);

  for (const line of lines) {
    await tx.product.updateMany({
      where: { id: line.productId },
      data: { inStock: { increment: line.quantity } },
    });
  }

  return lines;
}

/**
 * Run an operation, retrying only Prisma write conflicts (P2034).
 *
 * `operation` normally wraps `prisma.$transaction(...)` so the whole unit of
 * work is retried. Any other error is rethrown immediately.
 */
async function withTransactionRetry(operationOrClient, maybeOperation, maybeOptions) {
  let operation;
  let options;

  if (typeof operationOrClient === 'function') {
    operation = operationOrClient;
    options = maybeOperation || {};
  } else {
    operation = maybeOperation;
    options = maybeOptions || {};
  }

  if (typeof operation !== 'function') {
    throw new Error('withTransactionRetry requires a function to execute');
  }

  const maxAttempts = options.maxAttempts || 3;
  const retryDelayMs = options.retryDelayMs !== undefined ? options.retryDelayMs : 50;

  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (error && error.code === 'P2034' && attempt < maxAttempts) {
        if (retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
        }
        continue;
      }

      throw error;
    }
  }

  throw lastError;
}

module.exports = {
  StockConflictError,
  normalizeLineItems,
  reserveStock,
  releaseStock,
  withTransactionRetry,
};
