/* eslint-disable no-console */
// *********************
// Role of the module: Unit tests for the inventory (order stock) helpers
// Name of the module: inventoryService.test.js
// Run: npm test (node --test tests/unit/) from the server directory
// Output: TAP output from Node's built-in test runner, exit code 0 when everything passes
// *********************
//
// No database is needed: every test builds its own in-memory Prisma fake, because the helpers in
// server/services/inventoryService.js take the transaction client as an argument instead of
// creating a PrismaClient of their own.

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { createFakePrisma } = require("./fakePrisma");
const {
  InsufficientStockError,
  parseRequestItems,
  normalizeOrderItems,
  assertAndDecrementStock,
  restoreStock,
} = require("../../services/inventoryService");

// Mirrors the conditional status transition in updateCustomerOrder
// (server/controllers/customer_orders.js): only the request that actually flips the status away
// from 'cancelled' gives the quantities back, so a repeat cancel cannot add stock twice.
async function cancelOrderForTest(tx, orderId) {
  const transition = await tx.customer_order.updateMany({
    where: { id: orderId, status: { not: "cancelled" } },
    data: { status: "cancelled" },
  });

  if (transition.count === 1) {
    const orderLines = await tx.customer_order_product.findMany({
      where: { customerOrderId: orderId },
      select: { productId: true, quantity: true },
    });

    await restoreStock(tx, orderLines);
  }
}

describe("normalizeOrderItems", () => {
  it("sums duplicate productIds into a single line", () => {
    const lines = normalizeOrderItems([
      { productId: "p1", quantity: 2 },
      { productId: "p1", quantity: 3 },
    ]);

    assert.deepEqual(lines, [{ productId: "p1", quantity: 5 }]);
  });

  it("returns the lines sorted by productId ascending", () => {
    const lines = normalizeOrderItems([
      { productId: "p3", quantity: 1 },
      { productId: "p1", quantity: 1 },
      { productId: "p2", quantity: 1 },
    ]);

    assert.deepEqual(
      lines.map((line) => line.productId),
      ["p1", "p2", "p3"]
    );
  });
});

describe("parseRequestItems", () => {
  it("rejects a missing items array", () => {
    const result = parseRequestItems(undefined);

    assert.ok(result.errors, "expected field level errors");
    assert.equal(result.errors[0].field, "items");
  });

  it("rejects an empty items array", () => {
    const result = parseRequestItems([]);

    assert.ok(result.errors, "expected field level errors");
    assert.equal(result.errors[0].field, "items");
  });

  it("rejects a missing productId", () => {
    const result = parseRequestItems([{ quantity: 2 }]);

    assert.ok(result.errors, "expected field level errors");
    assert.ok(
      result.errors.some((error) => error.field === "items[0].productId"),
      `expected a productId error, got ${JSON.stringify(result.errors)}`
    );
  });

  it("rejects a non-integer quantity", () => {
    const result = parseRequestItems([{ productId: "p1", quantity: 1.5 }]);

    assert.ok(result.errors, "expected field level errors");
    assert.ok(
      result.errors.some((error) => error.field === "items[0].quantity"),
      `expected a quantity error, got ${JSON.stringify(result.errors)}`
    );
  });

  it("rejects a quantity below 1", () => {
    const result = parseRequestItems([{ productId: "p1", quantity: 0 }]);

    assert.ok(result.errors, "expected field level errors");
    assert.ok(
      result.errors.some((error) => error.field === "items[0].quantity"),
      `expected a quantity error, got ${JSON.stringify(result.errors)}`
    );
  });

  it("accepts valid items and trims the productId", () => {
    const result = parseRequestItems([{ productId: " p1 ", quantity: 2 }]);

    assert.deepEqual(result, { items: [{ productId: "p1", quantity: 2 }] });
  });
});

describe("assertAndDecrementStock", () => {
  it("decrements inStock by the ordered quantity", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 5 }],
    });

    await assertAndDecrementStock(fake, [{ productId: "p1", quantity: 2 }]);

    assert.equal(fake.state.products.get("p1").inStock, 3);
  });

  it("issues the decrement as a conditional update on the line quantity", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 5 }],
    });

    await assertAndDecrementStock(fake, [{ productId: "p1", quantity: 2 }]);

    assert.equal(fake.state.calls.productUpdateMany.length, 1);
    const [{ where, data }] = fake.state.calls.productUpdateMany;

    assert.deepEqual(where, { id: "p1", inStock: { gte: 2 } });
    assert.deepEqual(data, { inStock: { decrement: 2 } });
  });

  it("sums duplicate productIds into a single decrement", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 5 }],
    });

    await assertAndDecrementStock(fake, [
      { productId: "p1", quantity: 2 },
      { productId: "p1", quantity: 3 },
    ]);

    assert.equal(fake.state.products.get("p1").inStock, 0);
    assert.equal(fake.state.calls.productUpdateMany.length, 1);
    assert.deepEqual(fake.state.calls.productUpdateMany[0].where, {
      id: "p1",
      inStock: { gte: 5 },
    });
  });

  it("throws InsufficientStockError and leaves stock untouched when quantity exceeds stock", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 1 }],
    });

    await assert.rejects(
      () => assertAndDecrementStock(fake, [{ productId: "p1", quantity: 2 }]),
      (error) => {
        assert.ok(
          error instanceof InsufficientStockError,
          `expected an InsufficientStockError, got ${error && error.name}`
        );
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "INSUFFICIENT_STOCK");
        assert.deepEqual(error.unavailableProducts, [
          { productId: "p1", title: "Phone", requested: 2, available: 1 },
        ]);
        return true;
      }
    );

    assert.equal(fake.state.products.get("p1").inStock, 1);
  });

  it("rejects two lines whose combined quantity exceeds stock", async () => {
    // 3 + 3 against a stock of 5 must fail, not pass twice
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 5 }],
    });

    await assert.rejects(
      () =>
        assertAndDecrementStock(fake, [
          { productId: "p1", quantity: 3 },
          { productId: "p1", quantity: 3 },
        ]),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.unavailableProducts.length, 1);
        assert.equal(error.unavailableProducts[0].requested, 6);
        assert.equal(error.unavailableProducts[0].available, 5);
        return true;
      }
    );

    assert.equal(fake.state.products.get("p1").inStock, 5);
  });

  it("names every unavailable product when several lines fail", async () => {
    const fake = createFakePrisma({
      products: [
        { id: "p1", title: "Phone", inStock: 0 },
        { id: "p2", title: "Tablet", inStock: 1 },
      ],
    });

    await assert.rejects(
      () =>
        assertAndDecrementStock(fake, [
          { productId: "p1", quantity: 1 },
          { productId: "p2", quantity: 2 },
        ]),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.deepEqual(
          error.unavailableProducts.map((entry) => entry.productId).sort(),
          ["p1", "p2"]
        );
        return true;
      }
    );

    assert.equal(fake.state.products.get("p1").inStock, 0);
    assert.equal(fake.state.products.get("p2").inStock, 1);
  });

  it("reports a product that does not exist as unavailable with available 0", async () => {
    const fake = createFakePrisma();

    await assert.rejects(
      () => assertAndDecrementStock(fake, [{ productId: "missing", quantity: 1 }]),
      (error) => {
        assert.deepEqual(error.unavailableProducts, [
          { productId: "missing", title: null, requested: 1, available: 0 },
        ]);
        return true;
      }
    );
  });

  it("applies its decrements in ascending productId order", async () => {
    const fake = createFakePrisma({
      products: [
        { id: "b", title: "B", inStock: 5 },
        { id: "a", title: "A", inStock: 5 },
      ],
    });

    await assertAndDecrementStock(fake, [
      { productId: "b", quantity: 1 },
      { productId: "a", quantity: 1 },
    ]);

    assert.deepEqual(
      fake.state.calls.productUpdateMany.map((call) => call.where.id),
      ["a", "b"]
    );
    assert.equal(fake.state.products.get("a").inStock, 4);
    assert.equal(fake.state.products.get("b").inStock, 4);
  });
});

describe("restoreStock", () => {
  it("increments inStock by the line quantities", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 3 }],
    });

    await restoreStock(fake, [{ productId: "p1", quantity: 2 }]);

    assert.equal(fake.state.products.get("p1").inStock, 5);
    assert.deepEqual(fake.state.calls.productUpdate[0].data, {
      inStock: { increment: 2 },
    });
  });

  it("sums duplicate productIds into a single increment", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 1 }],
    });

    await restoreStock(fake, [
      { productId: "p1", quantity: 2 },
      { productId: "p1", quantity: 3 },
    ]);

    assert.equal(fake.state.products.get("p1").inStock, 6);
    assert.equal(fake.state.calls.productUpdate.length, 1);
  });
});

describe("cancellation restore", () => {
  it("restores stock exactly once when an order is cancelled twice", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 3 }],
    });

    await fake.customer_order.create({ data: { id: "order-1", status: "processing" } });
    await fake.customer_order_product.createMany({
      data: [{ customerOrderId: "order-1", productId: "p1", quantity: 2 }],
    });

    await cancelOrderForTest(fake, "order-1");
    assert.equal(fake.state.products.get("p1").inStock, 5);
    assert.equal(fake.state.customerOrders.get("order-1").status, "cancelled");

    // Second cancel: the conditional transition matches nothing, so no stock comes back
    await cancelOrderForTest(fake, "order-1");
    assert.equal(fake.state.products.get("p1").inStock, 5);
    assert.equal(fake.state.calls.productUpdate.length, 1);
  });

  it("does not restore stock for an order with no lines", async () => {
    const fake = createFakePrisma({
      products: [{ id: "p1", title: "Phone", inStock: 3 }],
    });

    await fake.customer_order.create({ data: { id: "order-2", status: "pending" } });

    await cancelOrderForTest(fake, "order-2");

    assert.equal(fake.state.customerOrders.get("order-2").status, "cancelled");
    assert.equal(fake.state.products.get("p1").inStock, 3);
    assert.equal(fake.state.calls.productUpdate.length, 0);
  });
});
