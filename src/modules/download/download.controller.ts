import { prisma } from "../../prisma";
import { downloadVideoOrPlaylist } from "./download.service";
import { QUALITY_CREDITS } from "../../shared/constants/download.quality";
import { exec } from "child_process";
import util from "util";
import { sendSuccessResponse } from "../../shared/utils/response.js";
import { handleError } from "../../shared/utils/handleError.js";
import type { Request, Response } from "express";
import type { DownloadResult } from "../../shared/types/download.type";
import { env } from "../../env";

const execAsync = util.promisify(exec);

/**
 * Format seconds into "Xmin Ysec"
 */
function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}min ${secs}sec`;
}

export const getDownloadHistory = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) throw { statusCode: 401, message: "Unauthorized" };

    const history = await prisma.downloadHistory.findMany({
      where: { userId },
      orderBy: { downloadAt: "desc" },
    });

    if (!history.length) throw { statusCode: 404, message: "No download history found" };

    const response = history.map((item) => ({
      url: item.url,
      status: item.status,
      download_at: item.downloadAt,
      download_url: item.downloadUrl,
    }));

    sendSuccessResponse({ res, statusCode: 200, data: response });
  } catch (err) {
    handleError(err, res);
  }
};

export const downloadVideoOrAudio = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) throw { statusCode: 401, message: "Unauthorized" };

    const { url, quality = "best", format = "mp4" } = req.body;

    // Fetch user
    const dbUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!dbUser) throw { statusCode: 404, message: "User not found" };

    // Determine cost per video/audio
    const costPerVideo = QUALITY_CREDITS[quality] || 1;

    // Step 1: Check playlist length to calculate total cost
    let videoCount = 1;
    try {
      const { stdout: flatList } = await execAsync(
        `yt-dlp --flat-playlist -J "${url}"`,
        { maxBuffer: 1024 * 1024 * 5 }
      );
      const data = JSON.parse(flatList);
      if (data._type === "playlist") videoCount = Math.min(env.TOTAL_DOWNLOADS, (data.entries || []).length);
    } catch {
      videoCount = 1; // fallback single video
    }

    const totalCost = costPerVideo * videoCount;
    if (dbUser.creditBalance < totalCost)
      throw {
        statusCode: 403,
        message: `Not enough credits. Needed ${totalCost}, have ${dbUser.creditBalance}`,
      };

    // Step 2: Deduct credits first
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { creditBalance: dbUser.creditBalance - totalCost },
    });

    // Step 3: Download video/audio
    let downloadResults: DownloadResult[] = [];
    try {
      downloadResults = await downloadVideoOrPlaylist(url, format, quality,env.TOTAL_DOWNLOADS);
    } catch (err: any) {
      throw { statusCode: 500, message: "Failed to download video(s)", error: err };
    }

    // Step 4: Save metadata and history
    const responseVideos = [];
    for (const result of downloadResults) {
      const info = result.info;
      const durationSeconds = info.lengthSeconds || info.duration || 0;
      const formattedDuration = formatDuration(durationSeconds);

      const metadata = await prisma.videoMetadata.create({
        data: {
          title: info.title || "Unknown",
          duration: formattedDuration,
          views: info.view_count || 0,
          likes: info.like_count || 0,
          channel: info.uploader || "Unknown",
          thumbnailUrl: info.thumbnail || "",
          publishedDate: info.upload_date || "",
          userId,
        },
      });

      await prisma.downloadHistory.create({
        data: {
          url,
          downloadUrl: result.filepath,
          status: "Success",
          videoId: metadata.id,
          userId,
        },
      });

      responseVideos.push({
        title: metadata.title,
        duration: metadata.duration,
        views: metadata.views,
        likes: metadata.likes,
        channel: metadata.channel,
        thumbnailUrl: metadata.thumbnailUrl,
        publishedDate: metadata.publishedDate,
        filepath: result.filepath,
      });
    }

    sendSuccessResponse({
      res,
      statusCode: 200,
      data: {
        totalVideos: downloadResults.length,
        creditsUsed: totalCost,
        remainingCredits: updatedUser.creditBalance,
        videos: responseVideos,
      },
      message: "Download completed successfully",
    });
  } catch (err: any) {
    handleError(err, res);
  }
};
