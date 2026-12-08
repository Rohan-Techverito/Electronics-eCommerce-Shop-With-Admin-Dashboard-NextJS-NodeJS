/* eslint-disable no-console */
// Order Stock Integration Test (needs a running server and a real MySQL database)
//
// Proves the acceptance criteria an in-memory fake cannot: the row-lock behaviour that stops two
// concurrent orders from overselling the same units, and the exactly-once stock restore when an
// order is cancelled.
//
// Endpoints exercised:
// 1) POST /api/orders          → create an order (optionally with inline `items`)
// 2) POST /api/order-product   → add a line to an existing order and decrement stock
// 3) GET  /api/orders/:id      → read the order (used as the body for the PUT below)
// 4) PUT  /api/orders/:id      → change status; cancelling restores the order's quantities
//
// app.js applies orderLimiter to /api/orders and /api/order-product, so this script makes only a
// handful of order requests per run and stays far below that budget.

const path = require("path");

// Load env from server/.env then fallback to project root .env (same as server/app.js)
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const axios = require("axios");
const prisma = require("../utills/db");

const PORT = process.env.PORT || 3001;
const API_BASE_URL = process.env.API_BASE_URL || `http://localhost:${PORT}`;

// Two order lines of 4 against a stock of 5: only one of them can be satisfied
const STARTING_STOCK = 5;
const ORDER_QUANTITY = 4;

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  // Statuses are asserted explicitly instead of thrown, so a 409 can be inspected
  validateStatus: () => true,
});

// Rows created by this run, removed in the finally block
const created = {
  orderIds: [],
  productId: null,
  merchantId: null,
  categoryId: null,
};

function section(title) {
  console.log("\n" + "─".repeat(80));
  console.log(`🔹 ${title}`);
  console.log("─".repeat(80));
}

function logStep(step, expected, actual) {
  console.log(`• ${step}`);
  if (expected) console.log(`  - Expected: ${expected}`);
  if (actual !== undefined) console.log(`  - Actual:   ${actual}`);
}

function assert(cond, message) {
  if (!cond) throw new Error(message || "Assertion failed");
}

const orderEmail = (tag) => `stock-test-${tag}-${suffix}@example.com`;

// Body that satisfies validateOrderData in server/utills/validation.js
function buildOrderBody({ email, total, items }) {
  const body = {
    name: "Stock",
    lastname: "Tester",
    phone: "081234567890",
    email,
    company: "Stock Test Co",
    adress: "123 Stock Test Street",
    apartment: "Suite 1",
    city: "Jakarta",
    country: "Indonesia",
    postalCode: "12345",
    orderNotice: "order stock integration test",
    status: "pending",
    total: total,
  };

  if (items) body.items = items;

  return body;
}

async function waitForServer() {
  section("Server health check");
  const res = await http.get("/health").catch(() => null);
  if (!res) throw new Error("Health check request failed (server not reachable)");
  logStep(
    "GET /health",
    "200 with status json",
    `${res.status} ${JSON.stringify(res.data).slice(0, 200)}`
  );
  assert(res.status === 200, `Expected 200 from /health, got ${res.status}`);
}

async function readStock(productId) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { inStock: true },
  });
  assert(product, `Product ${productId} not found`);
  return product.inStock;
}

async function seedProduct() {
  section("Seed throwaway category, merchant and product");

  const category = await prisma.category.create({
    data: { name: `stock-test-cat-${suffix}` },
  });
  created.categoryId = category.id;

  const merchant = await prisma.merchant.create({
    data: { name: `Stock Test Merchant ${suffix}` },
  });
  created.merchantId = merchant.id;

  const product = await prisma.product.create({
    data: {
      slug: `stock-test-product-${suffix}`,
      title: `Stock Test Product ${suffix}`,
      mainImage: "product_placeholder.jpg",
      price: 99,
      rating: 5,
      description: "Product used by the order stock integration test",
      manufacturer: "Stock Test Co",
      inStock: STARTING_STOCK,
      categoryId: category.id,
      merchantId: merchant.id,
    },
  });
  created.productId = product.id;

  logStep(
    "Create Product",
    `inStock=${STARTING_STOCK}`,
    JSON.stringify({ id: product.id, inStock: product.inStock })
  );

  return product;
}

async function createHolderOrder() {
  section("0) Create the order used by POST /api/order-product");

  const res = await http.post(
    "/api/orders",
    buildOrderBody({ email: orderEmail("holder"), total: 100 })
  );

  logStep(
    "POST /api/orders (no items)",
    "201 with { id, message, orderNumber }",
    `${res.status} ${JSON.stringify(res.data).slice(0, 300)}`
  );

  assert(
    res.status === 201,
    `Expected 201 creating the holder order, got ${res.status}`
  );
  assert(res.data && res.data.id, "Holder order response missing id");

  created.orderIds.push(res.data.id);
  return res.data.id;
}

async function raceTwoOrderPaths(product, holderOrderId) {
  section("1) Two concurrent order placements for more units than exist");

  // Different emails and totals so the duplicate-order guard cannot fire for this pair
  const inlineBody = buildOrderBody({
    email: orderEmail("inline"),
    total: 401,
    items: [{ productId: product.id, quantity: ORDER_QUANTITY }],
  });
  const itemBody = {
    customerOrderId: holderOrderId,
    productId: product.id,
    quantity: ORDER_QUANTITY,
  };

  const [inlineRes, itemRes] = await Promise.all([
    http.post("/api/orders", inlineBody),
    http.post("/api/order-product", itemBody),
  ]);

  const inlineOrderId = inlineRes.status === 201 ? inlineRes.data?.id : null;
  if (inlineOrderId) created.orderIds.push(inlineOrderId);

  const results = [
    {
      path: "POST /api/orders (inline items)",
      res: inlineRes,
      orderId: inlineOrderId,
    },
    {
      path: "POST /api/order-product",
      res: itemRes,
      orderId: itemRes.status === 201 ? holderOrderId : null,
    },
  ];

  results.forEach((result) => {
    logStep(
      result.path,
      "201 or 409 (exactly one of the two succeeds)",
      `${result.res.status} ${JSON.stringify(result.res.data).slice(0, 300)}`
    );
  });

  const winners = results.filter((result) => result.res.status === 201);
  const losers = results.filter((result) => result.res.status === 409);

  assert(
    winners.length === 1,
    `Expected exactly one success, got ${results
      .map((result) => `${result.path}=${result.res.status}`)
      .join(", ")}`
  );
  assert(
    losers.length === 1,
    `Expected exactly one 409, got ${results
      .map((result) => `${result.path}=${result.res.status}`)
      .join(", ")}`
  );

  const loser = losers[0];
  const loserBody = loser.res.data || {};
  const unavailable = Array.isArray(loserBody.unavailableProducts)
    ? loserBody.unavailableProducts
    : [];
  const named = unavailable.find((entry) => entry.productId === product.id);

  assert(
    named,
    `409 body did not name the unavailable product: ${JSON.stringify(loserBody)}`
  );
  assert(
    named.requested === ORDER_QUANTITY,
    `Expected requested=${ORDER_QUANTITY} for ${product.id}, got ${named.requested}`
  );
  assert(
    typeof named.available === "number" && named.available >= 0,
    `Expected a numeric available quantity, got ${named.available}`
  );
  assert(
    typeof loserBody.details === "string" && loserBody.details.length > 0,
    `Expected a human readable details string, got ${JSON.stringify(
      loserBody.details
    )}`
  );

  const winner = winners[0];
  assert(
    winner.orderId,
    `Winning path did not report an order id: ${JSON.stringify(winner.res.data)}`
  );

  const stockAfterRace = await readStock(product.id);
  logStep(
    "Product inStock after the race",
    `never below 0, expected ${STARTING_STOCK - ORDER_QUANTITY}`,
    stockAfterRace
  );
  assert(
    stockAfterRace >= 0,
    `inStock went negative after concurrent orders: ${stockAfterRace}`
  );
  assert(
    stockAfterRace === STARTING_STOCK - ORDER_QUANTITY,
    `Expected inStock ${STARTING_STOCK - ORDER_QUANTITY}, got ${stockAfterRace}`
  );

  const lines = await prisma.customer_order_product.findMany({
    where: { customerOrderId: winner.orderId },
    select: { productId: true, quantity: true },
  });
  logStep(
    "customer_order_product rows for the winner",
    `1 line of ${ORDER_QUANTITY}`,
    JSON.stringify(lines)
  );
  assert(
    lines.length === 1 &&
      lines[0].productId === product.id &&
      lines[0].quantity === ORDER_QUANTITY,
    `Winning order does not hold exactly the expected line: ${JSON.stringify(
      lines
    )}`
  );

  return { winnerOrderId: winner.orderId };
}

async function cancelOrder(orderId) {
  const read = await http.get(`/api/orders/${orderId}`);
  assert(
    read.status === 200,
    `Expected 200 from GET /api/orders/${orderId}, got ${read.status}`
  );

  const res = await http.put(`/api/orders/${orderId}`, {
    ...read.data,
    status: "cancelled",
  });

  logStep(
    `PUT /api/orders/${orderId} (status=cancelled)`,
    "200 with the updated order",
    `${res.status} ${JSON.stringify(res.data).slice(0, 300)}`
  );

  assert(res.status === 200, `Expected 200 when cancelling, got ${res.status}`);
  return res.data;
}

async function assertCancellationRestoresOnce(productId, orderId) {
  section("2) Cancel the winning order twice");

  const firstCancel = await cancelOrder(orderId);
  assert(
    firstCancel.status === "cancelled",
    `Expected the order status to be cancelled, got ${firstCancel.status}`
  );

  const afterFirstCancel = await readStock(productId);
  logStep(
    "inStock after first cancel",
    `${STARTING_STOCK} (the ordered ${ORDER_QUANTITY} units are back)`,
    afterFirstCancel
  );
  assert(
    afterFirstCancel === STARTING_STOCK,
    `Expected inStock ${STARTING_STOCK} after cancelling, got ${afterFirstCancel}`
  );

  // Cancelling an already cancelled order must be a no-op for stock
  await cancelOrder(orderId);

  const afterSecondCancel = await readStock(productId);
  logStep(
    "inStock after second cancel",
    `unchanged at ${STARTING_STOCK}`,
    afterSecondCancel
  );
  assert(
    afterSecondCancel === STARTING_STOCK,
    `Second cancel changed inStock: ${afterSecondCancel} (restore is not exactly-once)`
  );
}

async function cleanup() {
  section("Cleanup");

  try {
    const orderIds = created.orderIds.filter(Boolean);

    if (orderIds.length > 0) {
      await prisma.customer_order_product.deleteMany({
        where: { customerOrderId: { in: orderIds } },
      });
      await prisma.customer_order.deleteMany({
        where: { id: { in: orderIds } },
      });
    }

    if (created.productId) {
      await prisma.product.deleteMany({ where: { id: created.productId } });
    }

    if (created.merchantId) {
      await prisma.merchant.deleteMany({ where: { id: created.merchantId } });
    }

    if (created.categoryId) {
      await prisma.category.deleteMany({ where: { id: created.categoryId } });
    }

    console.log("✅ Test rows removed");
  } catch (error) {
    console.error("⚠️  Cleanup failed:", error && error.message ? error.message : error);
  }
}

async function run() {
  section("Start Order Stock Integration Test");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set in environment");
  }

  await waitForServer();

  const product = await seedProduct();
  const holderOrderId = await createHolderOrder();
  const { winnerOrderId } = await raceTwoOrderPaths(product, holderOrderId);

  await assertCancellationRestoresOnce(product.id, winnerOrderId);

  console.log("\n✅ Order stock integration test completed successfully!");
}

run()
  .catch((err) => {
    console.error(
      "\n❌ Critical failure:",
      err && err.message ? err.message : err
    );
    console.error("Stack:", err && err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanup();
    await prisma.$disconnect();
  });
