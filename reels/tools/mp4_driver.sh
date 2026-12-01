#!/bin/bash
# Рендер ролика в MP4 кусками: [FPS=60] [SEG=папка] [PER=кадров в куске] bash tools/mp4_driver.sh ПОДКАДРЫ
# Процессов можно запустить сколько угодно: каждый берёт следующий свободный кусок (метка — папка SEG/.claim_N).
# Готовые куски пропускаются. После перезапуска контейнера удалите метки .claim_* у кусков без готового файла
# и запустите процессы снова.
cd "$(dirname "$0")/.."
SUB=$1; FPS=${FPS:-30}; SEG=${SEG:-проверка/mp4}; PER=${PER:-$((5 * FPS))}; VDUR=${VDUR:-72}   # длина ролика, с (сцена 60 с × 1,2)
TOTAL=$((VDUR * FPS)); NSEG=$(((TOTAL + PER - 1) / PER))
mkdir -p "$SEG"
for s in $(seq 0 $((NSEG - 1))); do
  out=$(printf "%s/seg_%02d.mp4" "$SEG" "$s")
  [ -f "$out" ] && continue
  mkdir "$SEG/.claim_$s" 2>/dev/null || continue   # этот кусок уже взял другой процесс
  to=$(((s + 1) * PER)); [ "$to" -gt "$TOTAL" ] && to=$TOTAL
  node tools/render_mp4.mjs --from $((s * PER)) --to "$to" --sub "$SUB" --scale 1 --fps "$FPS" --out "$out"
done
echo "worker $$ finished"
