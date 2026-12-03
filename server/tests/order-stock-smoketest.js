/* eslint-disable no-console */
// Order stock regression script.
//
// Invokes the exported controllers directly (no HTTP server) so the test is
// not affected by API rate limits. It seeds its own merchant, category, and
// products, then removes everything it created in a finally block.

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const prisma = require("../utills/db");
const {
  createCustomerOrder,
  updateCustomerOrder,
} = require("../controllers/customer_orders");

const RUN_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const EMAIL_PREFIX = `order-stock-${RUN_ID}`;

let merchant;
let category;
let product;
let counter = 0;

function section(title) {
  console.log("\n" + "─".repeat(80));
  console.log(`🔹 ${title}`);
  console.log("─".repeat(80));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
  console.log(`✅ ${message}`);
}

function createMockResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
  };
}

function orderPayload(overrides = {}) {
  counter += 1;
  return {
    name: "Stock",
    lastname: "Tester",
    phone: "081234567890",
    email: `${EMAIL_PREFIX}-${counter}@example.com`,
    company: "Stock Test Company",
    adress: "123 Inventory Street",
    apartment: "Suite 1",
    postalCode: "12345",
    status: "pending",
    total: 100 + counter,
    city: "Test City",
    country: "Test Country",
    orderNotice: "",
    ...overrides,
  };
}

async function callCreate(payload) {
  const request = { body: payload };
  const response = createMockResponse();
  await createCustomerOrder(request, response);
  return response;
}

async function callUpdate(orderId, body) {
  const request = { params: { id: orderId }, body };
  const response = createMockResponse();
  await updateCustomerOrder(request, response);
  return response;
}

async function seed() {
  section("Seed merchant, category, and products");

  merchant = await prisma.merchant.create({
    data: {
      name: `Order Stock Merchant ${RUN_ID}`,
      email: `merchant-${RUN_ID}@example.com`,
      status: "ACTIVE",
    },
  });

  category = await prisma.category.create({
    data: { name: `order-stock-category-${RUN_ID}` },
  });

  product = await prisma.product.create({
    data: {
      slug: `order-stock-product-${RUN_ID}`,
      title: `Order Stock Product ${RUN_ID}`,
      mainImage: "product_placeholder.jpg",
      price: 100,
      description: "Product used by the order stock regression script.",
      manufacturer: "Test Manufacturer",
      inStock: 5,
      categoryId: category.id,
      merchantId: merchant.id,
    },
  });

  console.log(
    `Seeded product ${product.id} with inStock=${product.inStock}`
  );
}

async function productStock() {
  const current = await prisma.product.findUnique({
    where: { id: product.id },
    select: { inStock: true },
  });
  return current.inStock;
}

async function findOrderByEmail(email) {
  return prisma.customer_order.findFirst({
    where: { email },
    include: { products: true },
  });
}

async function run() {
  section("Start order stock regression");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set in environment");
  }

  try {
    await seed();

    // ---------------------------------------------------------------
    section("1) Successful order reserves stock and creates line items");
    const successPayload = orderPayload({
      items: [{ productId: product.id, quantity: 2 }],
    });

    const successResponse = await callCreate(successPayload);
    assert(
      successResponse.statusCode === 201,
      `successful order returns 201 (got ${successResponse.statusCode})`
    );
    assert(
      !!successResponse.body && !!successResponse.body.id,
      "successful order returns an order id"
    );

    const responseKeys = Object.keys(successResponse.body || {}).sort();
    assert(
      JSON.stringify(responseKeys) ===
        JSON.stringify(["id", "message", "orderNumber"]),
      `successful response contains exactly id, message, orderNumber (got ${responseKeys.join(", ")})`
    );
    assert(
      successResponse.body.id === successResponse.body.orderNumber,
      "successful response orderNumber matches id"
    );

    const createdOrder = await findOrderByEmail(successPayload.email);
    assert(!!createdOrder, "order row exists after successful creation");
    assert(
      createdOrder.products.length === 1,
      `one line item exists for the order (got ${createdOrder.products.length})`
    );
    assert(
      createdOrder.products[0].productId === product.id &&
        createdOrder.products[0].quantity === 2,
      "line item stores the requested product and quantity"
    );

    const stockAfterSuccess = await productStock();
    assert(
      stockAfterSuccess === 3,
      `successful order decrements inStock by 2 (expected 3, got ${stockAfterSuccess})`
    );

    // ---------------------------------------------------------------
    section("2) Oversized order returns 409 and changes nothing");
    const oversizedPayload = orderPayload({
      items: [{ productId: product.id, quantity: 100 }],
    });

    const oversizedResponse = await callCreate(oversizedPayload);
    assert(
      oversizedResponse.statusCode === 409,
      `oversized order returns 409 (got ${oversizedResponse.statusCode})`
    );
    assert(
      oversizedResponse.body &&
        oversizedResponse.body.error === "Insufficient stock",
      "oversized order response has Insufficient stock error"
    );
    assert(
      typeof oversizedResponse.body.details === "string" &&
        oversizedResponse.body.details.includes(product.title),
      "oversized order details name the unavailable product"
    );
    assert(
      Array.isArray(oversizedResponse.body.unavailableProducts) &&
        oversizedResponse.body.unavailableProducts.some(
          (item) =>
            item.productId === product.id &&
            item.requested === 100 &&
            typeof item.available === "number"
        ),
      "oversized order response includes unavailableProducts metadata"
    );

    const oversizedOrder = await findOrderByEmail(oversizedPayload.email);
    assert(
      !oversizedOrder,
      "failed order does not create a customer_order row"
    );

    const stockAfterFailure = await productStock();
    assert(
      stockAfterFailure === stockAfterSuccess,
      `failed stock check leaves inStock unchanged (expected ${stockAfterSuccess}, got ${stockAfterFailure})`
    );

    // ---------------------------------------------------------------
    section("3) Concurrent orders cannot oversell");
    const firstConcurrent = orderPayload({
      items: [{ productId: product.id, quantity: 2 }],
    });
    const secondConcurrent = orderPayload({
      items: [{ productId: product.id, quantity: 2 }],
    });

    const [firstResult, secondResult] = await Promise.all([
      callCreate(firstConcurrent),
      callCreate(secondConcurrent),
    ]);

    const statuses = [firstResult.statusCode, secondResult.statusCode].sort();
    assert(
      JSON.stringify(statuses) === JSON.stringify([201, 409]),
      `concurrent orders produce exactly one 201 and one 409 (got ${statuses.join(", ")})`
    );

    const stockAfterConcurrency = await productStock();
    assert(
      stockAfterConcurrency >= 0,
      `concurrent orders leave non-negative stock (got ${stockAfterConcurrency})`
    );

    const concurrentWinner = firstResult.statusCode === 201
      ? await findOrderByEmail(firstConcurrent.email)
      : await findOrderByEmail(secondConcurrent.email);
    const concurrentLoserEmail = firstResult.statusCode === 409
      ? firstConcurrent.email
      : secondConcurrent.email;

    assert(!!concurrentWinner, "winning concurrent order created a row");
    assert(
      !(await findOrderByEmail(concurrentLoserEmail)),
      "losing concurrent order did not create a row"
    );

    // ---------------------------------------------------------------
    section("4) Cancellation restores stock exactly once");
    const orderToCancel = createdOrder;
    const stockBeforeCancel = await productStock();

    const firstCancel = await callUpdate(orderToCancel.id, { status: "cancelled" });
    assert(
      firstCancel.statusCode === 200,
      `first cancellation returns 200 (got ${firstCancel.statusCode})`
    );
    assert(
      firstCancel.body && firstCancel.body.status === "cancelled",
      "first cancellation updates the order status"
    );

    const stockAfterFirstCancel = await productStock();
    assert(
      stockAfterFirstCancel === stockBeforeCancel + 2,
      `first cancellation restores the ordered quantity (expected ${stockBeforeCancel + 2}, got ${stockAfterFirstCancel})`
    );

    const secondCancel = await callUpdate(orderToCancel.id, { status: "cancelled" });
    assert(
      secondCancel.statusCode === 200,
      `second cancellation returns 200 (got ${secondCancel.statusCode})`
    );

    const stockAfterSecondCancel = await productStock();
    assert(
      stockAfterSecondCancel === stockAfterFirstCancel,
      `second cancellation does not add stock again (expected ${stockAfterFirstCancel}, got ${stockAfterSecondCancel})`
    );

    // ---------------------------------------------------------------
    section("5) Reactivating without stock returns 409 and stays cancelled");
    const drainPayload = orderPayload({
      items: [{ productId: product.id, quantity: stockAfterSecondCancel }],
    });

    const drainResponse = await callCreate(drainPayload);
    assert(
      drainResponse.statusCode === 201,
      `draining order consumes the remaining stock (got ${drainResponse.statusCode})`
    );

    const stockAfterDrain = await productStock();
    assert(
      stockAfterDrain === 0,
      `draining order leaves zero stock (got ${stockAfterDrain})`
    );

    const reactivateResponse = await callUpdate(orderToCancel.id, {
      status: "pending",
    });
    assert(
      reactivateResponse.statusCode === 409,
      `reactivation without stock returns 409 (got ${reactivateResponse.statusCode})`
    );

    const orderAfterFailedReactivation = await prisma.customer_order.findUnique({
      where: { id: orderToCancel.id },
    });
    assert(
      orderAfterFailedReactivation &&
        orderAfterFailedReactivation.status === "cancelled",
      "failed reactivation leaves the order cancelled"
    );

    console.log("\n✅ Order stock regression completed successfully!");
  } finally {
    section("Cleanup seeded rows");

    const seededOrders = await prisma.customer_order.findMany({
      where: { email: { startsWith: EMAIL_PREFIX } },
      select: { id: true },
    });
    const seededOrderIds = seededOrders.map((order) => order.id);

    if (seededOrderIds.length > 0) {
      await prisma.customer_order_product.deleteMany({
        where: { customerOrderId: { in: seededOrderIds } },
      });
      await prisma.customer_order.deleteMany({
        where: { id: { in: seededOrderIds } },
      });
    }

    if (merchant) {
      await prisma.product.deleteMany({ where: { merchantId: merchant.id } });
    } else if (product) {
      await prisma.product.deleteMany({ where: { id: product.id } });
    }

    if (category) {
      await prisma.category.deleteMany({ where: { id: category.id } });
    }

    if (merchant) {
      await prisma.merchant.deleteMany({ where: { id: merchant.id } });
    }

    console.log(
      `Removed ${seededOrderIds.length} order(s) and the seeded products, merchant, and category`
    );
  }
}

run()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(
      "\n❌ Order stock regression failed:",
      error && error.message ? error.message : error
    );
    console.error("Stack:", error && error.stack);
    await prisma.$disconnect();
    process.exit(1);
  });
