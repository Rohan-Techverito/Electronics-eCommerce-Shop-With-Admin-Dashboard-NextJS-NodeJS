// Shared stock helpers used by order creation, cancellation and the legacy
// order-product endpoints. All stock mutations must run inside a Prisma
// transaction so the order row and the reserved stock move together.

const MAX_ORDER_LINES = 50;

class OrderItemValidationError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = 'OrderItemValidationError';
    this.field = field;
  }
}

class StockConflictError extends Error {
  constructor(productIds = []) {
    const ids = Array.isArray(productIds) ? productIds : [productIds];
    super(`Insufficient stock for product(s): ${ids.join(', ')}`);
    this.name = 'StockConflictError';
    this.productIds = ids.filter(Boolean);
  }
}

function isCancelledStatus(status) {
  if (typeof status !== 'string') return false;
  const normalized = status.toLowerCase();
  return normalized === 'cancelled' || normalized === 'canceled';
}

function parsePositiveInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  return null;
}

function normalizeProductId(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}

/**
 * Extract and validate order lines from a request body.
 *
 * Supports `items`, `products` and `orderProducts` arrays whose entries look
 * like `{ productId | id, quantity | amount }`. Quantities must be positive
 * integers. Duplicate products are summed so stock is only touched once per
 * product.
 *
 * Returns `null` when no items field is present at all, which preserves the
 * legacy order-only creation path.
 */
function parseOrderItems(body) {
  if (!body || typeof body !== 'object') return null;

  let rawItems;
  let fieldName = 'items';

  if (body.items !== undefined) {
    rawItems = body.items;
    fieldName = 'items';
  } else if (body.products !== undefined) {
    rawItems = body.products;
    fieldName = 'products';
  } else if (body.orderProducts !== undefined) {
    rawItems = body.orderProducts;
    fieldName = 'orderProducts';
  } else {
    return null;
  }

  if (!Array.isArray(rawItems)) {
    throw new OrderItemValidationError('Order items must be an array', fieldName);
  }

  if (rawItems.length === 0) {
    throw new OrderItemValidationError('Order items cannot be empty', fieldName);
  }

  const aggregated = new Map();

  rawItems.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new OrderItemValidationError(
        `Order item at index ${index} must be an object`,
        `${fieldName}[${index}]`
      );
    }

    const productId = normalizeProductId(item.productId ?? item.id);
    if (!productId) {
      throw new OrderItemValidationError(
        `Order item at index ${index} is missing a productId`,
        `${fieldName}[${index}].productId`
      );
    }

    const quantity = parsePositiveInteger(item.quantity ?? item.amount);
    if (quantity === null) {
      throw new OrderItemValidationError(
        `Order item at index ${index} must have a positive integer quantity`,
        `${fieldName}[${index}].quantity`
      );
    }

    aggregated.set(productId, (aggregated.get(productId) || 0) + quantity);
  });

  if (aggregated.size > MAX_ORDER_LINES) {
    throw new OrderItemValidationError(
      `An order can contain at most ${MAX_ORDER_LINES} distinct products`,
      fieldName
    );
  }

  return Array.from(aggregated.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

function groupLines(lines) {
  const grouped = new Map();

  for (const line of Array.isArray(lines) ? lines : []) {
    if (!line) continue;

    const productId = normalizeProductId(line.productId);
    const quantity = parsePositiveInteger(line.quantity);
    if (!productId || quantity === null) continue;

    grouped.set(productId, (grouped.get(productId) || 0) + quantity);
  }

  return grouped;
}

/**
 * Atomically decrement stock for every line. Lines are sorted by product id to
 * keep lock ordering deterministic. A conditional update guarantees the stock
 * can never go below zero; a failed condition throws StockConflictError so the
 * surrounding transaction rolls back.
 */
async function decrementStock(tx, lines) {
  const grouped = groupLines(lines);
  const entries = Array.from(grouped.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  for (const [productId, quantity] of entries) {
    const result = await tx.product.updateMany({
      where: {
        id: productId,
        inStock: { gte: quantity },
      },
      data: {
        inStock: { decrement: quantity },
      },
    });

    if (result.count !== 1) {
      throw new StockConflictError([productId]);
    }
  }
}

/**
 * Restore stock for every line. Duplicate products are grouped so each
 * product is incremented once.
 */
async function restoreStock(tx, lines) {
  const grouped = groupLines(lines);
  const entries = Array.from(grouped.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  for (const [productId, quantity] of entries) {
    await tx.product.updateMany({
      where: { id: productId },
      data: {
        inStock: { increment: quantity },
      },
    });
  }
}

module.exports = {
  MAX_ORDER_LINES,
  OrderItemValidationError,
  StockConflictError,
  isCancelledStatus,
  parseOrderItems,
  decrementStock,
  restoreStock,
};
