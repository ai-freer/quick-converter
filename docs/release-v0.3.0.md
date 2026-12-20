Quick Converter 新增两种视频放大方式，最高到 1080p。适用于 Apple Silicon Mac，最低系统版本为 macOS 13.5。

**安装或升级**　下载 `Quick-Converter-0.3.0-arm64.zip`，解压后将 Quick Converter 拖到「应用程序」。使用 v0.2.11 或此前本地测试版的用户需要手动升级这一次。

- 选择比源视频更高的分辨率后，可使用普通放大（Lanczos），或在兼容的 Mac 上使用 Apple AI 快速超分。横屏、竖屏都支持，原尺寸导出与缩小选项保留。
- AI 快速超分需要 macOS 26 或更高版本，适用于设备支持的固定帧率 SDR 视频。可变帧率视频可以用普通放大。
- 新增「Quick Converter → 检查更新…」和「自动检查更新」。默认定期向 GitHub 检查新版本，由你确认安装，可在菜单中关闭自动检查。转换仍在本机完成，无需上传媒体文件。

App 已使用 Developer ID 签名并通过 Apple 公证。发行附件包含 Sparkle 签名更新清单、SHA-256 校验值与 FFmpeg 对应源码。Quick Converter 自有代码采用 MIT 许可，FFmpeg 和 FFprobe 采用 GPLv3 或更高版本。
