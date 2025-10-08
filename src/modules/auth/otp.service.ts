import * as bcrypt from "bcryptjs";
import { CustomError } from "../../shared/utils/handleError.js";
// import { sendEmail } from "../../shared/email";
import { getOtpVerificationTemplate } from "./templates.js";
import { ForgotPasswordInput, ResetPasswordInput } from "./otp.schema.js";
import { getUser, updateUserPassword } from "./auth.service.js";
import { OTP_EXPIRY_TIME_IN_SECONDS, OtpType } from "./otp.types.js";
import { getDataFromRedis, setDataInRedis } from "../../shared/utils/redis.js";
import { sendEmail } from "../../shared/utils/email.js";
import { hashPassword } from "../../shared/utils/passwords.js";

export const forgotPasswordSvc = async ({ email }: ForgotPasswordInput) => {
  const user = await getUser({
    field: "email",
    value: email.toLowerCase(),
    includePassword: true,
  });
  if (!user) throw CustomError("User not found.", 400);

  // Generate OTP (6-digit)
  const otp = Math.floor(100000 + Math.random() * 900000).toString();

  // Store OTP in Redis with a 10-minute expiry
  const key = `${OtpType.RESET_PASSWORD}_otp:${email.toLowerCase()}`;
  await setDataInRedis(key, otp, OTP_EXPIRY_TIME_IN_SECONDS);

  // Send OTP via email
  const html = getOtpVerificationTemplate(otp);
  await sendEmail({
    to: email,
    subject: "Your Verification Code",
    html,
    text: `Your verification code is ${otp}. It is valid for 10 minutes.`,
  });
};

export const resetPasswordSvc = async ({
  email,
  otp,
  password,
}: ResetPasswordInput) => {
  const key = `${OtpType.RESET_PASSWORD}_otp:${email.toLowerCase()}`;
  const storedOtp = await getDataFromRedis(key);

  if (!storedOtp || storedOtp.toString() !== otp.toString()) {
    throw CustomError("Invalid or expired OTP.", 400);
  }

  const user = await getUser({ field: "email", value: email.toLowerCase() });
  if (!user) throw CustomError("User not found.", 400);

  const hashed = await hashPassword(password);
  await updateUserPassword(user.id, hashed);

  return { message: "Password reset successfully." };
};

export const verifyOtpSvc = async (
  email: string,
  otp: string,
  purpose: OtpType
) => {
  const key = `${purpose}_otp:${email.toLowerCase()}`;
  const storedOtp = await getDataFromRedis(key);
  if (!storedOtp || storedOtp.toString() !== otp.toString()) {
    throw CustomError("Invalid or expired OTP.", 400);
  }
  return true;
};

export const sendOtpSvc = async (email: string, purpose: OtpType) => {
  // For password reset, ensure the user exists
  if (purpose === OtpType.RESET_PASSWORD) {
    const user = await getUser({ field: "email", value: email.toLowerCase() });
    if (!user) throw CustomError("User not found.", 400);
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const key = `${purpose}_otp:${email.toLowerCase()}`;
  await setDataInRedis(key, otp, OTP_EXPIRY_TIME_IN_SECONDS);

  const subject =
    purpose === OtpType.RESET_PASSWORD
      ? "OTP for Password Reset"
      : "OTP for Email Verification";
  const message =
    purpose === OtpType.RESET_PASSWORD
      ? `Your OTP for password reset is: ${otp}. It is valid for 10 minutes.`
      : `Your OTP to verify your email is: ${otp}. It is valid for 10 minutes.`;

  await sendEmail({ to: email, subject, text: message });
  return true;
};
