// Inventory (stock) helpers for the order flow.
//
// Every function here receives the Prisma transaction client (`tx`) from the caller instead of
// creating its own PrismaClient, so the stock movement always commits or rolls back together with
// the order rows written in the same transaction.
//
// Decrementing is a single conditional UPDATE per line
// (`where: { id, inStock: { gte: quantity } }`). The stock condition lives in the WHERE clause, so
// InnoDB re-evaluates it while holding the row lock: two concurrent orders can never drive
// `inStock` below zero, and the loser of the race sees `count === 0` and gets InsufficientStockError.

// Error raised when one or more order lines cannot be satisfied by the current stock.
// Carries a 409 status and the machine-readable list of unavailable products so controllers can
// answer without re-querying anything.
class InsufficientStockError extends Error {
  constructor(unavailableProducts = []) {
    const list = unavailableProducts
      .map(
        (item) =>
          `${item.title || item.productId} (requested ${item.requested}, available ${item.available})`
      )
      .join(", ");

    super(
      list
        ? `Insufficient stock for: ${list}`
        : "Insufficient stock for the requested products"
    );

    this.name = "InsufficientStockError";
    this.statusCode = 409;
    this.code = "INSUFFICIENT_STOCK";
    this.unavailableProducts = unavailableProducts;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Validate a request-supplied items array. Does not touch the database.
// Returns { items } on success or { errors } with field-level messages (matching the shape the
// order controller already returns for 400 responses).
function parseRequestItems(input) {
  if (!Array.isArray(input) || input.length === 0) {
    return {
      errors: [
        {
          field: "items",
          message: "items must be a non-empty array of { productId, quantity }",
        },
      ],
    };
  }

  const errors = [];
  const items = [];

  input.forEach((raw, index) => {
    const rawProductId =
      raw && typeof raw === "object" ? raw.productId : undefined;
    const productId =
      typeof rawProductId === "string" ? rawProductId.trim() : "";
    const quantity = raw && typeof raw === "object" ? raw.quantity : undefined;

    if (!productId) {
      errors.push({
        field: `items[${index}].productId`,
        message: "productId is required",
      });
    }

    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      errors.push({
        field: `items[${index}].quantity`,
        message: "quantity must be a whole number of at least 1",
      });
    }

    if (productId && Number.isInteger(quantity) && quantity >= 1) {
      items.push({ productId, quantity });
    }
  });

  if (errors.length > 0) {
    return { errors };
  }

  return { items };
}

// Sum duplicate productIds into a single line and order the lines by productId ascending.
// Applying lines in the same order in every transaction keeps concurrent orders acquiring row
// locks in a consistent order, which reduces MySQL deadlocks.
function normalizeOrderItems(items = []) {
  const totals = new Map();

  for (const item of items || []) {
    const productId = item.productId;
    const quantity = Number(item.quantity);
    totals.set(productId, (totals.get(productId) || 0) + quantity);
  }

  return Array.from(totals, ([productId, quantity]) => ({
    productId,
    quantity,
  })).sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
}

async function findProductsByIds(tx, productIds) {
  if (productIds.length === 0) {
    return new Map();
  }

  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, title: true, inStock: true },
  });

  return new Map((products || []).map((product) => [product.id, product]));
}

// Decrement inStock for every line, or throw InsufficientStockError naming all lines that could
// not be satisfied. Must be called inside a transaction (from `prisma.$transaction`): the error is
// thrown before the transaction commits, so any decrement already applied in this call is rolled
// back together with the order rows.
async function assertAndDecrementStock(tx, items) {
  const lines = normalizeOrderItems(items);

  if (lines.length === 0) {
    return;
  }

  const unavailableProducts = new Map();

  for (const line of lines) {
    const result = await tx.product.updateMany({
      where: { id: line.productId, inStock: { gte: line.quantity } },
      data: { inStock: { decrement: line.quantity } },
    });

    if (result && result.count === 1) {
      continue;
    }

    // The conditional update matched nothing: the product is gone or does not have enough stock.
    // Keep checking the remaining lines so the caller can report every unavailable product at once.
    const product = (await findProductsByIds(tx, [line.productId])).get(
      line.productId
    );

    unavailableProducts.set(line.productId, {
      productId: line.productId,
      title: product ? product.title ?? null : null,
      requested: line.quantity,
      available: product ? Number(product.inStock) : 0,
    });
  }

  if (unavailableProducts.size > 0) {
    throw new InsufficientStockError(Array.from(unavailableProducts.values()));
  }
}

// Give stock back for the given lines.
// Deliberately dumb: it performs no idempotency check of its own. Exactly-once restore is the
// caller's job (a conditional status transition), because only the caller knows whether the order
// was already cancelled.
async function restoreStock(tx, items) {
  const lines = normalizeOrderItems(items);

  for (const line of lines) {
    await tx.product.update({
      where: { id: line.productId },
      data: { inStock: { increment: line.quantity } },
    });
  }
}

module.exports = {
  InsufficientStockError,
  parseRequestItems,
  normalizeOrderItems,
  assertAndDecrementStock,
  restoreStock,
};
