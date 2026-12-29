#!/usr/bin/env bash
# Makes the film the phone tests play: two minutes of a test picture and a quiet tone. It isn't kept in the repository.
set -euo pipefail
to="$(dirname "$0")/../app/src/androidTest/assets/film.mp4"
[ -s "$to" ] && exit 0
ffmpeg -v error -y -f lavfi -i testsrc2=size=320x180:rate=24:duration=120 -f lavfi -i sine=frequency=330:duration=120 \
  -af volume=0.1 -c:v libx264 -preset veryfast -crf 34 -g 48 -pix_fmt yuv420p -c:a aac -b:a 48k -movflags +faststart "$to"
