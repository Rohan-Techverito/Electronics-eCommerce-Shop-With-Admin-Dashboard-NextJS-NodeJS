const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { asyncHandler, AppError } = require("../utills/errorHandler");
const {
  StockConflictError,
  decrementStock,
  restoreStock,
} = require("../utills/stock");

function parsePositiveInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  return null;
}

async function buildStockConflictResponse(productId, requestedQuantity) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, title: true, inStock: true },
  });

  const unavailableProducts = [
    {
      productId,
      title: product?.title || productId,
      requested: requestedQuantity,
      available: product ? product.inStock : 0,
    },
  ];

  return {
    error: "Insufficient stock",
    details: `Insufficient stock for: ${unavailableProducts[0].title} (requested ${requestedQuantity}, available ${unavailableProducts[0].available})`,
    unavailableProducts,
  };
}

const createOrderProduct = asyncHandler(async (request, response) => {
  const { customerOrderId, productId, quantity } = request.body;
  
  // Validate required fields
  if (!customerOrderId) {
    throw new AppError("Customer order ID is required", 400);
  }
  if (!productId) {
    throw new AppError("Product ID is required", 400);
  }
  const parsedQuantity = parsePositiveInteger(quantity);
  if (parsedQuantity === null) {
    throw new AppError("Valid quantity is required", 400);
  }

  // Verify that the customer order exists
  const existingOrder = await prisma.customer_order.findUnique({
    where: { id: customerOrderId }
  });

  if (!existingOrder) {
    throw new AppError("Customer order not found", 404);
  }

  // Verify that the product exists
  const existingProduct = await prisma.product.findUnique({
    where: { id: productId }
  });

  if (!existingProduct) {
    throw new AppError("Product not found", 404);
  }

  try {
    // Reserve stock and create the line in one transaction so a shortage
    // leaves no customer_order_product row behind.
    const orderProduct = await prisma.$transaction(async (tx) => {
      await decrementStock(tx, [{ productId, quantity: parsedQuantity }]);

      return tx.customer_order_product.create({
        data: {
          customerOrderId: customerOrderId,
          productId: productId,
          quantity: parsedQuantity
        }
      });
    });

    return response.status(201).json(orderProduct);
  } catch (error) {
    if (error instanceof StockConflictError) {
      return response
        .status(409)
        .json(await buildStockConflictResponse(productId, parsedQuantity));
    }

    throw error;
  }
});

const updateProductOrder = asyncHandler(async (request, response) => {
  const { id } = request.params;
  const { customerOrderId, productId, quantity } = request.body;

  if (!id) {
    throw new AppError("Order product ID is required", 400);
  }

  const existingOrder = await prisma.customer_order_product.findUnique({
    where: {
      id: id
    }
  });

  if (!existingOrder) {
    throw new AppError("Order product not found", 404);
  }

  // Validate quantity if provided
  let parsedQuantity = null;
  if (quantity !== undefined) {
    parsedQuantity = parsePositiveInteger(quantity);
    if (parsedQuantity === null) {
      throw new AppError("Quantity must be greater than 0", 400);
    }
  }

  const nextCustomerOrderId = customerOrderId || existingOrder.customerOrderId;
  const nextProductId = productId
    ? String(productId).trim()
    : existingOrder.productId;
  const nextQuantity =
    parsedQuantity !== null ? parsedQuantity : existingOrder.quantity;

  let reservationLines = [];

  try {
    const updatedOrder = await prisma.$transaction(async (tx) => {
      if (nextProductId === existingOrder.productId) {
        const delta = nextQuantity - existingOrder.quantity;

        if (delta > 0) {
          reservationLines = [{ productId: nextProductId, quantity: delta }];
          await decrementStock(tx, reservationLines);
        } else if (delta < 0) {
          await restoreStock(tx, [
            { productId: nextProductId, quantity: Math.abs(delta) },
          ]);
        }
      } else {
        // Apply the new reservation first. If it fails the whole transaction
        // (including the old reservation restore) rolls back.
        reservationLines = [
          { productId: nextProductId, quantity: nextQuantity },
        ];
        await decrementStock(tx, reservationLines);
        await restoreStock(tx, [
          { productId: existingOrder.productId, quantity: existingOrder.quantity },
        ]);
      }

      return tx.customer_order_product.update({
        where: {
          id: existingOrder.id
        },
        data: {
          customerOrderId: nextCustomerOrderId,
          productId: nextProductId,
          quantity: nextQuantity
        }
      });
    });

    return response.json(updatedOrder);
  } catch (error) {
    if (error instanceof StockConflictError) {
      return response
        .status(409)
        .json(await buildStockConflictResponse(nextProductId, nextQuantity));
    }

    throw error;
  }
});

const deleteProductOrder = asyncHandler(async (request, response) => {
  const { id } = request.params;

  if (!id) {
    throw new AppError("Order product ID is required", 400);
  }

  const existingOrder = await prisma.customer_order_product.findUnique({
    where: { id }
  });

  if (!existingOrder) {
    throw new AppError("Order product not found", 404);
  }

  await prisma.customer_order_product.deleteMany({
    where: {
      customerOrderId: id
    }
  });
  return response.status(204).send();
});

const getProductOrder = asyncHandler(async (request, response) => {
  const { id } = request.params;

  if (!id) {
    throw new AppError("Order ID is required", 400);
  }

  const order = await prisma.customer_order_product.findMany({
    where: {
      customerOrderId: id
    },
    include: {
      product: true
    }
  });
  
  if (!order || order.length === 0) {
    throw new AppError("Order not found", 404);
  }
  
  return response.status(200).json(order);
});

const getAllProductOrders = asyncHandler(async (request, response) => {
  const productOrders = await prisma.customer_order_product.findMany({
    select: {
      productId: true,
      quantity: true,
      customerOrder: {
        select: {
          id: true,
          name: true,
          lastname: true,
          phone: true,
          email: true,
          company: true,
          adress: true,
          apartment: true,
          postalCode: true,
          dateTime: true,
          status: true,
          total: true
        }
      }
    }
  });

  const ordersMap = new Map();

  for (const order of productOrders) {
    const { customerOrder, productId, quantity } = order;
    const { id, ...orderDetails } = customerOrder;

    const product = await prisma.product.findUnique({
      where: {
        id: productId
      },
      select: {
        id: true,
        title: true,
        mainImage: true,
        price: true,
        slug: true
      }
    });

    if (ordersMap.has(id)) {
      ordersMap.get(id).products.push({ ...product, quantity });
    } else {
      ordersMap.set(id, {
        customerOrderId: id,
        customerOrder: orderDetails,
        products: [{ ...product, quantity }]
      });
    }
  }

  const groupedOrders = Array.from(ordersMap.values());

  return response.json(groupedOrders);
});

module.exports = { 
  createOrderProduct, 
  updateProductOrder, 
  deleteProductOrder, 
  getProductOrder,
  getAllProductOrders
};
