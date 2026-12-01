const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const { validateOrderData, ValidationError } = require('../utills/validation');
const { createOrderUpdateNotification } = require('../utills/notificationHelpers');
const {
  OrderItemValidationError,
  StockConflictError,
  isCancelledStatus,
  parseOrderItems,
  decrementStock,
  restoreStock,
} = require('../utills/stock');

function buildOrderFields(validatedData) {
  return {
    name: validatedData.name,
    lastname: validatedData.lastname,
    phone: validatedData.phone,
    email: validatedData.email,
    company: validatedData.company,
    adress: validatedData.adress,
    apartment: validatedData.apartment,
    postalCode: validatedData.postalCode,
    status: validatedData.status,
    city: validatedData.city,
    country: validatedData.country,
    orderNotice: validatedData.orderNotice,
    total: validatedData.total,
  };
}

// Build the 409 payload used both for the pre-check (messaging only) and for a
// real transaction conflict. When `onlyProductIds` is provided we report every
// affected line, otherwise only lines whose stock is currently too low.
function buildUnavailableProducts(lines, products, onlyProductIds = null) {
  const productsById = new Map(products.map((product) => [product.id, product]));
  const unavailable = [];

  for (const line of lines || []) {
    if (onlyProductIds && !onlyProductIds.includes(line.productId)) continue;

    const product = productsById.get(line.productId);
    if (!product) {
      if (onlyProductIds) {
        unavailable.push({
          productId: line.productId,
          title: line.productId,
          requested: line.quantity,
          available: 0,
        });
      }
      continue;
    }
    if (!onlyProductIds && product.inStock >= line.quantity) continue;

    unavailable.push({
      productId: line.productId,
      title: product.title || line.productId,
      requested: line.quantity,
      available: Number.isInteger(product.inStock) ? product.inStock : 0,
    });
  }

  return unavailable;
}

function buildStockConflictPayload(unavailableProducts) {
  const details = `Insufficient stock for: ${unavailableProducts
    .map(
      (item) =>
        `${item.title} (requested ${item.requested}, available ${item.available})`
    )
    .join(', ')}`;

  return {
    error: 'Insufficient stock',
    details,
    unavailableProducts,
  };
}

async function createCustomerOrder(request, response) {
  try {
    console.log("=== ORDER CREATION REQUEST ===");
    console.log("Request body:", JSON.stringify(request.body, null, 2));
    
    // Validate request body
    if (!request.body || typeof request.body !== 'object') {
      console.log("❌ Invalid request body");
      return response.status(400).json({ 
        error: "Invalid request body",
        details: "Request body must be a valid JSON object"
      });
    }

    // Server-side validation
    const validation = validateOrderData(request.body);
    console.log("Validation result:", validation);
    
    if (!validation.isValid) {
      console.log("❌ Validation failed:", validation.errors);
      return response.status(400).json({
        error: "Validation failed",
        details: validation.errors
      });
    }

    const validatedData = validation.validatedData;
    console.log("✅ Validation passed, validated data:", validatedData);

    // Additional business logic validation
    if (validatedData.total < 0.01) {
      console.log("❌ Invalid total amount");
      return response.status(400).json({
        error: "Invalid order total",
        details: [{ field: 'total', message: 'Order total must be at least $0.01' }]
      });
    }

    // Check for duplicate orders (same email and total within last 1 minute) - less strict
    const oneMinuteAgo = new Date(Date.now() - 1 * 60 * 1000);
    const duplicateOrder = await prisma.customer_order.findFirst({
      where: {
        email: validatedData.email,
        total: validatedData.total,
        dateTime: {
          gte: oneMinuteAgo
        }
      }
    });

    if (duplicateOrder) {
      console.log("❌ Duplicate order detected (same email, amount, within 1 minute)");
      return response.status(409).json({
        error: "Duplicate order detected",
        details: "An identical order was just created. Please wait a moment before creating another order with the same details."
      });
    }

    // Normalize order lines. `null` means the request did not include any item
    // field at all, so keep the legacy order-only creation path untouched.
    let lines;
    try {
      lines = parseOrderItems(request.body);
    } catch (error) {
      if (error instanceof OrderItemValidationError) {
        console.log("❌ Invalid order items:", error.message);
        return response.status(400).json({
          error: "Validation failed",
          details: [{ field: error.field, message: error.message }]
        });
      }

      throw error;
    }

    console.log("Creating order in database...");
    let corder;

    if (lines === null) {
      corder = await prisma.customer_order.create({
        data: {
          ...buildOrderFields(validatedData),
          dateTime: new Date(),
        },
      });
    } else {
      const productIds = lines.map((line) => line.productId);
      const products = await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, title: true, inStock: true },
      });

      const knownProductIds = new Set(products.map((product) => product.id));
      const unknownProductIds = productIds.filter(
        (productId) => !knownProductIds.has(productId)
      );

      if (unknownProductIds.length > 0) {
        console.log("❌ Unknown product(s) in order:", unknownProductIds);
        return response.status(400).json({
          error: "Validation failed",
          details: unknownProductIds.map((productId) => ({
            field: 'items',
            message: `Unknown product: ${productId}`,
          })),
        });
      }

      // Early 409 with friendly product names. The authoritative check is the
      // conditional update inside the transaction below.
      const unavailable = buildUnavailableProducts(lines, products);
      if (unavailable.length > 0) {
        console.log("❌ Insufficient stock (pre-check):", unavailable);
        return response.status(409).json(buildStockConflictPayload(unavailable));
      }

      try {
        corder = await prisma.$transaction(async (tx) => {
          await decrementStock(tx, lines);

          return tx.customer_order.create({
            data: {
              ...buildOrderFields(validatedData),
              dateTime: new Date(),
              products: {
                create: lines.map((line) => ({
                  product: { connect: { id: line.productId } },
                  quantity: line.quantity,
                })),
              },
            },
          });
        });
      } catch (error) {
        if (error instanceof StockConflictError) {
          console.log("❌ Insufficient stock (transaction):", error.productIds);
          const conflictedProducts = await prisma.product.findMany({
            where: { id: { in: error.productIds } },
            select: { id: true, title: true, inStock: true },
          });
          const conflictedLines = lines.filter((line) =>
            error.productIds.includes(line.productId)
          );
          const conflictedUnavailable = buildUnavailableProducts(
            conflictedLines,
            conflictedProducts,
            error.productIds
          );
          return response
            .status(409)
            .json(buildStockConflictPayload(conflictedUnavailable));
        }

        throw error;
      }
    }

    console.log("✅ Order created successfully:", corder);
    console.log("Order ID:", corder.id);

    // Create notification for the user if they have an account
    try {
      let user = null;
      
      // First, try to use userId if provided (from logged-in user)
      if (request.body.userId) {
        console.log(`🔍 Using provided userId: ${request.body.userId}`);
        user = await prisma.user.findUnique({
          where: { id: request.body.userId }
        });
        if (user) {
          console.log(`✅ Found user by ID: ${user.email}`);
        } else {
          console.log(`❌ User not found with ID: ${request.body.userId}`);
        }
      }
      
      // Fallback: search by email if no userId or user not found
      if (!user) {
        console.log(`🔍 Searching user by email: ${validatedData.email}`);
        user = await prisma.user.findUnique({
          where: { email: validatedData.email }
        });
        if (user) {
          console.log(`✅ Found user by email: ${user.email}`);
        }
      }
      
      if (user) {
        await createOrderUpdateNotification(
          user.id,
          'confirmed',
          corder.id,
          validatedData.total
        );
        console.log(`📧 Order confirmation notification sent to user: ${user.email}`);
      } else {
        console.log(`ℹ️  No user account found for email: ${validatedData.email} - notification skipped`);
      }
    } catch (notificationError) {
      console.error('❌ Failed to create order notification:', notificationError);
      // Don't fail the order if notification fails
    }

    // Log successful order creation (for monitoring)
    console.log(`Order created successfully: ID ${corder.id}, Email: ${validatedData.email}, Total: $${validatedData.total}`);

    const responseData = {
      id: corder.id,
      message: "Order created successfully",
      orderNumber: corder.id
    };
    
    console.log("Sending response:", responseData);
    return response.status(201).json(responseData);

  } catch (error) {
    console.error("❌ Error creating order:", error);
    
    // Handle specific Prisma errors
    if (error.code === 'P2002') {
      return response.status(409).json({ 
        error: "Order conflict",
        details: "An order with this information already exists"
      });
    }

    // Handle validation errors
    if (error instanceof ValidationError) {
      return response.status(400).json({
        error: "Validation failed",
        details: [{ field: error.field, message: error.message }]
      });
    }

    // Generic error response
    return response.status(500).json({ 
      error: "Internal server error",
      details: "Failed to create order. Please try again later."
    });
  }
}

async function updateCustomerOrder(request, response) {
  try {
    const { id } = request.params;
    
    // Validate ID format
    if (!id || typeof id !== 'string') {
      return response.status(400).json({
        error: "Invalid order ID",
        details: "Order ID must be provided"
      });
    }

    // Validate request body
    if (!request.body || typeof request.body !== 'object') {
      return response.status(400).json({ 
        error: "Invalid request body",
        details: "Request body must be a valid JSON object"
      });
    }

    // Server-side validation for update data
    const validation = validateOrderData(request.body);
    
    if (!validation.isValid) {
      return response.status(400).json({
        error: "Validation failed",
        details: validation.errors
      });
    }

    const validatedData = validation.validatedData;

    const existingOrder = await prisma.customer_order.findUnique({
      where: {
        id: id,
      },
    });

    if (!existingOrder) {
      return response.status(404).json({ 
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }

    let updatedOrder;

    if (isCancelledStatus(validatedData.status)) {
      // Cancelling restores stock exactly once. The status predicate on the
      // UPDATE acts as a row lock/guard, so a repeat or concurrent cancel sees
      // count === 0 and becomes a no-op.
      updatedOrder = await prisma.$transaction(async (tx) => {
        const guard = await tx.customer_order.updateMany({
          where: {
            id: existingOrder.id,
            status: { notIn: ['cancelled', 'canceled'] },
          },
          data: buildOrderFields(validatedData),
        });

        if (guard.count === 0) {
          return tx.customer_order.findUnique({ where: { id: existingOrder.id } });
        }

        const lines = await tx.customer_order_product.findMany({
          where: { customerOrderId: existingOrder.id },
          select: { productId: true, quantity: true },
        });

        await restoreStock(tx, lines);

        return tx.customer_order.findUnique({ where: { id: existingOrder.id } });
      });
    } else if (isCancelledStatus(existingOrder.status)) {
      // Moving an order out of cancelled re-reserves its stock in the same
      // transaction. A missing reservation rolls the status change back.
      let reservationLines = [];

      try {
        updatedOrder = await prisma.$transaction(async (tx) => {
          reservationLines = await tx.customer_order_product.findMany({
            where: { customerOrderId: existingOrder.id },
            select: { productId: true, quantity: true },
          });

          const guard = await tx.customer_order.updateMany({
            where: {
              id: existingOrder.id,
              status: { in: ['cancelled', 'canceled'] },
            },
            data: buildOrderFields(validatedData),
          });

          if (guard.count === 0) {
            return tx.customer_order.findUnique({ where: { id: existingOrder.id } });
          }

          await decrementStock(tx, reservationLines);

          return tx.customer_order.findUnique({ where: { id: existingOrder.id } });
        });
      } catch (error) {
        if (error instanceof StockConflictError) {
          console.log("❌ Insufficient stock re-reserving order:", error.productIds);
          const conflictedProducts = await prisma.product.findMany({
            where: { id: { in: error.productIds } },
            select: { id: true, title: true, inStock: true },
          });
          const conflictedLines = reservationLines.filter((line) =>
            error.productIds.includes(line.productId)
          );
          const unavailableProducts = buildUnavailableProducts(
            conflictedLines,
            conflictedProducts,
            error.productIds
          );
          return response
            .status(409)
            .json(buildStockConflictPayload(unavailableProducts));
        }

        throw error;
      }
    } else {
      updatedOrder = await prisma.customer_order.update({
        where: {
          id: existingOrder.id,
        },
        data: buildOrderFields(validatedData),
      });
    }

    if (!updatedOrder) {
      return response.status(404).json({
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }

    // Create notification for status update if status changed
    if (existingOrder.status !== validatedData.status) {
      try {
        const user = await prisma.user.findUnique({
          where: { email: validatedData.email }
        });
        
        if (user) {
          await createOrderUpdateNotification(
            user.id,
            validatedData.status,
            updatedOrder.id,
            validatedData.total
          );
          console.log(`📧 Status update notification sent to user: ${user.email} - Status: ${validatedData.status}`);
        }
      } catch (notificationError) {
        console.error('❌ Failed to create status update notification:', notificationError);
      }
    }

    console.log(`Order updated successfully: ID ${updatedOrder.id}`);

    return response.status(200).json(updatedOrder);
  } catch (error) {
    console.error("Error updating order:", error);
    
    if (error.code === 'P2025') {
      return response.status(404).json({ 
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }

    if (error instanceof ValidationError) {
      return response.status(400).json({
        error: "Validation failed",
        details: [{ field: error.field, message: error.message }]
      });
    }

    return response.status(500).json({ 
      error: "Internal server error",
      details: "Failed to update order. Please try again later."
    });
  }
}

async function deleteCustomerOrder(request, response) {
  try {
    const { id } = request.params;
    
    if (!id || typeof id !== 'string') {
      return response.status(400).json({
        error: "Invalid order ID",
        details: "Order ID must be provided"
      });
    }

    const existingOrder = await prisma.customer_order.findUnique({
      where: { id: id },
    });

    if (!existingOrder) {
      return response.status(404).json({ 
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }

    await prisma.customer_order.delete({
      where: {
        id: id,
      },
    });

    console.log(`Order deleted successfully: ID ${id}`);
    return response.status(204).send();
  } catch (error) {
    console.error("Error deleting order:", error);
    
    if (error.code === 'P2025') {
      return response.status(404).json({ 
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }

    return response.status(500).json({ 
      error: "Internal server error",
      details: "Failed to delete order. Please try again later."
    });
  }
}

async function getCustomerOrder(request, response) {
  try {
    const { id } = request.params;
    
    if (!id || typeof id !== 'string') {
      return response.status(400).json({
        error: "Invalid order ID",
        details: "Order ID must be provided"
      });
    }

    const order = await prisma.customer_order.findUnique({
      where: {
        id: id,
      },
    });
    
    if (!order) {
      return response.status(404).json({ 
        error: "Order not found",
        details: "The specified order does not exist"
      });
    }
    
    return response.status(200).json(order);
  } catch (error) {
    console.error("Error fetching order:", error);
    return response.status(500).json({ 
      error: "Internal server error",
      details: "Failed to fetch order. Please try again later."
    });
  }
}

async function getAllOrders(request, response) {
  try {
    // Add pagination and filtering for better performance
    const page = parseInt(request.query.page) || 1;
    const limit = parseInt(request.query.limit) || 50;
    const offset = (page - 1) * limit;
    
    // Validate pagination parameters
    if (page < 1 || limit < 1 || limit > 100) {
      return response.status(400).json({
        error: "Invalid pagination parameters",
        details: "Page must be >= 1, limit must be between 1 and 100"
      });
    }

    const [orders, totalCount] = await Promise.all([
      prisma.customer_order.findMany({
        skip: offset,
        take: limit,
        orderBy: {
          dateTime: 'desc'
        }
      }),
      prisma.customer_order.count()
    ]);

    return response.json({
      orders,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limit)
      }
    });
  } catch (error) {
    console.error("Error fetching orders:", error);
    return response.status(500).json({ 
      error: "Internal server error",
      details: "Failed to fetch orders. Please try again later."
    });
  }
}

module.exports = {
  createCustomerOrder,
  updateCustomerOrder,
  deleteCustomerOrder,
  getCustomerOrder,
  getAllOrders,
};
