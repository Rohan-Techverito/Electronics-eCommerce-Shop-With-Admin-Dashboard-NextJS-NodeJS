const prisma = require("../utills/db");
const { asyncHandler, AppError } = require("../utills/errorHandler");
const {
  parsePagination,
  buildPaginatedResponse,
} = require("../utills/pagination");

const searchProducts = asyncHandler(async (request, response) => {
  const { query } = request.query;

  if (!query) {
    throw new AppError("Query parameter is required", 400);
  }

  const { page, size, skip, take } = parsePagination(request.query);

  const where = {
    OR: [
      {
        title: {
          contains: query,
        },
      },
      {
        description: {
          contains: query,
        },
      },
    ],
  };

  const [products, totalElements] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take,
    }),
    prisma.product.count({ where }),
  ]);

  return response.json(
    buildPaginatedResponse(products, totalElements, page, size)
  );
});

module.exports = { searchProducts };
