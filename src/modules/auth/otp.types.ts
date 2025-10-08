// Purpose discriminator for OTPs
export enum OtpType {
  RESET_PASSWORD = "RESET_PASSWORD",
  UPDATE_EMAIL = "UPDATE_EMAIL",
}

// 10 minutes default
export const OTP_EXPIRY_TIME_IN_SECONDS = 10 * 60;
