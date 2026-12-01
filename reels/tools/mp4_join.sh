#!/bin/bash
# Склейка 12 кусков (их делает tools/mp4_driver.sh) со звуком zvuk/mix.wav в один MP4.
#   bash tools/mp4_join.sh [выходной файл]        по умолчанию talab_video.mp4
# Куски с метками bt709 (новый tools/render_mp4.mjs) склеиваются без пересжатия.
# Старые куски без меток (матрица bt601) переводятся в bt709 с пересжатием.
set -euo pipefail
cd "$(dirname "$0")/.."
SEG=${SEG:-проверка/mp4}
AUDIO=${AUDIO:-zvuk/mix.wav}
OUT=${1:-talab_video.mp4}
FPS=${FPS:-30}; PER=${PER:-$((5 * FPS))}; VDUR=${VDUR:-72}; NSEG=$(((VDUR * FPS + PER - 1) / PER))   # как в tools/mp4_driver.sh

n=$(ls "$SEG"/seg_[0-9][0-9].mp4 2>/dev/null | wc -l)
[ "$n" -eq "$NSEG" ] || { echo "кусков $n из $NSEG: рендер не закончен"; exit 1; }
for f in "$SEG"/seg_[0-9][0-9].mp4; do echo "file '$(realpath "$f")'"; done > "$SEG/list.txt"

cs=$(ffprobe -v error -select_streams v:0 -show_entries stream=color_space -of csv=p=0 "$SEG/seg_00.mp4")
if [ "$cs" = bt709 ]; then
  echo "куски в bt709: склейка без пересжатия"
  V=(-c:v copy)
else
  echo "куски без меток (bt601): перевод в bt709 с пересжатием"
  V=(-vf colormatrix=bt601:bt709 -c:v libx264 -preset slow -crf 17 -maxrate 16M -bufsize 32M
     -profile:v high -level:v "$([ "$FPS" -gt 30 ] && echo 4.2 || echo 4.1)" -pix_fmt yuv420p
     -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -r "$FPS" -g $((2 * FPS)))
fi

ffmpeg -y -v error -stats -f concat -safe 0 -i "$SEG/list.txt" -i "$AUDIO" -map 0:v -map 1:a "${V[@]}" \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart -metadata title="talab.uz" -f mp4 "$OUT.part"
mv "$OUT.part" "$OUT"
echo "готово: $OUT"
ffprobe -v error -select_streams v:0 -count_packets \
  -show_entries stream=width,height,r_frame_rate,nb_read_packets,color_space -of default=nw=1 "$OUT"
