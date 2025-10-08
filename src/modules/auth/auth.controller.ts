import type { Request, Response } from "express";
import { registerSchema, loginSchema } from "./auth.schema";
import { sendSuccessResponse } from "../../shared/utils/response";
import { handleError, CustomError } from "../../shared/utils/handleError";
import { loginSvc, issueTokens, registerSvc, refreshSvc } from "./auth.service";

export async function register(req: Request, res: Response) {
  try {
    const { email, password } = registerSchema.parse(req.body);
    const user = await registerSvc(email, password);
    return sendSuccessResponse({
      res,
      statusCode: 201,
      data: { id: user.id, email: user.email },
    });
  } catch (error) {
    handleError(error, res, "Failed to register");
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const user = await loginSvc(email, password);
    const tokens = await issueTokens({ id: user.id, email: user.email });
    return sendSuccessResponse({ res, statusCode: 200, data: tokens });
  } catch (error) {
    handleError(error, res, "Failed to login");
  }
}

export async function refresh(req: Request, res: Response) {
  try {
    const refreshToken = req.headers["x-refresh-token"];
    if (!refreshToken || typeof refreshToken !== "string") {
      throw CustomError(
        "Refresh token is required",
        400,
        "MISSING_REFRESH_TOKEN"
      );
    }
    const data = await refreshSvc(refreshToken);
    sendSuccessResponse({ res, statusCode: 200, data });
  } catch (error) {
    handleError(error, res);
  }
}