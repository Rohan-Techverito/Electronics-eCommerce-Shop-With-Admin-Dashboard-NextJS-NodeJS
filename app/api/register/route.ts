import prisma from "@/utils/db";
import bcrypt from "bcryptjs";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { registrationSchema } from "@/utils/schema";
import { sanitizeInput, commonValidations } from "@/utils/validation";
import { handleApiError, AppError } from "@/utils/errorHandler";

const getClientIp = (request: Request): string => {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstForwarded = forwardedFor.split(",")[0]?.trim().toLowerCase();
    if (firstForwarded) {
      return firstForwarded;
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim().toLowerCase();
  return realIp || "unknown";
};

export const POST = async (request: Request) => {
  try {
    let body: unknown;
    try {
      body = await sanitizeInput.validateJsonInput(request);
    } catch {
      throw new AppError("Invalid JSON format", 400);
    }

    const validationResult = registrationSchema.safeParse(body);
    
    if (!validationResult.success) {
      throw validationResult.error;
    }

    const { email, password } = validationResult.data;

    const clientIP = getClientIp(request);
    if (!commonValidations.checkRateLimit(`register:${clientIP}:${email}`, 5, 15 * 60 * 1000)) {
      throw new AppError("Too many registration attempts. Please try again later.", 429);
    }

    const existingUser = await prisma.user.findUnique({ 
      where: { email } 
    });

    if (existingUser) {
      throw new AppError("Email is already in use", 400);
    }

    const hashedPassword = await bcrypt.hash(password, 14);

    // Create user with proper error handling
    let newUser;
    try {
      newUser = await prisma.user.create({
        data: {
          id: nanoid(),
          email,
          password: hashedPassword,
          role: "user",
        },
      });
    } catch (error: any) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        throw new AppError("Email is already in use", 400);
      }
      throw error;
    }

    // Return success response without sensitive data
    return new NextResponse(
      JSON.stringify({ 
        message: "User registered successfully",
        userId: newUser.id 
      }),
      { 
        status: 200,
        headers: { "Content-Type": "application/json" }
      }
    );

  } catch (error) {
    return handleApiError(error);
  }
};
