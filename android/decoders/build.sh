#!/usr/bin/env bash
# Builds the decoders a phone can lack, from FFmpeg's own source, into <out>/<kind of processor>/libdecoders.so.
# Gradle runs it when something here changed (app/decoders.gradle.kts). Needs Linux, make and the Android NDK.
#   ANDROID_NDK=… android/decoders/build.sh <out> arm64-v8a armeabi-v7a x86_64
#
# FFmpeg stays under the LGPL 2.1 this way: nothing that is only under the GPL is switched on. See docs/android.md, Licences.
set -euo pipefail
out="$(realpath -m "$1")"; shift
cd "$(dirname "$0")"

version=9.1
sum=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
decoders=ac3,eac3,dca,truehd,mp2float,mp3float,aac,h264,hevc,mpeg1video,mpeg2video,mpeg4,h263,msmpeg4v2,msmpeg4v3,vc1
tools="${ANDROID_NDK:?}/toolchains/llvm/prebuilt/linux-x86_64/bin"

source="$PWD/build/ffmpeg-$version"
if [ ! -x "$source/configure" ]; then
  mkdir -p build
  curl -fsSL --retry 5 --retry-all-errors -o build/ffmpeg.tar.xz "https://ffmpeg.org/releases/ffmpeg-$version.tar.xz"
  echo "$sum  build/ffmpeg.tar.xz" | sha256sum --check --quiet
  tar -xf build/ffmpeg.tar.xz -C build
fi

for abi in "$@"; do
  case "$abi" in
    arm64-v8a) target=aarch64-linux-android29 how=(--arch=aarch64) ;;
    armeabi-v7a) target=armv7a-linux-androideabi29 how=(--arch=arm --cpu=armv7-a) ;;
    # Emulators: slower, but nothing more to install.
    x86_64) target=x86_64-linux-android29 how=(--arch=x86_64 --disable-x86asm) ;;
    *) echo "Which processor is $abi?" >&2; exit 1 ;;
  esac
  cc="$tools/clang --target=$target"
  made="$PWD/build/$abi"
  mkdir -p "$made" "$out/$abi"
  (
    cd "$made"
    "$source/configure" --quiet --prefix="$made/out" --target-os=android --enable-cross-compile "${how[@]}" \
      --cc="$cc" --as="$cc" --ld="$cc" --ar="$tools/llvm-ar" --nm="$tools/llvm-nm" --ranlib="$tools/llvm-ranlib" --strip="$tools/llvm-strip" \
      --extra-cflags="-ffunction-sections -fdata-sections -fvisibility=hidden -w" \
      --enable-pic --disable-everything --disable-autodetect --disable-programs --disable-doc --disable-debug \
      --disable-avdevice --disable-avfilter --disable-avformat --disable-network --enable-decoder="$decoders"
    make -s -j"$(nproc)" install > /dev/null
  )
  $cc -std=c17 -O2 -fPIC -shared -Wall -Wextra -Werror -fvisibility=hidden -ffunction-sections -fdata-sections \
    -I"$made/out/include" decoders.c -o "$out/$abi/libdecoders.so" -L"$made/out/lib" \
    -lavcodec -lswscale -lswresample -lavutil -lm -landroid -lnativewindow \
    -Wl,--gc-sections,--exclude-libs,ALL,-Bsymbolic,-z,max-page-size=16384,-s
done
