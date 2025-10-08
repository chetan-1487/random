import type { Request, Response } from "express";

import {
  forgotPasswordSchema,
  resetPasswordSchema,
  sendOtpSchema,
  verifyOtpSchema,
} from "./otp.schema.js";
import {
  forgotPasswordSvc,
  resetPasswordSvc,
  sendOtpSvc,
  verifyOtpSvc,
} from "./otp.service.js";
import { sendSuccessResponse } from "../../shared/utils/response.js";
import { handleError } from "../../shared/utils/handleError.js";

// POST /api/auth/password/forgot
export async function forgotPassword(req: Request, res: Response) {
  try {
    const validated = forgotPasswordSchema.parse(req.body);
    await forgotPasswordSvc(validated);
    sendSuccessResponse({
      res,
      statusCode: 200,
      message: "OTP has been sent to your email. It is valid for 10 minutes.",
    });
  } catch (error) {
    handleError(error, res);
  }
}

// POST /api/auth/password/reset
export async function resetPassword(req: Request, res: Response) {
  try {
    const validated = resetPasswordSchema.parse(req.body);
    await resetPasswordSvc(validated);
    sendSuccessResponse({
      res,
      statusCode: 200,
      message: "Password reset successful.",
    });
  } catch (error) {
    handleError(error, res);
  }
}

// POST /api/auth/otp/send
export async function sendOtp(req: Request, res: Response) {
  try {
    const { email, purpose } = sendOtpSchema.parse(req.body);
    await sendOtpSvc(email.toLowerCase(), purpose);
    sendSuccessResponse({
      res,
      statusCode: 200,
      message: "OTP sent. It is valid for 10 minutes.",
    });
  } catch (error) {
    handleError(error, res);
  }
}

// POST /api/auth/otp/verify
export async function verifyOtp(req: Request, res: Response) {
  try {
    const { email, otp, purpose } = verifyOtpSchema.parse(req.body);
    await verifyOtpSvc(email.toLowerCase(), otp, purpose);
    sendSuccessResponse({ res, statusCode: 200, message: "OTP verified." });
  } catch (error) {
    handleError(error, res);
  }
}
