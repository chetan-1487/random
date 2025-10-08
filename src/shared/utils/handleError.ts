import { z } from "zod";
import { sendFailureResponse } from "./response.js";
export function CustomError(
  message: string,
  statusCode: number = 500,
  customCode?: string
) {
  return { message, statusCode, customCode };
}
export function handleError(
  error: any,
  res: any,
  defaultMessage?: string
): void {
  if (error instanceof z.ZodError) {
    sendFailureResponse({
      res,
      statusCode: 400,
      message:
        error.errors[0]?.message ||
        error.message ||
        defaultMessage ||
        "Validation error",
      error,
    });
  } else if (error?.statusCode && error?.message) {
    sendFailureResponse({
      res,
      statusCode: error.statusCode || 500,
      message: error.message || defaultMessage || "An error occurred",
      customCode: error.customCode,
      error,
    });
  } else {
    // eslint-disable-next-line no-console
    console.error("error", error);
    sendFailureResponse({
      res,
      statusCode: 500,
      message: defaultMessage || error?.message || "Internal server error",
      error,
    });
  }
}
