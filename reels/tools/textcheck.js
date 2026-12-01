// Проверка надписей: доля блока за краем кадра и размер на экране по времени.
// Запуск: node tools/render.mjs --frames 0 --sub 1 --scale 0.25 --out tmp --eval "$(cat tools/textcheck.js)"
(() => {
  const v = window.vizaviScene, D = v.debug, T = v.three, cam = v.camera;
  const out = [];
  for (const tx of D.texts) {
    if (tx.t1 > 100 || tx.t0 < 0 || !String(tx.group.userData.vz).startsWith('Надпись')) continue;
    const rows = [];
    for (let t = tx.t0; t <= tx.t1 + 1e-6; t += 0.1) {
      D.setTime(t, 0, 1, false); v.scene.updateMatrixWorld(true); tx.group.updateMatrixWorld(true); cam.updateMatrixWorld();
      const w = tx.width / 2, h = tx.height / 2; let x0 = 9, x1 = -9, y0 = 9, y1 = -9, behind = 0, dmin = 1e9;
      for (const [cx, cy] of [[-w, -h], [w, -h], [w, h], [-w, h], [0, 0]]) {
        const p = new T.Vector3(cx, cy, 0).applyMatrix4(tx.inner.matrixWorld);
        dmin = Math.min(dmin, p.distanceTo(cam.position));
        const q = p.clone().project(cam); if (q.z > 1) behind = 1;
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      const W = x1 - x0, H = y1 - y0;
      const visW = Math.max(0, Math.min(1, x1) - Math.max(-1, x0)), visH = Math.max(0, Math.min(1, y1) - Math.max(-1, y0));
      const cut = 1 - (visW * visH) / Math.max(1e-6, W * H);
      rows.push(`${t.toFixed(1)}: w${(W / 2 * 100).toFixed(0)}% y${((y0 + 1) / 2 * 100).toFixed(0)}-${((y1 + 1) / 2 * 100).toFixed(0)}% cut${(cut * 100).toFixed(0)}%${behind ? ' BEHIND' : ''} d${dmin.toFixed(1)}`);
    }
    out.push(tx.group.userData.vz + ' [' + tx.t0 + '–' + tx.t1 + ']\n  ' + rows.join('\n  '));
  }
  return out.join('\n');
})()
