"use strict";
/* Draws the selected pedal or amp from the Valeton PNGs, with draggable knobs. */
window.Panel = (() => {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const norm = (t) => String(t).toLowerCase().replace(/×/g, "x").replace(/[^a-z0-9+]/g, "");
  const dirs = {}, strips = {};
  // The local server lists folders, so picture names are matched loosely to model names.
  const files = (d) => dirs[d] ||= fetch(`effects_bg/${d}/`).then((r) => r.text()).then((h) =>
    [...new DOMParser().parseFromString(h, "text/html").querySelectorAll("a")].map((a) => a.getAttribute("href"))).catch(() => []);
  const picture = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  // Try the exact file name first (works however the page is opened), then a loose match.
  const ALIAS = { Gate: "Gate 1" };
  async function artwork(tag, model) {
    if (tag === "NS") {
      for (const src of ["effects_bg/NS/SnapTone.png", "effects_bg/AMP/SnapTone.png", "effects_bg/SnapTone.png", "effects_bg/CAB/SnapTone.png"]) if (await picture(src)) return [src, "NS"];
      return [null, tag];
    }
    if (!model) return [null, tag];
    const folders = tag === "PRE" ? ["PRE", "WAH", "DST", "VOL"] : [tag];
    const names = [...new Set([model, /^User IR/.test(model) ? "User IR" : null, model.replace(/×/g, "x"), ALIAS[model], tag === "CAB" ? model.replace(/\s*\d+\s*[x×]\s*\d+$/i, "") : null].filter(Boolean))];
    for (const d of folders) for (const n of names) {
      const src = `effects_bg/${d}/${encodeURIComponent(n)}.png`;
      if (await picture(src)) return [src, d];
    }
    for (const d of folders) {
      const hit = (await files(d)).find((f) => names.some((n) => norm(decodeURIComponent(f).replace(/\.png$/i, "")) === norm(n)));
      if (hit) return [`effects_bg/${d}/${hit}`, d];
    }
    return [null, tag];
  }

  // Our own window, so the browser's "This page says" box never appears.
  function askValue(p, now, set) {
    const d = el("dialog", "val"), form = el("form"), input = el("input"), row = el("div", "yesno");
    form.method = "dialog";
    Object.assign(input, { type: "number", min: p.min, max: p.max, step: "any", value: now, required: true });
    const ok = el("button", "go", "OK"), cancel = el("button", "", "Cancel");
    ok.value = "ok"; cancel.type = "button"; cancel.onclick = () => d.close();
    row.append(ok, cancel);
    form.append(el("h3", null, `Enter a value for ${p.name}`), el("p", null, `From ${p.min} to ${p.max}`), input, row);
    d.append(form); document.body.append(d);
    d.onclose = () => { if (d.returnValue === "ok") set(Number(input.value)); d.remove(); };
    d.showModal(); input.select();
  }

  function control(p, strip, slider, done) {
    const k = el("div", slider ? "slider" : "knob"), face = el("div", "face"), val = el("output");
    let v = p.value;
    const frames = strip ? Math.round(strip.height / strip.width) : 0;
    const step = p.step || 1;
    const draw = () => {
      const r = (v - p.min) / (p.max - p.min || 1);
      val.textContent = Math.round(v * 100) / 100;
      if (slider) face.style.top = `${(1 - r) * 100}%`;
      else if (strip) { face.style.backgroundImage = `url("${strip.src}")`; face.style.backgroundPosition = `0 ${(Math.round(r * (frames - 1)) / (frames - 1)) * 100}%`; }
    };
    const set = (x) => { x = Math.min(p.max, Math.max(p.min, Math.round(x / step) * step)); if (x !== v) { v = x; draw(); done(p, v); } };
    k.tabIndex = 0; k.dataset.help = p.name;
    k.onpointerdown = (e) => {
      const y = e.clientY, start = v, travel = slider ? k.clientHeight : 180;
      k.setPointerCapture(e.pointerId);
      k.onpointermove = (m) => set(start + ((y - m.clientY) / travel) * (p.max - p.min));
      k.onpointerup = () => { k.onpointermove = null; };
    };
    k.addEventListener("wheel", (e) => { e.preventDefault(); set(v - Math.sign(e.deltaY) * step); }, { passive: false });
    k.onkeydown = (e) => { if (e.key === "ArrowUp") set(v + step); if (e.key === "ArrowDown") set(v - step); };
    k.ondblclick = () => askValue(p, v, set);
    draw(); k.append(face, val, el("span", null, p.name));
    return k;
  }

  async function render(box, b, models, on) {
    const token = (box.token = {}), tag = b.block === "N->S" ? "NS" : b.block;
    const top = el("div", "top"), power = el("button", "power", b.active ? "ON" : "OFF"), sel = el("select");
    power.setAttribute("aria-pressed", b.active); power.disabled = !!b.locked; power.onclick = on.power;
    for (const [id, m] of models) sel.add(new Option(m.name, id, false, Number(id) === b.fxid));
    if (!models.some(([id]) => Number(id) === b.fxid)) sel.add(new Option("Choose…", "", true, true), 0);
    sel.onchange = () => on.model(sel.value);
    const hint = el("span", "hint");
    top.append(power, sel, el("span", null, b.locked ? "Not available while NS is on" : b.official || ""), hint);
    const explain = (e) => { const n = e.target.closest("[data-help]"); if (n) hint.textContent = `${n.dataset.help}: ${ControlHelp(n.dataset.help)}`; };
    box.onpointerover = box.onpointerdown = box.onfocusin = explain;
    const [art, folder] = await artwork(tag, b.model);
    const strip = await (strips[tag] ||= picture(tag === "EQ" ? "Knob/EQ_knob.png" : `Knob/${tag}.png`).then((x) => x || picture(`Knob/${tag === "NS" ? "AMP" : "PRE"}.png`)));
    if (box.token !== token) return;
    // Amp, cab, EQ, wah and volume pictures use the full width; stomp boxes only the left part.
    const eq = tag === "EQ", full = /^(AMP|CAB|EQ|WAH|VOL|NS)$/.test(folder);
    const stage = el("div", `stage ${eq ? "eq" : !art ? "plain" : full ? "wide" : "stomp"}${art ? "" : " noart"}${tag === "AMP" || tag === "NS" ? " amp" : ""}${tag === "CAB" ? " cab" : ""}`);
    if (art) stage.style.backgroundImage = `url("${art}")`;
    else stage.append(el("h3", null, b.model || tag), el("p", null, `Picture not found: effects_bg/${tag}/${b.model}.png`));
    const knobs = el("div", "knobs"), params = (b.params || []).filter((p) => !p.toggle);
    const x = [116, 213, 310, 407, 503, 599]; // slot centres in the 1148 px wide EQ picture
    params.forEach((p, i) => {
      const k = control(p, strip, eq, on.param);
      if (eq) k.style.left = `${((x[i] ?? 116 + i * 97) / 1148) * 100}%`;
      (eq ? stage : knobs).append(k);
    });
    const switches = el("div", "toggles");
    for (const p of (b.params || []).filter((p) => p.toggle)) {
      const t = el("button", "power", `${p.name} ${p.value ? "ON" : "OFF"}`); t.setAttribute("aria-pressed", !!p.value);
      t.onclick = () => { on.param(p, p.value ? 0 : 1); t.setAttribute("aria-pressed", !!p.value); t.textContent = `${p.name} ${p.value ? "ON" : "OFF"}`; };
      t.dataset.help = p.name; (tag === "AMP" ? knobs : switches).append(t); // amps keep them beside the knobs
    }
    if (switches.childElementCount) knobs.append(switches);
    stage.append(knobs); box.textContent = ""; box.append(top, stage);
  }
  return { render };
})();
