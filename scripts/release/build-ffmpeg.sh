#!/bin/bash
set -euo pipefail

source_dir=$(cd "$(dirname "$0")" && pwd -P)
build_dir=${1:?Usage: build-ffmpeg.sh build-directory}
mkdir -p "$build_dir"
cd "$build_dir"
build_dir=$(pwd -P)
prefix="$build_dir/prefix"
cmake_bin=${CMAKE:-cmake}
jobs=${JOBS:-$(sysctl -n hw.ncpu)}

export MACOSX_DEPLOYMENT_TARGET=13.5
export CC=clang CXX=clang++
export CFLAGS="-O2 -mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET"
export CXXFLAGS="$CFLAGS"
export LDFLAGS="-mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET"
export PKG_CONFIG_LIBDIR="$prefix/lib/pkgconfig"
unset PKG_CONFIG_PATH
(cd "$source_dir" && shasum -a 256 -c SHA256SUMS)

tar -xzf "$source_dir/x264-b35605ac.tar.gz"
(
  cd x264-b35605ace3ddf7c1a5d67a2eb553f034aef41d55
  ./configure --prefix="$prefix" --enable-static --enable-pic --disable-cli
  make -j"$jobs"
  make install
)

tar -xzf "$source_dir/lame-4.0.tar.gz"
(
  cd lame-4.0
  ./configure --prefix="$prefix" --disable-shared --enable-static --disable-frontend --disable-decoder
  make -j"$jobs"
  make install
)

tar -xzf "$source_dir/x265_4.3.tar.gz"
x265_options=(-DENABLE_SHARED=OFF -DENABLE_CLI=OFF -DCMAKE_BUILD_TYPE=Release
  -DCMAKE_OSX_ARCHITECTURES=arm64 "-DCMAKE_OSX_DEPLOYMENT_TARGET=$MACOSX_DEPLOYMENT_TARGET"
  "-DCMAKE_INSTALL_PREFIX=$prefix")
for depth in 10 12; do
  depth_flags=(-DHIGH_BIT_DEPTH=ON -DEXPORT_C_API=OFF)
  if [[ $depth == 12 ]]; then depth_flags+=(-DMAIN12=ON); fi
  "$cmake_bin" -S x265_4.3/source -B "x265-$depth" "${x265_options[@]}" "${depth_flags[@]}"
  "$cmake_bin" --build "x265-$depth" -j "$jobs"
done
"$cmake_bin" -S x265_4.3/source -B x265-8 "${x265_options[@]}" \
  -DLINKED_10BIT=ON -DLINKED_12BIT=ON \
  "-DEXTRA_LIB=$build_dir/x265-10/libx265.a;$build_dir/x265-12/libx265.a"
"$cmake_bin" --build x265-8 -j "$jobs"
"$cmake_bin" --install x265-8
libtool -static -o libx265.a x265-8/libx265.a x265-10/libx265.a x265-12/libx265.a
mv libx265.a "$prefix/lib/libx265.a"

tar -xf "$source_dir/ffmpeg-9.1.tar.xz"
(
  cd ffmpeg-9.1
  ./configure --prefix="$prefix" --arch=arm64 --disable-autodetect \
    --disable-shared --enable-static --disable-doc --disable-ffplay \
    --enable-gpl --enable-version3 --enable-videotoolbox --enable-audiotoolbox \
    --enable-zlib --enable-libx264 --enable-libx265 --enable-libmp3lame \
    --pkg-config-flags=--static --extra-cflags="-I$prefix/include $CFLAGS" \
    --extra-ldflags="-L$prefix/lib $LDFLAGS" --extra-libs=-lc++
  make -j"$jobs" ffmpeg ffprobe
  mkdir -p "$prefix/bin"
  install -m 755 ffmpeg ffprobe "$prefix/bin/"
)
