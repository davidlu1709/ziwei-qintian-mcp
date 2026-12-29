#!/usr/bin/env python3
"""
ziwei-youtube-archiver helper script:
1. Checks yt-dlp / ffmpeg availability (auto-adds /opt/homebrew/bin).
2. Downloads YouTube video metadata, Chinese/English subtitles (manual > auto),
   and video (<=1080p mp4 preferred) into a working scratch folder.
3. Converts VTT/SRT subtitles into deduplicated timestamped plain text.
4. Samples frames using ffmpeg (periodic + optional scene changes) and generates
   labeled contact-sheet images so the agent can quickly pick the clearest full
   Ziwei Doushu chart frame(s).
5. Supports exporting a specific timestamp (--export-frame HH:MM:SS --out path.png)
   at full resolution.

Zero destructive operations on the Obsidian vault: all saving to linshi/ is done
exclusively with collision-safe filenames.
"""

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def extend_path():
    extra = ["/opt/homebrew/bin", "/usr/local/bin"]
    # Prefer newer user-installed Python bin dirs over older symlinks in ~/.local/bin
    py_bins = sorted(glob.glob(os.path.expanduser("~/Library/Python/*/bin")), reverse=True)
    extra.extend(py_bins)
    extra.append(os.path.expanduser("~/.local/bin"))
    cur = os.environ.get("PATH", "")
    os.environ["PATH"] = ":".join(extra + ([cur] if cur else []))


def find_bin(name):
    return shutil.which(name)


def find_ytdlp():
    b = find_bin("yt-dlp")
    if b:
        return [b]
    # fallback to python module
    try:
        res = subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--version"],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0:
            return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        pass
    return None


def run(cmd, check=True):
    res = subprocess.run(cmd, capture_output=True, text=True)
    if check and res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\n{res.stderr.strip()}")
    return res


def clean_vtt_to_text(vtt_path):
    """Strip VTT headers, inline tags, and consecutive duplicate lines."""
    raw = Path(vtt_path).read_text(encoding="utf-8", errors="replace")
    lines = []
    current_ts = ""
    last_text = ""

    ts_re = re.compile(r"^(\d{2}:\d{2}:\d{2}|\d{2}:\d{2})\.\d+\s+-->")
    tag_re = re.compile(r"<[^>]+>")

    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("WEBVTT") or s.startswith("Kind:") or s.startswith("Language:"):
            continue
        if s.isdigit():
            continue
        m = ts_re.match(s)
        if m:
            current_ts = m.group(1)
            continue
        text = tag_re.sub("", s).strip()
        if not text or text == last_text:
            continue
        # Avoid YouTube rolling auto-caption prefix duplication
        if last_text and text.startswith(last_text):
            delta = text[len(last_text):].strip()
            if not delta:
                continue
            last_text = text
            lines.append(f"[{current_ts}] {delta}" if current_ts else delta)
        else:
            last_text = text
            lines.append(f"[{current_ts}] {text}" if current_ts else text)

    return "\n".join(lines)


def sanitize_filename(name, max_len=40):
    s = re.sub(r'[\\/:*?"<>|]+', "-", name or "ziwei_video")
    s = re.sub(r"\s+", "_", s).strip("._- ")
    return (s[:max_len] or "ziwei_video").strip("._- ")


def pick_best_subtitle(work_dir):
    """Prefer manual Chinese > auto Chinese > English > any VTT/SRT."""
    files = sorted(glob.glob(os.path.join(work_dir, "*.vtt"))) + sorted(
        glob.glob(os.path.join(work_dir, "*.srt"))
    )
    if not files:
        return None
    priorities = [
        lambda f: ("zh-Hans" in f or "zh-CN" in f or "zh-TW" in f or ".zh." in f) and "auto" not in f,
        lambda f: "zh" in f.lower(),
        lambda f: "en" in f.lower(),
        lambda f: True,
    ]
    for pred in priorities:
        for f in files:
            if pred(os.path.basename(f)):
                return f
    return None


def get_duration_seconds(ffprobe_bin, video_path):
    res = run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            video_path,
        ],
        check=False,
    )
    try:
        return float(res.stdout.strip())
    except Exception:
        return 0.0


def extract_candidate_frames(ffmpeg_bin, ffprobe_bin, video_path, frames_dir, max_frames=24):
    os.makedirs(frames_dir, exist_ok=True)
    duration = get_duration_seconds(ffprobe_bin, video_path)
    if duration <= 0:
        interval = 10
    else:
        # Spread frames across the whole video, denser near the first third where charts usually appear
        interval = max(5, int(duration / max_frames))

    pattern = os.path.join(frames_dir, "frame_%03d.jpg")
    run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            video_path,
            "-vf",
            f"fps=1/{interval},scale='min(1280,iw)':-2",
            "-frames:v",
            str(max_frames),
            "-q:v",
            "3",
            pattern,
        ],
        check=True,
    )
    frames = sorted(glob.glob(os.path.join(frames_dir, "frame_*.jpg")))
    manifest = []
    for idx, fp in enumerate(frames):
        approx_sec = int(idx * interval)
        hh = approx_sec // 3600
        mm = (approx_sec % 3600) // 60
        ss = approx_sec % 60
        manifest.append(
            {
                "index": idx + 1,
                "path": fp,
                "timestamp": f"{hh:02d}:{mm:02d}:{ss:02d}",
                "seconds": approx_sec,
            }
        )

    # Also build a single 4x6 contact sheet for fast visual screening if >=2 frames
    contact_sheet = None
    if len(frames) >= 2:
        cs_path = os.path.join(frames_dir, "contact_sheet.jpg")
        cols = 4
        rows = (len(frames) + cols - 1) // cols
        res = run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                pattern,
                "-vf",
                f"scale=480:-2,tile={cols}x{rows}:margin=6:padding=6",
                "-q:v",
                "4",
                cs_path,
            ],
            check=False,
        )
        if res.returncode == 0 and os.path.exists(cs_path):
            contact_sheet = cs_path

    return duration, interval, manifest, contact_sheet


def transcribe_with_faster_whisper(ffmpeg_bin, video_path, work_dir, model_size="small", language="zh"):
    """Fallback local ASR when YouTube has no subtitles."""
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return None, "faster-whisper 未安装"

    wav_path = os.path.join(work_dir, "audio_16k.wav")
    run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            video_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            wav_path,
        ],
        check=True,
    )
    model = WhisperModel(model_size, device="cpu", compute_type="int8", local_files_only=True)
    prompt = "紫微斗数 钦天四化 来因宫 生年四化 化禄 化权 化科 化忌 自化 离心 向心 飞宫 大限 流年"
    segments, _info = model.transcribe(wav_path, language=language, vad_filter=True, initial_prompt=prompt)
    lines = []
    for seg in segments:
        m, s = divmod(int(seg.start), 60)
        lines.append(f"[{m:02d}:{s:02d}] {seg.text.strip()}")
    out_path = os.path.join(work_dir, "transcript.txt")
    Path(out_path).write_text("\n".join(lines), encoding="utf-8")
    return out_path, None


def cmd_fetch(args):
    ytdlp = find_ytdlp()
    ffmpeg_bin = find_bin("ffmpeg")
    ffprobe_bin = find_bin("ffprobe")

    if not ytdlp:
        print(
            json.dumps(
                {
                    "error": "未检测到 yt-dlp。请先安装：brew install yt-dlp（或 pip3 install --user yt-dlp）",
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        sys.exit(2)
    if not ffmpeg_bin or not ffprobe_bin:
        print(
            json.dumps(
                {
                    "error": "未检测到 ffmpeg/ffprobe。请先安装：brew install ffmpeg",
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        sys.exit(2)

    work_dir = os.path.abspath(args.out_dir)
    os.makedirs(work_dir, exist_ok=True)

    # Build optional auth / JS-runtime args
    auth_args = []
    node_bin = find_bin("node")
    if node_bin:
        auth_args += ["--js-runtimes", f"node:{node_bin}", "--remote-components", "ejs:github"]
    if getattr(args, "cookies_from_browser", None):
        auth_args += ["--cookies-from-browser", args.cookies_from_browser]
    if getattr(args, "cookies", None):
        auth_args += ["--cookies", args.cookies]

    # 1. Fetch JSON metadata
    meta_res = run(ytdlp + auth_args + ["--dump-json", "--no-playlist", args.url], check=True)
    meta = json.loads(meta_res.stdout.splitlines()[0])
    info = {
        "id": meta.get("id"),
        "title": meta.get("title"),
        "short_title": sanitize_filename(meta.get("title", ""), max_len=28),
        "uploader": meta.get("uploader") or meta.get("channel"),
        "upload_date": meta.get("upload_date"),
        "duration": meta.get("duration"),
        "webpage_url": meta.get("webpage_url") or args.url,
        "description": (meta.get("description") or "")[:3000],
    }
    Path(work_dir, "metadata.json").write_text(
        json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 2. Fetch subtitles (manual + auto, zh / en) — ignore failure gracefully
    run(
        ytdlp
        + auth_args
        + [
            "--skip-download",
            "--no-playlist",
            "--write-sub",
            "--write-auto-sub",
            "--sub-langs",
            "zh-Hans,zh-CN,zh-TW,zh,en",
            "--sub-format",
            "vtt/srt/best",
            "-o",
            os.path.join(work_dir, "subs.%(ext)s"),
            args.url,
        ],
        check=False,
    )

    sub_file = pick_best_subtitle(work_dir)
    transcript_path = None
    if sub_file:
        transcript_text = clean_vtt_to_text(sub_file)
        transcript_path = os.path.join(work_dir, "transcript.txt")
        Path(transcript_path).write_text(transcript_text, encoding="utf-8")

    # 3. Download video (<=1080p mp4 preferred)
    video_tpl = os.path.join(work_dir, "video.%(ext)s")
    run(
        ytdlp
        + auth_args
        + [
            "--no-playlist",
            "-f",
            "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]/best",
            "--merge-output-format",
            "mp4",
            "-o",
            video_tpl,
            args.url,
        ],
        check=True,
    )
    video_files = sorted(glob.glob(os.path.join(work_dir, "video.*")))
    if not video_files:
        raise RuntimeError("视频下载完成但未找到 video.* 文件")
    video_path = video_files[0]

    # 4. If no subtitles, optional local faster-whisper fallback
    transcript_source = "subtitle" if transcript_path else None
    whisper_error = None
    if (not transcript_path or os.path.getsize(transcript_path) <= 20) and getattr(args, "whisper_model", "small"):
        if args.whisper_model.lower() != "none":
            w_path, w_err = transcribe_with_faster_whisper(
                ffmpeg_bin, video_path, work_dir, model_size=args.whisper_model
            )
            if w_path:
                transcript_path = w_path
                transcript_source = f"faster-whisper:{args.whisper_model}"
            else:
                whisper_error = w_err

    # 5. Extract candidate frames + contact sheet
    frames_dir = os.path.join(work_dir, "frames")
    duration, interval, manifest, contact_sheet = extract_candidate_frames(
        ffmpeg_bin, ffprobe_bin, video_path, frames_dir, max_frames=args.max_frames
    )

    result = {
        "work_dir": work_dir,
        "metadata": info,
        "video_path": video_path,
        "duration_seconds": duration,
        "subtitle_file": sub_file,
        "transcript_path": transcript_path,
        "transcript_source": transcript_source,
        "whisper_error": whisper_error,
        "has_transcript": bool(transcript_path and os.path.getsize(transcript_path) > 20),
        "sample_interval_seconds": interval,
        "frames_count": len(manifest),
        "contact_sheet": contact_sheet,
        "frames": manifest,
    }
    Path(work_dir, "summary.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


def cmd_export_frame(args):
    ffmpeg_bin = find_bin("ffmpeg")
    if not ffmpeg_bin:
        print(json.dumps({"error": "未检测到 ffmpeg"}, ensure_ascii=False))
        sys.exit(2)
    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    # Never overwrite existing image
    if os.path.exists(out_path):
        stem, ext = os.path.splitext(out_path)
        i = 2
        while os.path.exists(f"{stem}-{i}{ext}"):
            i += 1
        out_path = f"{stem}-{i}{ext}"

    run(
        [
            ffmpeg_bin,
            "-y",
            "-ss",
            args.timestamp,
            "-i",
            args.video,
            "-frames:v",
            "1",
            "-q:v",
            "1",
            out_path,
        ],
        check=True,
    )
    print(json.dumps({"exported_frame": out_path, "timestamp": args.timestamp}, ensure_ascii=False))


def main():
    extend_path()
    parser = argparse.ArgumentParser(description="YouTube 紫微斗数视频抓取与命盘帧提取助手")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_fetch = sub.add_parser("fetch", help="下载视频元数据、字幕、视频并抽帧")
    p_fetch.add_argument("--url", required=True, help="YouTube 视频网址")
    p_fetch.add_argument("--out-dir", required=True, help="临时工作目录（建议放到 scratch/ 下）")
    p_fetch.add_argument("--max-frames", type=int, default=24, help="最多抽取候选帧数（默认 24）")
    p_fetch.add_argument(
        "--cookies-from-browser",
        default=None,
        help="可选。从本地已登录浏览器读取 Cookies（如 chrome、safari、edge、firefox）",
    )
    p_fetch.add_argument(
        "--cookies",
        default=None,
        help="可选。指定导出的 Netscape 格式 cookies.txt 文件路径",
    )
    p_fetch.add_argument(
        "--whisper-model",
        default="small",
        help="无字幕时启用的本地 faster-whisper 缓存模型（默认 small，可设 medium 或 none 跳过）",
    )
    p_fetch.set_defaults(func=cmd_fetch)

    p_exp = sub.add_parser("export-frame", help="按精确时间戳导出高清命盘 PNG")
    p_exp.add_argument("--video", required=True, help="本地视频文件路径")
    p_exp.add_argument("--timestamp", required=True, help="时间戳，如 00:02:15")
    p_exp.add_argument("--out", required=True, help="输出 PNG 路径（如 Obsidian _assets/linshi/xxx.png）")
    p_exp.set_defaults(func=cmd_export_frame)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
