#!/usr/bin/env bash
# Makes the films the phone tests play. They aren't kept in the repository.
#   film.mp4   two minutes of a test picture and a quiet tone
#   film.mkv   two minutes that no page can play: HEVC in 10 bits, and DTS
#   films/     ten seconds of each kind that a browser can't play well, or may not
# In the middle of each picture is a green square, which a test can look for on the screen.
set -euo pipefail
cd "$(dirname "$0")/../app/src/androidTest/assets"
here="$OLDPWD/$(dirname "$0")"
green='testsrc2=size=320x180:rate=24:duration=120,drawbox=x=120:y=50:w=80:h=80:color=0x00c000:t=fill'
[ -s film.mp4 ] || ffmpeg -v error -y -f lavfi -i "$green" -f lavfi -i sine=frequency=330:duration=120 \
  -af volume=0.1 -c:v libx264 -preset veryfast -crf 34 -g 48 -pix_fmt yuv420p -c:a aac -b:a 48k -movflags +faststart film.mp4
[ -s film.mkv ] || ffmpeg -v error -y -f lavfi -i "$green" -f lavfi -i sine=frequency=330:duration=120:sample_rate=48000 -af volume=0.1,aformat=channel_layouts=5.1 \
  -c:v libx265 -preset veryfast -crf 34 -x265-params log-level=error -g 120 -pix_fmt yuv420p10le -c:a dca -b:a 768k -strict -2 film.mkv

mkdir -p films
words="$(mktemp -d)"
trap 'rm -rf "$words"' EXIT
printf '1\n00:00:01,000 --> 00:00:03,000\nHello.\n\n2\n00:00:04,000 --> 00:00:06,000\n<i>Who is</i> there?\n' > "$words/one.srt"
ffmpeg -v error -y -i "$words/one.srt" "$words/one.ass"
node "$here/pgs.ts" "$words/one.sup"

# film <name> <picture...> -- <sound...>: a key picture only every five seconds, as in real films.
film() {
  local name="$1" picture=() ; shift
  while [ "$1" != -- ]; do picture+=("$1"); shift; done; shift
  [ -s "films/$name" ] || ffmpeg -v error -y -f lavfi -i "testsrc2=size=320x180:rate=24:duration=10,drawbox=x=120:y=50:w=80:h=80:color=0x00c000:t=fill" \
    -f lavfi -i "sine=frequency=330:duration=10:sample_rate=48000,volume=0.1,aformat=channel_layouts=5.1" \
    "${picture[@]}" -g 120 "$@" "films/$name"
}
eight=(-pix_fmt yuv420p) ten=(-pix_fmt yuv420p10le)
hdr=(-color_primaries bt2020 -color_trc smpte2084 -colorspace bt2020nc)
h264=(-c:v libx264 -preset veryfast -crf 30) hevc=(-c:v libx265 -preset veryfast -crf 30 -x265-params log-level=error)
# As films from a shop are: a key picture every second, and none after it needs one from before.
closed=(-c:v libx265 -preset veryfast -crf 30 -x265-params log-level=error:open-gop=0:keyint=24)
av1=(-c:v libaom-av1 -cpu-used 8 -crf 45) stereo=(-ac 2)
film h264.aac.mkv "${h264[@]}" "${eight[@]}" -- "${stereo[@]}" -c:a aac
film h264.ac3.mkv "${h264[@]}" "${eight[@]}" -- -c:a ac3
film h264-10.eac3.mkv "${h264[@]}" "${ten[@]}" -- -c:a eac3
film hevc.eac3.mkv "${hevc[@]}" "${eight[@]}" -- -c:a eac3
film hevc-10.dts.mkv "${closed[@]}" "${ten[@]}" -- -c:a dca -strict -2
film hevc-hdr.truehd.mkv "${hevc[@]}" "${ten[@]}" "${hdr[@]}" -- -c:a truehd -strict -2
film av1.opus.mkv "${av1[@]}" "${eight[@]}" -- "${stereo[@]}" -c:a libopus
film av1-10.ac3.mkv "${av1[@]}" "${ten[@]}" -- -c:a ac3
film vp9.flac.mkv -c:v libvpx-vp9 -deadline realtime -cpu-used 8 -crf 45 -b:v 0 "${eight[@]}" -- "${stereo[@]}" -c:a flac
film mpeg4.mp3.avi -c:v mpeg4 -vtag XVID -q:v 8 "${eight[@]}" -- "${stereo[@]}" -c:a libmp3lame
film mpeg2.ac3.ts -c:v mpeg2video -q:v 8 -aspect 4:3 "${eight[@]}" -- -c:a ac3
film h264.dts.ts "${h264[@]}" "${eight[@]}" -- -c:a dca -strict -2

# Two sounds and four kinds of captions in one file. Those of a DVD say themselves when they end.
[ -s films/tracks.mkv ] || ffmpeg -v error -y -i films/h264.ac3.mkv -i films/h264.aac.mkv -i "$words/one.srt" -i "$words/one.ass" -itsoffset 1 -i "$words/one.sup" \
  -itsoffset 1 -fix_sub_duration -i "$words/one.sup" -map 0 -map 1:a -map 2 -map 3 -map 4 -map 5 -c copy -c:s:3 dvdsub \
  -metadata:s:a:0 language=eng -metadata:s:a:0 title=Surround -metadata:s:a:1 language=hin \
  -metadata:s:s:0 language=eng -metadata:s:s:1 language=hin -metadata:s:s:2 language=eng -metadata:s:s:3 language=fra \
  -disposition:a:0 default -disposition:s:0 0 -disposition:s:2 forced films/tracks.mkv
