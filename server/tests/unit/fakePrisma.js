// *********************
// Role of the module: In-memory Prisma client fake for the inventory unit tests, so the order
// stock logic can be exercised without a database
// Name of the module: fakePrisma.js
// Call: const fake = createFakePrisma({ products: [{ id: "p1", inStock: 5 }] })
// Output: an object shaped like the subset of Prisma the inventory helpers use, plus a `state`
// object holding the in-memory rows and the recorded calls
// *********************
//
// The inventory helpers (server/services/inventoryService.js) always receive the Prisma
// transaction client as an argument, so this fake can simply be passed in its place.
//
// Not emulated on purpose: transactions/rollback. This fake is not a transaction manager - it just
// records and applies the calls it receives. Anything about commit/rollback is proven by the
// DB-backed check in server/tests/test-order-stock.js instead.

"use strict";

// Deep copy so callers cannot mutate the fake's stored rows by holding on to a result
function clone(value) {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}

// Apply the subset of Prisma's field selection that the fake needs to support
function selectFields(record, select) {
  if (!select) return record;

  const result = {};
  Object.keys(select).forEach((key) => {
    if (select[key]) result[key] = record[key];
  });
  return result;
}

function notFoundError(model, where) {
  const error = new Error(`${model} not found: ${JSON.stringify(where)}`);
  error.code = "P2025";
  return error;
}

// where.id may be a plain string, { in: [...] } or { equals: "..." }
function matchesId(record, whereId) {
  if (whereId === undefined) return true;
  if (typeof whereId === "string") return record.id === whereId;
  if (whereId && Array.isArray(whereId.in)) return whereId.in.includes(record.id);
  if (whereId && typeof whereId.equals === "string") return record.id === whereId.equals;
  return false;
}

// where.status may be a plain string, { in: [...] } or { not: "..." }
function matchesStatus(record, statusFilter) {
  if (statusFilter === undefined) return true;
  if (typeof statusFilter === "string") return record.status === statusFilter;
  if (statusFilter && Array.isArray(statusFilter.in)) {
    return statusFilter.in.includes(record.status);
  }
  if (statusFilter && statusFilter.not !== undefined) {
    return record.status !== statusFilter.not;
  }
  return true;
}

// Apply inStock arithmetic for { increment }, { decrement } or a plain number
function applyStockUpdate(product, data) {
  const stockData = data && data.inStock;
  if (stockData === undefined || stockData === null) return product;

  if (typeof stockData === "number") {
    product.inStock = stockData;
  } else if (typeof stockData.decrement === "number") {
    product.inStock -= stockData.decrement;
  } else if (typeof stockData.increment === "number") {
    product.inStock += stockData.increment;
  } else if (typeof stockData.set === "number") {
    product.inStock = stockData.set;
  }

  return product;
}

function createFakePrisma(seed = {}) {
  const state = {
    // id -> { id, title, inStock }
    products: new Map(),
    // id -> customer_order row
    customerOrders: new Map(),
    // customer_order_product rows
    customerOrderProducts: [],
    calls: {
      productUpdateMany: [],
      productUpdate: [],
      productFindMany: [],
      customerOrderCreate: [],
      customerOrderUpdate: [],
      customerOrderUpdateMany: [],
      customerOrderFindUnique: [],
      customerOrderProductCreate: [],
      customerOrderProductCreateMany: [],
      customerOrderProductFindMany: [],
    },
  };

  (seed.products || []).forEach((product) => {
    state.products.set(product.id, {
      id: product.id,
      title: product.title === undefined ? null : product.title,
      inStock: Number(product.inStock),
    });
  });

  let idCounter = 0;
  const nextId = (prefix) => `${prefix}-${++idCounter}`;

  const product = {
    async updateMany(args = {}) {
      state.calls.productUpdateMany.push(args);

      const where = args.where || {};
      const data = args.data || {};
      const stockFilter = where.inStock || {};

      let count = 0;

      for (const candidate of state.products.values()) {
        if (!matchesId(candidate, where.id)) continue;

        if (typeof stockFilter.gte === "number" && candidate.inStock < stockFilter.gte) continue;
        if (typeof stockFilter.lte === "number" && candidate.inStock > stockFilter.lte) continue;
        if (typeof stockFilter.gt === "number" && candidate.inStock <= stockFilter.gt) continue;
        if (typeof stockFilter.lt === "number" && candidate.inStock >= stockFilter.lt) continue;
        if (typeof stockFilter.equals === "number" && candidate.inStock !== stockFilter.equals) {
          continue;
        }

        applyStockUpdate(candidate, data);
        count += 1;
      }

      return { count };
    },

    async update(args = {}) {
      state.calls.productUpdate.push(args);

      const where = args.where || {};
      const candidate = Array.from(state.products.values()).find((row) =>
        matchesId(row, where.id)
      );

      if (!candidate) throw notFoundError("product", where);

      applyStockUpdate(candidate, args.data || {});
      return clone(candidate);
    },

    async findMany(args = {}) {
      state.calls.productFindMany.push(args);

      const where = args.where || {};
      return Array.from(state.products.values())
        .filter((row) => matchesId(row, where.id))
        .map((row) => selectFields(clone(row), args.select));
    },
  };

  const customerOrder = {
    async create(args = {}) {
      state.calls.customerOrderCreate.push(args);

      const data = Object.assign({}, args.data || {});
      const order = Object.assign({ status: "pending" }, data, {
        id: data.id || nextId("order"),
      });

      state.customerOrders.set(order.id, order);
      return clone(order);
    },

    async update(args = {}) {
      state.calls.customerOrderUpdate.push(args);

      const where = args.where || {};
      const order = state.customerOrders.get(where.id);
      if (!order) throw notFoundError("customer_order", where);

      Object.assign(order, args.data || {});
      return clone(order);
    },

    async updateMany(args = {}) {
      state.calls.customerOrderUpdateMany.push(args);

      const where = args.where || {};
      const order = state.customerOrders.get(where.id);

      let count = 0;
      if (order && matchesStatus(order, where.status)) {
        Object.assign(order, args.data || {});
        count = 1;
      }

      return { count };
    },

    async findUnique(args = {}) {
      state.calls.customerOrderFindUnique.push(args);

      const order = state.customerOrders.get((args.where || {}).id);
      return order ? selectFields(clone(order), args.select) : null;
    },
  };

  const customerOrderProduct = {
    async create(args = {}) {
      state.calls.customerOrderProductCreate.push(args);

      const data = Object.assign({}, args.data || {});
      const item = Object.assign({}, data, { id: data.id || nextId("order-product") });

      state.customerOrderProducts.push(item);
      return clone(item);
    },

    async createMany(args = {}) {
      state.calls.customerOrderProductCreateMany.push(args);

      const rows = Array.isArray(args.data) ? args.data : [args.data].filter(Boolean);

      rows.forEach((row) => {
        state.customerOrderProducts.push(
          Object.assign({}, row, { id: row.id || nextId("order-product") })
        );
      });

      return { count: rows.length };
    },

    async findMany(args = {}) {
      state.calls.customerOrderProductFindMany.push(args);

      const where = args.where || {};
      const rows = state.customerOrderProducts.filter((row) => {
        const filter = where.customerOrderId;
        if (filter === undefined) return true;
        if (typeof filter === "string") return row.customerOrderId === filter;
        if (filter && Array.isArray(filter.in)) return filter.in.includes(row.customerOrderId);
        return false;
      });

      return rows.map((row) => selectFields(clone(row), args.select));
    },
  };

  return {
    product,
    customer_order: customerOrder,
    customer_order_product: customerOrderProduct,
    state,
  };
}

module.exports = { createFakePrisma };
