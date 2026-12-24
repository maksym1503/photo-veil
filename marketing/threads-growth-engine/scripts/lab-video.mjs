// Excerpt the real sessions, without synthesizing interactions or personal media.
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
const work = ".wrangler/visual-simulator/";
const timing = JSON.parse(readFileSync(work + "timing.json"));
if (timing.result !== 0)
  throw Error("A successful isolated capture is required");
const log = readFileSync(work + "capture.log", "utf8");
mkdirSync("public/media/lab", { recursive: true });
for (const scene of ["cafe", "coast", "night"]) {
  const mark = (state) =>
    Number(
      log.match(
        new RegExp("VISUAL_CAPTURE " + scene + "-" + state + " ([0-9.]+)"),
      )?.[1],
    ) - timing.record_started;
  const start = mark("before") - 1,
    duration = mark("pixelate") + 1 - start;
  if (!(start > 0 && duration > 4 && duration < 16))
    throw Error("Missing capture timestamps");
  const out = "public/media/lab/" + scene + "-compare.mp4";
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(start),
    "-i",
    work + "capture.mov",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo",
    "-t",
    String(duration),
    "-vf",
    "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=0x100b1a",
    "-r",
    "30",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "-use_editlist",
    "0",
    out,
  ]);
  const probe = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "quiet",
      "-show_format",
      "-show_streams",
      "-of",
      "json",
      out,
    ]),
  );
  if (
    probe.format.duration < 4 ||
    probe.format.size > 8388608 ||
    probe.streams[0].codec_name !== "h264" ||
    probe.streams[1].codec_name !== "aac"
  )
    throw Error("Invalid video");
  console.log(scene, start, duration, probe.format.size);
}
