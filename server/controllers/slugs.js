const prisma = require("../utills/db"); // ✅ Use shared connection
const { asyncHandler, AppError, notFoundError } = require("../utills/errorHandler");

const getProductBySlug = asyncHandler(async (request, response) => {
  const { slug } = request.params;

  if (!slug) {
    throw new AppError("Product slug is required", 400);
  }

  const product = await prisma.product.findUnique({
    where: {
      slug: slug,
    },
    include: {
      category: true,
    },
  });

  if (!product) {
    throw notFoundError("Product");
  }

  return response.status(200).json(product);
});

module.exports = { getProductBySlug };
