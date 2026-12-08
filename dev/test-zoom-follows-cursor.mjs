// The visible cursor stays on the thing while the bridge zooms with the wheel
// (Peter, 2026-12-08: "der Zoom scheint nicht dem Mauscursor zu folgen").
// Samples every frame: the distance between the cursor and the thing, and
// that every wheel event is sent at the cursor's position. DEV ONLY.
//   node dev/test-zoom-follows-cursor.mjs [videoDir]
import { openStudy } from './run.mjs';

const video = process.argv[2];
const s = await openStudy(video ? { video } : {});
let failed = 0;
const check = (ok, text) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + text);
  if (!ok) failed++;
};
for (const [id, level] of [
  ['planet:1:27:4', 'mid'],
  ['fleet:u-me', 'close'],
  ['system:1:12', 'close'],
  ['planet:1:27:2', 'max'],
]) {
  const r = await s.page.evaluate(
    async ([id, level]) => {
      const cur = () => {
        const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(document.getElementById('nova-dev-cursor')?.style.transform || '');
        return m ? { x: +m[1], y: +m[2] } : null;
      };
      const wheels = [];
      const map = document.getElementById('map');
      const onWheel = (e) => {
        const c = cur();
        wheels.push(c ? Math.hypot(c.x - e.clientX, c.y - e.clientY) : 999);
      };
      map.addEventListener('wheel', onWheel, { capture: true });
      const before = JSON.stringify([window.NovaDev.state().selection, window.NovaDev.state().windows]);
      const res = await window.NovaDev.exec('zoomTo', { id, level });
      const after = JSON.stringify([window.NovaDev.state().selection, window.NovaDev.state().windows]);
      map.removeEventListener('wheel', onWheel, { capture: true });
      const rect = map.getBoundingClientRect();
      const c = cur();
      const end = Math.hypot(c.x - (rect.left + res.screen.x), c.y - (rect.top + res.screen.y));
      return { k: res.k, wheels: wheels.length, wheelOff: Math.max(0, ...wheels), end, same: before === after, before, after };
    },
    [id, level],
  );
  check(r.wheels > 0, `${id} ${level}: ${r.wheels} wheel events, k=${r.k}`);
  check(r.wheelOff < 1, `${id} ${level}: every wheel event at the cursor (max ${r.wheelOff.toFixed(2)} px off)`);
  check(r.same, `${id} ${level}: zooming selects and opens nothing (${r.before} -> ${r.after})`);
  check(r.end < 8, `${id} ${level}: the cursor ends on the thing (${r.end.toFixed(1)} px)`);
}
check(s.errors.length === 0, 'no page errors ' + s.errors.join('; '));
await s.close();
process.exit(failed ? 1 : 0);
