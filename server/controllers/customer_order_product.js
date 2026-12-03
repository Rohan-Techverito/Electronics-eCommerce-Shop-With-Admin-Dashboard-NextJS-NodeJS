const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { asyncHandler, AppError } = require("../utills/errorHandler");
const {
  StockConflictError,
  normalizeLineItems,
  reserveStock,
  releaseStock,
  withTransactionRetry,
} = require("../utills/inventory");

const TRANSACTION_OPTIONS = { timeout: 10000, maxWait: 10000 };

function stockConflictAppError(error) {
  const names = (error.unavailableProducts || [])
    .map((product) => `${product.title} (requested ${product.requested}, available ${product.available})`)
    .join('; ');

  return new AppError(
    `Insufficient stock for: ${names || 'the requested product'}`,
    409
  );
}

function toLineItems(orderProducts) {
  return normalizeLineItems(
    orderProducts.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
    }))
  );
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
  if (!quantity || quantity <= 0) {
    throw new AppError("Valid quantity is required", 400);
  }

  let lineItems;
  try {
    lineItems = normalizeLineItems([{ productId, quantity }]);
  } catch (lineItemError) {
    throw new AppError(lineItemError.message, 400);
  }

  try {
    const orderProduct = await withTransactionRetry(
      () => prisma.$transaction(async (tx) => {
        // Verify that the customer order exists and can still take stock.
        const existingOrder = await tx.customer_order.findUnique({
          where: { id: customerOrderId }
        });

        if (!existingOrder) {
          throw new AppError("Customer order not found", 404);
        }

        if (existingOrder.status === 'cancelled') {
          throw new AppError("Cannot add products to a cancelled order", 400);
        }

        // Verify that the product exists.
        const existingProduct = await tx.product.findUnique({
          where: { id: productId }
        });

        if (!existingProduct) {
          throw new AppError("Product not found", 404);
        }

        await reserveStock(tx, lineItems);

        return tx.customer_order_product.create({
          data: {
            customerOrderId: customerOrderId,
            productId: lineItems[0].productId,
            quantity: lineItems[0].quantity
          }
        });
      }, TRANSACTION_OPTIONS),
      { maxAttempts: 3 }
    );

    return response.status(201).json(orderProduct);
  } catch (error) {
    if (error instanceof StockConflictError) {
      throw stockConflictAppError(error);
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

  try {
    const updatedOrder = await withTransactionRetry(
      () => prisma.$transaction(async (tx) => {
        const existingOrder = await tx.customer_order_product.findUnique({
          where: {
            id: id
          }
        });

        if (!existingOrder) {
          throw new AppError("Order product not found", 404);
        }

        let lineItems;
        try {
          lineItems = normalizeLineItems([{
            productId: productId || existingOrder.productId,
            quantity: quantity !== undefined ? quantity : existingOrder.quantity
          }]);
        } catch (lineItemError) {
          throw new AppError(lineItemError.message, 400);
        }

        const nextLine = lineItems[0];
        const nextCustomerOrderId = customerOrderId || existingOrder.customerOrderId;

        const previousParentOrder = await tx.customer_order.findUnique({
          where: { id: existingOrder.customerOrderId }
        });

        if (!previousParentOrder) {
          throw new AppError("Customer order not found", 404);
        }

        let nextParentOrder = previousParentOrder;
        if (nextCustomerOrderId !== previousParentOrder.id) {
          nextParentOrder = await tx.customer_order.findUnique({
            where: { id: nextCustomerOrderId }
          });

          if (!nextParentOrder) {
            throw new AppError("Customer order not found", 404);
          }
        }

        const nextProduct = await tx.product.findUnique({
          where: { id: nextLine.productId }
        });

        if (!nextProduct) {
          throw new AppError("Product not found", 404);
        }

        // Return the old reservation first, then reserve the new line in the
        // same transaction. If the new quantity is not available the whole
        // update rolls back and the line is unchanged.
        if (previousParentOrder.status !== 'cancelled') {
          await releaseStock(tx, [{
            productId: existingOrder.productId,
            quantity: existingOrder.quantity
          }]);
        }

        if (nextParentOrder.status !== 'cancelled') {
          await reserveStock(tx, [nextLine]);
        }

        return tx.customer_order_product.update({
          where: {
            id: existingOrder.id
          },
          data: {
            customerOrderId: nextCustomerOrderId,
            productId: nextLine.productId,
            quantity: nextLine.quantity
          }
        });
      }, TRANSACTION_OPTIONS),
      { maxAttempts: 3 }
    );

    return response.json(updatedOrder);
  } catch (error) {
    if (error instanceof StockConflictError) {
      throw stockConflictAppError(error);
    }
    throw error;
  }
});

const deleteProductOrder = asyncHandler(async (request, response) => {
  const { id } = request.params;

  if (!id) {
    throw new AppError("Order product ID is required", 400);
  }

  try {
    await withTransactionRetry(
      () => prisma.$transaction(async (tx) => {
        const existingOrder = await tx.customer_order_product.findUnique({
          where: { id }
        });

        let customerOrderId;

        if (existingOrder) {
          customerOrderId = existingOrder.customerOrderId;
        } else {
          // Also accept a customer order id directly for compatibility.
          const parentOrder = await tx.customer_order.findUnique({
            where: { id }
          });

          if (!parentOrder) {
            throw new AppError("Order product not found", 404);
          }

          customerOrderId = parentOrder.id;
        }

        const parentOrder = await tx.customer_order.findUnique({
          where: { id: customerOrderId }
        });

        const orderProducts = await tx.customer_order_product.findMany({
          where: { customerOrderId }
        });

        // A cancelled order already had its stock returned, so deleting its
        // lines must not release the quantities a second time.
        if (parentOrder && parentOrder.status !== 'cancelled' && orderProducts.length > 0) {
          await releaseStock(tx, toLineItems(orderProducts));
        }

        await tx.customer_order_product.deleteMany({
          where: {
            customerOrderId
          }
        });
      }, TRANSACTION_OPTIONS),
      { maxAttempts: 3 }
    );

    return response.status(204).send();
  } catch (error) {
    if (error instanceof StockConflictError) {
      throw stockConflictAppError(error);
    }
    throw error;
  }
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
