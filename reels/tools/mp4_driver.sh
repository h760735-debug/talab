#!/bin/bash
# Рендер ролика в MP4 кусками по 5 с: tools/mp4_driver.sh НОМЕР_ПРОЦЕССА ЧИСЛО_ПРОЦЕССОВ ПОДКАДРЫ
# Готовые куски пропускаются, поэтому после перезапуска контейнера команду можно просто запустить снова.
cd "$(dirname "$0")/.."
W=$1; N=$2; SUB=$3
for s in $(seq 0 11); do
  [ $((s % N)) -ne "$W" ] && continue
  out=$(printf "проверка/mp4/seg_%02d.mp4" "$s")
  [ -f "$out" ] && continue
  node tools/render_mp4.mjs --from $((s*150)) --to $(((s+1)*150)) --sub "$SUB" --scale 1 --out "$out"
done
echo "worker $W finished"
