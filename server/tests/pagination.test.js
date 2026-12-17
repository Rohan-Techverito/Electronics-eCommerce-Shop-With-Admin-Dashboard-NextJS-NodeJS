const test = require("node:test");
const assert = require("node:assert/strict");

const {
  parsePagination,
  buildPaginatedResponse,
} = require("../utills/pagination");
const { AppError } = require("../utills/errorHandler");

test("parsePagination uses deterministic defaults for missing values", () => {
  assert.deepEqual(parsePagination({}), {
    page: 0,
    size: 20,
    skip: 0,
    take: 20,
  });
  assert.deepEqual(parsePagination(), {
    page: 0,
    size: 20,
    skip: 0,
    take: 20,
  });
});

test("parsePagination computes skip and take for explicit page and size", () => {
  assert.deepEqual(parsePagination({ page: "2", size: "10" }), {
    page: 2,
    size: 10,
    skip: 20,
    take: 10,
  });
});

test("parsePagination accepts limit as a fallback alias for size", () => {
  assert.deepEqual(parsePagination({ limit: "5" }), {
    page: 0,
    size: 5,
    skip: 0,
    take: 5,
  });
});

test("parsePagination rejects invalid explicit page and size values", () => {
  for (const page of ["-1", "abc", "1.5", "0.2"]) {
    assert.throws(
      () => parsePagination({ page }),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 400 &&
        /page/.test(error.message)
    );
  }

  for (const size of ["0", "-5", "abc", "2.5"]) {
    assert.throws(
      () => parsePagination({ size }),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 400 &&
        /size/.test(error.message)
    );
  }
});

test("buildPaginatedResponse always returns the same envelope shape", () => {
  assert.deepEqual(buildPaginatedResponse([{ id: "p1" }], 21, 0, 20), {
    content: [{ id: "p1" }],
    totalElements: 21,
    page: 0,
    size: 20,
    totalPages: 2,
  });

  assert.deepEqual(buildPaginatedResponse([], 0, 0, 20), {
    content: [],
    totalElements: 0,
    page: 0,
    size: 20,
    totalPages: 0,
  });

  assert.deepEqual(buildPaginatedResponse([], 5, 2, 5), {
    content: [],
    totalElements: 5,
    page: 2,
    size: 5,
    totalPages: 1,
  });
});
