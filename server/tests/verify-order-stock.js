/* eslint-disable no-console */
// Order stock verification script (no HTTP server required).
//
// Requirements:
//   - DATABASE_URL must point at the database used by prisma/schema.prisma.
//   - Run from the repository root: node server/tests/verify-order-stock.js
//
// The script calls createCustomerOrder/updateCustomerOrder directly with fake
// req/res objects, so the dev API server does not need to be running. It
// creates an isolated merchant, category and product, then removes every row it
// created in a finally block.

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const prisma = require('../utills/db');
const {
  createCustomerOrder,
  updateCustomerOrder,
} = require('../controllers/customer_orders');

const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function section(title) {
  console.log('\n' + '─'.repeat(80));
  console.log(`🔹 ${title}`);
  console.log('─'.repeat(80));
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

function assertStatus(response, expected, scenario) {
  assert(
    response.statusCode === expected,
    `${scenario}: expected HTTP ${expected}, got ${response.statusCode} (${JSON.stringify(
      response.payload
    )})`
  );
}

function createResponse() {
  const response = {
    statusCode: 200,
    payload: undefined,
  };

  response.status = (code) => {
    response.statusCode = code;
    return response;
  };
  response.json = (payload) => {
    response.payload = payload;
    return response;
  };
  response.send = (payload) => {
    response.payload = payload;
    return response;
  };

  return response;
}

async function invokeCreate(body) {
  const response = createResponse();
  await createCustomerOrder({ body }, response);
  return response;
}

async function invokeUpdate(id, body) {
  const response = createResponse();
  await updateCustomerOrder({ params: { id }, body }, response);
  return response;
}

function buildOrderBody(email, items) {
  const unitPrice = 100;
  const quantity = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    name: 'Stock',
    lastname: 'Tester',
    phone: '081234567890',
    email,
    company: 'Stock Test Co',
    adress: '123 Stock Street',
    apartment: 'Suite 1',
    city: 'Test City',
    country: 'Test Country',
    postalCode: '12345',
    status: 'pending',
    total: unitPrice * quantity,
    orderNotice: 'verify order stock',
    items,
  };
}

async function getInStock(productId) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { inStock: true },
  });
  return product ? product.inStock : null;
}

(async () => {
  let merchant = null;
  let category = null;
  let product = null;
  const emails = [];

  try {
    section('Setup');
    merchant = await prisma.merchant.create({
      data: { name: `order-stock-test-${runId}` },
    });

    category = await prisma.category.create({
      data: { name: `order-stock-category-${runId}` },
    });

    product = await prisma.product.create({
      data: {
        slug: `order-stock-product-${runId}`,
        title: `Order Stock Product ${runId}`,
        mainImage: 'product_placeholder.jpg',
        price: 100,
        rating: 5,
        description: 'Product used by verify-order-stock.js',
        manufacturer: 'Stock Test',
        inStock: 2,
        categoryId: category.id,
        merchantId: merchant.id,
      },
    });

    console.log(`Merchant: ${merchant.id}`);
    console.log(`Category: ${category.id}`);
    console.log(`Product:  ${product.id} (inStock=2)`);

    // ---------------------------------------------------------------------
    // (a) Over-ordering is rejected and leaves the database untouched.
    // ---------------------------------------------------------------------
    section('(a) quantity 3 against inStock 2 returns 409 without writes');
    const emailA = `order-stock-a-${runId}@example.com`;
    emails.push(emailA);
    const bodyA = buildOrderBody(emailA, [
      { productId: product.id, quantity: 3 },
    ]);

    const resultA = await invokeCreate(bodyA);
    assertStatus(resultA, 409, '(a) over-order');
    assert(
      resultA.payload && Array.isArray(resultA.payload.unavailableProducts),
      '(a) 409 must include unavailableProducts'
    );
    assert(
      resultA.payload.unavailableProducts.some(
        (item) => item.productId === product.id && item.available === 2
      ),
      '(a) unavailableProducts must name the short product with available stock'
    );
    assert(
      typeof resultA.payload.details === 'string' &&
        resultA.payload.details.includes(product.title),
      '(a) details must name the short product'
    );

    const ordersA = await prisma.customer_order.findMany({
      where: { email: emailA },
      select: { id: true },
    });
    assert(ordersA.length === 0, '(a) no customer_order row may be created');

    const linesA = await prisma.customer_order_product.count({
      where: { productId: product.id },
    });
    assert(linesA === 0, '(a) no customer_order_product row may be created');
    assert((await getInStock(product.id)) === 2, '(a) inStock must stay at 2');
    console.log('✅ (a) passed');

    // ---------------------------------------------------------------------
    // (b) A valid order decrements stock and creates one aggregated line.
    // ---------------------------------------------------------------------
    section('(b) quantity 2 (duplicate lines) returns 201 and decrements stock');
    const emailB = `order-stock-b-${runId}@example.com`;
    emails.push(emailB);
    const bodyB = buildOrderBody(emailB, [
      { productId: product.id, quantity: 1 },
      { productId: product.id, quantity: 1 },
    ]);

    const resultB = await invokeCreate(bodyB);
    assertStatus(resultB, 201, '(b) valid order');
    assert(
      JSON.stringify(Object.keys(resultB.payload).sort()) ===
        JSON.stringify(['id', 'message', 'orderNumber']),
      '(b) response must contain exactly id, message and orderNumber'
    );
    assert(
      resultB.payload.message === 'Order created successfully',
      '(b) unexpected success message'
    );
    assert(
      resultB.payload.orderNumber === resultB.payload.id,
      '(b) orderNumber must equal id'
    );

    const linesB = await prisma.customer_order_product.findMany({
      where: { customerOrderId: resultB.payload.id },
      select: { productId: true, quantity: true },
    });
    assert(linesB.length === 1, '(b) duplicate products must aggregate to one line');
    assert(linesB[0].productId === product.id, '(b) wrong product on order line');
    assert(linesB[0].quantity === 2, '(b) aggregated quantity must be 2');
    assert((await getInStock(product.id)) === 0, '(b) inStock must be 0');
    console.log('✅ (b) passed');

    // ---------------------------------------------------------------------
    // (c) Concurrent orders cannot oversell the last unit.
    // ---------------------------------------------------------------------
    section('(c) two concurrent orders for the last unit yield one 201/one 409');
    await prisma.product.update({
      where: { id: product.id },
      data: { inStock: 1 },
    });
    assert((await getInStock(product.id)) === 1, '(c) setup reset inStock to 1');

    const emailC1 = `order-stock-c1-${runId}@example.com`;
    const emailC2 = `order-stock-c2-${runId}@example.com`;
    emails.push(emailC1, emailC2);

    const attempts = [
      { email: emailC1, body: buildOrderBody(emailC1, [{ productId: product.id, quantity: 1 }]) },
      { email: emailC2, body: buildOrderBody(emailC2, [{ productId: product.id, quantity: 1 }]) },
    ];

    const resultsC = await Promise.all(attempts.map((attempt) => invokeCreate(attempt.body)));
    const winners = resultsC
      .map((response, index) => ({ response, index }))
      .filter(({ response }) => response.statusCode === 201);
    const losers = resultsC.filter((response) => response.statusCode === 409);

    assert(
      winners.length === 1,
      `(c) expected exactly one 201, got ${winners.length}`
    );
    assert(
      losers.length === 1,
      `(c) expected exactly one 409, got ${losers.length}`
    );
    assert(
      Array.isArray(losers[0].payload.unavailableProducts) &&
        losers[0].payload.unavailableProducts.length > 0,
      '(c) losing response must name unavailable products'
    );
    assert((await getInStock(product.id)) === 0, '(c) inStock must be 0, never negative');
    console.log('✅ (c) passed');

    // ---------------------------------------------------------------------
    // (d) Cancelling restores stock exactly once.
    // ---------------------------------------------------------------------
    section('(d) cancelling restores stock once; repeat cancel is a no-op');
    const winner = winners[0];
    const winnerBody = attempts[winner.index].body;
    const winnerOrderId = winner.response.payload.id;
    const cancelBody = { ...winnerBody, status: 'cancelled' };

    const cancelResult = await invokeUpdate(winnerOrderId, cancelBody);
    assertStatus(cancelResult, 200, '(d) first cancel');
    assert(
      cancelResult.payload && cancelResult.payload.status === 'cancelled',
      '(d) first cancel must persist the status'
    );
    assert(
      (await getInStock(product.id)) === 1,
      '(d) first cancel must restore inStock to 1'
    );

    const repeatCancel = await invokeUpdate(winnerOrderId, cancelBody);
    assertStatus(repeatCancel, 200, '(d) repeat cancel');
    assert(
      (await getInStock(product.id)) === 1,
      '(d) repeat cancel must not add stock again'
    );
    console.log('✅ (d) passed');

    console.log('\n✅ All order stock scenarios passed');
  } catch (error) {
    console.error('\n❌ verify-order-stock failed:', error.message);
    console.error(error.stack);
    process.exitCode = 1;
  } finally {
    section('Cleanup');
    try {
      if (emails.length > 0) {
        const orders = await prisma.customer_order.findMany({
          where: { email: { in: emails } },
          select: { id: true },
        });
        const orderIds = orders.map((order) => order.id);

        if (orderIds.length > 0) {
          await prisma.customer_order_product.deleteMany({
            where: { customerOrderId: { in: orderIds } },
          });
          await prisma.customer_order.deleteMany({
            where: { id: { in: orderIds } },
          });
        }
      }

      if (product) {
        await prisma.customer_order_product.deleteMany({
          where: { productId: product.id },
        });
        await prisma.product.delete({ where: { id: product.id } });
      }

      if (category) {
        await prisma.category.delete({ where: { id: category.id } });
      }

      if (merchant) {
        await prisma.merchant.delete({ where: { id: merchant.id } });
      }

      console.log('✅ Cleanup complete');
    } catch (cleanupError) {
      console.error('❌ Cleanup failed:', cleanupError.message);
      process.exitCode = 1;
    } finally {
      try {
        await prisma.$disconnect();
      } catch (disconnectError) {
        console.error('❌ Prisma disconnect failed:', disconnectError.message);
        process.exitCode = 1;
      }
    }
  }

  // Controllers own their own PrismaClient instances. Force a clean exit in
  // case one of those connections would otherwise keep the process alive.
  await new Promise((resolve) => setTimeout(resolve, 50));
  process.exit(process.exitCode || 0);
})();
