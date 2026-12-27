#!/usr/bin/env bash
# Puts ffmpeg and ffprobe on the PATH from ~/ffmpeg, filling that folder first if the cache had none.
set -euo pipefail
dir=~/ffmpeg
if [ ! -x "$dir/ffprobe" ]; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq --no-install-recommends ffmpeg
  mkdir -p "$dir/lib"
  for name in ffmpeg ffprobe; do
    real=$(command -v "$name")
    # Everything it links to, but not the C library, which has to be the machine's own.
    ldd "$real" | awk '$3 ~ /^\// { print $3 }' | grep -vE '/(libc|libm|libdl|libpthread|librt)\.so' | xargs -I{} cp -Ln {} "$dir/lib/" || true
    cp "$real" "$dir/$name.bin"
    printf '#!/bin/sh\nLD_LIBRARY_PATH="%s/lib" exec "%s/%s.bin" "$@"\n' "$dir" "$dir" "$name" > "$dir/$name"
    chmod +x "$dir/$name"
  done
fi
echo "$dir" >> "$GITHUB_PATH"
"$dir/ffmpeg" -version | head -1
"$dir/ffprobe" -version | head -1
