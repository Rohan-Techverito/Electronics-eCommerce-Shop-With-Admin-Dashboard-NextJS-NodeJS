const express = require("express");

const router = express.Router();

const prisma = require("../utills/db");

// Reads the ids query parameter, which can either be a comma separated string
// (?ids=a,b) or repeated (?ids=a&ids=b), and returns a de-duplicated list
function parseIds(rawIds) {
  if (Array.isArray(rawIds)) {
    const flattened = [];
    rawIds.forEach((value) => {
      parseIds(value).forEach((id) => flattened.push(id));
    });
    return [...new Set(flattened)];
  }

  if (typeof rawIds !== "string") {
    return [];
  }

  return [
    ...new Set(
      rawIds
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
    ),
  ];
}

// Method for reading current stock levels of products
// Ids without a matching product are left out of the response so callers can
// tell "product not found" apart from "no stock left"
const getStockLevels = async (request, response) => {
  try {
    const ids = parseIds(request.query.ids);

    if (ids.length === 0) {
      return response.status(200).json({ items: [] });
    }

    const products = await prisma.product.findMany({
      where: {
        id: {
          in: ids,
        },
      },
      select: {
        id: true,
        inStock: true,
      },
    });

    return response.status(200).json({ items: products });
  } catch (error) {
    console.error("Error while reading product stock levels:", error);
    return response.status(500).json({ error: "Failed to read stock levels" });
  }
};

router.route("/").get(getStockLevels);

module.exports = router;
