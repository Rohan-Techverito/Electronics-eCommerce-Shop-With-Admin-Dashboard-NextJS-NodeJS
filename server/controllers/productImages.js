const prisma = require("../utills/db");
const {
  asyncHandler,
  AppError,
  notFoundError,
} = require("../utills/errorHandler");

const getSingleProductImages = asyncHandler(async (request, response) => {
  const { id } = request.params;

  if (!id) {
    throw new AppError("Product ID is required", 400);
  }

  const product = await prisma.product.findUnique({
    where: { id },
  });

  if (!product) {
    throw notFoundError("Product");
  }

  const images = await prisma.image.findMany({
    where: { productID: id },
  });

  return response.json(Array.isArray(images) ? images : []);
});

const createImage = asyncHandler(async (request, response) => {
  const { productID, image } = request.body;

  if (!productID) {
    throw new AppError("Missing required field: productID", 400);
  }

  const product = await prisma.product.findUnique({
    where: { id: productID },
  });

  if (!product) {
    throw notFoundError("Product");
  }

  const createdImage = await prisma.image.create({
    data: {
      productID,
      image,
    },
  });

  return response.status(201).json(createdImage);
});

const updateImage = asyncHandler(async (request, response) => {
  const { id } = request.params;
  const { productID, image } = request.body;

  const existingImage = await prisma.image.findFirst({
    where: {
      productID: id,
    },
  });

  if (!existingImage) {
    throw notFoundError("Image");
  }

  const updatedImage = await prisma.image.update({
    where: {
      imageID: existingImage.imageID,
    },
    data: {
      productID: productID,
      image: image,
    },
  });

  return response.json(updatedImage);
});

const deleteImage = asyncHandler(async (request, response) => {
  const { id } = request.params;

  const existingImages = await prisma.image.findMany({
    where: {
      productID: String(id),
    },
  });

  if (!Array.isArray(existingImages) || existingImages.length === 0) {
    throw notFoundError("Image");
  }

  await prisma.image.deleteMany({
    where: {
      productID: String(id),
    },
  });

  return response.status(204).send();
});

module.exports = {
  getSingleProductImages,
  createImage,
  updateImage,
  deleteImage,
};
