# Quick Converter

[English](README.md)

Quick Converter 是 Apple Silicon Mac 上的拖放式媒体转换工具，支持 macOS 13.5 及以上。转换全程在本机完成。

## 下载

下载 Apple Silicon ZIP，解压后把 Quick Converter 拖到「应用程序」。App 已使用 Developer ID 签名，并通过 Apple 公证。

[前往 GitHub Releases 下载](https://github.com/ai-freer/quick-converter/releases/latest)

## 功能

- 转换 MP4、MOV、MKV 视频，支持 H.264、H.265 和 VideoToolbox 硬件加速。
- 导出 MP3、M4A、WAV，或截取片段生成 GIF。
- 将已有文字字幕导出为 SRT，或在视频片头插入 3 帧封面。
- 低清视频可用普通放大或 AI 快速超分提升至 1080p，AI 模式需要 macOS 26 及以上和兼容设备。
- 在 App 菜单中检查更新，或关闭自动检查。更新检查会访问 GitHub，媒体转换可以离线使用。

## 使用

正式版已内置 FFmpeg、FFprobe 和 Node.js，无需额外安装。0.2.11 和此前的本地测试版需先手动升级一次。

导入视频后，选择比原画面更大的分辨率即可看到「放大方式」。默认使用普通放大（Lanczos），更换文件时放大设置会重置。

1. 将一个视频或音频拖进窗口，也可以在首页点“选择文件…”。
2. 在顶部选择视频、音频、GIF 或字幕。文件不具备的类型会变灰。右侧“这次会改变什么”逐项对照源文件与导出结果，直接在“导出后”一列修改，会改变的值用黄色标出。视频帧率保持源文件。视频码率默认在直接复制时显示“沿用源值”，重新编码时显示“自动换算”。也可以选择“更低 / 推荐 / 更高”或自定义固定码率。
3. 底部胶片时间轴：视频模式下拖动白色指示线或点击跳转，左侧预览同步显示该帧；时间轴聚焦时，左右方向键按源视频的实际帧前后移动，也可用“上一帧”“下一帧”。点“设为封面”在片头插入 3 帧，声音同步延后；也可以选择本地图片。GIF 模式下拖动黄色边框选择片段。
4. 点击“导出文件”。底部会先显示本次导出方式（如直接封装或硬件编码）和预计文件大小。预计大小按目标码率乘时长估算，画面简单时实际文件通常更小；GIF 不预估。
5. 保存位置：底部“保存到”一行显示完整路径，点按即可更换。默认跟随源文件所在的文件夹；选过一个文件夹后，之后导入的文件都沿用它；点旁边的“与源文件相同”回到跟随源文件。
6. 外观：菜单栏“显示 > 外观”可选跟随系统、浅色或深色，选择会被记住。
7. 完成后可在 Finder 中显示。取消会终止转换并清理临时文件。

## 范围与边界

| 类型 | 支持范围 |
| --- | --- |
| 视频 | MP4 / MOV / MKV；H.264 / H.265；原分辨率、缩小到 480–2160p 或放大至最高 1080p；沿用源值、自动换算、预设或自定义码率 |
| 音频 | MP3 / M4A / WAV；码率与采样率；使用第一条音轨 |
| GIF | 指定起点、长度、尺寸；循环播放、无音频、不应用封面 |
| 字幕 | 已有文字轨转 UTF-8 SRT，可选择轨道；无语音识别、无 OCR、无图片字幕转换 |
| 封面 | PNG / JPEG / WebP；完整适配画面，比例不符时留黑边；恰好插入 3 帧 |

- 分辨率按短边设置，保留画面比例，编码时取偶数。仅放大时限制短边至多 1080、长边至多 1920 像素。横屏、竖屏和方形均适用。原尺寸导出和缩小不受此限制。GIF 仍只缩小。
- AI 快速超分使用 macOS 26 起的 VideoToolbox 低延迟处理器。仅对设备支持的固定帧率 SDR 视频开放，要求方形像素、宽高为偶数。App 按实际尺寸查询可用倍率，优先选能覆盖目标的最小倍率，否则使用最大可用倍率，最后按需用 Lanczos 调到目标大小。例如 720p 可直接 1.5× 到 1080p，360p 可先 2× 到 720p 再用 Lanczos 到 1080p。
- AI 快速超分不调用剪辑版模型，跳过编码测速。设备不支持时可用普通放大。如果导出时发现可变帧率或超分失败，App 提示改用普通放大。
- 默认“保持原编码”遇到目标容器不兼容的编码时，会选择 H.264；界面显示实际是否重编码。
- 视频导出只包含主画面与第一条音轨，不自动复制其他音轨、字幕或附件；字幕可单独提取。SRT 失去原字幕样式，保留源时间轴，未附加封面偏移。
- 选择“原始”时，兼容的流直接复制；加片头封面时，兼容的音轨同样直接复制，只把时间整体后移封面长度（音频在画面之前开始的文件除外）。需要重编码时，视频按源文件在输出尺寸下的码率（改变分辨率时按像素比例换算），音频使用可支持的源码率与采样率。缺少视频码率时按画面尺寸、帧率和编码估算。AAC、MP3 在缺少或无法使用源码率时默认 192 kbps，采样率限制可能降低该默认值。WAV 的码率由采样率、声道和位深决定。
- 可变帧率保留原始帧时间间隔。VFR 加封面会走软件路径，规避实测硬件编码尾帧丢失问题。
- GIF 时间精度只有 0.01 秒，无法精确表达所有源帧间隔。长片段、高分辨率 GIF 会很大且占用较多内存。
- HDR 可在兼容容器中直接复制；第一版不做 HDR 重编码和色调映射。
- 部分编码无法在 Electron 预览窗口播放，仍可转换。预览会给出提示。
- 封面保证出现在片头，不能控制第三方平台如何抽取缩略图。

## 性能策略

1. 能保持原参数且容器兼容时，直接 stream copy。无需解码和重编码，优先级最高。
2. 需要转码时，可使用 Mac VideoToolbox 硬件编码。普通 8-bit H.264/HEVC、无封面和旋转时，尽量让解码、缩放和编码保留在硬件帧路径，减少 CPU 与硬件之间的拷贝。
3. 默认“自动 · 速度优先”：对 15 秒以上、可硬件处理且未启用 AI 快速超分的视频，导出前分别试跑 2 秒片段，选择本次较快的硬件或软件路径。样本不是完整视频的速度保证，测速本身有少量开销；更短视频跳过测速。
4. 可以手动选择“优先 Mac 硬件加速”或“软件编码”。硬件不可用或明确报硬件错误时回退到软件，并显示当前路径。软件使用 `veryfast`，不人为限制 CPU。
5. 同时只跑一个导出任务。转换在独立 FFmpeg 进程进行，大文件从磁盘流式读取。

硬件并不保证比软件快；速度取决于编码、分辨率、滤镜、内容和机器。`npm run benchmark` 是可复现的合成片段对照，结果保存到 `output/benchmark.json`，不能视为所有素材或所有 Mac 的承诺，也不是画质对比。

## 开发

macOS 界面由 SwiftUI、AppKit 和 AVKit 实现。转换使用已有的 Node.js 媒体引擎与 FFmpeg 9.1。打包需要 Xcode 26 或更新版本和 Apple Silicon 版的独立 Node.js 安装。Node.js 的许可证默认从安装根目录读取，也可以通过 `QUICK_CONVERTER_NODE_LICENSE` 指定。

```sh
npm run setup:engine
npm start
```

重新生成图标（已有图标时不需要）：

```sh
swift scripts/make-icon.swift assets
iconutil -c icns assets/AppIcon.iconset -o assets/icon.icns
```

```sh
npm test          # 真实 FFmpeg 输出、时间戳、帧数、音频延迟、清理与源文件保护
npm run build    # Swift 类型检查
npm run test:ui  # 原生窗口与导出回归测试，需要 macOS 辅助功能权限
npm run pack     # 本地签名 ZIP，不含 Sparkle，不自动安装或发布
npm run pack:release  # 构建发行包，执行 Developer ID 签名和 Apple 公证
```

发新版时按[发行打包流程](docs/release.md)更新版本号并生成 ZIP、FFmpeg 对应源码、签名更新清单和 SHA-256 校验文件。

## 代码结构

- `src/native/`：原生窗口、界面、文件面板、外观和保存位置。
- `src/upscale/FastUpscale.swift`：探测可用倍率，用 VideoToolbox 在内存中逐帧处理 NV12 视频。
- `src/core/native-worker.cjs`：从标准输入接收原生界面的本地命令。
- `src/ui/`、`src/main.cjs` 和 `src/preload.cjs`：旧版 Electron 界面，可用 `npm run test:electron` 对照。
- `src/core/media.cjs`：分析、参数规划、硬件能力检测、速度比较、FFmpeg 进程和安全保存。
- `vendor/manifest.json`：转换引擎版本、来源与校验值；`scripts/fetch-engine.cjs` 可重新下载校验。
- `scripts/pack-native.cjs`：编译原生应用、内置转换引擎、签名并验证 ZIP 构建。
- `tests/`：基于临时合成素材的测试，不使用私人视频。

FFmpeg 本地输入禁用网络协议。输出先写同目录临时文件，完成后检查目标是否变化，再原子替换，并保护源文件。

官方参考：[Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)、[FFmpeg 文档](https://ffmpeg.org/ffmpeg.html)、[Apple VideoToolbox](https://developer.apple.com/documentation/videotoolbox)、[macOS 应用验证](https://support.apple.com/zh-cn/102445)。

## 许可

Quick Converter 自有代码及本仓库文档采用 [MIT 许可证](LICENSE)。内置 FFmpeg 和 FFprobe 采用 GPLv3 或更高版本，App 内也包含 Node.js 和 Sparkle 的许可声明，详见[第三方组件说明](scripts/release/THIRD-PARTY-NOTICES.md)。FFmpeg 的对应源码、构建脚本和许可声明可在发行附件中下载。[GitHub Releases](https://github.com/ai-freer/quick-converter/releases/latest)
