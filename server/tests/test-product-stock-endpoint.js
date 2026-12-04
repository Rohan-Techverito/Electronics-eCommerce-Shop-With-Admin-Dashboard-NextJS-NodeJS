/* eslint-disable no-console */
// Product Stock Endpoint Test
// Endpoint: GET /api/product-stock?ids=<comma separated product ids>

const assert = require("assert");

const API_BASE_URL = process.env.API_BASE_URL || "http://127.0.0.1:3001";

// A syntactically valid uuid that is guaranteed not to exist in the database
const UNKNOWN_PRODUCT_ID = "00000000-0000-0000-0000-000000000000";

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

async function fetchJson(url) {
  const res = await fetch(url);
  const text = await res.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = { raw: text };
  }
  return { res, payload };
}

async function getExistingProduct() {
  section("Reading products through the API");
  const { res, payload } = await fetchJson(`${API_BASE_URL}/api/products`);
  assert(res.status === 200, `Expected 200 from /api/products, got ${res.status}`);

  const products = Array.isArray(payload) ? payload : [];
  logStep("GET /api/products", "200 with a list", `count=${products.length}`);

  const product = products.find((item) => item && item.id);
  if (!product) {
    console.log("⚠️  No products found in the database - skipping the known id check");
    return null;
  }

  return product;
}

async function testKnownAndUnknownIds(product) {
  section("GET /api/product-stock?ids=<known>,<unknown>");

  const url = `${API_BASE_URL}/api/product-stock?ids=${encodeURIComponent(
    [product.id, UNKNOWN_PRODUCT_ID].join(",")
  )}`;
  const { res, payload } = await fetchJson(url);

  logStep(
    "Stock levels",
    "200 with { items: [...] } containing only the known product",
    `${res.status} ${JSON.stringify(payload).slice(0, 300)}`
  );

  assert(res.status === 200, `Expected 200, got ${res.status}`);
  assert(Array.isArray(payload.items), "Expected an items array");

  const knownItem = payload.items.find((item) => item.id === product.id);
  assert(knownItem, "Expected the known product in the response");
  assert.strictEqual(
    knownItem.inStock,
    product.inStock,
    "Expected the known product's inStock to match the products list"
  );

  const unknownItem = payload.items.find(
    (item) => item.id === UNKNOWN_PRODUCT_ID
  );
  assert(!unknownItem, "Expected the unknown product id to be omitted");
}

async function testEmptyIds() {
  section("GET /api/product-stock (no ids)");

  const { res, payload } = await fetchJson(`${API_BASE_URL}/api/product-stock`);

  logStep(
    "Stock levels",
    "200 with { items: [] }",
    `${res.status} ${JSON.stringify(payload).slice(0, 300)}`
  );

  assert(res.status === 200, `Expected 200, got ${res.status}`);
  assert(Array.isArray(payload.items), "Expected an items array");
  assert.strictEqual(payload.items.length, 0, "Expected an empty items array");
}

async function main() {
  const product = await getExistingProduct();

  if (product) {
    await testKnownAndUnknownIds(product);
  }

  await testEmptyIds();

  console.log("\n✅ Product stock endpoint test completed successfully!");
}

main().catch((err) => {
  console.error(
    "\n❌ Critical failure:",
    err && err.message ? err.message : err
  );
  console.error("Stack:", err?.stack);
  process.exitCode = 1;
});
