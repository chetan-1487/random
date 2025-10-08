import { PrismaClient } from "@prisma/client";
import { logger } from "./logger.js";
export const prisma = new PrismaClient({ log: ["warn", "error"] });
export async function closePrisma() {
  try {
    await prisma.$disconnect();
  } catch (e) {
    logger.error(e, "Prisma disconnect failed");
  }
}
