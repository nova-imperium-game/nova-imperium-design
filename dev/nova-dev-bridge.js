/* Nova Imperium: dev control bridge for the V3 design study.
 *
 * DEV ONLY. This file is never part of the game build. It is loaded by the
 * dev runner (dev/run.mjs, Playwright) or by the study artifact copy that
 * Peter watches live. It adds `window.NovaDev`:
 *
 *   NovaDev.entities({kind, q})   every thing on the map with a stable id
 *   NovaDev.ui()                  every clickable element with id and description
 *   NovaDev.state()               camera, selection, open windows
 *   NovaDev.exec(op, args)        run one command (see OPS), returns JSON
 *
 * Zoom uses the same wheel path as the player: real WheelEvents on the map
 * canvas at the entity's current screen position (see wheelZoom).
 * Optionally the commands arrive through the artifact database (queue in
 * `devq`, results in `devr`) and are played with a visible cursor.
 */
(function () {
  'use strict';
  if (window.NovaDev) return;
  const NOVA_DEV_BRIDGE = 1;

  const num = (v) => Math.round(v * 1000) / 1000;
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A synthetic pointer has no active pointer for setPointerCapture; the study
  // would stop in its pointerdown handler. Only the bridge relaxes this.
  const capture = cv.setPointerCapture.bind(cv);
  cv.setPointerCapture = (id) => {
    try {
      capture(id);
    } catch (e) {
      /* synthetic pointer */
    }
  };

  /* ---------- the map: screen <-> world ---------- */
  const toWorld = (sx, sy) => ({
    x: (sx - W / 2) / cam.k + cam.x,
    y: (sy - H / 2) / cam.k + cam.y,
  });
  const canvasRect = () => cv.getBoundingClientRect();

  /** Zoom levels (cam.k) per kind: close, mid, max. Clamped to the allowed range. */
  const LEVELS = {
    galaxy: { close: 0.3, mid: 0.8, max: 1.35 },
    system: { close: 6, mid: 22, max: 90 },
    planet: { close: 60, mid: 380, max: 1200 },
    fleet: { close: 20, mid: 60, max: 200 },
    site: { close: 3, mid: 14, max: 60 },
  };
  const levelsOf = (kind) => {
    const L = LEVELS[kind] || LEVELS.system;
    const lo = typeof fgMinK === 'function' ? fgMinK() : 0.03;
    const c = (k) => num(Math.min(2600, Math.max(lo, k)));
    return { close: c(L.close), mid: c(L.mid), max: c(L.max) };
  };

  /** Current screen position of a fleet's lead ship (same maths as the draw loop). */
  function fleetScreen(f) {
    const a = refScreen(f.from);
    const b = refScreen(f.to);
    const q = trvAt(flPts(f, a, b), fracOf(f));
    return { x: q[0], y: q[1] };
  }

  /** All things on the map. Positions are in world units, `screen` is now. */
  function entities(filter) {
    const out = [];
    const add = (e) => {
      const s = e.screen || { x: SX(e.world.x), y: SY(e.world.y) };
      e.screen = { x: num(s.x), y: num(s.y) };
      e.world = { x: num(e.world.x), y: num(e.world.y) };
      e.zoom = levelsOf(e.kind);
      out.push(e);
    };
    GAL.forEach((g) =>
      add({
        id: 'galaxy:' + g.id,
        kind: 'galaxy',
        name: g.name,
        description: 'Galaxie ' + g.id + ' mit 50 Systemen',
        world: { x: g.x, y: g.y },
      }),
    );
    for (const key of Object.keys(SYSP)) {
      const [g, s] = key.split(':');
      add({
        id: 'system:' + key,
        kind: 'system',
        name: 'System ' + key,
        description: 'Sonnensystem ' + s + ' in Galaxie ' + g,
        world: SYSP[key],
      });
    }
    PL.forEach((p) => {
      const w = plW(p);
      const q = plScreen(p);
      add({
        id: 'planet:' + p.id,
        kind: 'planet',
        name: p.name,
        description:
          'Welt ' +
          p.id +
          ', Besitzer ' +
          p.ownerName +
          (p.type !== undefined ? ', Typ ' + (TYPES[p.type] ? TYPES[p.type].n : p.type) : ''),
        world: w,
        screen: { x: q.x, y: q.y },
      });
    });
    flightList().forEach((f) => {
      const s = fleetScreen(f);
      const w = toWorld(s.x, s.y);
      add({
        id: 'fleet:' + f.id,
        kind: 'fleet',
        name: f.label || f.id,
        description:
          (f.kind === 'enemy' ? 'Feindliche Flotte' : 'Flotte') +
          ', Auftrag ' +
          (f.mission || '-') +
          ', von ' +
          tname(f.from) +
          ' nach ' +
          tname(f.to),
        world: w,
        screen: s,
        moving: true,
      });
    });
    (typeof SITES !== 'undefined' ? SITES : []).forEach((s) =>
      add({
        id: 'site:' + s.id,
        kind: 'site',
        name: s.n,
        description: s.kind + (s.core ? ' (Kern)' : ' (Expeditionsort)'),
        world: { x: s.x, y: s.y },
      }),
    );
    const { kind, q } = filter || {};
    return out.filter(
      (e) =>
        (!kind || e.kind === kind) &&
        (!q || (e.id + ' ' + e.name + ' ' + e.description).toLowerCase().includes(String(q).toLowerCase())),
    );
  }

  const byId = (id) => entities().find((e) => e.id === id);

  /** What a click at (sx, sy) would hit, by the study's own rules (pick / pickLine). */
  function pickAt(sx, sy) {
    const h = pick(sx, sy);
    const lf = pickLine(sx, sy);
    return {
      hit: h ? { t: h.t, id: h.pl ? 'planet:' + h.pl.id : h.id || null, pri: h.pri } : null,
      line: lf ? { id: 'fleet:' + lf.f.id } : null,
    };
  }

  /* ---------- visible cursor ---------- */
  let cursor = null;
  function cursorEl() {
    if (cursor) return cursor;
    cursor = document.createElement('div');
    cursor.id = 'nova-dev-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.style.cssText =
      'position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border:3px solid #ff4a3a;' +
      'border-radius:50%;background:rgba(255,74,58,.25);pointer-events:none;z-index:2147483647;' +
      'transition:transform .35s ease-out;transform:translate(-100px,-100px);box-shadow:0 0 12px #ff4a3a';
    document.body.appendChild(cursor);
    return cursor;
  }
  async function moveCursor(x, y, ms) {
    const c = cursorEl();
    c.style.transition = ms === 0 ? 'none' : 'transform ' + (ms === undefined ? 350 : ms) + 'ms ease-out';
    c.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    if (ms !== 0) await sleep(ms === undefined ? 380 : ms + 30);
  }
  function ripple(x, y) {
    const r = document.createElement('div');
    r.style.cssText =
      'position:fixed;left:' + x + 'px;top:' + y + 'px;width:12px;height:12px;margin:-6px 0 0 -6px;' +
      'border:3px solid #ffd15a;border-radius:50%;pointer-events:none;z-index:2147483646;' +
      'transition:transform .6s ease-out,opacity .6s ease-out;opacity:1';
    document.body.appendChild(r);
    requestAnimationFrame(() => {
      r.style.transform = 'scale(5)';
      r.style.opacity = '0';
    });
    setTimeout(() => r.remove(), 700);
  }
  let showCursor = true;

  /* ---------- zoom through the player's wheel path ---------- */
  /**
   * Zooms to `level` (close|mid|max or a number) on entity `id`.
   * Every step is a real WheelEvent on the canvas at the entity's CURRENT
   * screen position, like a hand that keeps the mouse on the thing while
   * scrolling. Panning (when the entity is off screen) is a real pointer drag.
   */
  async function zoomTo(id, level) {
    const e = byId(id);
    if (!e) throw new Error('unknown entity ' + id);
    const target = typeof level === 'number' ? level : e.zoom[level || 'mid'];
    if (!target) throw new Error('unknown level ' + level);
    const r = canvasRect();
    const margin = 60;
    // 1. bring it on screen with a real drag (the player pans like this)
    let cur = byId(id).screen;
    if (cur.x < margin || cur.y < margin || cur.x > r.width - margin || cur.y > r.height - margin) {
      await drag(cur, { x: r.width / 2, y: r.height / 2 });
    }
    // 2. wheel steps until the camera factor is reached. The cursor glides to
    // the thing once, then sits on it: before every notch it jumps to where the
    // thing is NOW (orbits move while the zoom changes), as a hand would keep it there.
    // Whole pixels: a WheelEvent carries clientX/clientY as integers, as a mouse does.
    const at = () => {
      const s = byId(id).screen;
      return { x: Math.round(r.left + s.x), y: Math.round(r.top + s.y) };
    };
    if (showCursor) await moveCursor(at().x, at().y);
    let guard = 0;
    const naOn = () => typeof NA !== 'undefined' && NA.on;
    let captured = null;
    while (Math.abs(Math.log(cam.k / target)) > 0.01 && guard++ < 600) {
      // The study switches to its close-up ("Nahansicht") when the wheel zooms
      // far onto something it picks near the cursor (naPick). A player lands
      // there too; the bridge stops and reports what took the zoom.
      if (naOn()) {
        captured = { view: 'Nahansicht', of: NA.sel ? { t: NA.sel.t, id: NA.sel.id || (NA.sel.f && NA.sel.f.id) || null } : null };
        break;
      }
      const p = at();
      // wheel up (negative deltaY) zooms in; at most 60 per notch, a calm wheel
      const dy = Math.max(-60, Math.min(60, -Math.log(target / cam.k) / 0.0016));
      if (showCursor) await moveCursor(p.x, p.y, 0);
      cv.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
      await frame();
      if (showCursor) await moveCursor(at().x, at().y, 0);
      // Orbits move while the zoom changes: a hand pans the thing back into the middle.
      const now = byId(id).screen;
      if (Math.abs(now.x - r.width / 2) > r.width * 0.3 || Math.abs(now.y - r.height / 2) > r.height * 0.3)
        await drag(now, { x: r.width / 2, y: r.height / 2 });
    }
    if (captured) {
      const f = byId(id);
      return { id, level: level || 'mid', k: num(cam.k), captured, screen: f.screen };
    }
    // final centring, a few rounds: panning is exact, the orbit moves only with the zoom
    for (let i = 0; i < 3; i++) {
      const now = byId(id).screen;
      if (Math.hypot(now.x - r.width / 2, now.y - r.height / 2) < 1) break;
      await drag(now, { x: r.width / 2, y: r.height / 2 });
    }
    await frame();
    await frame();
    const f = byId(id);
    return { id, level: level || 'mid', k: num(cam.k), screen: f.screen, pick: pickAt(f.screen.x, f.screen.y) };
  }

  /**
   * A real pointer drag on the canvas that moves the map by b - a (pan).
   * The study counts a press that moves 5 px or less as a CLICK (it would
   * select whatever is there), so the hand first moves 30 px aside and then
   * to b: the map follows the whole path, and only b - a remains.
   */
  async function drag(a, b) {
    const r = canvasRect();
    const mk = (type, p) =>
      new PointerEvent(type, {
        pointerId: 1,
        clientX: Math.round(r.left + p.x),
        clientY: Math.round(r.top + p.y),
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
      });
    const side = { x: a.x, y: a.y + (a.y > r.height / 2 ? -30 : 30) };
    const path = [];
    for (let i = 1; i <= 4; i++) path.push({ x: a.x + ((side.x - a.x) * i) / 4, y: a.y + ((side.y - a.y) * i) / 4 });
    for (let i = 1; i <= 12; i++) path.push({ x: side.x + ((b.x - side.x) * i) / 12, y: side.y + ((b.y - side.y) * i) / 12 });
    cv.dispatchEvent(mk('pointerdown', a));
    for (const p of path) {
      if (showCursor) await moveCursor(Math.round(r.left + p.x), Math.round(r.top + p.y), 0);
      cv.dispatchEvent(mk('pointermove', p));
      await frame();
    }
    cv.dispatchEvent(mk('pointerup', b));
    await frame();
  }

  /* ---------- the interface: ids and descriptions ---------- */
  const SEL = 'button,a[href],input,select,textarea,[data-n],[role=button],[role=tab],[data-testid]';
  const slug = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
  function visible(el) {
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && st.pointerEvents !== 'none';
  }
  const labelOf = (el) =>
    (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  /** The id: data-testid, else data-n[:data-a], else role + label; duplicates get -2, -3. */
  function ui() {
    const seen = new Map();
    const list = [];
    document.querySelectorAll(SEL).forEach((el) => {
      if (el.id === 'nova-dev-cursor' || !visible(el)) return;
      const label = labelOf(el);
      const role = el.getAttribute('role') || el.tagName.toLowerCase();
      let base =
        el.getAttribute('data-testid') ||
        (el.dataset.n ? el.dataset.n + (el.dataset.a ? ':' + el.dataset.a : '') : '') ||
        (el.id ? '#' + el.id : '') ||
        role + ':' + slug(label);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      const id = n > 1 ? base + '~' + n : base;
      const tipText = el.getAttribute('data-tip') || '';
      const b = el.getBoundingClientRect();
      list.push({
        id,
        role,
        label,
        description: tipText.replace('|', ': '),
        enabled: !el.disabled && el.getAttribute('aria-disabled') !== 'true',
        value: 'value' in el && el.type !== 'button' ? el.value : undefined,
        screen: { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) },
        el,
      });
    });
    return list;
  }
  const uiPlain = () => ui().map(({ el, ...rest }) => rest);

  async function click(id) {
    const hit = ui().find((u) => u.id === id);
    if (!hit) throw new Error('unknown ui id ' + id);
    const { x, y } = hit.screen;
    if (showCursor) {
      await moveCursor(x, y);
      ripple(x, y);
    }
    const t = document.elementFromPoint(x, y) || hit.el;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      t.dispatchEvent(
        new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
        }),
      );
    await frame();
    return { id, clicked: true };
  }
  async function fill(id, value) {
    const hit = ui().find((u) => u.id === id);
    if (!hit) throw new Error('unknown ui id ' + id);
    if (showCursor) await moveCursor(hit.screen.x, hit.screen.y);
    hit.el.focus();
    hit.el.value = value;
    hit.el.dispatchEvent(new Event('input', { bubbles: true }));
    hit.el.dispatchEvent(new Event('change', { bubbles: true }));
    return { id, value };
  }
  /** Click the map at an entity's screen position, like a player (selection rules of the study apply). */
  async function clickEntity(id) {
    const e = byId(id);
    if (!e) throw new Error('unknown entity ' + id);
    const r = canvasRect();
    const cx = r.left + e.screen.x;
    const cy = r.top + e.screen.y;
    if (showCursor) {
      await moveCursor(cx, cy);
      ripple(cx, cy);
    }
    const mk = (type) =>
      new PointerEvent(type, { pointerId: 1, clientX: cx, clientY: cy, bubbles: true, cancelable: true, button: 0 });
    cv.dispatchEvent(mk('pointerdown'));
    cv.dispatchEvent(mk('pointerup'));
    await frame();
    return { id, at: e.screen, selection: state().selection };
  }

  function state() {
    return {
      camera: { x: num(cam.x), y: num(cam.y), k: num(cam.k) },
      viewport: { w: W, h: H },
      flying: !!fly,
      selection: S.sel ? { t: S.sel.t, id: S.sel.f ? 'fleet:' + S.sel.f.id : S.sel.pl ? 'planet:' + S.sel.pl.id : undefined } : null,
      windows: S.wins.map((w) => ({ id: w.id, type: w.type })),
      closeUp: typeof NA !== 'undefined' && NA.on ? { t: NA.sel && NA.sel.t, id: NA.sel && (NA.sel.id || (NA.sel.f && NA.sel.f.id)) } : null,
    };
  }

  /** What is in the picture: state, the things whose centre is on screen (by kind, nearest the middle first), the open windows' buttons. */
  function view() {
    const r = canvasRect();
    const on = entities()
      .filter((e) => e.screen.x >= 0 && e.screen.y >= 0 && e.screen.x <= r.width && e.screen.y <= r.height)
      .map((e) => ({ ...e, fromCentre: Math.round(Math.hypot(e.screen.x - r.width / 2, e.screen.y - r.height / 2)) }))
      .sort((p, q) => p.fromCentre - q.fromCentre);
    const kinds = {};
    on.forEach((e) => {
      (kinds[e.kind] = kinds[e.kind] || []).push(e);
    });
    const brief = (e) => ({ id: e.id, name: e.name, screen: e.screen, fromCentre: e.fromCentre });
    return {
      state: state(),
      level: cam.k < 0.5 ? 'Universum/Galaxie' : cam.k < 8 ? 'Galaxie/Systeme' : cam.k < 150 ? 'System/Welten' : 'Nahaufnahme',
      onScreen: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, v.slice(0, 12).map(brief)])),
      counts: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, v.length])),
      buttons: uiPlain().map((u) => u.id + ' = ' + u.label).slice(0, 60),
    };
  }

  const OPS = {
    view: () => view(),
    entities: (a) => entities(a).map((e) => e),
    ui: () => uiPlain(),
    state: () => state(),
    zoomTo: (a) => zoomTo(a.id, a.level),
    click: (a) => click(a.id),
    fill: (a) => fill(a.id, a.value),
    clickEntity: (a) => clickEntity(a.id),
    pickAt: (a) => pickAt(a.x, a.y),
    cursor: (a) => {
      showCursor = a.on !== false;
      return { cursor: showCursor };
    },
  };
  async function exec(op, args) {
    if (!OPS[op]) throw new Error('unknown op ' + op + '; known: ' + Object.keys(OPS).join(', '));
    return OPS[op](args || {});
  }

  window.NovaDev = { marker: NOVA_DEV_BRIDGE, entities, ui: uiPlain, state, exec, pickAt, ops: Object.keys(OPS) };

  /* ---------- live follow in the artifact: commands through the database ---------- */
  (async function remote() {
    if (typeof claude === 'undefined' || !claude.use) return;
    let db;
    try {
      db = await claude.use('db');
    } catch (e) {
      return;
    }
    if (!db) return;
    const born = Date.now() - 3000;
    const handled = new Set();
    let queue = Promise.resolve();
    db.collection('devq').onSnapshot((snap) => {
      snap.docs.forEach((d) => {
        const c = d.data();
        if (!c || handled.has(d.id) || !(c.ts >= born)) return;
        handled.add(d.id);
        queue = queue.then(async () => {
          let res;
          try {
            res = { ok: true, result: await exec(c.op, c.args) };
          } catch (err) {
            res = { ok: false, error: String(err && err.message ? err.message : err) };
          }
          let json = JSON.stringify(res);
          if (json.length > 200000) json = JSON.stringify({ ok: true, truncated: true, head: json.slice(0, 190000) });
          await db.doc('devr/' + d.id).set({ ts: Date.now(), op: c.op, json });
        });
      });
    });
    window.NovaDev.remote = true;
  })();
})();
