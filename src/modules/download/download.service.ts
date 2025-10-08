import { exec } from "child_process";
import fs from "fs";
import path from "path";
import util from "util";
import os from "os";
import { DownloadResult } from "../../shared/types/download.type";

const BASE_DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.join(os.homedir(), "Downloads");

const OUTPUT_DIR = path.join(BASE_DOWNLOAD_DIR, "yt-dlp");

// Ensure the folder exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

const execAsync = util.promisify(exec);

/**
 * Determine yt-dlp format string for video with fallback
 */
function getVideoFormatString(requestedQuality: string): string {
  switch (requestedQuality) {
    case "144p":
      return 'bestvideo[height<=144]+bestaudio/bestvideo[height<=360]+bestaudio/bestvideo[height<=480]+bestaudio/best';
    case "360p":
      return 'bestvideo[height<=360]+bestaudio/bestvideo[height<=480]+bestaudio/best';
    case "480p":
      return 'bestvideo[height<=480]+bestaudio/bestvideo[height<=720]+bestaudio/best';
    default:
      return 'bestvideo+bestaudio';
  }
}

/**
 * Download a single video or audio
 * @param url YouTube URL
 * @param format "mp4" for video or "mp3" for audio
 * @param quality Preferred video quality (ignored for audio)
 */
async function downloadSingle(
  url: string,
  format: "mp4" | "mp3",
  quality: string = "best"
): Promise<DownloadResult> {
  const filenameTemplate = path.join(OUTPUT_DIR, "%(title)s.%(ext)s");
  let command = "";

  if (format === "mp4") {
    const formatString = getVideoFormatString(quality);
    command = `yt-dlp "${url}" -f "${formatString}" -o "${filenameTemplate}" --merge-output-format mp4 --print-json`;
  } else {
    command = `yt-dlp "${url}" -f "bestaudio" -x --audio-format mp3 -o "${filenameTemplate}" --print-json`;
  }

  try {
    const { stdout } = await execAsync(command, { maxBuffer: 1024 * 1024 * 50 });
    const info = JSON.parse(stdout);
    
    const filepath = path.join(OUTPUT_DIR, `${info.title}.${format}`);
    return { filepath, info: { ...info} };
  } catch (err: any) {
    console.error(`Download failed for URL: ${url}`, err.message);
    throw new Error(`Download failed for URL: ${url}`);
  }
}
/**
 * Download first N videos from a playlist or a single video
 */
export async function downloadVideoOrPlaylist(
  url: string,
  format: "mp4" | "mp3",
  quality: string = "best",
  limit: number = 1
): Promise<DownloadResult[]> {
  const results: DownloadResult[] = [];

  try {
    // Get flat playlist info
    const { stdout: flatList } = await execAsync(
      `yt-dlp --flat-playlist -J "${url}"`,
      { maxBuffer: 1024 * 1024 * 10 }
    );

    const data = JSON.parse(flatList);

    if (data._type === "playlist") {
      const videos = (data.entries || []).slice(0, limit);
      for (const item of videos) {
        results.push(await downloadSingle(item.url, format, quality));
      }
    } else {
      results.push(await downloadSingle(url, format, quality));
    }
  } catch (err: any) {
    console.warn("Failed to get playlist info or parse JSON, fallback to single video:", err.message);
    results.push(await downloadSingle(url, format, quality));
  }

  return results;
}
