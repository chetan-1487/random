import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.string().default("8080"),
  CORS_ORIGIN: z.string().optional(),

  // DB / Cache
  REDIS_CONNECTION_STRING: z.string().url(),
  DATABASE_URL: z.string().url(),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.union([z.string(), z.number()]),
  REFRESH_TOKEN_TTL: z.union([z.string(), z.number()]),

  // Security / Rate limit
  BCRYPT_ROUNDS: z
    .string()
    .transform((v) => parseInt(v, 10))
    .default("12"),
  RATE_LIMIT_WINDOW_MS: z
    .string()
    .transform((v) => parseInt(v, 10))
    .default("60000"),
  RATE_LIMIT_MAX: z
    .string()
    .transform((v) => parseInt(v, 10))
    .default("100"),

  // SMTP
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_USER: z.string().min(1),
  SMTP_PASSWORD: z.string().min(1),
  SMTP_EMAIL: z.string().email(),

  // Stripe (required)
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  CHECKOUT_SUCCESS_URL: z.string().url(),
  CHECKOUT_CANCEL_URL: z.string().url(),

  // Stripe (optional price IDs; fill only the ones you use)
  STRIPE_PRICE_BASIC_MONTHLY_USD: z.string().optional(),
  STRIPE_PRICE_PRO_MONTHLY_USD: z.string().optional(),
  STRIPE_PRICE_BUSINESS_MONTHLY_USD: z.string().optional(),
  STRIPE_PRICE_BASIC_YEARLY_USD: z.string().optional(),
  STRIPE_PRICE_PRO_YEARLY_USD: z.string().optional(),
  STRIPE_PRICE_BUSINESS_YEARLY_USD: z.string().optional(),

  STRIPE_PRICE_BASIC_MONTHLY_INR: z.string().optional(),
  STRIPE_PRICE_PRO_MONTHLY_INR: z.string().optional(),
  STRIPE_PRICE_BUSINESS_MONTHLY_INR: z.string().optional(),
  STRIPE_PRICE_BASIC_YEARLY_INR: z.string().optional(),
  STRIPE_PRICE_PRO_YEARLY_INR: z.string().optional(),
  STRIPE_PRICE_BUSINESS_YEARLY_INR: z.string().optional(),

  CREDITS_PER_MAJOR_USD: z.coerce.number().positive().default(100),
  CREDITS_PER_MAJOR_INR: z.coerce.number().positive().default(100),
  TOTAL_DOWNLOADS: z.coerce.number().positive(),
});

export const env = envSchema.parse(process.env);
