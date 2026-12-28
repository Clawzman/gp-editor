"use strict";
/* Patch Settings (volume, BPM, tap tempo) and footswitch (FS) settings windows. */
window.PatchSettings = (() => {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  function init({ host, button, read, write }) {
    const make = (cls) => { const d = el("dialog", cls); host.append(d); return d; };
    const main = make("ps"), fsd = make("fs");
    const closeBtn = (d) => { const x = el("button", "d-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.onclick = () => d.close(); return x; };
    let taps = [];

    button.onclick = () => {
      const now = read(); if (!now) return;
      main.textContent = ""; taps = [];
      const slider = (min, max, v) => {
        const s = el("input", "fill"); Object.assign(s, { type: "range", min, max, step: 1 }); s.value = v;
        s.paint = () => s.style.setProperty("--at", `${((s.value - min) / (max - min)) * 100}%`); s.paint(); return s;
      };
      const vol = slider(0, 100, now.settings.patch_vol ?? 50), volOut = el("strong", null, vol.value);
      vol.oninput = () => { vol.paint(); volOut.textContent = vol.value; write({ settings: { patch_vol: Number(vol.value) } }); };
      const bpm = slider(40, 260, now.settings.bpm || 120), bpmOut = el("strong", "big", bpm.value);
      const setBpm = (v) => { bpm.value = Math.min(260, Math.max(40, Math.round(v))); bpm.paint(); bpmOut.textContent = bpm.value; write({ settings: { bpm: Number(bpm.value) } }); };
      bpm.oninput = () => setBpm(bpm.value);
      const btn = (text, run, cls) => { const b = el("button", cls, text); b.type = "button"; b.onclick = run; return b; };
      const tap = btn("TAP", () => {
        const t = performance.now();
        if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
        taps.push(t); taps = taps.slice(-5);
        if (taps.length > 1) setBpm(60000 / ((t - taps[0]) / (taps.length - 1)));
      }, "tap");
      const box = (...kids) => { const d = el("div", "box"); d.append(...kids); return d; };
      const row = el("div", "bpm-row");
      row.append(box(el("span", null, "Patch BPM"), bpmOut, bpm), box(btn("−", () => setBpm(Number(bpm.value) - 1)), btn("+", () => setBpm(Number(bpm.value) + 1))), tap);
      main.append(closeBtn(main), el("h2", null, "Patch Settings"), box(el("span", null, "Patch volume"), volOut, vol), row, btn("FS settings", openFs, "go"));
      main.showModal();
    };

    let side = 0;
    function openFs() { side = 0; drawFs(""); fsd.showModal(); }
    function drawFs(note) {
      const now = read(); if (!now) return;
      const picked = now.fs.map((mask) => now.blocks.filter((b) => mask & (1 << b.i)).map((b) => b.i));
      fsd.textContent = "";
      const circles = el("div", "circles");
      ["A", "B"].forEach((name, n) => {
        const c = el("button", "circle", name); c.type = "button"; c.setAttribute("aria-pressed", n === side);
        c.onclick = () => { side = n; drawFs(""); }; circles.append(c);
      });
      const grid = el("div", "fs-grid");
      for (const b of now.blocks) {
        const mine = picked[side].includes(b.i), other = picked[1 - side].includes(b.i);
        const card = el("button", `card ${b.on ? "on" : "off"}`); card.type = "button"; card.setAttribute("aria-label", `${b.tag}${mine ? ", assigned" : ""}`);
        let art;
        if (b.tag === "NS") art = el("strong", "nsbox", "NS");
        else {
          art = el("img"); art.src = `Chainbox/chain_icon_${b.tag}_${b.on ? "on" : "off"}.png`; art.alt = b.tag;
          art.onerror = () => art.replaceWith(el("strong", "noimg", b.tag));
        }
        card.append(art, el("span", `tick${mine ? " yes" : ""}`, mine ? "✓" : other ? "AB"[1 - side] : ""), el("small", null, b.model || b.tag));
        card.onclick = () => {
          if (!mine && picked[side].length >= 3) return drawFs("A switch can hold up to 3 effects.");
          const next = [picked[0].filter((i) => i !== b.i), picked[1].filter((i) => i !== b.i)];
          if (!mine) next[side].push(b.i);
          write({ footswitches: { fs1: next[0], fs2: next[1] } }); drawFs("");
        };
        grid.append(card);
      }
      fsd.append(closeBtn(fsd), el("h2", null, "FS settings"), circles, grid,
        el("p", null, note || `Tap effects to assign them to footswitch ${"AB"[side]}. They toggle in stomp mode.`));
    }
  }
  return { init };
})();
