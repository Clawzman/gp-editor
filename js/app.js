"use strict";
/* GP-50 view inside the GP-200 screen. Writes only on "Send to pedal", after a backup. */
(() => {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const root = document.getElementById("app");
  root.innerHTML = `<header><h1>GP-50 <em>Editor</em></h1><button class="g5-conn"><span class="g5-dot"></span><span>Connect Pedal</span></button><label><input type="checkbox" class="g5-live" checked> Live</label>
    <span class="g5-status" role="status"></span><button class="g5-patch">Patch Settings</button><button class="g5-settings">AI settings</button><button class="g5-open">Open .prst</button><button class="g5-backup">Backup Pedal</button><button class="g5-scan" title="Reads patch names. Shift+click reads all 100">Scan Pedal</button></header>
    <aside class="g5-list"></aside>
    <main><section class="ai"><textarea class="g5-ask" rows="2" placeholder="Describe a song or a tone"></textarea><button class="go g5-new">Generate</button><button class="g5-ref">Refine</button><span class="g5-ai"></span></section>
    <section class="bar"><input class="g5-name" maxlength="15" aria-label="Preset name"><button class="g5-undo">Undo changes</button><button class="g5-unwrite">Undo last write</button><select class="g5-target" aria-label="Target slot"></select><button class="go g5-send">Save to pedal</button></section>
    <ol class="rack"></ol><section class="g5-module"></section></main>
    <dialog><button type="button" class="d-x" aria-label="Close">✕</button><h2>AI settings</h2><p>This currently supports Gemini only. Create a free account with Google to get your API key: <a class="d-new" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Create now</a></p><label>API key<input class="d-key" type="password"></label><label class="m-gem">Model<select class="d-gem"></select></label><label><input type="checkbox" class="d-save"> Save the key on this computer</label><button class="go d-ok">OK</button></dialog>`;
  const $ = (s) => root.querySelector(s);
  let patches = [], slot = 0, block = null, lib = null;
  const drafts = new Map();
  let genView = false, favOnly = false, favs = [];
  try { favs = JSON.parse(localStorage.getItem("gp50_fav_v1")) || []; } catch {}
  // Generated songs, kept in this browser. pick = [songId, presetIndex], or null for a pedal slot.
  const HIST = "gp50_history_v1";
  let history = [], pick = null;
  try { history = JSON.parse(localStorage.getItem(HIST)) || []; } catch {}
  const keep = () => { try { localStorage.setItem(HIST, JSON.stringify(history)); } catch { say("Browser storage is full: delete old songs."); } };
  for (const h of history) {
    if (!h.title.startsWith("Backup before: ")) continue;
    h.title = h.title.slice(15).replace(/^send to/, "Saved to").replace(/^Undo.*/, "Undid the last change")
      .replace(/^(Import|Paste|Rename|Clear|Move)\b/, (w) => ({ Import: "Imported", Paste: "Pasted", Rename: "Renamed", Clear: "Cleared", Move: "Moved" })[w]);
    for (const m of h.presets) m.label = m.label.replace(/^slot /, "Previous ");
  }
  for (const h of history) if (!h.title.startsWith("Imported") && h.presets.length && h.presets.every((m) => /^Previous \d+$/.test(m.label))) h.hidden = true;
  const listed = () => history.filter((h) => !h.hidden);
  const made = () => pick && history.find((h) => h.id === pick[0])?.presets[pick[1]];
  const toB64 = (u) => btoa(String.fromCharCode(...u)), fromB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const ring = () => window.__GP50_DATA__["fxid_ring.json"];
  const idx = (name) => PatchLib.BLOCK_NAMES.indexOf(name);
  // Names come from a quick catalog read; a patch's content is read when you open it.
  let names = {};
  try { names = JSON.parse(localStorage.getItem("gp50_names_v1")) || {}; } catch {}
  const saveNames = () => localStorage.setItem("gp50_names_v1", JSON.stringify(names));
  const put = (n, bytes) => { __staticApi.setSlotBytes(n, bytes); names[n] = PRST.readName(bytes); saveNames(); };
  const loaded = (n) => {
    try { const c = JSON.parse(localStorage.getItem("valeton_scanCache_v2")).slots[n]; return !!c && (names[n] === undefined || String(c.name).trim() === names[n].trim()); } catch { return false; }
  };
  const nameOf = (n) => names[n] ?? patches.find((p) => p.slot === n)?.name ?? "";
  const original = () => __staticApi.getAllSlotBytes()[slot];
  const current = () => { const m = made(); return m ? fromB64(m.edited || m.b64) : drafts.get(slot) || original(); };
  const view = (bytes) => lib.inventory([{ slot, bytes, name: PRST.readName(bytes) }]).patches[0];
  const nsOn = (bytes) => view(bytes).blocks.some((b) => b.block === "N->S" && b.active);
  const edit = (e) => {
    if (!pick && !loaded(slot) && !drafts.has(slot)) return;
    let out = PRST.applyEdits(current(), e);
    // N->S replaces the amp and cab, so they are always off while it is on.
    if (nsOn(out)) out = PRST.applyEdits(out, { bypass: { [idx("AMP")]: false, [idx("CAB")]: false } });
    const m = made();
    if (m) { m.edited = toB64(out); keep(); } else drafts.set(slot, out);
  };

  // ---- keep the pedal in step with the screen ----
  let onPedal = null, shown = null, viewOnly = null, stale = false, paused = false, busy = false, dirty = false;
  let picks = 0;
  const forget = () => { picks++; onPedal = null; shown = null; };
  // Reads what is STORED in a slot: leaving it first drops any unsaved live edits.
  const readStored = async (n) => { await WebMidiDevice.selectSlot((n + 1) % 100); forget(); return WebMidiDevice.readSlotPrst(n); };
  async function mirror() {
    dirty = true;
    if (busy) return;
    busy = true;
    try {
      while (dirty) {
        dirty = false;
        if (paused || !$(".g5-live").checked || !DeviceBridge.connected() || !patches.length) continue;
        if (!pick && viewOnly === slot) continue;
        if (!pick && onPedal !== slot) {
          const n = slot;
          if (stale) await WebMidiDevice.selectSlot((n + 1) % 100);
          await WebMidiDevice.selectSlot(n);
          shown = await WebMidiDevice.readActivePrst(nameOf(n)); onPedal = n; stale = false;
          if (!drafts.has(n) && !pick && slot === n) { put(n, shown); show(); }
          dirty = true; continue;
        }
        if (!shown) shown = await WebMidiDevice.readActivePrst("");
        if (!pick && !drafts.has(slot)) continue;
        const want = current(), have = view(shown).blocks;
        for (const b of view(want).blocks) {
          const a = have.find((x) => x.block === b.block), i = idx(b.block), swapped = b.fxid && a.fxid !== b.fxid;
          if (swapped) await WebMidiDevice.live.model(i, b.fxid);
          for (const p of b.params || []) {
            const q = !swapped && (a.params || []).find((x) => x.algId === p.algId);
            if (!q || q.value !== p.value) await WebMidiDevice.live.param(i, p.algId, p.value);
          }
          if (a.active !== b.active) await WebMidiDevice.live.toggle(i, b.active);
        }
        const sv = view(want).settings || {}, sh = view(shown).settings || {};
        if (sv.patch_vol !== sh.patch_vol) await WebMidiDevice.live.volume(sv.patch_vol);
        if (sv.bpm !== sh.bpm) await WebMidiDevice.live.bpm(sv.bpm);
        const fs = PRST.readFootswitches(want);
        if (String(fs) !== String(PRST.readFootswitches(shown))) await WebMidiDevice.live.footswitches(fs);
        shown = want;
      }
    } catch (e) { forget(); say("Live update failed: " + e.message); }
    busy = false;
  }
  // A click on a preset: connect if needed, then switch the pedal to it.
  let switchedOff = false; // the person pressed Disconnect
  async function follow() {
    forget(); viewOnly = null;
    if (switchedOff || !$(".g5-live").checked) return;
    try { if (!DeviceBridge.connected()) await DeviceBridge.connect(); WebMidiDevice.listen(); mirror(); } catch (e) { say("Pedal not connected: " + e.message); }
  }

  // ---- follow changes made on the pedal itself ----
  let followTimer = null, redraw = 0;
  async function readPedal() {
    if (paused || !$(".g5-live").checked) return;
    if (busy) { followTimer = setTimeout(readPedal, 200); return; }
    busy = true;
    const at = picks;
    try {
      const n = await WebMidiDevice.readCurrentSlot();
      if (n != null && at === picks) {
        const bytes = await WebMidiDevice.readActivePrst(patches.find((p) => p.slot === n)?.name || "");
        if (at !== picks) throw null;
        put(n, bytes); drafts.delete(n);
        pick = null; slot = n; onPedal = n; shown = bytes; viewOnly = null; genView = false;
        show(); root.querySelector(`[data-ref="p:${n}"]`)?.scrollIntoView({ block: "nearest" });
      }
    } catch (e) { if (e) say("Couldn't read the pedal: " + e.message); }
    busy = false;
    if (dirty) mirror();
  }
  WebMidiDevice.onUnsolicited = (ev) => {
    if (root.hidden || paused || !patches.length || !$(".g5-live").checked || ev.ownEcho) return;
    const p = ev.payload;
    if (p && p[0] === 0x12 && (p[1] === 0x48 || p[1] === 0x49)) {
      const v = new DataView(Uint8Array.from(p).buffer), i = v.getUint32(2, true);
      if (i > 9 || pick || slot !== onPedal) return;
      const e = p[1] === 0x48 ? { params: { [i]: { [v.getUint32(6, true)]: v.getFloat32(10, true) } } } : { bypass: { [i]: !!v.getUint32(6, true) } };
      drafts.set(slot, PRST.applyEdits(current(), e)); shown = current();
      cancelAnimationFrame(redraw); redraw = requestAnimationFrame(show);
    } else if (ev.program !== undefined || (p && p[0] === 0x12)) {
      clearTimeout(followTimer); followTimer = setTimeout(readPedal, 350);
    }
  };

  // Knob and footswitch changes: re-read the pedal's working memory while idle.
  let touchedAt = 0;
  for (const t of ["input", "click", "pointerdown"]) root.addEventListener(t, () => { touchedAt = Date.now(); }, true);
  const sound = (bytes) => JSON.stringify([view(bytes).settings, PRST.readFootswitches(bytes)]) + JSON.stringify(view(bytes).blocks.map((b) => [b.fxid, b.active, (b.params || []).map((x) => x.value)]));
  async function poll() {
    const idle = () => !root.hidden && !document.hidden && !busy && !paused && !pick && onPedal !== null && viewOnly !== slot &&
      $(".g5-live").checked && DeviceBridge.connected() && Date.now() - touchedAt > 1500;
    if (idle()) {
      const started = Date.now(), at = picks;
      let moved = false;
      busy = true;
      try {
        const n = await WebMidiDevice.readCurrentSlot();
        if (at !== picks) { /* you picked something meanwhile */ }
        else if (n != null && n !== onPedal) moved = true;
        else if (n === slot) {
          const bytes = await WebMidiDevice.readActivePrst(PRST.readName(current()));
          if (at === picks && touchedAt < started && !pick && slot === n && sound(bytes) !== sound(shown)) {
            const stored = __staticApi.getAllSlotBytes()[n];
            if (sound(bytes) === sound(stored)) drafts.delete(n); else drafts.set(n, bytes);
            shown = bytes; show();
          }
        }
      } catch (e) { say("Couldn't read the pedal: " + e.message); }
      busy = false;
      if (moved && at === picks) await readPedal();
      if (dirty) mirror();
    }
    setTimeout(poll, 800);
  }
  poll();

  function showBlock(b) {
    const box = $(".g5-module"); box.textContent = "";
    if (!b) return;
    const i = idx(b.block);
    const models = b.block === "N->S"
      ? lib.modelsForBlock("N->S", lib.inventory([{ slot, bytes: current(), name: "" }]).snaptones).filter((m) => m.name).map((m) => [String(m.fxid), m])
      : Object.entries(ring()).filter(([id, m]) => m.module === b.block && (!/user ir/i.test(m.name) || Number(id) === b.fxid));
    Panel.render(box, b, models, {
      power: () => { edit({ bypass: { [i]: !b.active } }); show(); },
      model: (id) => { edit({ models: { [i]: Number(id) }, params: { [i]: Object.fromEntries(ring()[id].params.map((p) => [p.algId, p.default])) } }); show(); },
      param: (p, v) => { p.value = v; touchedAt = Date.now(); edit({ params: { [i]: { [p.algId]: v } } }); mirror();
        const row = !pick && root.querySelector(`[data-ref="p:${slot}"]`);
        if (row && !row.textContent.endsWith("(changed)")) row.append(" (changed)"); },
    });
  }

  // Unit rule: DST, NS, AMP, CAB and EQ stay together. NR, PRE, MOD, DLY and RVB go anywhere around them.
  const CORE = ["DST", "N->S", "AMP", "CAB", "EQ"];
  function reorder(from, to, after) {
    const core = CORE.map(idx), order = [...PRST.readOrder(current())];
    const rest = order.filter((i) => i !== from), amp = rest.indexOf(idx("AMP"));
    let before = rest.slice(0, amp).filter((i) => !core.includes(i)), behind = rest.slice(amp).filter((i) => !core.includes(i));
    if (core.includes(to)) { const left = order.indexOf(from) < order.indexOf(idx("AMP")); if (left) behind.unshift(from); else before.push(from); }
    else { const side = before.includes(to) ? before : behind; side.splice(side.indexOf(to) + (after ? 1 : 0), 0, from); }
    edit({ order: [...before, ...order.filter((i) => core.includes(i)), ...behind] });
    show(); say("Order changed. Save to pedal to hear it.");
  }
  function hold(e, li, from) {
    const x = e.clientX;
    let moved = false;
    const move = (m) => { if (Math.abs(m.clientX - x) > 6) moved = true; if (moved) { li.classList.add("drag"); li.style.transform = `translateX(${m.clientX - x}px)`; } };
    const up = (u) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      li.classList.remove("drag"); li.style.transform = "";
      if (!moved) return;
      const over = document.elementsFromPoint(u.clientX, u.clientY).map((n) => n.closest(".rack li")).find((n) => n && n !== li);
      if (!over) return;
      const box = over.getBoundingClientRect();
      reorder(from, Number(over.dataset.blk), u.clientX > box.left + box.width / 2);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  function show() {
    const list = $(".g5-list"), rack = $(".rack"), top = list.scrollTop;
    list.textContent = ""; rack.textContent = "";
    const tabs = el("div", "g5-tabs");
    for (const [text, on, set] of [["Pedal", !genView, () => { genView = false; }], [`History (${listed().reduce((n, h) => n + h.presets.length, 0)})`, genView, () => { genView = true; }], ["♥", favOnly, () => { favOnly = !favOnly; }]]) {
      const t = el("button", "btn small", text); t.type = "button"; t.setAttribute("aria-pressed", on);
      t.onclick = () => {
        set(); show();
        // Bring the selected preset to the middle of the list.
        const sel = list.querySelector("[data-ref][aria-pressed=true]");
        if (sel) { const a = sel.getBoundingClientRect(), b = list.getBoundingClientRect(); list.scrollTop += a.top - b.top - (b.height - a.height) / 2; }
      }; tabs.append(t);
    }
    list.append(tabs);
    const row = (ref, text, on, fav, open) => {
      if (favOnly && !fav) return;
      const b = el("button", "btn small", (fav ? "♥ " : "") + text); b.type = "button"; b.dataset.ref = ref;
      b.setAttribute("aria-pressed", on);
      if (ref[0] === "p") {
        b.draggable = true; b.ondragstart = (e) => e.dataTransfer.setData("slot", ref.slice(2)); b.ondragover = (e) => e.preventDefault();
        b.ondrop = (e) => { e.preventDefault(); const from = e.dataTransfer.getData("slot"); if (from !== "") move(Number(from), Number(ref.slice(2))); };
      } b.onclick = () => { picks++; clearTimeout(followTimer); open(); block = null; show(); }; list.append(b);
    };
    if (genView) {
      if (!listed().length) list.append(el("p", null, "Nothing yet. Describe a song and press Generate."));
      for (const h of listed()) {
        const del = el("button", "linkbtn", "Delete group"); del.type = "button";
        del.onclick = () => { if (!confirm(`Delete "${h.title}" and its presets?`)) return; history = history.filter((x) => x !== h); if (pick?.[0] === h.id) pick = null; keep(); show(); };
        list.append(el("h4", null, h.title), del);
        h.presets.forEach((m, n) => row(`h:${h.id}:${n}`, `${m.label.replace(/faithful$/, "Classic").replace(/variation$/, "Alternate").replace(/pushed$/, "Bolder")}: ${PRST.readName(fromB64(m.edited || m.b64))}`, pick?.[0] === h.id && pick[1] === n, m.fav, () => { pick = [h.id, n]; }));
      }
    } else {
      for (const p of patches) row(`p:${p.slot}`, `${String(p.slot).padStart(2, "0")}  ${p.name}${drafts.has(p.slot) ? " (changed)" : ""}`, !pick && p.slot === slot, favs.includes(p.name), () => { pick = null; slot = p.slot; follow(); });
    }
    list.scrollTop = top;
    if (!patches.length) return;
    if (!pick && !loaded(slot) && !drafts.has(slot)) {
      $(".g5-name").value = nameOf(slot); $(".g5-target").value = slot; $(".g5-module").textContent = "Click this patch (with Live ticked) to read it from the pedal.";
      mirror(); return;
    }
    const patch = view(current());
    $(".g5-name").value = patch.name;
    if (!pick) $(".g5-target").value = slot;
    if (!patch.blocks.some((b) => b.block === block)) block = (patch.blocks.find((b) => b.active) || patch.blocks[0])?.block;
    const chain = PRST.readOrder(current()).map((i) => patch.blocks.find((b) => idx(b.block) === i)).filter((b) => b && b.block !== "N->S");
    chain.splice(chain.findIndex((b) => b.block === "AMP") + 1, 0, ...patch.blocks.filter((b) => b.block === "N->S"));
    const locked = patch.blocks.some((b) => b.block === "N->S" && b.active);
    for (const b of chain) {
      if (locked && /^(AMP|CAB)$/.test(b.block)) { b.active = false; b.locked = true; }
      const li = el("li", `slot ${b.active ? "on" : "off"}`), s = el("button", "sbtn");
      if (b.locked) li.classList.add("g5-locked");
      const btn = el("button"), img = el("img"), tag = b.block === "N->S" ? "NS" : b.block;
      img.src = `Chainbox/chain_icon_${tag}_${b.active ? "on" : "off"}${b.block === block ? "_selected" : ""}.png`; img.alt = tag; img.draggable = false;
      if (tag === "NS") li.classList.add("ns", b.active ? "on" : "off");
      img.onerror = () => img.replaceWith(el("strong", null, tag));
      btn.type = "button"; btn.setAttribute("aria-pressed", b.block === block); btn.append(img, el("span", null, b.model || "-")); btn.onclick = () => { block = b.block; show(); };
      li.dataset.blk = idx(b.block); if (b.active) li.classList.add("fx-on");
      if (tag === "NS") btn.replaceChild(el("strong", "nsbox", "NS"), img);
      if (b.movable) { li.classList.add("movable"); btn.onpointerdown = (e) => hold(e, li, idx(b.block)); }
      li.append(btn); rack.append(li);
    }
    showBlock(patch.blocks.find((b) => b.block === block));
    mirror();
  }

  const api = async (path, opt) => (await fetch("/api/device/" + path, opt)).json();
  let sayTimer = 0;
  const say = (t) => {
    if (!/^(Scan complete|Saved to pedal|Preset exported|Preset imported|Backup complete|Stopped)|fail|couldn't|can't|not |isn't|first$/i.test(t)) return;
    $(".g5-status").textContent = t; clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { $(".g5-status").textContent = ""; }, 8000);
  };
  async function load() {
    const j = await api("inventory");
    if (!j.patches) return say(j.error || "Couldn't load presets");
    patches = j.patches.map((p) => ({ ...p, name: names[p.slot] ?? p.name }));
    const saved = JSON.parse(localStorage.getItem("valeton_bankMap") || "null");
    lib = PatchLib.make(ring(), saved?.bankMap || window.__GP50_DATA__["bank_map.json"], PRST.GP50);
    const t = $(".g5-target"); t.textContent = "";
    for (const p of patches) t.add(new Option(`${p.slot} ${p.name}`, p.slot));
    show();
  }

  let scanShift = false;
  $(".g5-scan").addEventListener("click", (e) => { scanShift = e.shiftKey; });
  $(".g5-scan").onclick = async () => {
    const btn = $(".g5-scan"); btn.disabled = true; say("Connecting…"); paused = true; forget();
    const all = scanShift;
    try {
      say("Reading capture names…");
      const synced = await api("sync", { method: "POST" });
      if (!synced.ok) throw new Error(synced.error);
      if (!all) {
        if (!DeviceBridge.connected()) await DeviceBridge.connect();
        const list = await DeviceBridge.readNames();
        if (!list.length) throw new Error("no reply from the pedal");
        names = Object.fromEntries(list.map((x) => [x.slot, x.name])); saveNames();
        WebMidiDevice.listen(); await load(); paused = false; await readPedal(); say("Scan complete");
        btn.disabled = false; return;
      }
      names = {}; saveNames();
      const start = await api("scan", { method: "POST" });
      if (!start.ok) throw new Error(start.error);
      let st;
      do {
        await new Promise((r) => setTimeout(r, 400));
        st = await api("scan/status"); say(`Reading ${st.done}/${st.total}`);
      } while (st.running);
      if (st.error) throw new Error(st.error);
      paused = false; WebMidiDevice.listen(); await load(); say(st.errors ? `Couldn't read slot(s) ${(st.failed || []).join(", ")}` : "Scan complete");
    } catch (e) { paused = false; say("Scan failed: " + e.message); }
    btn.disabled = false;
  };

  $(".g5-live").onchange = (e) => { if (e.target.checked) follow(); };
  $(".g5-name").onchange = (e) => { edit({ name: e.target.value.replace(/[^ -~]/g, "") }); show(); };
  $(".g5-undo").onclick = () => { const m = made(); if (m) { delete m.edited; keep(); } else { drafts.delete(slot); forget(); stale = true; } show(); };
  const save = (bytes, name) => { const a = el("a"); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name + ".prst"; a.click(); };
  function ask(text) {
    const d = el("dialog"), row = el("div", "yesno");
    for (const [label, value, cls] of [["Yes", "yes", "go"], ["No", "no", ""]]) {
      const b = el("button", cls, label); b.type = "button"; b.onclick = () => d.close(value); row.append(b);
    }
    d.append(el("p", null, text), row); root.append(d);
    return new Promise((done) => { d.onclose = () => { d.remove(); done(d.returnValue === "yes"); }; d.showModal(); });
  }
  $(".g5-send").onclick = async () => {
    const target = Number($(".g5-target").value), bytes = current(), btn = $(".g5-send");
    if (!pick && !loaded(slot) && !drafts.has(slot)) return say("Open this patch first");
    if (!await ask(`Are you sure you want to overwrite preset ${$(".g5-target").selectedOptions[0].text}?`)) return;
    btn.disabled = true; say("Backing up…"); paused = true;
    try {
      if (!DeviceBridge.connected()) await DeviceBridge.connect();
      const old = await readStored(target);
      say("Sending…");
      lastWrite = { [target]: old };
      await writeChecked(target, bytes);
      put(target, bytes);
      if (!pick) { drafts.delete(slot); slot = target; }
      drafts.delete(target);
      paused = false; stale = true; forget(); await load(); say(`Saved to pedal, slot ${target}`);
    } catch (e) { paused = false; say("Not sent: " + e.message); }
    btn.disabled = false;
  };

  function toEdits(spec, refine, usable) {
      const e = { models: {}, params: {}, bypass: {} };
      PatchLib.BLOCK_NAMES.forEach((name, i) => { if (!(refine && /N.*S/.test(name))) e.bypass[i] = false; });
      let used = 0;
      for (const b of spec.blocks || []) {
        const m = usable.find(([id]) => id === String(b.id))?.[1], i = m ? idx(m.module) : -1;
        if (i < 0) continue;
        used++; e.models[i] = Number(b.id); e.bypass[i] = true;
        e.params[i] = Object.fromEntries(m.params.map((p) => {
          const n = Number(b.params?.[p.name]);
          return [p.algId, Number.isFinite(n) ? Math.min(p.max, Math.max(p.min, n)) : p.default];
        }));
      }
      if (!used) throw new Error("no usable effects came back, try again");
      if (spec.name) e.name = String(spec.name).replace(/[^ -~]/g, "").slice(0, 15);
      return e;
  }

  let cfg = { key: "", model: "gemini-3.8-flash", save: false };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem("gp50.ai"))); } catch {}
  // A key saved for another provider is of no use to Gemini.
  if (cfg.provider === "openrouter") { cfg.key = ""; cfg.model = "gemini-3.8-flash"; delete cfg.provider; }
  const dlg = root.querySelector("dialog");
  const FALLBACK = ["gemini-3.8-flash", "gemini-4-argon", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"];
  function fill(ids, chosen) {
    const sel = $(".d-gem"); sel.textContent = "";
    for (const id of [...new Set([chosen, ...ids].filter((x) => x && !x.includes("/")))]) sel.add(new Option(id, id, false, id === chosen));
  }
  // Ask Google which text models this key can use.
  async function listModels() {
    const key = $(".d-key").value.trim();
    if (!key) return;
    try {
      const j = await (await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { headers: { "x-goog-api-key": key } })).json();
      const ids = (j.models || []).filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name.replace("models/", ""))
        .filter((id) => id.startsWith("gemini") && !/tts|image|live|audio|embed|transcribe|robotics|computer|omni/.test(id)).sort().reverse();
      if (ids.length) fill(ids, ids.includes($(".d-gem").value) ? $(".d-gem").value : ids[0]);
    } catch {}
  }
  const openAi = () => {
    $(".d-key").value = cfg.key; $(".d-save").checked = cfg.save;
    fill(FALLBACK, cfg.model.startsWith("gemini") ? cfg.model : FALLBACK[0]);
    dlg.showModal(); listModels();
  };
  $(".d-x").onclick = () => dlg.close();
  $(".d-key").onchange = listModels;
  $(".g5-settings").onclick = openAi;
  $(".d-ok").onclick = () => {
    cfg = { key: $(".d-key").value.trim(), model: $(".d-gem").value, save: $(".d-save").checked };
    if (cfg.save) localStorage.setItem("gp50.ai", JSON.stringify(cfg)); else localStorage.removeItem("gp50.ai");
    dlg.close();
  };
  async function askAi(prompt) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || r.status);
    const text = j.candidates[0].content.parts.map((p) => p.text || "").join("");
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  }

  async function ai(refine) {
    const note = $(".g5-ai"), buttons = [$(".g5-new"), $(".g5-ref")];
    const ref = pick && [...pick], at = slot;
    if (!cfg.key) return openAi();
    if (!patches.length || !$(".g5-ask").value.trim()) { note.textContent = "Describe the sound first."; return; }
    buttons.forEach((b) => { b.disabled = true; }); note.textContent = "Generating…";
    try {
      const usable = Object.entries(ring()).filter(([, m]) => m.module !== "NS" && !/user ir/i.test(m.name));
      const list = usable.map(([id, m]) => `${id}|${m.module}|${m.name}|${m.origin || ""}|${m.params.map((p) => `${p.name}:${p.min}..${p.max}`).join(",")}`).join("\n");
      const now = refine ? `\nCurrent preset, keep what the request does not change: ${JSON.stringify(view(current()).blocks.filter((b) => b.active).map((b) => ({ id: b.fxid, params: Object.fromEntries(b.params.map((p) => [p.name, p.value])) })))}` : "";
      const one = '{"name":"max 12 chars","blocks":[{"id":"...","params":{"NAME":number}}]}';
      const task = refine ? `Change the current preset as requested. Reply as JSON: ${one}, listing every block that should be on.`
        : `Decide which parts of the song need clearly DIFFERENT sounds (1 to 3 parts, such as clean, crunch, lead; a plain tone request is 1 part). For each part give exactly 3 audibly different interpretations of the same sound, in this order: classic (closest to the original), alternate, bolder. Reply as JSON: {"title":"song or tone","sections":[{"name":"part","presets":[${one},${one},${one}]}]}`;
      const prompt = `You design guitar presets for the Valeton GP-50. Request: ${$(".g5-ask").value}${now}\n${task}\nUse only models from this list (id|block|name|based on|params), at most one per block.\n${list}`;
      const spec = await askAi(prompt);
      if (refine) {
        const e = toEdits(spec, true, usable);
        pick = ref; slot = at; edit(e); show(); note.textContent = "Refined. Check it, then Send to pedal.";
      } else {
        const presets = (spec.sections || []).slice(0, 3).flatMap((sec) => {
          if (sec.presets?.length !== 3) throw new Error("the AI didn't return 3 presets, try again");
          return sec.presets.map((one, n) => ({ label: `${sec.name} ${["Classic", "Alternate", "Bolder"][n]}`,
            b64: toB64(PRST.applyEdits(PRST.blankPrst("gp50"), toEdits(one, false, usable))) }));
        });
        if (!presets.length) throw new Error("no presets came back, try again");
        const id = Date.now();
        history.unshift({ id, title: String(spec.title || $(".g5-ask").value).slice(0, 40), presets });
        pick = [id, 0]; genView = true; block = null; keep(); show(); $(".g5-list").scrollTop = 0;
        note.textContent = `${presets.length} presets ready, saved under History.`;
      }
    } catch (err) { note.textContent = "Couldn't generate: " + err.message; }
    buttons.forEach((b) => { b.disabled = false; });
  }
  $(".g5-new").onclick = () => ai(false);
  $(".g5-ref").onclick = () => ai(true);

  // ---- right-click menu ----
  const menu = el("div", "g5-menu"); menu.hidden = true; document.body.append(menu);
  const hide = () => { menu.hidden = true; };
  document.addEventListener("click", hide);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  const clean = (t) => String(t).replace(/[^ -~]/g, "").slice(0, 15);
  const renamed = (bytes, name) => PRST.applyEdits(bytes, { name: clean(name) });
  const fileName = (bytes) => PRST.readName(bytes).replace(/[^\w-]+/g, "_") || "preset";
  const connect = async () => { if (!DeviceBridge.connected()) await DeviceBridge.connect(); };
  const askSlot = (what) => {
    const t = prompt(`${what}: slot number (0-99)`);
    return t !== null && /^\d{1,2}$/.test(t.trim()) ? Number(t) : null;
  };
  const addGroup = (title, items) => {
    history.unshift({ id: Date.now(), title, presets: items.map(([label, bytes]) => ({ label, b64: toB64(bytes) })) }); keep();
  };

  const PAST = { Import: "Imported", Paste: "Pasted", Rename: "Renamed", Clear: "Cleared", Move: "Moved" };
  const past = (what) => what.startsWith("Undo") ? "Undid the last change" : what.replace(/^send to/, "Saved to").replace(/^\w+/, (w) => PAST[w] || w);
  let fullBackup = false;
  async function writeChecked(n, bytes) {
    await DeviceBridge.writeSlot(n, bytes);
    if (sound(await readStored(n)) !== sound(bytes)) throw new Error(`slot ${n} doesn't read back as written. Stop and check the pedal`);
  }
  async function ensureBackup() {
    if (fullBackup) return true;
    if (!confirm("Before the first overwrite, back up all your patches to the PC. OK chooses a folder.")) return false;
    await $(".g5-backup").onclick();
    return fullBackup;
  }
  $(".g5-unwrite").onclick = () => { if (!lastWrite) return say("Nothing to undo"); const old = lastWrite; rewrite("Undo the last write", Object.keys(old).map(Number), () => old); };

  // Reads the affected slots fresh, keeps a backup in Generated, then writes what plan(old) returns.
  async function rewrite(what, slots, plan, question) {
    // With a question of its own, an action asks only that: no full-backup prompt.
    if (question) { if (!await ask(question)) return; }
    else {
      if (!await ensureBackup()) return;
      if (!confirm(`${what}. This overwrites slot(s) ${slots.join(", ")} on the pedal. Continue?`)) return;
    }
    try {
      await connect(); paused = true;
      const old = {};
      for (const n of slots) { say(`Backing up ${n}…`); old[n] = await readStored(n); }
      let entry = null;
      if (what.startsWith("Import")) {
        addGroup(`Not finished: ${what}`, [...Object.entries(plan(old)).map(([n, x]) => ["Imported", x]), ...slots.map((n) => [`Previous ${n}`, old[n]])]);
        entry = history[0];
      }
      lastWrite = old;
      for (const [n, bytes] of Object.entries(plan(old))) {
        say(`Writing ${n}…`);
        await writeChecked(Number(n), bytes);
        put(Number(n), bytes); drafts.delete(Number(n));
      }
      if (entry) { entry.title = past(what); keep(); } paused = false; stale = true; forget(); await load(); say(what.startsWith("Import") ? "Preset imported" : "Saved to pedal");
    } catch (e) { paused = false; show(); say("Stopped: " + e.message + ". Use Undo last write to restore."); }
  }

  function importInto(n) {
    const f = el("input"); f.type = "file"; f.accept = ".prst";
    f.onchange = async () => {
      const bytes = new Uint8Array(await f.files[0].arrayBuffer());
      if (bytes.length !== PRST.GP50.prstLen || String.fromCharCode(...bytes.slice(0, 5)) !== "GP-50") return say("That isn't a GP-50 .prst file");
      rewrite(`Import ${PRST.readName(bytes)} into ${n}`, [n], () => ({ [n]: bytes }), `Are you sure you want to overwrite preset ${n} ${nameOf(n)}?`);
    };
    f.click();
  }

  async function fetchSlot(n) {
    if (loaded(n)) return __staticApi.getAllSlotBytes()[n];
    await connect(); paused = true;
    try { await WebMidiDevice.selectSlot(n); forget(); const x = await WebMidiDevice.readActivePrst(nameOf(n)); put(n, x); return x; }
    finally { paused = false; }
  }

  let clip = null, lastWrite = null;
  function move(n, to) {
    if (n === to) return;
    const range = Array.from({ length: Math.abs(to - n) + 1 }, (_, k) => Math.min(n, to) + k);
    rewrite(`Move ${nameOf(n)} to ${to}`, range, (old) => { const order = range.map((x) => old[x]); order.splice(to - range[0], 0, ...order.splice(n - range[0], 1)); return Object.fromEntries(range.map((x, k) => [x, order[k]])); });
  }
  function actions(ref) {
    const [kind, a, b] = ref.split(":"), h = kind === "h" && history.find((x) => x.id === Number(a));
    const m = h && h.presets[Number(b)], n = Number(a);
    const get = async () => m ? fromB64(m.edited || m.b64) : drafts.get(n) || fetchSlot(n);
    const name = m ? PRST.readName(fromB64(m.edited || m.b64)) : nameOf(n), fav = m ? m.fav : favs.includes(name);
    const run = (f) => async () => { try { await f(); } catch (e) { say(e.message); } };
    const list = [
      ["Copy", run(async () => { clip = await get(); say(`Copied ${name}`); })],
      ["Export as .prst", run(async () => { const x = await get(); save(x, fileName(x)); say("Preset exported"); })],
      [fav ? "Remove from favorites" : "Add to favorites", () => {
        if (m) { m.fav = !fav; keep(); } else { favs = fav ? favs.filter((x) => x !== name) : [...favs, name]; localStorage.setItem("gp50_fav_v1", JSON.stringify(favs)); }
        show();
      }],
    ];
    if (m) list.push(["Rename", () => { const t = prompt("New name", name); if (t) { m.edited = toB64(renamed(fromB64(m.edited || m.b64), t)); keep(); show(); } }],
      ["Delete", () => { if (!confirm(`Delete ${name}?`)) return; h.presets.splice(Number(b), 1); if (!h.presets.length) history = history.filter((x) => x !== h); if (pick?.[0] === h.id) pick = null; keep(); show(); }]);
    else list.push(...(clip ? [["Paste", () => rewrite(`Paste ${PRST.readName(clip)} into ${n}`, [n], () => ({ [n]: clip }), `Are you sure you want to overwrite preset ${n} ${nameOf(n)}?`)]] : []),
      ["Import a .prst here", () => importInto(n)],
      ["Rename", () => { const t = prompt("New name", name); if (t) rewrite(`Rename ${n} to ${clean(t)}`, [n], (old) => ({ [n]: renamed(old[n], t) }), `Are you sure you want to rename preset ${n} ${nameOf(n)}?`); }],
      ["Clear the slot", () => rewrite(`Clear slot ${n}`, [n], () => ({ [n]: PRST.blankPrst("gp50") }), `Are you sure you want to clear preset ${n} ${nameOf(n)}?`)]);
    return list;
  }

  root.addEventListener("contextmenu", (e) => {
    const target = e.target.closest("[data-ref]"); if (!target) return;
    e.preventDefault(); menu.textContent = "";
    for (const [text, run] of actions(target.dataset.ref)) {
      const b = el("button", null, text); b.type = "button"; b.onclick = run; menu.append(b);
    }
    menu.hidden = false;
    menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8) + "px";
    menu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)) + "px";
  });

  // ---- connect button, status light, open a file ----
  function status() {
    const on = DeviceBridge.connected(), b = $(".g5-conn");
    b.classList.toggle("on", on); b.lastChild.textContent = on ? "Pedal connected" : "Connect Pedal"; b.title = on ? "Click to disconnect" : "";
    if (!on) forget();
  }
  setInterval(status, 1000);
  $(".g5-conn").onclick = async () => {
    if (DeviceBridge.connected()) {
      if (paused) return say("Can't disconnect while the pedal is busy");
      switchedOff = true; WebMidiDevice.disconnect(); status(); return;
    }
    switchedOff = false;
    try { await DeviceBridge.connect(); WebMidiDevice.listen(); say(""); status(); readPedal(); }
    catch (e) { say("Couldn't connect: " + e.message); status(); }
  };
  $(".g5-open").onclick = () => {
    const f = el("input"); f.type = "file"; f.accept = ".prst";
    f.onchange = async () => {
      const bytes = new Uint8Array(await f.files[0].arrayBuffer());
      if (bytes.length !== PRST.GP50.prstLen || String.fromCharCode(...bytes.slice(0, 5)) !== "GP-50") return say("That isn't a GP-50 .prst file");
      addGroup("Opened file", [[f.files[0].name.replace(/\.prst$/i, ""), bytes]]);
      pick = [history[0].id, 0]; genView = true; favOnly = false; block = null; show(); say("Preset imported");
    };
    f.click();
  };

  // ---- back up every non-empty patch into a folder ----
  let backing = false, cancel = false;
  $(".g5-backup").onclick = async () => {
    const btn = $(".g5-backup");
    if (backing) { cancel = true; return; }
    if (!window.showDirectoryPicker) return say("Choosing a folder needs Chrome or Edge");
    let parent;
    try { parent = await window.showDirectoryPicker({ mode: "readwrite" }); }
    catch (e) { return say(e.name === "AbortError" ? "Backup cancelled" : "Couldn't open the folder: " + e.message); }
    backing = true; cancel = false; paused = true; btn.textContent = "Cancel backup";
    const locked = [...root.querySelectorAll(".g5-scan, .g5-send")]; locked.forEach((b) => { b.disabled = true; });
    const failed = [];
    let saved = 0, was = null;
    try {
      await connect();
      while (busy) await new Promise((r) => setTimeout(r, 100));
      const used = (await DeviceBridge.readNames()).filter((x) => x.name && x.name !== "GP-50");
      if (!used.length) throw new Error("no named patches found");
      const stamp = new Date(), two = (v) => String(v).padStart(2, "0");
      const dir = await parent.getDirectoryHandle(`GP-50 backup ${stamp.getFullYear()}-${two(stamp.getMonth() + 1)}-${two(stamp.getDate())} ${two(stamp.getHours())}${two(stamp.getMinutes())}${two(stamp.getSeconds())}`, { create: true });
      was = await WebMidiDevice.readCurrentSlot();
      forget(); await WebMidiDevice.selectSlot((used[0].slot + 1) % 100); // drop unsaved live edits
      for (const { slot: n, name } of used) {
        if (cancel) break;
        say(`Backing up ${saved + failed.length + 1}/${used.length}`);
        let bytes = null;
        for (let t = 0; t < 3 && !bytes; t++) {
          try { await WebMidiDevice.selectSlot(n); bytes = await WebMidiDevice.readActivePrst(name); }
          catch { await new Promise((r) => setTimeout(r, 500)); }
        }
        if (!bytes) { failed.push(n); continue; }
        const file = await dir.getFileHandle(`${two(n)} ${name.replace(/[\\/:*?"<>|]/g, "_").replace(/[. ]+$/, "")}.prst`, { create: true });
        const out = await file.createWritable(); await out.write(bytes); await out.close();
        saved++;
      }
      fullBackup = !cancel && !failed.length;
      say(`${cancel ? "Stopped. " : "Backup complete: "}${saved} patches saved in "${dir.name}"${failed.length ? `. Failed: slot ${failed.join(", ")}` : ""}`);
    } catch (e) { say(`Backup failed after ${saved} patches: ${e.message}`); }
    if (was != null) { try { await WebMidiDevice.selectSlot(was); } catch {} }
    forget(); backing = false; paused = false; btn.textContent = "Backup Pedal";
    locked.forEach((b) => { b.disabled = false; });
  };

  PatchSettings.init({
    host: root, button: $(".g5-patch"),
    read() {
      if (!patches.length || (!pick && !loaded(slot) && !drafts.has(slot))) { say("Couldn't open settings: click the patch first"); return null; }
      const bytes = current(), p = view(bytes), order = PRST.readOrder(bytes);
      const blocks = order.map((i) => p.blocks.find((b) => idx(b.block) === i)).filter((b) => b && b.block !== "N->S");
      blocks.splice(blocks.findIndex((b) => b.block === "AMP") + 1, 0, ...p.blocks.filter((b) => b.block === "N->S"));
      return { settings: p.settings || {}, fs: PRST.readFootswitches(bytes), blocks: blocks.map((b) => ({ tag: b.block === "N->S" ? "NS" : b.block, i: idx(b.block), on: b.active, model: b.model })) };
    },
    write(e) {
      edit(e); mirror();
      const row = !pick && root.querySelector(`[data-ref="p:${slot}"]`);
      if (row && !row.textContent.endsWith("(changed)")) row.append(" (changed)");
    },
  });
  // First visit, nothing scanned yet: show the demo preset in slot 00.
  // demo/demo.js holds the demo file as text, which also loads when index.html is opened as a file.
  function demo() {
    if (Object.keys(names).length || loaded(0)) return;
    const tag = document.createElement("script");
    tag.src = "demo/demo.js";
    tag.onload = async () => {
      const bytes = Uint8Array.from(atob(window.GP50_DEMO || ""), (c) => c.charCodeAt(0));
      if (bytes.length !== PRST.GP50.prstLen || Object.keys(names).length) return;
      put(0, PRST.applyEdits(bytes, { name: "Demo Preset" })); await load();
    };
    document.head.append(tag);
  }
  load().then(demo);
})();
