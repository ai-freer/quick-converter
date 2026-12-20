# Quick Converter

[简体中文](README.zh-CN.md) · [Download for Apple Silicon](https://github.com/ai-freer/quick-converter/releases/latest) · [Release notes](https://github.com/ai-freer/quick-converter/releases)

Drop a video or audio file onto your Mac, choose what to change, and export. Quick Converter shows the original and output settings side by side. Yellow highlights show exactly what will change.

**macOS 13.5+ · Apple Silicon · English and Simplified Chinese**

![Quick Converter in light mode with Fast AI selected to upscale a 960 × 540 video to 1920 × 1080, keeping the original frame rate and audio](docs/screenshots/upscale-en.png)

## Install and switch languages

Download the **arm64 ZIP** from [GitHub Releases](https://github.com/ai-freer/quick-converter/releases/latest), unzip it and drag **Quick Converter** into Applications. The app is signed with Developer ID and notarized by Apple. FFmpeg, FFprobe and Node.js are included.

Choose **View → Language → English** or **显示 → 语言 → English**. Switching languages keeps the current file, playhead and export settings. Your choice is saved for next time.

## Upscale a clip to 1080p

Under **Video**, choose a **Resolution** larger than your source. The **Upscaling** menu appears below it.

| Method | When to use it |
| --- | --- |
| **Standard (Lanczos)** | The default for resizing SDR video, including variable frame rate footage. |
| **Fast AI** | Uses Apple’s on-device VideoToolbox super resolution on compatible Macs running macOS 26 or later. A supported 540p clip can scale 2× to 1080p, or 720p can scale 1.5×. |

Fast AI needs constant frame rate SDR video with square pixels, even dimensions and a long edge of at most 1280 pixels. The app checks the available scale factors for your Mac and clip. If needed, Lanczos handles the final resize. If Fast AI is unavailable, use Standard.

Upscaling preserves aspect ratio and fits within **1920 × 1080** in landscape or **1080 × 1920** in portrait. You can still keep a 4K file at its original resolution or scale it down.

## Convert, trim and extract

| Task | What you can do |
| --- | --- |
| Video | Export MP4, MOV or MKV with H.264 or HEVC. Copy compatible streams without re-encoding, or use hardware or software encoding. |
| Cover | Step through the timeline or choose an image. The cover adds three frames and shifts audio to match. |
| Audio | Export the first audio track as MP3, M4A or WAV. |
| GIF | Drag the yellow handles to select a looping, silent clip. Use the arrow keys for 0.1-second adjustments. |
| Subtitles | Save an existing text track as UTF-8 SRT. Speech and burned-in subtitles are not transcribed. |

![Dark mode GIF editor with the yellow handles selecting 1.25 to 4.75 seconds of a six-second clip](docs/screenshots/gif-en.png)

## Updates and privacy

Media conversion runs offline. Your files stay on your Mac. The release build uses Sparkle to check GitHub for signed updates. Automatic checks are on by default, and you confirm installation.

- Choose **Quick Converter → Check for Updates…** to check now. In v0.3.0, choose **检查更新…**.
- Turn off **Quick Converter → Automatically Check for Updates** to check manually.
- If you have v0.2.11 or an older build without Sparkle, install the latest release manually once.

## Build from source

Use an Apple Silicon Mac with Xcode 26 or later and a standalone ARM64 Node.js installation. The app uses SwiftUI, AppKit and AVKit with a local Node.js worker.

```sh
npm run setup:engine
npm run build
npm test
npm start
```

Setup downloads FFmpeg and FFprobe and verifies [their checksums](vendor/manifest.json). Use `npm run pack` for a local ZIP without the updater. See the [developer guide](docs/guide.zh-CN.md#开发) and [release instructions](docs/release.md) in Chinese for more detail.

## License

Copyright © 2026 ai-freer. Quick Converter’s own code and documentation are licensed under [GPLv3 or later](LICENSE) (`GPL-3.0-or-later`). Earlier versions distributed under MIT, including v0.3.0, retain [their original terms](https://github.com/ai-freer/quick-converter/blob/54ec7aeecc671235e86ddaf5def75816aa823517/LICENSE).

[Third-party notices](scripts/release/THIRD-PARTY-NOTICES.md) cover FFmpeg, FFprobe, Node.js and Sparkle. Each [release](https://github.com/ai-freer/quick-converter/releases) includes the corresponding FFmpeg source and build script.
