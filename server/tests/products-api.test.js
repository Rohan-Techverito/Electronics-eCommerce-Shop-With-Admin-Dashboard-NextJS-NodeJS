const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const {
  preloadMockPrisma,
  resetMockPrisma,
} = require("./helpers/mockPrisma");

// Must be preloaded before controllers are required.
const prisma = preloadMockPrisma();

const { handleServerError } = require("../utills/errorHandler");
const productsRouter = require("../routes/products");
const slugRouter = require("../routes/slugs");
const searchRouter = require("../routes/search");
const productImagesRouter = require("../routes/productImages");
const productsController = require("../controllers/products");
const searchController = require("../controllers/search");

const app = express();
app.use(express.json());
app.use("/api/products", productsRouter);
app.use("/api/slugs", slugRouter);
app.use("/api/search", searchRouter);
app.use("/api/images", productImagesRouter);
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});
app.use((err, req, res, next) => {
  handleServerError(err, res, `${req.method} ${req.path}`);
});

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  resetMockPrisma(prisma);
});

const sampleProduct = {
  id: "product-1",
  slug: "sample-product",
  title: "Sample product",
  price: 100,
};

const sampleImage = {
  imageID: "image-1",
  productID: "product-1",
  image: "sample.jpg",
};

test("products searchProducts is the same implementation as search controller", () => {
  assert.equal(productsController.searchProducts, searchController.searchProducts);
});

test("GET /api/products returns paginated envelope with default page and size", async () => {
  let capturedQuery;
  prisma.product.findMany = async (query) => {
    capturedQuery = query;
    return [sampleProduct];
  };
  prisma.product.count = async () => 42;

  const res = await fetch(`${baseUrl}/api/products`);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    content: [sampleProduct],
    totalElements: 42,
    page: 0,
    size: 20,
    totalPages: 3,
  });
  assert.equal(capturedQuery.skip, 0);
  assert.equal(capturedQuery.take, 20);
  assert.deepEqual(capturedQuery.where, {});
  assert.deepEqual(capturedQuery.orderBy, {});
  assert.deepEqual(capturedQuery.include, {
    category: { select: { name: true } },
  });
});

test("GET /api/products applies filter and sort whitelists and pagination", async () => {
  let capturedQuery;
  let capturedCountWhere;
  prisma.product.findMany = async (query) => {
    capturedQuery = query;
    return [sampleProduct];
  };
  prisma.product.count = async ({ where }) => {
    capturedCountWhere = where;
    return 11;
  };

  const res = await fetch(
    `${baseUrl}/api/products?filters[price][$lte]=100&filters[category][$equals]=Laptops&sort=lowPrice&page=1&size=5`
  );
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    content: [sampleProduct],
    totalElements: 11,
    page: 1,
    size: 5,
    totalPages: 3,
  });
  assert.deepEqual(capturedQuery.where, {
    price: { lte: 100 },
    category: { name: { equals: "Laptops" } },
  });
  assert.deepEqual(capturedCountWhere, capturedQuery.where);
  assert.deepEqual(capturedQuery.orderBy, { price: "asc" });
  assert.equal(capturedQuery.skip, 5);
  assert.equal(capturedQuery.take, 5);
});

test("GET /api/products ignores unknown filter types and sort values", async () => {
  let capturedQuery;
  prisma.product.findMany = async (query) => {
    capturedQuery = query;
    return [];
  };

  const res = await fetch(
    `${baseUrl}/api/products?filters[unknown][$lte]=1&sort=dropTable`
  );

  assert.equal(res.status, 200);
  assert.deepEqual(capturedQuery.where, {});
  assert.deepEqual(capturedQuery.orderBy, {});
});

test("GET /api/products?mode=admin uses the same paginated envelope", async () => {
  let capturedQuery;
  let capturedCountWhere;
  prisma.product.findMany = async (query) => {
    capturedQuery = query;
    return [sampleProduct];
  };
  prisma.product.count = async ({ where }) => {
    capturedCountWhere = where;
    return 5;
  };

  const res = await fetch(
    `${baseUrl}/api/products?mode=admin&page=1&size=2`
  );
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    content: [sampleProduct],
    totalElements: 5,
    page: 1,
    size: 2,
    totalPages: 3,
  });
  assert.equal(capturedQuery.skip, 2);
  assert.equal(capturedQuery.take, 2);
  assert.deepEqual(capturedQuery.where, {});
  assert.deepEqual(capturedCountWhere, {});
});

test("GET /api/products rejects invalid explicit pagination values", async () => {
  const invalidPage = await fetch(`${baseUrl}/api/products?page=-1`);
  const invalidPageBody = await invalidPage.json();
  assert.equal(invalidPage.status, 400);
  assert.match(invalidPageBody.error, /page/);
  assert.equal(typeof invalidPageBody.timestamp, "string");

  const invalidSize = await fetch(`${baseUrl}/api/products?size=0`);
  const invalidSizeBody = await invalidSize.json();
  assert.equal(invalidSize.status, 400);
  assert.match(invalidSizeBody.error, /size/);
  assert.equal(typeof invalidSizeBody.timestamp, "string");
});

test("POST /api/products creates a product and validates required fields", async () => {
  prisma.product.create = async ({ data }) => ({ id: "new-product", ...data });

  const res = await fetch(`${baseUrl}/api/products`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      merchantId: "merchant-1",
      slug: "new-product",
      title: "New product",
      mainImage: "new.jpg",
      price: 250,
      description: "New description",
      manufacturer: "Maker",
      categoryId: "category-1",
      inStock: 1,
    }),
  });
  const body = await res.json();

  assert.equal(res.status, 201);
  assert.equal(body.id, "new-product");
  assert.equal(body.title, "New product");

  const badRes = await fetch(`${baseUrl}/api/products`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Missing fields" }),
  });
  const badBody = await badRes.json();

  assert.equal(badRes.status, 400);
  assert.equal(badBody.error, "Missing required field: merchantId");
  assert.equal(typeof badBody.timestamp, "string");
});

test("GET /api/products/:id returns product or standard 404", async () => {
  prisma.product.findUnique = async () => sampleProduct;

  const okRes = await fetch(`${baseUrl}/api/products/product-1`);
  const okBody = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.deepEqual(okBody, sampleProduct);

  prisma.product.findUnique = async () => null;
  const missingRes = await fetch(`${baseUrl}/api/products/missing`);
  const missingBody = await missingRes.json();

  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Product not found");
  assert.equal(typeof missingBody.timestamp, "string");
});

test("PUT /api/products/:id updates product or returns standard 404", async () => {
  prisma.product.findUnique = async () => sampleProduct;
  prisma.product.update = async ({ where, data }) => ({
    id: where.id,
    ...data,
  });

  const okRes = await fetch(`${baseUrl}/api/products/product-1`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Updated product", price: 150 }),
  });
  const okBody = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.equal(okBody.title, "Updated product");
  assert.equal(okBody.price, 150);

  prisma.product.findUnique = async () => null;
  const missingRes = await fetch(`${baseUrl}/api/products/missing`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Updated product" }),
  });
  const missingBody = await missingRes.json();

  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Product not found");
  assert.equal(typeof missingBody.timestamp, "string");
});

test("DELETE /api/products/:id deletes product, handles 404 and foreign key conflicts", async () => {
  prisma.product.findUnique = async () => sampleProduct;
  prisma.product.delete = async () => sampleProduct;

  const okRes = await fetch(`${baseUrl}/api/products/product-1`, {
    method: "DELETE",
  });
  assert.equal(okRes.status, 204);

  prisma.product.findUnique = async () => null;
  const missingRes = await fetch(`${baseUrl}/api/products/missing`, {
    method: "DELETE",
  });
  const missingBody = await missingRes.json();
  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Product not found");
  assert.equal(typeof missingBody.timestamp, "string");

  prisma.product.findUnique = async () => sampleProduct;
  prisma.customer_order_product.findMany = async () => [{ id: "order-item" }];
  const conflictRes = await fetch(`${baseUrl}/api/products/product-1`, {
    method: "DELETE",
  });
  const conflictBody = await conflictRes.json();
  assert.equal(conflictRes.status, 400);
  assert.equal(
    conflictBody.error,
    "Cannot delete product because of foreign key constraint"
  );
  assert.equal(typeof conflictBody.timestamp, "string");
});

test("GET /api/slugs/:slug returns product or standard 404", async () => {
  prisma.product.findUnique = async () => sampleProduct;

  const okRes = await fetch(`${baseUrl}/api/slugs/sample-product`);
  const okBody = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.deepEqual(okBody, sampleProduct);

  prisma.product.findUnique = async () => null;
  const missingRes = await fetch(`${baseUrl}/api/slugs/missing-slug`);
  const missingBody = await missingRes.json();
  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Product not found");
  assert.equal(typeof missingBody.timestamp, "string");
});

test("GET /api/search requires query and returns paginated results", async () => {
  const missingQueryRes = await fetch(`${baseUrl}/api/search`);
  const missingQueryBody = await missingQueryRes.json();
  assert.equal(missingQueryRes.status, 400);
  assert.equal(missingQueryBody.error, "Query parameter is required");
  assert.equal(typeof missingQueryBody.timestamp, "string");

  let capturedQuery;
  let capturedCountWhere;
  prisma.product.findMany = async (query) => {
    capturedQuery = query;
    return [sampleProduct];
  };
  prisma.product.count = async ({ where }) => {
    capturedCountWhere = where;
    return 3;
  };

  const res = await fetch(
    `${baseUrl}/api/search?query=phone&page=1&size=1`
  );
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    content: [sampleProduct],
    totalElements: 3,
    page: 1,
    size: 1,
    totalPages: 3,
  });
  assert.equal(capturedQuery.skip, 1);
  assert.equal(capturedQuery.take, 1);
  assert.deepEqual(capturedCountWhere, capturedQuery.where);
  assert.deepEqual(capturedQuery.where, {
    OR: [
      { title: { contains: "phone" } },
      { description: { contains: "phone" } },
    ],
  });
});

test("GET /api/search rejects invalid explicit pagination values", async () => {
  const res = await fetch(`${baseUrl}/api/search?query=phone&size=abc`);
  const body = await res.json();

  assert.equal(res.status, 400);
  assert.match(body.error, /size/);
  assert.equal(typeof body.timestamp, "string");
});

test("GET /api/images/:id returns images, empty array, or 404 for missing product", async () => {
  prisma.product.findUnique = async () => sampleProduct;
  prisma.image.findMany = async () => [];

  const emptyRes = await fetch(`${baseUrl}/api/images/product-1`);
  const emptyBody = await emptyRes.json();
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(emptyBody, []);

  prisma.image.findMany = async () => [sampleImage];
  const okRes = await fetch(`${baseUrl}/api/images/product-1`);
  const okBody = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.deepEqual(okBody, [sampleImage]);

  prisma.product.findUnique = async () => null;
  const missingRes = await fetch(`${baseUrl}/api/images/missing`);
  const missingBody = await missingRes.json();
  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Product not found");
  assert.equal(typeof missingBody.timestamp, "string");
});

test("POST /api/images validates parent product and creates images", async () => {
  prisma.product.findUnique = async () => null;
  const missingProductRes = await fetch(`${baseUrl}/api/images`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productID: "missing", image: "sample.jpg" }),
  });
  const missingProductBody = await missingProductRes.json();
  assert.equal(missingProductRes.status, 404);
  assert.equal(missingProductBody.error, "Product not found");
  assert.equal(typeof missingProductBody.timestamp, "string");

  const missingFieldRes = await fetch(`${baseUrl}/api/images`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: "sample.jpg" }),
  });
  const missingFieldBody = await missingFieldRes.json();
  assert.equal(missingFieldRes.status, 400);
  assert.match(missingFieldBody.error, /productID/);

  prisma.product.findUnique = async () => sampleProduct;
  prisma.image.create = async ({ data }) => ({ imageID: "image-2", ...data });

  const okRes = await fetch(`${baseUrl}/api/images`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productID: "product-1", image: "sample.jpg" }),
  });
  const okBody = await okRes.json();
  assert.equal(okRes.status, 201);
  assert.equal(okBody.imageID, "image-2");
  assert.equal(okBody.productID, "product-1");
});

test("PUT /api/images/:id returns standard 404 for missing image and updates existing", async () => {
  prisma.image.findFirst = async () => null;

  const missingRes = await fetch(`${baseUrl}/api/images/product-1`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productID: "product-1", image: "updated.jpg" }),
  });
  const missingBody = await missingRes.json();
  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Image not found");
  assert.equal(typeof missingBody.timestamp, "string");

  prisma.image.findFirst = async () => sampleImage;
  prisma.image.update = async ({ where, data }) => ({
    imageID: where.imageID,
    ...data,
  });

  const okRes = await fetch(`${baseUrl}/api/images/product-1`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productID: "product-1", image: "updated.jpg" }),
  });
  const okBody = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.equal(okBody.imageID, "image-1");
  assert.equal(okBody.image, "updated.jpg");
});

test("DELETE /api/images/:id returns standard 404 when no images exist and deletes otherwise", async () => {
  prisma.image.findMany = async () => [];

  const missingRes = await fetch(`${baseUrl}/api/images/product-1`, {
    method: "DELETE",
  });
  const missingBody = await missingRes.json();
  assert.equal(missingRes.status, 404);
  assert.equal(missingBody.error, "Image not found");
  assert.equal(typeof missingBody.timestamp, "string");

  prisma.image.findMany = async () => [sampleImage];
  prisma.image.deleteMany = async () => ({ count: 1 });

  const okRes = await fetch(`${baseUrl}/api/images/product-1`, {
    method: "DELETE",
  });
  assert.equal(okRes.status, 204);
});
