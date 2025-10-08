import jwt, { type SignOptions, type Secret } from "jsonwebtoken";
import { env } from "../../env.js";
import type { StringValue } from "ms";

// include role only if you use it
export type AccessClaims = { id: string; email: string; role?: string };
export type RefreshClaims = { id: string; email: string; role?: string };

// Type the secrets and options explicitly
const accessSecret: Secret = env.JWT_ACCESS_SECRET;
const refreshSecret: Secret = env.JWT_REFRESH_SECRET;

const accessOpts: SignOptions = {
  expiresIn: env.ACCESS_TOKEN_TTL as StringValue,
};

const refreshOpts: SignOptions = {
  expiresIn: env.REFRESH_TOKEN_TTL as StringValue,
};

export const signAccessToken = (payload: AccessClaims): string =>
  jwt.sign(payload, accessSecret, accessOpts);

export const signRefreshToken = (payload: RefreshClaims): string =>
  jwt.sign(payload, refreshSecret, refreshOpts);

export const verifyAccessToken = (token: string): AccessClaims =>
  jwt.verify(token, accessSecret) as AccessClaims;

export const verifyRefreshToken = (token: string): RefreshClaims =>
  jwt.verify(token, refreshSecret) as RefreshClaims;
