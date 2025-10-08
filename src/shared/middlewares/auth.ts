import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../utils/tokens";
import { CustomError } from "../utils/handleError";

export interface JwtUser { id: string; email: string; }

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw CustomError("Missing token", 401);
  const token = header.slice(7);
  try {
    const payload = verifyAccessToken(token);
    (req as any).user = payload;
    next();
  } catch {
    throw CustomError("Invalid or expired token", 401);
  }
}