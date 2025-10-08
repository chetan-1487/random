import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import { env } from "./env";
import { requestLogger } from "./shared/middlewares/requestLogger";
import api from "./routes";

const app = express();
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN ?? true, credentials: true }));
// src/app.ts
app.use(express.json({
  limit: "1mb",
  verify: (req, _res, buf) => {
    (req as any).rawBody = buf; // used in stripeWebhookController
  }
}));
app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(requestLogger);

app.get("/healthz", (_req, res) => res.json({ ok: true }));
app.use("/api", api);

export default app;