# Quick Converter

[简体中文](README.zh-CN.md)

Quick Converter is a drag-and-drop media converter for Apple Silicon Macs running macOS 13.5 or later. Conversions run entirely on your Mac.

## Download

Download the Apple Silicon ZIP, unzip it, and drag Quick Converter into Applications. The app is signed with Developer ID and notarized by Apple.

[Download from GitHub Releases](https://github.com/ai-freer/quick-converter/releases/latest)

## What it does

- Convert video to MP4, MOV, or MKV with H.264 or H.265 and optional VideoToolbox hardware acceleration.
- Export MP3, M4A, WAV, or a selected clip as an animated GIF.
- Extract existing text subtitles as SRT or insert a three-frame cover at the start of a video.
- Upscale low-resolution SDR video to 1080p with Lanczos or Apple’s low-latency super resolution on supported Macs running macOS 26 or later.
- Check for signed updates from the app menu. Automatic checks contact GitHub and can be turned off. Media processing works offline.

## Build from source

Use an Apple Silicon Mac with Xcode 26 or later and a standalone ARM64 Node.js installation (tested with Node.js 24). The native app uses SwiftUI and a Node.js worker. The local build does not include Sparkle or require signing credentials.

```sh
npm run setup:engine
npm run build
npm test
npm start
```

The setup command downloads FFmpeg and FFprobe and verifies them against [the pinned checksums](vendor/manifest.json). Use `npm run pack` for a local ZIP. See the [developer guide in Chinese](README.zh-CN.md#开发) and [release instructions](docs/release.md) for distribution builds.

## Licenses

Quick Converter's own code and this repository's documentation use the [MIT License](LICENSE). The bundled FFmpeg and FFprobe executables use GPLv3 or later. Their corresponding source, build script, and license notices are available alongside the app on the [Releases page](https://github.com/ai-freer/quick-converter/releases/latest). The [release notices](scripts/release/THIRD-PARTY-NOTICES.md) cover Node.js, FFmpeg and Sparkle. The app includes the applicable third-party license notices.
