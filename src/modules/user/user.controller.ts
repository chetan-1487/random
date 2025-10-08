import type { Request, Response } from "express";
import { getUserById } from "./user.services.js";
import { sendSuccessResponse } from "../../shared/utils/response.js";
import { handleError, CustomError } from "../../shared/utils/handleError.js";
import type { JwtUser } from "../../shared/middlewares/auth.js";

export const getMe = async (req: Request, res: Response) => {
  try {
    const userId = (req.user as JwtUser)?.id;

    if (!userId) {
      return handleError(
        CustomError("Unauthorized", 401, "UNAUTHORIZED_USER"),
        res,
        "Failed to fetch user"
      );
    }

    const user = await getUserById(userId);
    if (!user) {
      return handleError(
        CustomError("User not found", 404, "USER_NOT_FOUND"),
        res,
        "Failed to fetch user"
      );
    }

    return sendSuccessResponse({
      res,
      statusCode: 200,
      data: {
        id: user.id,
        email: user.email,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    return handleError(error, res, "Failed to fetch user"); // always return
  }
};
