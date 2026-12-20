# macOS 发行打包

在 Apple Silicon Mac 上使用 Xcode 26 或更新版本、独立安装的 ARM64 Node.js 和 `pkg-config`。发行包目标为 macOS 13.5。脚本会下载并校验固定版本的 CMake，也可以通过 `CMAKE` 指定已有的绝对路径或 PATH 中的命令。

## 签名和公证凭据

Keychain 只有一张有效的 Developer ID Application 证书时，脚本会自动选用。有多张时，用 `QUICK_CONVERTER_SIGNING_IDENTITY` 指定证书名称或 SHA-1 指纹。签名需要证书对应的私钥。

可以用 `xcrun notarytool store-credentials quick-converter-notary` 交互保存凭据。脚本优先读取 `QUICK_CONVERTER_NOTARY_PROFILE`，其次读取本地 Git 配置 `quickconverter.notaryProfile`，默认使用 `quick-converter-notary`。App 专用密码由 Keychain 保存。

## App 内更新

正式版从 0.3.0 起链接 Sparkle 2.11.0。打包脚本校验官方归档的 SHA-256，并使用本机 Keychain 内 Quick Converter 专用账户签名。签名所需的凭据不写入项目，公钥指纹由 `scripts/release/sparkle.cjs` 校验。换机器需先安全迁移原有更新签名凭据，使用新凭据会使既有用户无法更新。开发版 `npm run pack` 仍离线构建，不含更新菜单。

正式版默认自动检查、手动确认安装，不启用系统画像。用户可在主菜单关闭自动检查。更新地址固定为 [Latest Release 的 appcast.xml](https://github.com/ai-freer/quick-converter/releases/latest/download/appcast.xml)。每次发布均将签名后的清单作为同一个 Release 的附件，清单内下载链接绑定具体版本。不要在签名后修改清单或重压安装包。

## 构建新版

用 `npm version <新版版本号> --no-git-tag-version` 更新 `package.json` 和 `package-lock.json`，然后执行发行打包。

```sh
npm run pack:release
```

默认校验并重建 FFmpeg、FFprobe、x264、x265 和 LAME，编译原生 App，并用 Developer ID 逐个签名内置执行文件和 App。Apple 接受公证后，脚本将票据写入 App，重新压缩 ZIP，再解包验证签名、票据和 Gatekeeper。

如引擎版本和源码摘要均未变，可用 `QUICK_CONVERTER_REUSE_ENGINE=0.2.11 npm run pack:release`，沿用本地 dist/release-v0.2.11 中已公开的引擎及完整配套源码。两份旧 ZIP 的摘要及清单须通过核验。可通过 `QUICK_CONVERTER_CACHE` 指向包含已下载依赖归档的目录，缓存命中时仍校验摘要。

验证通过的文件写入 `dist/release-v<版本>/`。

- `Quick-Converter-<版本>-arm64.zip` 包含已签名和公证的 App。
- `Quick-Converter-<版本>-FFmpeg-corresponding-source.zip` 包含对应源码、许可证、校验值和构建脚本。
- `appcast.xml` 包含签名的版本信息和安装包签名。
- `SHA256SUMS.txt` 包含两个 ZIP 和更新清单的 SHA-256。

同一版本需要重跑时，可用 `QUICK_CONVERTER_RELEASE_DIR` 指定新的输出目录。脚本遇到已有输出目录会终止，保留已验收的包。Node.js 许可证默认从 Node 安装根目录读取，也可以用 `QUICK_CONVERTER_NODE_LICENSE` 指定。

脚本会打印 Apple 公证提交 ID。排查公证失败可用 `xcrun notarytool log <提交ID> --keychain-profile <profile>` 查看日志。

## 发布与源码

Quick Converter 自有代码和文档采用 [GPLv3 或更高版本](../LICENSE)（`GPL-3.0-or-later`）。此前以 MIT 许可发布的版本（含 v0.3.0）保留原授权。FFmpeg、FFprobe 继续按 GPLv3 或更高版本分发，其余第三方组件遵循[各自的许可](../scripts/release/THIRD-PARTY-NOTICES.md)。

1. 从干净的工作区构建，将版本标签指向实际构建的提交。检查该标签的源码归档包含完整的 App 源码、构建脚本和依赖清单。
2. 将正式版目录中的四个文件上传至 [GitHub Release](https://github.com/ai-freer/quick-converter/releases) 草稿。在发行说明中链接同一版本的 App 源码和 FFmpeg 对应源码包，确保两者均可公开下载。
3. 核对附件摘要、源码与二进制的对应关系后再设为 Latest。旧版 v0.2.11 不含更新器，需先手动安装。

## 发布后验证

将正式 ZIP 解压到本机临时目录，在项目根目录执行以下命令。`SPARKLE_DIR` 指向同版本官方 SDK 的解压目录，`APP` 指向解压得到的正式 App 绝对路径。探针仅请求更新信息，不安装。检查结果应为当前版本已是最新。

```sh
probe_dir=$(mktemp -d)
clang -fobjc-arc -F "$SPARKLE_DIR" -framework Foundation -framework Sparkle \
  -Wl,-rpath,"$SPARKLE_DIR" tests/update-probe.m -o "$probe_dir/probe"
"$probe_dir/probe" "$APP" "$(node -p "require('./package.json').version")"
```
