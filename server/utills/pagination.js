const { AppError } = require("./errorHandler");

const DEFAULT_PAGE = 0;
const DEFAULT_SIZE = 20;

function isMissing(value) {
  return value === undefined || value === null || value === "";
}

function parseIntegerParam(value, name, min, message) {
  if (isMissing(value)) {
    return undefined;
  }

  if (Array.isArray(value)) {
    throw new AppError(message, 400);
  }

  const normalized = typeof value === "string" ? value.trim() : value;

  if (typeof normalized === "string") {
    if (!/^\d+$/.test(normalized)) {
      throw new AppError(message, 400);
    }
  }

  const parsed = Number(normalized);

  if (!Number.isInteger(parsed) || parsed < min) {
    throw new AppError(message, 400);
  }

  return parsed;
}

/**
 * Parse zero-based pagination query parameters.
 * Accepts page and size, with limit as a fallback alias for size.
 */
function parsePagination(query = {}, options = {}) {
  const defaultPage =
    options.defaultPage !== undefined ? options.defaultPage : DEFAULT_PAGE;
  const defaultSize =
    options.defaultSize !== undefined ? options.defaultSize : DEFAULT_SIZE;

  const page =
    parseIntegerParam(
      query.page,
      "page",
      0,
      "page must be a non-negative integer"
    ) ?? defaultPage;

  const rawSize = isMissing(query.size) ? query.limit : query.size;
  const size =
    parseIntegerParam(
      rawSize,
      "size",
      1,
      "size must be a positive integer"
    ) ?? defaultSize;

  return {
    page,
    size,
    skip: page * size,
    take: size,
  };
}

function buildPaginatedResponse(content, totalElements, page, size) {
  const safeContent = Array.isArray(content) ? content : [];
  const safeTotal = Number.isFinite(Number(totalElements))
    ? Math.max(0, Number(totalElements))
    : 0;
  const safePage = Number.isInteger(Number(page)) ? Number(page) : 0;
  const safeSize = Number.isInteger(Number(size)) && Number(size) > 0
    ? Number(size)
    : DEFAULT_SIZE;
  const totalPages = safeTotal > 0 ? Math.ceil(safeTotal / safeSize) : 0;

  return {
    content: safeContent,
    totalElements: safeTotal,
    page: safePage,
    size: safeSize,
    totalPages,
  };
}

module.exports = {
  parsePagination,
  buildPaginatedResponse,
};
