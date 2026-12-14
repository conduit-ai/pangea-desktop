// Its Felt parts derive from Pattern Player by Lukasz Furman: licensed as shell/platform/web/FELT-LICENSE.md says. Also offered under AGPL-3.0-or-later, at your choice (25 November 2026).
// The builder's panel on the site: the same page as the plugin's web view (index.html, host.js),
// with the site's page in place of the plugin. It draws with the same library from the same mapping
// (mapping.js), in a frame, so the library's styles and the site's never meet.
//
// The site sends "init" (the controls, their values, the version's ui, the name of the member who
// built the plugin, `bypass: { on }` when the site has a bypass for the plugin, and `meters` when
// the version's sound code declares any), "params" (values that changed elsewhere), "display"
// (the display slots that light the controls with a playhead: a MIDI tool's bars, or a Faust
// plugin's steps, fed by its own bar graphs, decision 89), "edit" (Edit layout on or
// off, and the chosen control), "bypass" (`on`: the site's bypass was switched, and the header's
// button follows with no new drawing) and "meters" (`values`: what each meter reads now, by its
// id, and null for one with no value: see "The meter" below) and "spectrum" (`bands`: the spectrum
// of the plugin's output for a filter response display to draw behind its curve, or null while
// nothing of the plugin is heard: spectrumDriver, mapping.js, decision 163). In Edit layout
// a press sends "select" and moves nothing, except a press on the header's bypass button (below).
// This page sends "ready", "drawn", "change" (a control moved; dragging says whether the pointer
// is still down), "bypass" (`on`: a press on the header's bypass button asks for this; the button
// changes only when the site answers with the same message), "key" (a key press or release this
// page has no use for, passed on to the site's own key listeners: see "The keyboard" below),
// "size" (the panel's height at this width) and "error". Messages go to and come from the page's
// own origin only. The footer ("Built by <name> with Pangea") is a link to this site's first
// page, in a new tab.
//
// The header bar (the name on the left, the bypass button at the far right) is drawn only when
// "init" carries a bypass. The bypass itself is the site's: its test bench switches the plugin out
// of the sound, and this page only shows the state and passes a press on (decision 74). It is
// Pangea's own fixture and no part of the layout, so in Edit layout it stays true and stays live:
// the bar shows the site's state (the button, the word "Bypassed" and the panel's fade), and a
// press on the button asks the site as it does outside Edit layout, and chooses nothing. The name
// and the button are marked for the site's helper (data-help-fixed), as each control is
// (data-pid).
//
// The meters. A version whose sound code declares meters has every one of them on its panel,
// each in the section of its Faust group and a left and right pair as one stereo meter, and they
// show the plugin's own sound (decisions 76 and 88): the site reads the values from the playing
// plugin and sends them, and this page moves each meter from its own and from nothing else.
// Nothing here moves by itself: every drawing is made with drawPanel (mapping.js), which draws
// each meter at rest and stops the library's demo animation, and a meter rests again whenever
// the site sends no value for it, which the site does while nothing of the plugin can be heard.
// A drawing is not a change in the sound, though: a change to the layout draws the panel again
// while the plugin plays on. So a meter that the last drawing had too begins where it stood, and
// does not drop to rest and climb back by itself. Edit layout changes none of this. Each meter
// is marked for the site's helper (data-help-fixed).
//
// A planned panel (decision 79). The panel planner's arrangement is fitted before it is drawn
// (fitPanel, mapping.js; decision 90): its sizes are made smaller, step by step, until it needs
// one page, and for 24 controls or fewer its smallest sections are merged if need be; it may need
// two pages only above 24 controls, and never more than the same plugin's panel with no plan. The
// candidates are drawn where nobody sees them, and only the panel the member sees is drawn here,
// with its meters, its header, its footer link, its control marks and its playheads, as any
// panel is. After a fit,
// "drawn" carries `fit`: the step used, its pages, the most pages the guidelines allow, and the
// arrangement drawn. Edit layout starts from that arrangement, so a person who edits a planned
// panel starts from what they see, and their own sizes are never fitted again. Every "drawn" also
// carries `panel`, what the drawing shows (drawnOf: the family, the pages, the components and
// sizes drawn, the display, and each component the planner preferred that was drawn otherwise),
// which the site keeps with the version so that the variety of panels can be measured
// (docs/panel-planner.md, change 7).
//
// The Felt look (docs/felt-look.md). A MIDI tool's data says `notes: true` when the site will
// send the notes it plays, and then the Felt look draws its chord map and its notes; the site
// sends "notes" (`events`: [on, note, velocity, channel] fours, as they sound) and "quiet" (the
// transport stopped or the tool was bypassed: what sounds has ended). Each drawing's stage reads
// them (stageDriver, mapping.js), and the drawing before it is let go.
import {
  countPages,
  drawnOf,
  drawnSpec,
  drawPanel,
  ensureThemePacks,
  fitPanel,
  hostBypass,
  linkFooter,
  MOST_PAGES,
  pagesIn,
  playheadLighter,
  themePacksNeeded,
  toN,
} from "./mapping.js";

const origin = window.location.origin;
const send = (message) => window.parent.postMessage(Object.assign({ pangea: true }, message), origin);
const fail = (message) => send({ type: "error", message: String(message) });
// "ResizeObserver loop completed with undelivered notifications" is the browser saying a resize
// was drawn a frame late, not a fault: the site makes the frame the panel's width once it has
// drawn (decision 143), and the library's unit and the page's height follow it in one frame.
window.addEventListener("error", (e) => {
  if (/ResizeObserver loop/.test(e.message || "")) return;
  fail(e.message || e);
});

const root = document.getElementById("plugin");
let panel = null, ctx = null, heads = null, meter = null, stage = null, spectrum = null, applying = false, dragging = false;

const apply = (values) => {
  if (!panel) return;
  applying = true;
  try {
    for (const id in values) {
      const p = panel.byId[id];
      if (p) ctx.set(id, Math.min(1, Math.max(0, toN(p, values[id]))));
    }
  } finally { applying = false; }
};

root.addEventListener("pointerdown", () => { dragging = true; }, true);
const release = () => { dragging = false; };
window.addEventListener("pointerup", release, true);
window.addEventListener("pointercancel", release, true);
window.addEventListener("blur", release);

root.addEventListener("pangea:change", (e) => {
  if (applying || !panel) return;
  const p = panel.byId[e.detail.id];
  if (!p) return;
  let v = e.detail.value;
  if (p.values) v = p.values[Math.round(v)];
  send({ type: "change", id: e.detail.id, value: v, dragging });
});

// The picture of the drawn panel for the judge (decision 136): the panel's element serialised
// into an SVG with the page's own stylesheet and the look's fonts inlined as data, painted on a
// canvas over the look's ground colour, and given as a JPEG. Everything the library draws is
// DOM, SVG and CSS, so it all comes through, idle: meters at rest, the trace empty. Safari taints
// a canvas painted from a foreignObject and refuses the export: then the reason is sent instead.
const JPEG_QUALITY = 0.85;
const base64Of = (bytes) => {
  let text = "";
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode.apply(null, view.subarray(i, i + 0x8000));
  return btoa(text);
};
/** The page's stylesheet with the fonts the panel uses inlined, as one style block's text. */
async function inlinedStyle() {
  const [ownFonts, ownCss] = await Promise.all(["fonts.css", "pangea.css"].map((f) => fetch(f).then((r) => r.text())));
  // The registered theme packs' faces and rules, after the library's own, as the page has them.
  const packs = Object.values(window.Pangea.themePacks || {});
  const fonts = ownFonts + "\n" + packs.map((p) => p.faces).join("\n");
  const css = ownCss + "\n" + packs.map((p) => p.css).join("\n");
  const vars = getComputedStyle(root);
  const used = new Set(
    [vars.getPropertyValue("--f-title"), vars.getPropertyValue("--f-ui")]
      .join(",")
      .split(",")
      .map((f) => f.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean),
  );
  const kept = [];
  for (const face of fonts.match(/@font-face\s*{[^}]*}/g) || []) {
    const family = /font-family\s*:\s*['"]?([^;'"]+)/.exec(face);
    const url = /url\(\s*['"]?([^)'"]+)['"]?\s*\)/.exec(face);
    if (!family || !url || !used.has(family[1].trim())) continue;
    const bytes = await fetch(url[1]).then((r) => r.arrayBuffer());
    kept.push(face.replace(url[0], "url(data:font/woff2;base64," + base64Of(bytes) + ")"));
  }
  return kept.join("\n") + "\n" + css;
}
async function picture() {
  const rect = root.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
  const style = (await inlinedStyle()).replace(/<\/style/gi, "");
  const xhtml = new XMLSerializer().serializeToString(root);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' +
    '<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:' + w + 'px;height:' + h + 'px;overflow:hidden">' +
    "<style>" + style + "</style>" + xhtml + "</div></foreignObject></svg>";
  // A data URL, not a blob URL: Chromium taints the canvas for an SVG image from a blob.
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("the panel's picture did not load"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx2 = canvas.getContext("2d");
  ctx2.fillStyle = getComputedStyle(root).getPropertyValue("--bg").trim() || "#000";
  ctx2.fillRect(0, 0, w, h);
  ctx2.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  return { mediaType: "image/jpeg", data: dataUrl.slice(dataUrl.indexOf(",") + 1), width: w, height: h };
}

let lastH = 0;
const tell = () => {
  const h = Math.ceil(root.getBoundingClientRect().height);
  if (h && h !== lastH) { lastH = h; send({ type: "size", height: h }); }
};
new ResizeObserver(tell).observe(root);

// The library gives a control's element no id, so the site could not tell which control the
// pointer is on (for the helper's tips). Each parameter is moved to an end of its range and back
// while nothing is reported, and the control whose element changed is marked with data-pid. To go
// once the library marks its own controls.
const markControls = () => {
  const seen = new MutationObserver(() => {});
  seen.observe(root, { subtree: true, attributes: true, childList: true, characterData: true });
  applying = true;
  try {
    for (const p of panel.params) {
      const n = ctx.n(p.id);
      seen.takeRecords();
      ctx.set(p.id, n > 0.5 ? 0 : 1);
      const records = seen.takeRecords();
      ctx.set(p.id, n);
      for (const r of records) {
        const at = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        const el = at && at.closest(".pg-ctl");
        // A display (a curve or an envelope) follows the controls it is bound to but is none of
        // them, so it is never marked: it took the mark of the first control it follows, whose
        // own element then had none (17 November 2026: an EQ's curve took Low Freq's, so a click
        // on the Low Freq knob chose nothing in Fine-tune and a click on any dot chose Low Freq).
        // The pattern's grid (decision 131) follows every step it is bound to the same way, so it
        // is never marked either: its bars are (markSteps).
        if (el && !el.dataset.pid && !el.classList.contains("pg-disp") && !el.classList.contains("pg-xy") && !el.dataset.pattern) { el.dataset.pid = p.id; break; }
      }
    }
  } finally {
    applying = false;
    seen.disconnect();
  }
  markTempo();
  markHandles();
  markSteps();
};

// A tempo group (decision 141) is three controls drawn as one: its Sync pill, its note menu and its
// free time. Synced, a move of the free time changes nothing drawn, so the pass above may leave the
// part unmarked, or mark it with the Sync's or the menu's id. The part stands for the group, and is
// marked with its free time, the control the site edits it by (decision 147).
const markTempo = () => {
  for (const p of panel.params) {
    if (!p.tempo) continue;
    if ([...root.querySelectorAll("[data-pid]")].some((el) => el.dataset.pid === p.id)) continue;
    const others = [p.tempo.sync, p.tempo.division];
    let el = [...root.querySelectorAll(".pg-ctl[data-pid]")].find((e) => others.includes(e.dataset.pid)) || null;
    if (!el) el = [...root.querySelectorAll(".pg-ctl")].find((e) => !e.dataset.pid && e.querySelector(".pg-sync")) || null;
    if (el) el.setAttribute("data-pid", p.id);
  }
};

// Each bar of the pattern's grid is marked with its step (decision 131), so that a click on a bar
// chooses that step (Fine-tune, Edit layout) and the helper explains it. The grid around them
// stays unmarked, as a display does.
const markSteps = () => {
  const g = ctx && ctx.S ? ctx.S.step_grid : null;
  const shown = root.querySelector(".pg-steps[data-pattern]");
  // A pattern of rows (decision 169) marks the bars of the voice it shows itself (pangea.js, voiceSteps).
  if (!g || !Array.isArray(g.controls) || !shown || closest(shown, ".pg-voices")) return;
  shown.querySelectorAll(".pg-st").forEach((cell, i) => {
    if (g.controls[i]) cell.dataset.pid = g.controls[i];
  });
};

// Each handle on the panel's display is marked with the control it moves first, so that a click
// on it chooses that control (Fine-tune, Edit layout) and the helper explains it: a curve's dot its
// band's frequency (it moves the gain too), an envelope's A, D and R the attack, the decay (or the
// sustain, when there is no decay) and the release. The display around them stays unmarked.
const markHandles = () => {
  const d = ctx && ctx.S ? ctx.S.display : null;
  const shown = root.querySelector(".pg-disp");
  if (!d || !shown) return;
  const ids =
    d.type === "filter_response" && Array.isArray(d.handles)
      ? d.handles.map((h) => (h && h.x) || null)
      : d.type === "envelope" && d.bind
        ? [d.bind.a, d.bind.d || d.bind.s, d.bind.r]
        : [];
  shown.querySelectorAll(".pg-hand").forEach((hand, i) => {
    if (ids[i]) hand.dataset.pid = ids[i];
  });
};

// Edit layout, on the panel itself (decision 145). A press on a control chooses it and moves
// nothing: "select" says which, and where it is drawn (its rectangle in this page), so the site
// can open its popover beside it. A press on a section's name chooses the section ("section",
// with its rectangle). A press and a drag moves: a control within its section, into another, onto
// the More drawer's strip, or onto "New section", and a section by its name among the others; a
// line shows where it will go, always between things, and the release sends "move". There is no
// free place: the library packs the panel itself. Nothing here changes the panel: the site makes
// the change and draws the panel again. Alt and an arrow key move the chosen control one place
// ("nudge"). The site says which control or section is chosen.
//
// Each drawn section is marked with its name (data-section), from the controls inside it and the
// sections the panel was built with, so nothing here reads a title. A section split over pages has
// its name on each part. The hero on its stage and the pattern's grid are in no section, and are
// chosen, never dragged.
let editing = false;
let editArranged = null;
const editStyle = document.createElement("style");
editStyle.textContent =
  "#plugin[data-editing]{position:relative}" +
  "#plugin[data-editing] [data-pid]{cursor:pointer}" +
  "#plugin[data-editing] .pg-ctl[data-pid],#plugin[data-editing] .pg-meter[data-meter]{cursor:grab}" +
  "#plugin[data-editing] .pg-meter[data-meter]:hover,#plugin[data-editing] .pg-disp:hover,#plugin[data-editing] .pg-xy:hover{outline:1px dashed #345DDD;outline-offset:4px;border-radius:6px}" +
  "#plugin[data-editing] [data-section]>.pg-g-t{cursor:grab}" +
  "#plugin[data-editing] [data-section]>.pg-g-t:hover{outline:1px dashed #345DDD;outline-offset:2px;border-radius:4px}" +
  "#plugin[data-editing] [data-pid]:hover{outline:1px dashed #345DDD;outline-offset:4px;border-radius:6px}" +
  "#plugin[data-editing] [data-chosen]{outline:2px solid #345DDD !important;outline-offset:4px;border-radius:6px}" +
  "#plugin[data-dragging],#plugin[data-dragging] *{cursor:grabbing !important}" +
  "#plugin [data-lifted]{opacity:.35}" +
  ".pe-line{position:absolute;z-index:50;background:#345DDD;border-radius:2px;pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.7)}" +
  ".pe-zones{position:absolute;left:0;right:0;bottom:10px;z-index:49;display:flex;justify-content:center;gap:10px;pointer-events:none}" +
  ".pe-zone{pointer-events:auto;font:600 12px/1 system-ui,-apple-system,sans-serif;letter-spacing:.02em;color:#1F2A4D;background:rgba(255,255,255,.94);border:1.5px dashed #345DDD;border-radius:8px;padding:12px 18px;box-shadow:0 4px 14px rgba(0,0,0,.18)}" +
  ".pe-zone[data-over]{background:#345DDD;color:#fff;border-style:solid}" +
  ".pg-drawer[data-over]>.pg-drawer-bar{outline:2px solid #345DDD;outline-offset:2px}";
document.head.append(editStyle);

/** The section each control is in, as the panel was built (mapping.js: panel.sections). */
// The sections with their meters (panel.metered, decision 146), or with controls alone.
const drawnSections = () => (panel && (panel.metered || panel.sections)) || [];
const sectionOf = () => {
  const of = {};
  for (const s of drawnSections()) for (const id of s.controls) of[id] = s.group;
  return of;
};
const sectionByName = (name) => drawnSections().find((s) => s.group === name) || null;
// A drawn control's id or a drawn meter's: what the sections list.
const itemOf = (el) => (el ? el.dataset.pid || el.dataset.meter || null : null);
// Each meter is marked with its id (data-meter), so that a press chooses it and a drag moves it.
const markMeters = () => {
  if (!ctx || typeof ctx.meterOf !== "function") return;
  for (const m of (panel && panel.meters) || []) {
    const el = ctx.meterOf(m.id);
    if (el && typeof el.setAttribute === "function") el.setAttribute("data-meter", m.id);
  }
};
// What the site needs of a meter to change it: its entry ({ id, source }), its look and its unit.
const meterInfo = (id) => {
  const m = ((panel && panel.meters) || []).find((x) => x.id === id);
  const about = panel && panel.meterInfo ? panel.meterInfo[id] : null;
  if (!m || !about) return null;
  const entry = about.part ? about.part : about.key ? { id: "faust:" + about.key, source: "faust:" + about.key } : null;
  const asHero = !!(panel.spec && panel.spec.hero_trace && panel.spec.hero_trace.id === id);
  return entry ? { entry, face: m.face, unit: about.unit || "", label: m.label, host: about.host || null, asHero } : null;
};
// Marks each drawn section, and the drawer, with its name: from the first control drawn inside it.
const markSections = () => {
  const of = sectionOf();
  const parts = [...root.querySelectorAll(".pg-group"), ...root.querySelectorAll(".pg-drawer")];
  for (const el of parts) {
    const name = of[itemOf(el.querySelector(".pg-ctl[data-pid]"))] || of[itemOf(el.querySelector(".pg-meter[data-meter]"))] || null;
    if (name) el.setAttribute("data-section", name);
    else el.removeAttribute("data-section");
  }
};
// What a chosen control is part of, when the panel draws it as part of something larger (decision
// 147): a step of the pattern, a handle of the display (a control drawn as its own knob too), the
// hero on its stage, or a tempo group. Null for a control drawn on its own.
const partOf = (el) => {
  if (!el || !panel) return null;
  if (closest(el, ".pg-steps[data-pattern]")) return { kind: "pattern" };
  if (closest(el, ".pg-hand")) return { kind: "handle", display: (ctx && ctx.S && ctx.S.display && ctx.S.display.type) || null };
  const pid = el.dataset.pid;
  const hero = panel.spec && panel.spec.hero ? panel.spec.hero.control : null;
  if (pid && pid === hero && closest(el, ".pg-stage")) return { kind: "hero", layout: panel.spec.layout || null };
  const p = panel.byId ? panel.byId[pid] : null;
  if (p && p.tempo) return { kind: "tempo" };
  // A range slider (decision 160): its low control, with the high one drawn inside it.
  if (p && p.range) {
    const high = panel.byId[p.range.high];
    return { kind: "range", high: high ? high.label : null };
  }
  return null;
};
const rectOf = (el) => {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};
const chooseEls = (els) => {
  for (const el of root.querySelectorAll("[data-chosen]")) el.removeAttribute("data-chosen");
  for (const el of els) el.setAttribute("data-chosen", "");
};
const choose = (id, section, meter) => {
  if (meter != null) chooseEls([...root.querySelectorAll(".pg-meter[data-meter]")].filter((el) => el.dataset.meter === meter));
  else if (id != null) chooseEls([...root.querySelectorAll("[data-pid]")].filter((el) => el.dataset.pid === id));
  else if (section != null)
    chooseEls([...root.querySelectorAll("[data-section]")].filter((el) => el.dataset.section === section && el.classList.contains("pg-group")));
  else chooseEls([]);
};
// The bypass is the site's. This page shows the site's state on the header's button, after every
// drawing and whenever the site says it changed, and a press only asks the site: the button does
// not change until the site answers. Edit layout changes none of this: the bypass is Pangea's own
// fixture, not part of the layout, so the bar shows the true state there too and the button
// works. The button is marked for the site's helper, as markControls marks the controls.
let bypassed = false;
let bypassButton = null;
const askBypass = (on) => send({ type: "bypass", on });
const showBypass = () => {
  bypassButton = hostBypass(root, bypassed, askBypass);
  if (bypassButton) bypassButton.setAttribute("data-help-fixed", "bypass");
};
// Whether an event is on the header's bypass button, or on the sign drawn inside it.
const onBypassButton = (target) =>
  !!bypassButton && !!target && typeof target.closest === "function" &&
  target.closest(".pg-byp") === bypassButton;
// The plugin's name, at the left of the header bar or, for a look with a medium or large title
// (decision 97), on the panel itself, is marked for the site's helper too, with the mark the older
// panel gives its title, so the helper says the same of the name on both panels.
const markName = () => {
  const name = root.querySelector(".pg-hdr-name") || root.querySelector(".pg-title");
  if (name) name.setAttribute("data-help-fixed", "title");
};

// ---- the drag ----
const DRAG_PX = 5;
let drag = null;
let line = null;
let zones = null;
const closest = (target, selector) =>
  target && typeof target.closest === "function" ? target.closest(selector) : null;
const endDrag = () => {
  if (drag && drag.el) for (const el of drag.lifted) el.removeAttribute("data-lifted");
  if (line) line.remove();
  if (zones) zones.remove();
  for (const el of root.querySelectorAll("[data-over]")) el.removeAttribute("data-over");
  line = null;
  zones = null;
  drag = null;
  root.removeAttribute("data-dragging");
};
const showLine = (x, y, w, h) => {
  const box = root.getBoundingClientRect();
  if (!line) {
    line = document.createElement("div");
    line.className = "pe-line";
    root.append(line);
  }
  line.style.cssText = "left:" + (x - box.left) + "px;top:" + (y - box.top) + "px;width:" + w + "px;height:" + h + "px";
};
const hideLine = () => { if (line) line.style.cssText = "display:none"; };
// The places a control can go that are not beside another: a new section, and the drawer when the
// hero model has none yet (decision 156). Shown at the panel's foot while a control is dragged.
const showZones = () => {
  zones = document.createElement("div");
  zones.className = "pe-zones";
  const zone = (name, text) => {
    const z = document.createElement("div");
    z.className = "pe-zone";
    z.setAttribute("data-drop-zone", name);
    z.textContent = text;
    zones.append(z);
  };
  zone("new", "New section");
  const hasDrawer = ((panel && panel.sections) || []).some((s) => s.drawer);
  if (editArranged && (editArranged.model === "hero" || editArranged.model === "shapes") && !hasDrawer) zone("more", "More");
  root.append(zones);
};
// The next control of a section after `id`, leaving out the one dragged: what "after id" goes before.
const nextIn = (section, id, skip) => {
  const s = sectionByName(section);
  if (!s) return null;
  const list = s.controls.filter((c) => c !== skip);
  const at = list.indexOf(id);
  return at >= 0 && at + 1 < list.length ? list[at + 1] : null;
};
// The next section after `name` that is not the drawer, leaving out the one dragged.
const nextSection = (name, skip) => {
  const list = drawnSections().filter((s) => !s.drawer && s.group !== skip).map((s) => s.group);
  const at = list.indexOf(name);
  return at >= 0 && at + 1 < list.length ? list[at + 1] : null;
};
// Where a control or a meter dropped at (x, y) goes, with the line drawn for it; null for nowhere.
const controlTarget = (x, y) => {
  const meter = drag.what === "meter";
  for (const el of root.querySelectorAll("[data-over]")) el.removeAttribute("data-over");
  const at = document.elementFromPoint(x, y);
  const zone = meter ? null : closest(at, "[data-drop-zone]");
  if (zone) {
    zone.setAttribute("data-over", "");
    hideLine();
    return { section: zone.dataset.dropZone === "new" ? null : "More", before: null };
  }
  const drawerEl = meter ? null : closest(at, ".pg-drawer[data-section]");
  if (drawerEl && !drawerEl.isOpen?.() && closest(at, ".pg-drawer-bar")) {
    drawerEl.setAttribute("data-over", "");
    hideLine();
    return { section: drawerEl.dataset.section, before: null };
  }
  const sec = closest(at, ".pg-group[data-section]");
  // A meter is never put in the More drawer (decision 156).
  if (!sec || (meter && closest(sec, ".pg-drawer"))) { hideLine(); return null; }
  const section = sec.dataset.section;
  const ctl = closest(at, ".pg-ctl");
  if (ctl && itemOf(ctl) && ctl !== drag.el && sec.contains(ctl)) {
    const r = ctl.getBoundingClientRect();
    const after = x > r.left + r.width / 2;
    showLine(after ? r.right + 2 : r.left - 5, r.top, 3, r.height);
    return { section, before: after ? nextIn(section, itemOf(ctl), drag.id) : itemOf(ctl) };
  }
  // On the section but beside nothing: at its end, after the last thing drawn here.
  const ctls = [...sec.querySelectorAll(".pg-ctl")].filter((c) => c !== drag.el && itemOf(c));
  const last = ctls[ctls.length - 1];
  if (last) {
    const r = last.getBoundingClientRect();
    showLine(r.right + 2, r.top, 3, r.height);
    return { section, before: nextIn(section, itemOf(last), drag.id) };
  }
  const r = sec.getBoundingClientRect();
  showLine(r.left + 8, r.bottom - 6, r.width - 16, 3);
  return { section, before: null };
};
// Where a section dropped at (x, y) goes: before another, or at the end; null for nowhere.
const sectionTarget = (x, y) => {
  const sec = closest(document.elementFromPoint(x, y), ".pg-group[data-section]");
  if (!sec || sec.dataset.section === drag.name || closest(sec, ".pg-drawer")) { hideLine(); return null; }
  const r = sec.getBoundingClientRect();
  const after = x > r.left + r.width / 2;
  showLine(after ? r.right + 2 : r.left - 5, r.top, 4, r.height);
  return { before: after ? nextSection(sec.dataset.section, drag.name) : sec.dataset.section };
};
// Side columns (the Felt look's family for a MIDI tool) places each part by what it is, not by the
// order of its sections: a drag there would move nothing that is drawn, so nothing drags. A press
// still chooses (on its release, as elsewhere).
const fixedLayout = () => !!(panel && panel.spec && panel.spec.layout === "side_columns");
const startDrag = (e) => {
  const head = closest(e.target, ".pg-g-t");
  const sec = head ? closest(head, ".pg-group[data-section]") : null;
  const ctl = closest(e.target, ".pg-ctl[data-pid]");
  const meterEl = closest(e.target, ".pg-meter[data-meter]");
  if (ctl && closest(ctl, ".pg-group[data-section]")) {
    drag = { what: "control", id: ctl.dataset.pid, el: ctl, x: e.clientX, y: e.clientY, on: false, lifted: [ctl], to: null };
  } else if (meterEl && closest(meterEl, ".pg-group[data-section]")) {
    drag = { what: "meter", id: meterEl.dataset.meter, el: meterEl, x: e.clientX, y: e.clientY, on: false, lifted: [meterEl], to: null };
  } else if (sec && !closest(sec, ".pg-drawer")) {
    const name = sec.dataset.section;
    drag = {
      what: "section", name, el: sec, x: e.clientX, y: e.clientY, on: false, head: true, to: null,
      lifted: [...root.querySelectorAll(".pg-group[data-section]")].filter((g) => g.dataset.section === name),
    };
  } else drag = null;
};
window.addEventListener("pointermove", (e) => {
  if (!editing || !drag || fixedLayout()) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
    drag.on = true;
    root.setAttribute("data-dragging", "");
    for (const el of drag.lifted) el.setAttribute("data-lifted", "");
    if (drag.what === "control") showZones();
    // An open popover would cover where things can go: the site closes it.
    send({ type: "dragging" });
  }
  drag.to = drag.what === "section" ? sectionTarget(e.clientX, e.clientY) : controlTarget(e.clientX, e.clientY);
}, true);
const finish = (e) => {
  if (!editing || !drag) return;
  const done = drag;
  endDrag();
  if (done.on) {
    if (done.to && done.what === "control") send({ type: "move", what: "control", id: done.id, to: done.to });
    else if (done.to && done.what === "meter") send({ type: "move", what: "meter", id: done.id, info: meterInfo(done.id), to: done.to });
    else if (done.to) send({ type: "move", what: "section", name: done.name, before: done.to.before });
  } else if (e.type === "pointerup" && done.what === "meter") {
    // A press and release on a meter, with no drag: the meter is chosen (decision 146).
    send({ type: "meter", id: done.id, info: meterInfo(done.id), rect: rectOf(done.el) });
  } else if (e.type === "pointerup" && done.what === "control") {
    // A press and release on a control, with no drag: the control is chosen. Chosen on the
    // release, so a press that starts a drag opens no popover over the panel.
    send({ type: "select", id: done.id, rect: rectOf(done.el), part: partOf(done.el) });
  } else if (done.head && e.type === "pointerup") {
    // A press and release on a section's name, with no drag: the section is chosen.
    send({ type: "section", name: done.name, rect: rectOf(done.el.querySelector(".pg-g-t") || done.el) });
  }
};
window.addEventListener("pointerup", finish, true);
window.addEventListener("pointercancel", () => endDrag(), true);
window.addEventListener("blur", () => endDrag());

const setEditing = (on) => {
  editing = !!on;
  if (editing) root.setAttribute("data-editing", ""); else { root.removeAttribute("data-editing"); choose(null); endDrag(); }
};
const ARROWS = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "wheel", "keydown", "contextmenu"]) {
  window.addEventListener(type, (e) => {
    if (!editing) return;
    // The bypass button stays live in Edit layout: its press, by pointer or by keyboard, goes on
    // to the button, which asks the site. It is not stopped here and it chooses nothing, so the
    // control that was chosen stays chosen.
    if (onBypassButton(e.target)) return;
    // The More drawer's strip opens and closes in Edit layout too (decision 156), so that a
    // control in the drawer can be seen and chosen; the press chooses nothing.
    if (closest(e.target, ".pg-drawer-bar")) return;
    // A drop zone is the page's own, drawn only while a control is dragged.
    if (closest(e.target, "[data-drop-zone]")) return;
    e.stopPropagation();
    if (type !== "wheel" && !(type === "keydown" && e.key === "Tab")) e.preventDefault();
    if (type === "pointerdown") {
      if (e.button !== undefined && e.button !== 0) return;
      const el = closest(e.target, "[data-pid]");
      startDrag(e);
      // A control that can be dragged is chosen on its release (finish). Anything else that is a
      // control (the hero on its stage, a display's handle, a step of the pattern) is chosen now;
      // a press on no control chooses nothing, and a press on a section's name waits for its release.
      if (drag) return;
      // A press on a display (a curve or an envelope), off its handles, chooses the display.
      const disp = el ? null : closest(e.target, ".pg-disp");
      if (disp) { send({ type: "display", rect: rectOf(disp) }); return; }
      // A press on the XY pad (decision 160) chooses the pad: it moves two controls, so it is none of them.
      const pad = el ? null : closest(e.target, ".pg-xy");
      if (pad) { send({ type: "xy", rect: rectOf(pad) }); return; }
      // A meter in no section (a trace drawn as the hero) is chosen on the press.
      const lone = el ? null : closest(e.target, ".pg-meter[data-meter]");
      if (lone) { send({ type: "meter", id: lone.dataset.meter, info: meterInfo(lone.dataset.meter), rect: rectOf(lone) }); return; }
      send({ type: "select", id: el ? el.dataset.pid : null, ...(el ? { rect: rectOf(el), part: partOf(el) } : {}) });
    } else if (type === "keydown" && e.altKey && ARROWS[e.key]) {
      const el = root.querySelector(".pg-ctl[data-chosen][data-pid]");
      if (el) send({ type: "nudge", id: el.dataset.pid, by: ARROWS[e.key] });
    }
  }, { capture: true, passive: false });
}
// Where the chosen control or section is drawn now ("place"), after a drawing.
const tellPlace = (id, section, meter) => {
  let el = null;
  if (meter != null) el = [...root.querySelectorAll(".pg-meter[data-meter]")].find((e) => e.dataset.meter === meter) || null;
  else if (id != null) el = [...root.querySelectorAll("[data-pid]")].find((e) => e.dataset.pid === id) || null;
  else if (section != null) {
    const group = [...root.querySelectorAll(".pg-group[data-section]")].find((g) => g.dataset.section === section);
    el = group ? group.querySelector(".pg-g-t") || group : null;
  }
  if (el) send({ type: "place", id: id == null ? null : id, section: section == null ? null : section, meter: meter == null ? null : meter, rect: rectOf(el) });
};
// The keyboard reaching a control in Edit layout chooses it, as a press does (Tab, Shift-Tab).
root.addEventListener("focusin", (e) => {
  if (!editing) return;
  const el = closest(e.target, "[data-pid]");
  if (el) send({ type: "select", id: el.dataset.pid, rect: rectOf(el), part: partOf(el) });
});

// Outside Edit layout, a press on a control, or the keyboard reaching it, says which control it
// is ("press"), so that a side panel such as Fine-tune can show that control on a click, with no
// drag. Nothing is stopped or moved: the press goes on to the control as before.
const tellPress = (target) => {
  if (editing) return;
  const el = target && target.closest ? target.closest("[data-pid]") : null;
  if (el) send({ type: "press", id: el.dataset.pid });
};
root.addEventListener("pointerdown", (e) => tellPress(e.target), true);
root.addEventListener("focusin", (e) => tellPress(e.target));

// The keyboard. A press inside this page takes the keyboard from the site's page, where the
// on-screen keyboard that plays an instrument and the site's other key commands listen. So each
// key this page has no use for is passed on to the site as "key", its press and its release, and
// the site hands it to those same listeners (library-panel.tsx). Nothing here stops a key or
// prevents what it does: the controls get every key as before, and Edit layout keeps its rules.
//
// A press is kept, and nothing is passed on, when it is typed into a field (the box that opens
// to type a value), when Command, Control or Alt is held (left to the browser, as the site's own
// keyboard leaves them), or when it is one of OWN_KEYS: the keys the library's controls use
// (pangea.js: the arrows, and Enter and Space on a switch), the browser's own for a button, a
// link and the focus (Enter, Space, Tab), and Shift itself, which the controls read with an
// arrow and with a drag. A letter typed with Shift held is still passed on, and says so. When
// the library gives a control another key, it goes in OWN_KEYS. A key held down repeats, and a
// repeat is never passed on, so one press starts one note.
//
// A release follows its press. The release of a press this page kept is kept. Every other
// release is passed on: of a press that was passed on, and of a press this page never heard,
// which is a key that went down on the site's page before a press on the panel brought the
// keyboard here. The site must hear that release, or its note would never end. A key that went
// down here and comes up on the site's page is heard there with no help from this page, so the
// presses this page kept are forgotten when the keyboard leaves it.
// Page Up and Page Down move a note pattern's step an octave (decision 174).
const OWN_KEYS = ["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Shift"];
// Whether a key is typed into a field: an input, a text area or editable text, as the site's
// own keyboard reads it (src/components/bench/keyboard.tsx).
const inField = (target) =>
  !!target && typeof target.closest === "function" &&
  (!!target.closest("input") || !!target.closest("textarea") || target.isContentEditable === true);
const keeps = (e) =>
  inField(e.target) || e.metaKey === true || e.ctrlKey === true || e.altKey === true ||
  OWN_KEYS.includes(e.key);
// A key by its place on the keyboard, which its press and its release share whatever Shift does.
const placeOf = (e) => e.code || String(e.key).toLowerCase();
const kept = new Set();
const passOn = (e, down) => send({
  type: "key", down, key: String(e.key), code: String(e.code || ""),
  shift: e.shiftKey === true, alt: e.altKey === true,
  ctrl: e.ctrlKey === true, meta: e.metaKey === true,
});
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (keeps(e)) { kept.add(placeOf(e)); return; }
  kept.delete(placeOf(e));
  passOn(e, true);
}, true);
window.addEventListener("keyup", (e) => {
  if (!kept.delete(placeOf(e))) passOn(e, false);
}, true);
window.addEventListener("blur", () => kept.clear());

// A theme with drawing of its own is a pack the page fetches before it draws (decision 212,
// mapping.js). While a drawing waits for its pack, every message after it waits too, so that
// values, meters and edits still reach the drawing they were sent for, in the order they came.
const waiting = [];
let fetching = false;
const drain = () => {
  while (waiting.length) {
    const m = waiting[0];
    if (m.type === "init" && themePacksNeeded(m.data && m.data.ui).length) {
      fetching = true;
      ensureThemePacks(m.data.ui).then(() => { fetching = false; take(waiting.shift()); drain(); });
      return;
    }
    take(waiting.shift());
  }
};
window.addEventListener("message", (e) => {
  if (e.origin !== origin || e.source !== window.parent) return;
  const m = e.data;
  if (!m || m.pangea !== true) return;
  waiting.push(m);
  if (!fetching) drain();
});
function take(m) {
  try {
    if (m.type === "init") {
      // The drawing that goes: its meters move no more, and say where each stood.
      const stood = meter ? meter.stop() : null;
      meter = null;
      if (stage) stage.stop();
      stage = null;
      if (spectrum) spectrum.stop();
      spectrum = null;
      // A planner's arrangement is fitted to the pages of the plugin's panel with no plan, its
      // candidates counted where nobody sees them with the spec drawPanel draws (the meters
      // included). Any other arrangement is built as it is.
      const fitted = fitPanel(m.data, (p) => countPages(window.Pangea, drawnSpec(p), p.params));
      // A planned panel that still needs more than two pages is drawn as the best the fit found,
      // and said so (decision 97).
      if (fitted.fit && fitted.fit.pages > MOST_PAGES)
        console.warn("Pangea: this planned panel needs " + fitted.fit.pages + " pages after the fit (" + fitted.fit.step + ").");
      panel = fitted.panel;
      root.replaceChildren();
      // Drawn, and at once nothing the library drew moves by itself. A drawing is not a change
      // in the sound: a meter the last drawing had too stands where it stood and goes on from
      // there. Any other meter is at rest until the site sends its value.
      const drawn = drawPanel(root, panel, stood);
      ctx = drawn.ctx;
      meter = drawn.meter;
      stage = drawn.stage;
      spectrum = drawn.spectrum;
      for (const el of meter.elements) el.setAttribute("data-help-fixed", "meter");
      linkFooter(root, origin);
      heads = playheadLighter(root, panel);
      apply(m.data.values || {});
      markControls();
      markMeters();
      markSections();
      markName();
      // The new drawing's header: trimmed, and its button set from the site's state.
      bypassed = panel.bypass !== null && panel.bypass.on;
      showBypass();
      editArranged = (m.data.ui && m.data.ui.arrangement) || null;
      setEditing(m.editing);
      choose(m.chosen == null ? null : m.chosen, m.section == null ? null : m.section, m.meter == null ? null : m.meter);
      // In Edit layout an edit draws the panel again, and the chosen part may be somewhere else
      // now: the site is told where, so its popover stays beside it (decision 145).
      if (editing) tellPlace(m.chosen == null ? null : m.chosen, m.section == null ? null : m.section, m.meter == null ? null : m.meter);
      // After a fit, the site is told what was drawn, so that Edit layout starts from it; and
      // after any drawing, what it shows (docs/panel-planner.md).
      const arranged = m.data.ui && m.data.ui.arrangement;
      const shown = drawnOf(panel, arranged, fitted.fit ? fitted.fit.pages : pagesIn(root), fitted.fit);
      // The site's tag for this drawing (the version it showed), sent back as it came, so that
      // what was drawn is kept with that version even when the site has moved on since.
      const tag = typeof m.tag === "string" ? { tag: m.tag } : {};
      send(fitted.fit ? { type: "drawn", fit: fitted.fit, panel: shown, ...tag } : { type: "drawn", panel: shown, ...tag });
      requestAnimationFrame(() => requestAnimationFrame(tell));
    } else if (m.type === "capture") {
      // A picture of the panel for the judge (decision 136), tagged as the drawing was.
      picture().then(
        (made) => send({ type: "picture", tag: m.tag, ...made }),
        (error) => send({ type: "picture", tag: m.tag, failed: String((error && error.message) || error) }),
      );
    } else if (m.type === "params") apply(m.values || {});
    else if (m.type === "display" && heads) heads.show(Array.isArray(m.slots) ? m.slots : null);
    else if (m.type === "edit") { setEditing(m.on); choose(m.chosen == null ? null : m.chosen, m.section == null ? null : m.section, m.meter == null ? null : m.meter); }
    else if (m.type === "bypass") { bypassed = m.on === true; showBypass(); }
    else if (m.type === "meters" && meter) meter.show(m.values);
    else if (m.type === "spectrum" && spectrum) spectrum.show(m.bands);
    else if (m.type === "notes" && stage) stage.notes(m.events);
    else if (m.type === "quiet" && stage) stage.quiet();
  } catch (error) { fail(error && error.message ? error.message : error); }
}
send({ type: "ready" });
