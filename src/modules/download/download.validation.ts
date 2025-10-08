// src/modules/download/download.validation.ts
import { z } from "zod";

export const downloadSchema = z.object({
  url: z.string().url(),
  format: z.enum(["mp4", "mp3"]),
  quality: z.string(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
});

export type DownloadRequest = z.infer<typeof downloadSchema>;
