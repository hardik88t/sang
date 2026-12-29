#!/usr/bin/env bash
# Builds the decoders a phone can lack into <out>/<kind of processor>/libdecoders.so, from the source of FFmpeg and, for
# AV1, dav1d. Gradle runs it when something here changed (app/build.gradle.kts). Needs Linux, make, ninja, pkg-config,
# Python and the Android NDK.
#   ANDROID_NDK=… android/decoders/build.sh <out> arm64-v8a armeabi-v7a x86_64
#
# FFmpeg stays under the LGPL 2.1 this way: nothing that is only under the GPL is switched on. See docs/android.md, Licences.
set -euo pipefail
out="$(realpath -m "$1")"; shift
cd "$(dirname "$0")"

decoders=ac3,eac3,dca,truehd,mp2float,mp3float,aac,h264,hevc,libdav1d,mpeg1video,mpeg2video,mpeg4,h263,msmpeg4v2,msmpeg4v3,vc1
tools="${ANDROID_NDK:?}/toolchains/llvm/prebuilt/linux-x86_64/bin"
mkdir -p build

# fetch <file> <sha256> <address>: only what it was when someone here looked at it.
fetch() {
  [ -f "build/$1" ] || curl -fsSL --retry 5 --retry-all-errors -o "build/$1" "$3"
  echo "$2  build/$1" | sha256sum --check --quiet
}
# source_of <name> <sha256> <address>: unpacked in build/<name>.
source_of() {
  [ ! -d "build/$1" ] || return 0
  fetch "$1.tar.xz" "$2" "$3"
  mkdir "build/$1.new" && tar -xf "build/$1.tar.xz" -C "build/$1.new" --strip-components=1
  mv "build/$1.new" "build/$1"
}
source_of ffmpeg-9.1 1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz
source_of dav1d-1.6.0 bf6e056c1260cd0de03bacc41a49c738809750c7c3544ec2629070dc512562b7 https://downloads.videolan.org/pub/videolan/dav1d/1.6.0/dav1d-1.6.0.tar.xz
# What dav1d is built with. A wheel is a zip that Python can run from.
if [ ! -d build/meson ]; then
  fetch meson.whl a00d772ab99f1388b360f9641563927261b27856f61d0f34e3efee791967acf7 \
    https://files.pythonhosted.org/packages/03/61/c3c6dffe016ccdbb39811912124207cbc184720c37db79fc16536c738038/meson-1.13.1-py3-none-any.whl
  python3 -m zipfile -e build/meson.whl build/meson
fi

for abi in "$@"; do
  asm=true
  case "$abi" in
    arm64-v8a) target=aarch64-linux-android29 cpu=aarch64 how=(--arch=aarch64) ;;
    armeabi-v7a) target=armv7a-linux-androideabi29 cpu=arm how=(--arch=arm --cpu=armv7-a) ;;
    # Emulators: slower, but nothing more to install.
    x86_64) target=x86_64-linux-android29 cpu=x86_64 asm=false how=(--arch=x86_64 --disable-x86asm) ;;
    *) echo "Which processor is $abi?" >&2; exit 1 ;;
  esac
  cc="$tools/clang --target=$target"
  made="$PWD/build/$abi"
  rm -rf "$made"
  mkdir -p "$made/ffmpeg" "$out/$abi"

  cat > "$made/phone.ini" <<INI
[binaries]
c = ['$tools/clang', '--target=$target']
ar = '$tools/llvm-ar'
nm = '$tools/llvm-nm'
strip = '$tools/llvm-strip'
[built-in options]
c_args = ['-ffunction-sections', '-fdata-sections']
[host_machine]
system = 'android'
cpu_family = '$cpu'
cpu = '$cpu'
endian = 'little'
INI
  export PYTHONPATH="$PWD/build/meson"
  python3 -m mesonbuild.mesonmain setup "$made/dav1d" build/dav1d-1.6.0 --cross-file "$made/phone.ini" \
    --prefix="$made/out" --libdir=lib --buildtype=release --default-library=static \
    -Denable_tools=false -Denable_tests=false -Dlogging=false -Denable_asm=$asm > "$made/dav1d.log"
  ninja -C "$made/dav1d" install >> "$made/dav1d.log"

  (
    cd "$made/ffmpeg"
    PKG_CONFIG_LIBDIR="$made/out/lib/pkgconfig" ../../ffmpeg-9.1/configure --quiet --prefix="$made/out" --target-os=android --enable-cross-compile "${how[@]}" \
      --cc="$cc" --as="$cc" --ld="$cc" --ar="$tools/llvm-ar" --nm="$tools/llvm-nm" --ranlib="$tools/llvm-ranlib" --strip="$tools/llvm-strip" \
      --pkg-config=pkg-config --extra-cflags="-ffunction-sections -fdata-sections -fvisibility=hidden -w" \
      --enable-pic --disable-everything --disable-autodetect --disable-programs --disable-doc --disable-debug \
      --disable-avdevice --disable-avfilter --disable-avformat --disable-network --enable-libdav1d --enable-decoder="$decoders"
    make -s -j"$(nproc)" install > /dev/null
  )
  $cc -std=c17 -O2 -fPIC -shared -Wall -Wextra -Werror -fvisibility=hidden -ffunction-sections -fdata-sections \
    -I"$made/out/include" decoders.c colours.c -o "$out/$abi/libdecoders.so" -L"$made/out/lib" \
    -lavcodec -ldav1d -lswscale -lswresample -lavutil -lm -landroid -lnativewindow \
    -Wl,--gc-sections,--exclude-libs,ALL,-Bsymbolic,-z,max-page-size=16384,-s
done
