# Quick Converter

[English](README.md) · [下载 Apple Silicon 版](https://github.com/ai-freer/quick-converter/releases/latest) · [版本记录](https://github.com/ai-freer/quick-converter/releases)

把视频或音频拖进窗口，在「导出后」一列改好参数，点「导出文件」。源文件和导出设置并排显示，改动的地方会用黄色标出。

**macOS 13.5 及以上 · Apple Silicon · 简体中文和 English**

![Quick Converter 浅色界面，使用 AI 快速超分将 960 × 540 放大至 1920 × 1080，保持帧率并直接复制音轨](docs/screenshots/upscale-zh.png)

## 安装与切换语言

从 [GitHub Releases](https://github.com/ai-freer/quick-converter/releases/latest) 下载文件名以 **arm64.zip** 结尾的安装包。解压后，将 **Quick Converter** 拖到「应用程序」。正式版已使用 Developer ID 签名并通过 Apple 公证，内置 FFmpeg、FFprobe 和 Node.js。

在「显示 → 语言」中选择简体中文或 English。英文界面下可从 **View → Language → 简体中文** 切回。切换时保留当前文件、播放位置和导出设置，下次打开沿用你的选择。

## 把低清视频放大到 1080p

切到「视频」，在「分辨率」里选一个比原画面更大的尺寸，下方就会出现「放大方式」。

| 方式 | 适合的场景 |
| --- | --- |
| **普通放大** | 默认使用 Lanczos，适用于日常 SDR 视频放大，也支持可变帧率素材。 |
| **AI 快速超分** | 使用 Apple VideoToolbox 在本机处理，需要 macOS 26 及以上和兼容设备。支持的 540p 可放大 2 倍到 1080p，720p 可放大 1.5 倍。 |

AI 快速超分适用于固定帧率、方形像素的 SDR 视频，宽高须为偶数，长边不超过 1280 像素。App 根据设备和素材查询可用倍率，必要时再用 Lanczos 调整到目标尺寸。如果 AI 不可用，选择普通放大即可。

放大时保持画面比例，横屏最高 **1920 × 1080**，竖屏最高 **1080 × 1920**。原有 4K 视频仍可按原尺寸导出或缩小。

## 转换、截取与提取

| 功能 | 操作 |
| --- | --- |
| 视频 | 导出 MP4、MOV 或 MKV，支持 H.264 和 H.265。兼容的流可以直接复制，需要转码时可选硬件或软件编码。 |
| 片头封面 | 在时间轴上逐帧选图，或选一张本地图片。封面插入片头 3 帧，声音同步后移。 |
| 音频 | 将第一条音轨导出为 MP3、M4A 或 WAV。 |
| GIF | 拖动黄色边框选取片段，用左右方向键微调 0.1 秒。导出的动图循环播放，不带声音。 |
| 字幕 | 将已有文字字幕轨导出为 UTF-8 SRT。暂不支持语音识别、图片字幕或画面上的硬字幕。 |

![深色模式下制作 GIF，黄色边框选中了 6 秒视频中从 1.25 秒到 4.75 秒的片段](docs/screenshots/gif-zh.png)

## 自动更新与隐私

转换可以离线完成，媒体文件始终留在本机。正式版通过 Sparkle 向 GitHub 查询签名更新，默认自动检查，安装前由你确认。

- 立即检查更新，点「Quick Converter → 检查更新…」。
- 只想手动检查，可取消勾选「Quick Converter → 自动检查更新」。
- v0.2.11 及未内置更新器的旧版，需先手动安装一次最新版。

## 从源码运行

需要 Apple Silicon Mac、Xcode 26 或更新版本和独立安装的 ARM64 Node.js。界面使用 SwiftUI、AppKit 和 AVKit，转换任务由本地 Node.js 进程管理。

```sh
npm run setup:engine
npm run build
npm test
npm start
```

首次配置会下载 FFmpeg 和 FFprobe，按[清单](vendor/manifest.json)校验。运行 `npm run pack` 可生成不含更新器的本地 ZIP。更多细节见[使用与开发指南](docs/guide.zh-CN.md)和[发行流程](docs/release.md)。

## 许可

Copyright © 2026 ai-freer。Quick Converter 自有代码和文档采用 [GPLv3 或更高版本](LICENSE)（`GPL-3.0-or-later`）。此前按 MIT 发布的版本（含 v0.3.0）保留[原许可](https://github.com/ai-freer/quick-converter/blob/54ec7aeecc671235e86ddaf5def75816aa823517/LICENSE)。

FFmpeg、FFprobe、Node.js 和 Sparkle 的许可见[第三方组件说明](scripts/release/THIRD-PARTY-NOTICES.md)。各版 FFmpeg 对应源码和构建脚本随 [GitHub Release](https://github.com/ai-freer/quick-converter/releases) 提供。
