#!/bin/bash
# три вида героя: спереди, сбоку, три четверти; ночью (кадр 60) и после вспышки (кадр 1470)
cd "$(dirname "$0")/.." 
OUT=${1:-hero1}; SUB=${2:-3}; SC=${3:-0.5}
E="-0.7071"
view() { # name px py pz lx ly lz mm
  node tools/render.mjs --frames 60,1470 --sub $SUB --scale $SC --out $OUT --prefix "$1_" --pre "vizaviScene.debug.DBG.cam={pos:[$2,$3,$4],look:[$5,$6,$7],mm:$8,ap:0.003}" 2>&1 | grep -E "error|pageerror" ;
}
view front  -15.6 5.2 -15.6   0 4.6 0   35
view side   12.6 5.5 -3.4     0 4.6 0   26
view q34    -3.0 6.0 -12.9    0 4.4 0   28
ls проверка/$OUT
