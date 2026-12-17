/* eslint-disable no-console */
// Stock Validation API Smoke Test
// Endpoints:
// 1) POST /api/order-product      -> rejects quantities above available stock
// 2) POST /api/order-product      -> accepts quantity equal to available stock
// 3) POST /api/order-product      -> rejects products with zero stock
// 4) PUT  /api/order-product/:id  -> rejects quantity above product.inStock

const path = require("path");

// Load env similarly to server/app.js before initializing Prisma
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const prisma = require("../utills/db");

const API_BASE_URL = process.env.API_BASE_URL || "http://127.0.0.1:3001";

const fixtures = {
  categoryId: null,
  merchantId: null,
  productIds: [],
  orderId: null,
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

async function parseResponse(response) {
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: { raw: text } };
  }
}

async function waitForServer() {
  section("Server health check");
  const res = await fetch(`${API_BASE_URL}/health`).catch(() => null);
  if (!res) {
    throw new Error("Health check request failed (server not reachable)");
  }
  const text = await res.text();
  logStep(
    "GET /health",
    "200 with status json",
    `${res.status} ${text.slice(0, 200)}...`
  );
  assert(res.status === 200, "Expected 200 from /health");
}

async function postOrderProduct(body) {
  const response = await fetch(`${API_BASE_URL}/api/order-product`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse(response);
}

async function putOrderProduct(id, body) {
  const response = await fetch(`${API_BASE_URL}/api/order-product/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse(response);
}

async function createFixtures() {
  section("Create fixtures");
  const unique = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
  const inStockValue = 2;

  const category = await prisma.category.create({
    data: { name: `stock-test-cat-${unique}` },
  });
  fixtures.categoryId = category.id;

  const merchant = await prisma.merchant.create({
    data: {
      name: `stock-test-merchant-${unique}`,
      email: `stock-test-${unique}@example.com`,
    },
  });
  fixtures.merchantId = merchant.id;

  const product = await prisma.product.create({
    data: {
      title: `Stock Test Product ${unique}`,
      slug: `stock-test-${unique}`,
      mainImage: "product_placeholder.jpg",
      price: 100,
      rating: 5,
      description: "Stock validation smoke test product",
      manufacturer: "TestCo",
      inStock: inStockValue,
      categoryId: category.id,
      merchantId: merchant.id,
    },
  });
  fixtures.productIds.push(product.id);

  const zeroStockProduct = await prisma.product.create({
    data: {
      title: `Zero Stock Test Product ${unique}`,
      slug: `stock-test-zero-${unique}`,
      mainImage: "product_placeholder.jpg",
      price: 100,
      rating: 5,
      description: "Zero stock validation smoke test product",
      manufacturer: "TestCo",
      inStock: 0,
      categoryId: category.id,
      merchantId: merchant.id,
    },
  });
  fixtures.productIds.push(zeroStockProduct.id);

  const order = await prisma.customer_order.create({
    data: {
      name: "Stock",
      lastname: "Tester",
      phone: "1234567890",
      email: `stock-test-${unique}@example.com`,
      company: "TestCo",
      adress: "123 Test Street",
      apartment: "Apt 1",
      postalCode: "12345",
      status: "pending",
      city: "Testville",
      country: "Testland",
      total: 100,
    },
  });
  fixtures.orderId = order.id;

  logStep(
    "Created fixtures",
    "category, merchant, 2 products, customer order",
    JSON.stringify({
      categoryId: category.id,
      merchantId: merchant.id,
      productId: product.id,
      zeroStockProductId: zeroStockProduct.id,
      orderId: order.id,
    })
  );

  return { product, zeroStockProduct, order, inStockValue };
}

async function cleanupFixtures() {
  section("Cleanup fixtures");
  try {
    if (fixtures.orderId) {
      await prisma.customer_order_product.deleteMany({
        where: { customerOrderId: fixtures.orderId },
      });
    }
    if (fixtures.productIds.length > 0) {
      await prisma.customer_order_product.deleteMany({
        where: { productId: { in: fixtures.productIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: fixtures.productIds } },
      });
    }
    if (fixtures.orderId) {
      await prisma.customer_order.deleteMany({
        where: { id: fixtures.orderId },
      });
    }
    if (fixtures.categoryId) {
      await prisma.category.deleteMany({
        where: { id: fixtures.categoryId },
      });
    }
    if (fixtures.merchantId) {
      await prisma.merchant.deleteMany({
        where: { id: fixtures.merchantId },
      });
    }
    console.log("✅ Fixtures cleaned up");
  } catch (error) {
    console.error("❌ Cleanup failed:", error && error.message ? error.message : error);
  }
}

async function run() {
  await waitForServer();

  const { product, zeroStockProduct, order, inStockValue } =
    await createFixtures();

  // 1) Over-stock quantity is rejected and creates no row
  section("1) Over-stock quantity is rejected");
  const overRes = await postOrderProduct({
    customerOrderId: order.id,
    productId: product.id,
    quantity: inStockValue + 1,
  });
  logStep(
    "POST /api/order-product (over stock)",
    "400 with available stock message",
    `${overRes.status} ${JSON.stringify(overRes.body)}`
  );
  assert(
    overRes.status === 400,
    `Expected 400 for over-stock quantity, got ${overRes.status}`
  );
  assert(
    typeof overRes.body?.error === "string" &&
      overRes.body.error.includes(String(inStockValue)),
    "Expected 400 error message to include the available stock"
  );
  const rowsAfterOverStock = await prisma.customer_order_product.findMany({
    where: { customerOrderId: order.id, productId: product.id },
  });
  assert(
    rowsAfterOverStock.length === 0,
    "Over-stock request must not create an order product row"
  );
  logStep("Order product rows after rejection", "0", rowsAfterOverStock.length);

  // 2) Quantity equal to available stock succeeds
  section("2) Quantity equal to available stock succeeds");
  const exactRes = await postOrderProduct({
    customerOrderId: order.id,
    productId: product.id,
    quantity: inStockValue,
  });
  logStep(
    "POST /api/order-product (exact stock)",
    "201",
    `${exactRes.status} ${JSON.stringify(exactRes.body)}`
  );
  assert(
    exactRes.status === 201,
    `Expected 201 for quantity equal to available stock, got ${exactRes.status}`
  );
  const createdOrderProductId = exactRes.body?.id;
  assert(createdOrderProductId, "Expected created order product id in response");
  const rowsAfterExact = await prisma.customer_order_product.findMany({
    where: { customerOrderId: order.id, productId: product.id },
  });
  assert(
    rowsAfterExact.length === 1 &&
      rowsAfterExact[0].quantity === inStockValue,
    "Expected exactly one order product row with quantity equal to stock"
  );

  // 3) Additional quantity beyond remaining stock is rejected
  section("3) Additional quantity beyond remaining stock is rejected");
  const extraRes = await postOrderProduct({
    customerOrderId: order.id,
    productId: product.id,
    quantity: 1,
  });
  logStep(
    "POST /api/order-product (no remaining stock)",
    "400",
    `${extraRes.status} ${JSON.stringify(extraRes.body)}`
  );
  assert(
    extraRes.status === 400,
    `Expected 400 when no remaining stock, got ${extraRes.status}`
  );
  const rowsAfterExtra = await prisma.customer_order_product.findMany({
    where: { customerOrderId: order.id, productId: product.id },
  });
  assert(
    rowsAfterExtra.length === 1,
    "Additional over-stock request must not create another order product row"
  );

  // 4) Zero-stock product is rejected
  section("4) Zero-stock product is rejected");
  const zeroRes = await postOrderProduct({
    customerOrderId: order.id,
    productId: zeroStockProduct.id,
    quantity: 1,
  });
  logStep(
    "POST /api/order-product (zero stock)",
    "400",
    `${zeroRes.status} ${JSON.stringify(zeroRes.body)}`
  );
  assert(
    zeroRes.status === 400,
    `Expected 400 for zero-stock product, got ${zeroRes.status}`
  );
  const zeroRows = await prisma.customer_order_product.findMany({
    where: { customerOrderId: order.id, productId: zeroStockProduct.id },
  });
  assert(
    zeroRows.length === 0,
    "Zero-stock request must not create an order product row"
  );

  // 5) PUT with quantity above product.inStock is rejected
  section("5) PUT with quantity above product.inStock is rejected");
  const putRes = await putOrderProduct(createdOrderProductId, {
    quantity: inStockValue + 1,
  });
  logStep(
    "PUT /api/order-product/:id (over stock)",
    "400",
    `${putRes.status} ${JSON.stringify(putRes.body)}`
  );
  assert(
    putRes.status === 400,
    `Expected 400 for PUT quantity above stock, got ${putRes.status}`
  );
  const rowAfterPut = await prisma.customer_order_product.findUnique({
    where: { id: createdOrderProductId },
  });
  assert(
    rowAfterPut && rowAfterPut.quantity === inStockValue,
    "Rejected PUT must leave the order product quantity unchanged"
  );

  console.log("\n✅ Stock validation smoke test completed successfully!");
}

run()
  .catch(async (err) => {
    console.error(
      "\n❌ Critical failure:",
      err && err.message ? err.message : err
    );
    console.error("Stack:", err?.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanupFixtures();
    await prisma.$disconnect();
  });
