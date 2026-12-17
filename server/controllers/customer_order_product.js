const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { asyncHandler, AppError } = require("../utills/errorHandler");

const createOrderProduct = asyncHandler(async (request, response) => {
  const { customerOrderId, productId, quantity } = request.body;
  
  // Validate required fields
  if (!customerOrderId) {
    throw new AppError("Customer order ID is required", 400);
  }
  if (!productId) {
    throw new AppError("Product ID is required", 400);
  }
  if (!quantity || quantity <= 0) {
    throw new AppError("Valid quantity is required", 400);
  }

  const requestedQuantity = parseInt(quantity, 10);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0) {
    throw new AppError("Valid quantity is required", 400);
  }

  const orderProduct = await prisma.$transaction(async (tx) => {
    // Verify that the customer order exists
    const existingOrder = await tx.customer_order.findUnique({
      where: { id: customerOrderId }
    });

    if (!existingOrder) {
      throw new AppError("Customer order not found", 404);
    }

    // Lock the product row so concurrent requests cannot both pass stale stock checks
    await tx.$queryRaw`SELECT id FROM Product WHERE id = ${productId} FOR UPDATE`;

    // Verify that the product exists and is in stock
    const existingProduct = await tx.product.findUnique({
      where: { id: productId }
    });

    if (!existingProduct) {
      throw new AppError("Product not found", 404);
    }

    if (!existingProduct.inStock || existingProduct.inStock <= 0) {
      throw new AppError(
        `Product "${existingProduct.title}" is out of stock`,
        400
      );
    }

    // Account for any quantity already ordered for this order and product
    const existingOrderProducts = await tx.customer_order_product.findMany({
      where: { customerOrderId, productId }
    });
    const alreadyOrderedQuantity = existingOrderProducts.reduce(
      (total, row) => total + (row.quantity || 0),
      0
    );
    const remainingStock = existingProduct.inStock - alreadyOrderedQuantity;

    if (requestedQuantity > remainingStock) {
      throw new AppError(
        `Only ${Math.max(remainingStock, 0)} available in stock for product "${existingProduct.title}"`,
        400
      );
    }

    // Create the order product
    return tx.customer_order_product.create({
      data: {
        customerOrderId: customerOrderId,
        productId: productId,
        quantity: requestedQuantity
      }
    });
  });

  return response.status(201).json(orderProduct);
});

const updateProductOrder = asyncHandler(async (request, response) => {
  const { id } = request.params;
  const { customerOrderId, productId, quantity } = request.body;

  if (!id) {
    throw new AppError("Order product ID is required", 400);
  }

  // Validate quantity if provided
  if (quantity !== undefined && quantity <= 0) {
    throw new AppError("Quantity must be greater than 0", 400);
  }

  const updatedOrder = await prisma.$transaction(async (tx) => {
    const existingOrder = await tx.customer_order_product.findUnique({
      where: {
        id: id
      }
    });

    if (!existingOrder) {
      throw new AppError("Order product not found", 404);
    }

    const nextCustomerOrderId = customerOrderId || existingOrder.customerOrderId;
    const nextProductId = productId || existingOrder.productId;
    const nextQuantity =
      quantity !== undefined
        ? parseInt(quantity, 10)
        : existingOrder.quantity;

    // Apply the same stock validation when a new quantity is supplied
    if (quantity !== undefined) {
      if (!Number.isInteger(nextQuantity) || nextQuantity <= 0) {
        throw new AppError("Quantity must be greater than 0", 400);
      }

      await tx.$queryRaw`SELECT id FROM Product WHERE id = ${nextProductId} FOR UPDATE`;

      const product = await tx.product.findUnique({
        where: { id: nextProductId }
      });

      if (!product) {
        throw new AppError("Product not found", 404);
      }

      if (!product.inStock || product.inStock <= 0) {
        throw new AppError(`Product "${product.title}" is out of stock`, 400);
      }

      const otherOrderProducts = await tx.customer_order_product.findMany({
        where: {
          customerOrderId: nextCustomerOrderId,
          productId: nextProductId,
          id: { not: existingOrder.id }
        }
      });
      const alreadyOrderedQuantity = otherOrderProducts.reduce(
        (total, row) => total + (row.quantity || 0),
        0
      );
      const remainingStock = product.inStock - alreadyOrderedQuantity;

      if (nextQuantity > remainingStock) {
        throw new AppError(
          `Only ${Math.max(remainingStock, 0)} available in stock for product "${product.title}"`,
          400
        );
      }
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