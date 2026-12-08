// Regression test for the zoom/selection bug "a ship near a planet: the view or
// the selection goes to the planet instead of the ship". DEV ONLY.
//   node dev/test-zoom-ship-near-planet.mjs      (exit code 1 while the bug exists)
import { openStudy } from './run.mjs';

const s = await openStudy();
await s.exec('cursor', { on: false });
let failed = 0;
const check = (ok, text) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + text);
  if (!ok) failed++;
};

// "fleet:u-me" is the own fleet standing at planet 1:27:4 (ship and planet share a spot).
for (const level of ['close', 'mid', 'max']) {
  const z = await s.exec('zoomTo', { id: 'fleet:u-me', level });
  check(
    Math.abs(z.k - (await s.exec('entities', { q: 'fleet:u-me' }))[0].zoom[level]) < 0.5,
    `zoom ${level} reaches its level (k=${z.k})`,
  );
  // a click on the ship at that spot selects the ship, not the planet
  const c = await s.exec('clickEntity', { id: 'fleet:u-me' });
  check(
    c.selection?.id === 'fleet:u-me',
    `zoom ${level}: a click on the ship selects the ship (selected: ${c.selection?.id ?? 'nothing'})`,
  );
}
check(s.errors.length === 0, 'no page errors ' + s.errors.join('; '));
await s.close();
process.exit(failed ? 1 : 0);
