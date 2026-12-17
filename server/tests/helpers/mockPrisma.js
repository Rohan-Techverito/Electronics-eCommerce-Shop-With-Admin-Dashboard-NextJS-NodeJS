const path = require("path");

const dbPath = path.resolve(__dirname, "../../utills/db.js");

function applyDefaultStubs(prisma) {
  prisma.product.findMany = async () => [];
  prisma.product.count = async () => 0;
  prisma.product.findUnique = async () => null;
  prisma.product.create = async ({ data }) => ({ id: "product-1", ...data });
  prisma.product.update = async ({ where, data }) => ({
    id: where.id,
    ...data,
  });
  prisma.product.delete = async ({ where }) => ({ id: where.id });

  prisma.image.findMany = async () => [];
  prisma.image.findFirst = async () => null;
  prisma.image.create = async ({ data }) => ({ imageID: "image-1", ...data });
  prisma.image.update = async ({ where, data }) => ({
    imageID: where.imageID,
    ...data,
  });
  prisma.image.deleteMany = async () => ({ count: 0 });

  prisma.customer_order_product.findMany = async () => [];
}

function createMockPrisma() {
  const prisma = {
    product: {},
    image: {},
    customer_order_product: {},
    $disconnect: async () => {},
  };
  applyDefaultStubs(prisma);
  return prisma;
}

function resetMockPrisma(prisma) {
  applyDefaultStubs(prisma);
  return prisma;
}

function preloadMockPrisma(prisma = createMockPrisma()) {
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: prisma,
    children: [],
    paths: [],
  };
  return prisma;
}

module.exports = {
  createMockPrisma,
  resetMockPrisma,
  preloadMockPrisma,
};
