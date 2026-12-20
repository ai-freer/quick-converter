# Quick Converter FFmpeg corresponding source

This archive contains the complete upstream source archives and the build script for the FFmpeg and FFprobe executables shipped in the Quick Converter distribution. No patches are applied.

| Component | Source |
| --- | --- |
| FFmpeg 9.1 | https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz |
| x264 | https://code.videolan.org/videolan/x264/-/tree/b35605ace3ddf7c1a5d67a2eb553f034aef41d55 |
| x265 4.3 | https://github.com/Multicorewareinc/x265/releases/tag/4.3 |
| LAME 4.0 | https://sourceforge.net/projects/lame/files/lame/4.0/ |

FFmpeg and FFprobe in this distribution are licensed under GPLv3 or later. The upstream archives contain the license texts and copyright notices for each component. Quick Converter invokes these binaries as separate processes.

To build on an Apple Silicon Mac with the Xcode command line tools, CMake and pkg-config installed:

```sh
./build-ffmpeg.sh "$(mktemp -d)"
```

The binaries are written to the build directory under `prefix/bin/`. The release builds target macOS 13.5 and link the included libraries statically. Apple code signing and notarization change the distribution signatures and require the publisher's credentials. The rebuilt executables can be used independently without those credentials.
