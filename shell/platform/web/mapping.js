// Its Felt parts derive from Pattern Player by Lukasz Furman: licensed as shell/platform/web/FELT-LICENSE.md says. Also offered under AGPL-3.0-or-later, at your choice (25 November 2026).
// One mapping for the plugin's web view (host.js) and the builder's panel on the site (builder.js):
// the plugin's controls and its ui.json in, the component library's parameters and spec out. Both
// pages draw with Pangea.render from what this answers, so a plugin looks the same in both.
//
// Each Faust control becomes a library parameter (a menu becomes a choice, a check box a toggle, a
// button a momentary press) and goes into the section of the Faust group that holds it. A version's
// own look (ui.look, decision 97) is drawn with every field the library has; a version without one
// is drawn in its style, one of the five looks kept as presets (PRESET_LOOKS).
//
// A logic module's controls (a MIDI tool's, docs/midi-tools.md, "Controls") come the same way, with
// their hint in `style`: a menu in Faust's menu form is a choice, "bars" a vertical fader, "generate"
// a number box, "knob" a knob. A bar with a playhead (`playhead`, the display slot) lights while its
// slot shows its place among the bars of its group that watch that slot, as both native and web
// panels count it; playheadLighter below does the lighting, since the library has no such state.
//
// A Faust plugin's steps light the same way (decision 89). Its sound code marks each step's
// control with [playhead:N], of any kind, and declares one bar graph with the same hint whose
// value is the step playing; the host reads that value as it reads a meter's and sends it as
// display slot N. A control the host sends with `playhead` watches that slot, whatever it is.
//
// An arrangement (ui.arrangement) is a person's, from Edit layout, or the panel planner's (decision
// 79), which also names a layout family and the hero. Both are read here the same way. Since
// decision 97 the planner gives each control a role (hero, main or other), never a size: the code
// chooses the size from the control's role and the room the family has (sizeForRole), and a size
// or a component a person set always wins. Since docs/panel-planner.md (change 6) the planner
// may prefer a component (`prefer`): it is drawn when the control's kind and the layout allow it
// (plannedComponent), the fit draws a compact one in its place when it costs a page, and otherwise
// the code chooses (componentFor). What was drawn, and each preference that was not, the page
// reports (drawnOf). A planner's
// arrangement is fitted first (fitPanel below): for a version with a look, smaller sizes, then
// sections of one or two controls merged, then a hero_knob or display_first panel moved to a flat
// panel (decision 97); for one without, as decision 90 fitted it. A person's arrangement is drawn
// as it is stored. Both are drawn on a page of PAGE_ROWS rows. No two controls show one label, and
// a choice with too many names for segmented buttons or a rotary is a dropdown.
//
// The Felt look (docs/felt-look.md) is Pattern Player's, from the Hand family: the material felt,
// Jost, the felt_ring knob and its palette (FELT_LOOK), which any plugin may wear, and for a MIDI tool the
// side_columns family as well: its hands in a column at each side, the XY pad, the chord map and the
// notes in the middle, and the variation as Generate along the foot (sideColumns). The chord map and the
// notes follow the notes the tool plays, which a host that can send them says it will (`notes: true`)
// and then sends as they sound; stageDriver reads them with ./harmony.js.
//
// Every plugin has one bypass and its host supplies it (decisions 74 and 75). A host that does
// sends `bypass: { on }`, and only then is the library's header bar drawn: the name on the left and
// the bypass button at the far right. hostBypass below hands that button to the host. The site's
// test bench is one such host and a plugin's editor is the other.
//
// A meter on a panel shows the plugin's own sound, and nothing on a panel moves unless it follows
// the sound or a control (decision 76). A host that reads the plugin's meters sends `meters`, the
// bar graphs its sound code declares, and buildPanel answers every one to draw (decision 88): a
// left and right pair as one stereo meter, each with the face its kind calls for, in the section
// that holds its Faust group, last in it. The library is asked for them only by drawPanel below,
// which draws the panel and hands the meters to meterDriver in one call: the library draws a
// meter a host binds at rest, and the driver moves each from the values the host sends, and from
// nothing else. A page that draws with Pangea.render itself gets no meter at all. Both pages draw
// with drawPanel: the builder's with the meters the site sends, the plugin's with the meters it
// finds in its sound code's tree (faustMeters, decision 91), whose values its editor sends.

import { harmonyNow, NotesBook, noteName, parseTonic } from "./harmony.js";
import { THEME_PACK_ID, themePackProblems } from "./theme-pack.js";

// ---------- Faust controls to library parameters and sections ----------
const menuOf = (style) => {
  const m = /^(menu|radio)\{(.*)\}$/s.exec(style || "");
  if (!m) return null;
  const items = [...m[2].matchAll(/'([^']*)'\s*:\s*(-?[\d.]+)/g)].map((x) => ({ label: x[1], value: +x[2] }));
  return items.length ? items : null;
};
// A label drops its section's name ("Comp Attack ms" under Compressor reads "Attack"), and its unit,
// unless nothing but the unit would be left ("Input dB" under Input stays "Input").
const shorten = (label, section, unit) => {
  const noUnit = (s) => (unit && s.toLowerCase().endsWith(" " + unit.toLowerCase()) ? s.slice(0, -unit.length - 1) : s);
  const words = label.split(/\s+/);
  const sec = section.toLowerCase();
  let rest = label;
  if (label.toLowerCase().startsWith(sec + " ")) rest = label.slice(section.length + 1);
  else if (words.length > 1 && words[0].length >= 3 && sec.split(/\s+/)[0].startsWith(words[0].toLowerCase())) rest = words.slice(1).join(" ");
  rest = noUnit(rest);
  if (!rest || (unit && rest.toLowerCase() === unit.toLowerCase())) return noUnit(label);
  return rest;
};

// What each kind of parameter may be drawn as, in the library's names. The first is what the look
// gives when nothing is chosen ("" stands for the look's own switch or selector). The site's editor
// offers the same table (src/lib/ui/arrangement.ts; a test holds the two together).
export const DRAWN_AS = {
  continuous: ["knob", "fader", "fader_h"],
  stepped: ["knob", "number_box", "fader", "fader_h"],
  choice: ["dropdown", "segmented", "stepped_rotary", "three_way", "slide_switch", "button_column"],
  toggle: ["toggle", "rocker", "lit_button", "segmented", "slide_switch"],
  momentary: ["lit_button", "segmented", "push_button", "spring_switch", "pad"],
};

// How many choices each of decision 155's choice components draws (CHOICES_FOR in
// src/lib/ui/arrangement.ts; pangea.js keeps the same rule, canDraw).
export const CHOICES_FOR = { three_way: [3, 3], slide_switch: [2, 3], button_column: [2, 8] };

// A menu of two choices that read off then on ('Off':0;'On':1) is a switch written as a menu, and
// may be drawn as a lit button too (decision 148): on 28 November 2026 an owner asked Shardloop's
// sixteen Off/On steps to be "a button which, when pressed, is illuminated". The writer made them
// checkboxes, which Faust always starts off, so his pattern was lost and the panel, carrying
// "segmented", drew the same Off | On pairs. A lit button for the menu keeps the code and its
// pattern. The site's editor and planner use the same rule (src/lib/ui/arrangement.ts; a test
// holds the two together).
const OFF_WORDS = ["off", "no", "0", "false"];
const ON_WORDS = ["on", "yes", "1", "true"];
const plainWord = (c) => String(c).trim().toLowerCase();
/** Whether a parameter is a choice of exactly two, off then on. */
export function offOnChoice(p) {
  return (
    !!p && p.kind === "choice" && Array.isArray(p.choices) && p.choices.length === 2 &&
    OFF_WORDS.includes(plainWord(p.choices[0])) && ON_WORDS.includes(plainWord(p.choices[1]))
  );
}
/** What a parameter may be drawn as: its kind's components, and a lit button for an off and on menu. */
export function drawableAs(p) {
  const n = p.kind === "choice" && Array.isArray(p.choices) ? p.choices.length : 0;
  const list = (DRAWN_AS[p.kind] || []).filter((as) => {
    const range = p.kind === "choice" ? CHOICES_FOR[as] : undefined;
    return !range || (n >= range[0] && n <= range[1]);
  });
  if (offOnChoice(p)) return [...list, "lit_button"];
  // The low control of a range pair may be a range slider (decision 160).
  return p.pair ? [...list, "range_slider"] : list;
}

/**
 * The library's layout families an arrangement or a look may name: the three the preset looks use
 * (decision 79), and since decision 97 all six. The site's schema has the same list (PANEL_FAMILIES
 * in src/lib/ui/schema.ts; a test holds the two together).
 */
//
// side_columns, the seventh, is every MIDI tool's, in Felt or any look (docs/felt-look.md; decision 162): a column at each
// side for the sections whose names say left or right, the stage and the rest in the middle. The panel
// planner is never offered it (PLANNED_FAMILIES in src/lib/ui/schema.ts).
export const PANEL_FAMILIES = ["hardware_unit", "flat_panel", "hero_knob", "display_first", "poster", "synth_page", "side_columns"];

/**
 * The fields of a look (ui.look, decision 97) that name one of the library's own options, each
 * with what the library offers. The site's schema has the same lists (src/lib/ui/schema.ts; a test
 * holds them together). A look whose layout or material is not one of these is no look, and the
 * preset is drawn; any other field that is not one of these takes the library's default.
 */
export const LOOK_CHOICES = {
  layout: PANEL_FAMILIES,
  material: ["dark_glass", "bold_flat", "matte", "brushed_metal", "painted_metal", "bakelite", "wood", "paper", "felt", "pangea"],
  variant: ["light", "dark"],
  knob_style: ["flat_ring", "metal_cap", "bakelite_cap", "chicken_head", "hero", "felt_ring"],
  fader_style: ["flat_line", "channel_strip"],
  switch_style: ["toggle", "rocker", "lit_button", "segmented"],
  selector_style: ["dropdown", "stepped_rotary", "number_box", "tempo_sync"],
  group_style: ["none", "rule", "card", "inset", "bracket", "block"],
  tab_style: ["underline", "pill", "plate", "block"],
};
export const LOOK_FONTS = [
  "grotesk_1", "grotesk_2", "grotesk_3", "grotesk_4",
  "condensed_1", "condensed_2", "condensed_3", "condensed_4",
  "mono_1", "mono_2", "mono_3", "mono_4",
  "serif_1", "serif_2", "serif_3", "serif_4",
  "display_1", "display_2", "display_3", "display_4",
  // Jost, the Felt look's font (docs/felt-look.md), in no group: no direction draws it.
  "jost",
  // The Pangea theme's pair (decision 144), in no group: no direction draws it.
  "pangea",
];

// Theme packs (decision 212). A theme with drawing of its own, such as Hyperspace, is not in the
// library: it is a pack, one data file (theme-pack.js says what it may hold), and its id names
// both its material and its font pair. A registered pack's id joins the two lists above, so a
// look that names it is a look (lookOf). A page registers the packs a panel needs before it
// draws: the builder's page and the plugin's page fetch `themes/<id>.json` from beside
// themselves (ensureThemePacks), so both draw from the same file.
const packState = new Map(); // id: "in", "none", or the promise of one of the two
/** Registers a pack after checking it. Throws with what is wrong with a pack that fails. */
export function registerThemePack(pack, library = globalThis.Pangea) {
  const problems = themePackProblems(pack);
  if (problems.length) throw new Error("theme pack " + String(pack && pack.id) + " refused: " + problems.slice(0, 3).join("; "));
  if (LOOK_CHOICES.material.includes(pack.id) && packState.get(pack.id) !== "in") throw new Error("theme pack " + pack.id + " has the name of one of the library's own materials");
  library.registerTheme(pack);
  if (!LOOK_CHOICES.material.includes(pack.id)) LOOK_CHOICES.material.push(pack.id);
  if (!LOOK_FONTS.includes(pack.id)) LOOK_FONTS.push(pack.id);
  packState.set(pack.id, "in");
}
/** The packs a version's look names that are not registered yet: its material's and its font pair's. */
export function themePacksNeeded(ui) {
  const l = ui && ui.look;
  if (!l || typeof l !== "object") return [];
  const ids = [];
  for (const [name, known] of [[l.material, LOOK_CHOICES.material], [l.font, LOOK_FONTS]]) {
    if (typeof name === "string" && THEME_PACK_ID.test(name) && !known.includes(name) && packState.get(name) !== "none" && !ids.includes(name)) ids.push(name);
  }
  return ids;
}
const loadPack = (id) => fetch("themes/" + id + ".json").then((r) => (r.ok ? r.json() : null));
/**
 * Registers the packs a version's look needs, each fetched once. A pack that is not there, or that
 * the check refuses, is left out and said in the console: the look that names it is then no look,
 * and the panel draws its preset, as for any material the library does not know.
 */
export async function ensureThemePacks(ui, load = loadPack, library = globalThis.Pangea) {
  await Promise.all(themePacksNeeded(ui).map((id) => {
    let state = packState.get(id);
    if (!state) {
      state = Promise.resolve()
        .then(() => load(id))
        .then((pack) => {
          if (!pack) { packState.set(id, "none"); return; }
          if (pack.id !== id) throw new Error("theme pack " + id + " holds the pack " + String(pack.id));
          registerThemePack(pack, library);
        })
        .catch((error) => {
          packState.set(id, "none");
          console.warn("Pangea: " + ((error && error.message) || error));
        });
      packState.set(id, state);
    }
    return state;
  }));
}
export const LOOK_DETAILS = ["screws", "wear", "grain", "seams", "glow"];
const LOOK_DEFAULTS = {
  variant: "dark", knob_style: "flat_ring", fader_style: "flat_line", switch_style: "toggle",
  selector_style: "dropdown", group_style: "rule", tab_style: "underline",
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const TITLE_SIZES = ["small", "medium", "large"];
const TITLE_PLACES = ["top_left", "top_centre", "banner"];

/**
 * A version's own look (ui.look, decision 97), each field checked, or null for a version that has
 * none and draws its preset. A colour that is not #rrggbb takes the palette's own (ui.palette), so
 * a look is never drawn in colours nobody chose.
 */
export function lookOf(ui) {
  const l = ui && ui.look;
  if (!l || typeof l !== "object") return null;
  if (!LOOK_CHOICES.layout.includes(l.layout) || !LOOK_CHOICES.material.includes(l.material)) return null;
  const out = { layout: l.layout, material: l.material };
  for (const field of Object.keys(LOOK_DEFAULTS)) {
    out[field] = LOOK_CHOICES[field].includes(l[field]) ? l[field] : LOOK_DEFAULTS[field];
  }
  out.font = LOOK_FONTS.includes(l.font) ? l.font : "grotesk_1";
  out.details = Array.isArray(l.details) ? l.details.filter((d) => LOOK_DETAILS.includes(d)) : [];
  const given = l.palette && typeof l.palette === "object" ? l.palette : {};
  const four = Object.assign({ bg: "#131417", panel: "#24262c", text: "#e8e6e1", accent: "#ff6b3d" }, (ui && ui.palette) || {});
  const colour = (name, fallback) => (typeof given[name] === "string" && HEX.test(given[name]) ? given[name] : fallback);
  out.palette = {
    bg: colour("bg", four.bg),
    panel: colour("panel", four.panel),
    text: colour("text", four.text),
    accent: colour("accent", four.accent),
  };
  out.palette.highlight = colour("highlight", out.palette.accent);
  out.header_bar = l.header_bar !== false;
  const t = l.title && typeof l.title === "object" ? l.title : {};
  out.title = {
    text: typeof t.text === "string" && t.text.trim() ? t.text.trim().slice(0, 60) : "",
    size: TITLE_SIZES.includes(t.size) ? t.size : "medium",
    placement: TITLE_PLACES.includes(t.placement) ? t.placement : "top_left",
  };
  return out;
}

/**
 * The five looks a version chose by its style before decision 97, kept as presets so that every
 * plugin built before keeps its look. A version with a look of its own (lookOf) is not drawn in one.
 */
export const PRESET_LOOKS = {
  vintage: { layout: "hardware_unit", material: "painted_metal", font: "condensed_1", knob_style: "metal_cap", details: ["screws"] },
  minimal: { layout: "flat_panel", material: "matte", font: "grotesk_1", knob_style: "flat_ring", details: [] },
  retro: { layout: "hardware_unit", material: "bakelite", font: "mono_1", knob_style: "bakelite_cap", details: ["seams"] },
  playful: { layout: "flat_panel", material: "paper", font: "display_2", knob_style: "flat_ring", details: ["grain"] },
  pedal: { layout: "hero_knob", material: "painted_metal", font: "condensed_2", knob_style: "chicken_head", details: ["screws"] },
};

/**
 * The roles the planner gives controls (decision 97): the hero, the main controls, and the rest.
 * It never names a component or a size (decision 66); the code below chooses them from the
 * control's kind, its role and the room the layout has (sizeForRole, componentFor).
 */
export const CONTROL_ROLES = ["hero", "main", "other"];

/**
 * The hero panel model (decision 156), which an arrangement marks with `model: "hero"`: one hero
 * object (the pattern, a display, or a hero knob), three main controls drawn large, every other
 * control small, and the section flagged `drawer` (More) drawn closed at the foot of the panel,
 * out of the flow. Only an arrangement with the marker is sized and drawn by it, so no panel
 * stored before it changes.
 */
export const HERO_MODEL = "hero";
/**
 * The panel shapes (decision 164), which an arrangement marks with `model: "shapes"`: a hero and
 * main controls only where the plugin has them. As under the hero model the More section is the
 * drawer and every control is sized by its role, but a panel with no main controls draws every
 * control the same size (medium), and the fit makes controls smaller, then merges small sections,
 * before it moves any section into More (fitShapesPanel).
 */
export const SHAPES_MODEL = "shapes";
/** The models a planned arrangement may carry: both draw the More drawer and size by role. */
export const PANEL_MODELS = [HERO_MODEL, SHAPES_MODEL];
export const isPanelModel = (model) => PANEL_MODELS.includes(model);

/**
 * Each handle's name on a curve (decision 166), by its band's type in the handles' order: a cut
 * HP or LP, a shelf LS or HS (a second of a kind numbered, HP2), and the bells 1, 2, 3 in order,
 * or, for a bell in a unit's column (`units`, the column's name by handle), that column's name
 * (decision 167); before it a handle was its place in the list, so a high-pass listed last was "6".
 */
export function bandLabels(types, units) {
  const named = { hp: "HP", lp: "LP", ls: "LS", hs: "HS" };
  const seen = {};
  let bells = 0;
  const first = types.map((t, i) => {
    if (named[t]) {
      seen[t] = (seen[t] || 0) + 1;
      return seen[t] > 1 ? named[t] + seen[t] : named[t];
    }
    bells += 1;
    // A bell in a unit's column takes its column's name (decision 167): its number ("Bell 2" is 2)
    // or its initials ("Low Mid" is LM), so the curve reads as the columns do.
    const unit = units && units[i];
    if (unit) {
      const words = String(unit).trim().split(/[\s_-]+/).filter(Boolean);
      const last = words[words.length - 1] || "";
      if (/^\d+$/.test(last)) return last;
      const initials = words.map((w) => w[0].toUpperCase()).join("").slice(0, 3);
      if (initials) return initials;
    }
    return String(bells);
  });
  // Two the same would read as one band: each then takes its place among the bells.
  let n = 0;
  return first.map((label, i) => {
    if (named[types[i]]) return label;
    n += 1;
    return first.filter((x) => x === label).length > 1 ? String(n) : label;
  });
}

/**
 * The colour of unit `i` of `n` (decision 165): the accent's hue turned by an even step for each
 * unit, the first the accent's own, at the accent's saturation and a lightness that reads on a
 * dark or a light panel (45 to 68 per cent).
 */

export function unitColour(accent, i, n) {
  const v = String(accent || "#4fd1c5").replace("#", "");
  const full = v.length === 3 ? v.split("").map((c) => c + c).join("") : v.padEnd(6, "0").slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(full.substr(k, 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let hue = 0;
  if (d) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  const light = (max + min) / 2;
  const sat = d ? d / (1 - Math.abs(2 * light - 1)) : 0;
  const H = (hue + (360 * i) / Math.max(1, n)) % 360;
  const S = Math.max(0.55, Math.min(0.9, sat || 0.7));
  const L = Math.max(0.45, Math.min(0.68, light));
  const c = (1 - Math.abs(2 * L - 1)) * S, x = c * (1 - Math.abs(((H / 60) % 2) - 1)), m = L - c / 2;
  const [R, G, B] = H < 60 ? [c, x, 0] : H < 120 ? [x, c, 0] : H < 180 ? [0, c, x] : H < 240 ? [0, x, c] : H < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (t) => Math.round((t + m) * 255).toString(16).padStart(2, "0");
  return `#${hex(R)}${hex(G)}${hex(B)}`;
}
/** The name the model gives the drawer's section (src/lib/ui/panel-plan.ts has the same). */
export const MORE_NAME = "More";
/** Past this many main controls the model draws them medium, not large. */
export const MODEL_MAINS_LARGE = 4;
/**
 * A control's size under a model: the main controls large (medium past MODEL_MAINS_LARGE of
 * them), the hero one size up from them, and every other control small; under the panel shapes
 * (decision 164) a panel with no main controls draws every other control medium, all one size.
 */
export function modelSizeForRole(role, mains, shapes) {
  const main = mains > MODEL_MAINS_LARGE ? "m" : "l";
  if (role === "hero") return SIZE_UP[main];
  if (role === "main") return main;
  return shapes && mains === 0 ? "m" : "s";
}

/** A pattern has at least this many steps, and at most PATTERN_MOST (the library draws 16 to a row). */
export const PATTERN_LEAST = 4;
export const PATTERN_MOST = 64;
/**
 * The voice section (decision 215; the panel glossary). A pattern of rows has a voice selector; where
 * the panel also has a section for each row's voice, named as the row is (Kick, Clank), those
 * sections can be drawn as one, the voice section: every voice's controls in one place, only
 * those of the voice lit on the voice selector shown. `parts.pattern.voices` says which: "follow"
 * draws the voice section, "all" a section for every voice. With neither, a planner's panel takes
 * the voice section only when every voice in view would need a second page (the fit's step
 * VOICE_STEP, tried after the size steps), and a person's shows every voice.
 */
export const VOICE_CHOICES = ["follow", "all"];
export const VOICE_STEP = "voice_section";
/** The voice section's own name: its tab's, when a panel still has tabs. */
export const VOICE_SECTION_NAME = "Voices";

const voiceName = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The voices a voice section would hold: for each row of the pattern, in the rows' order, the
 * section named as the row is, and its Solo, a switch or an off and on menu of that section whose
 * label has the word Solo. Null unless every row has a section of its own outside the More drawer.
 * `sections` are `{ group, controls }` by id, `rows` the pattern's, `byId` the controls.
 */
export function voicesOf(sections, rows, byId) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const voices = [];
  const taken = new Set();
  for (const row of rows) {
    const at = sections.findIndex((sec, i) => !taken.has(i) && !sec.drawer && sec.controls.length > 0 && voiceName(sec.group) === voiceName(row.label));
    if (at < 0) return null;
    taken.add(at);
    const solo = sections[at].controls.find((id) => {
      const p = byId[id];
      return !!p && /\bsolo\b/i.test(p.label) && (p.kind === "toggle" || (p.kind === "choice" && Array.isArray(p.choices) && p.choices.length === 2));
    });
    voices.push(Object.assign({ label: row.label, group: sections[at].group }, solo ? { solo } : {}));
  }
  return voices;
}

/**
 * `sections` with the voices' sections drawn as one voice section, in the place of the first:
 * `{ group, controls, voices }`, where `voices` are `{ label, controls, solo }` in the rows'
 * order and `controls` the first voice's, which is what a count of the page's controls should
 * see. Unchanged when a voice's section is not among them.
 */
export function withVoiceSection(sections, voices) {
  if (!Array.isArray(voices) || voices.length < 2) return sections;
  const found = voices.map((v) => sections.find((sec) => !sec.drawer && sec.group === v.group));
  if (found.some((sec) => !sec || sec.controls.length === 0)) return sections;
  const gone = new Set(found);
  const out = [];
  for (const sec of sections) {
    if (!gone.has(sec)) out.push(sec);
    else if (sec === found[0])
      out.push({
        group: VOICE_SECTION_NAME,
        controls: found[0].controls,
        voices: voices.map((v, i) => Object.assign({ label: v.label, controls: found[i].controls }, v.solo ? { solo: v.solo } : {})),
      });
  }
  return out;
}

/** The most rows a pattern holds, one button of its voice selector each (decision 169; src/lib/ui/schema.ts). */
export const PATTERN_ROWS_MOST = 16;
/** Every step key a stored pattern draws: each row's, or its one row (decision 169; patternKeys in src/lib/ui/schema.ts). */
export function patternStepKeys(pattern) {
  if (!pattern || typeof pattern !== "object") return [];
  if (Array.isArray(pattern.rows) && pattern.rows.length > 0)
    return pattern.rows.flatMap((row) => (row && Array.isArray(row.controls) ? row.controls : []));
  if (!Array.isArray(pattern.controls)) return [];
  // A note pattern's rests and ties are drawn by the pattern too (decision 174).
  const side = (keys) => (Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : []);
  return pattern.notes === true ? pattern.controls.concat(side(pattern.rests), side(pattern.ties)) : pattern.controls;
}

/**
 * A note step (decision 174): a step control marked [unit:note], whose value is a note in
 * semitones from the key held (0 reads C). It counts as stepped however wide its range, so a
 * sequencer two octaves and more wide still moves in whole semitones.
 */
export const isNoteUnit = (unit) => typeof unit === "string" && unit.trim().toLowerCase() === "note";
/** The most steps a note pattern draws (decision 174, an owner, 1 Dec 2026: one row of 16). */
export const NOTE_PATTERN_MOST = 16;
/** The words that name a note pattern's rest row and its tie row, in a label or a group. */
const REST_WORDS = /\brests?\b/i;
const TIE_WORDS = /\b(?:ties?|legato|slides?)\b/i;
/** Whether a control is an on/off: a switch, or a menu of two (Off and On, rule 5). */
const isOnOff = (p) => !!p && (p.kind === "toggle" || (p.kind === "choice" && Array.isArray(p.choices) && p.choices.length === 2));

/**
 * The note pattern the code gives (decision 174), or null: a row of 4 to 16 note steps lit by
 * one step light (one group, one [playhead:N] slot), and with it, where the code has them, a row
 * of rest switches and a row of tie switches as long, lit by the same slot, each named for what
 * it is (a label or a group with Rest, or with Tie, Legato or Slide). The rows are as the page
 * counts them (stepRowOf), each in step order; `shown` are the ids the panel draws.
 */
export function notePatternOf(params, stepRowOf, playheads, shown) {
  const rows = new Map();
  for (const p of params) {
    const key = stepRowOf[p.id];
    if (key == null || !shown.has(p.id)) continue;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(p);
  }
  for (const row of rows.values()) row.sort((a, b) => playheads[a.id].position - playheads[b.id].position);
  const named = (key, row, words) => words.test(row[0].label) || words.test(key.slice(0, key.lastIndexOf("|")));
  for (const [key, row] of rows) {
    if (row.length < PATTERN_LEAST || row.length > NOTE_PATTERN_MOST) continue;
    if (!row.every((p) => p.kind === "stepped" && isNoteUnit(p.unit))) continue;
    const slot = key.slice(key.lastIndexOf("|"));
    const beside = (words) => {
      for (const [other, list] of rows) {
        if (other === key || !other.endsWith(slot) || list.length !== row.length) continue;
        if (list.every(isOnOff) && named(other, list, words)) return list.map((p) => p.id);
      }
      return null;
    };
    const rests = beside(REST_WORDS), ties = beside(TIE_WORDS);
    return { controls: row.map((p) => p.id), notes: true, ...(rests ? { rests } : {}), ...(ties ? { ties } : {}) };
  }
  return null;
}

/**
 * The size the library gives every control of a family by how many there are (AUTO in pangea.js,
 * the same table): a few controls are drawn large, many small.
 */
export const LIBRARY_SIZES = {
  display_first: (n) => (n <= 5 ? "m" : "s"),
  flat_panel: (n) => (n <= 6 ? "l" : n <= 14 ? "m" : "s"),
  hardware_unit: (n) => (n <= 5 ? "l" : n <= 12 ? "m" : "s"),
  hero_knob: (n) => (n <= 6 ? "m" : "s"),
  synth_page: (n) => (n <= 8 ? "m" : "s"),
  poster: (n) => (n <= 4 ? "l" : n <= 10 ? "m" : "s"),
};
const SIZE_UP = { s: "m", m: "l", l: "l" };
const SIZE_DOWN = { s: "s", m: "s", l: "m" };

/**
 * The families whose controls sit under a stage (the hero, or the display) at the library's own
 * size: no control there is given a size, and the hero is drawn in the stage.
 */
export const STAGE_FAMILIES = ["hero_knob", "display_first"];

/**
 * A control's size from its role and the room (decision 97). The room is the size the library would
 * give every control of this family and count (LIBRARY_SIZES). Main controls take that size, and
 * at least medium; the hero one size larger; every other control one size smaller, and at least
 * small. So the controls a player reaches for are larger than the rest and the rest are one size.
 */
export function sizeForRole(role, family, count) {
  const room = (LIBRARY_SIZES[family] || LIBRARY_SIZES.flat_panel)(count);
  const main = room === "s" ? "m" : room;
  if (role === "hero") return SIZE_UP[main];
  if (role === "main") return main;
  return SIZE_DOWN[room];
}

/** The most choices a segmented control and a stepped rotary may show (fault 5 of 12 November). */
export const SEGMENTED_MOST = 4;
export const ROTARY_MOST = 6;
/**
 * The longest name the code puts on a segmented button, and around a stepped rotary, when it
 * chooses one: a longer name is cut on a button, and around a rotary, which shows every name in
 * full, it widens the control (decision 97), so the code takes a dropdown.
 */
export const SEGMENTED_NAME_MOST = 8;
export const ROTARY_NAME_MOST = 10;

/**
 * A choice's component made usable: a segmented control with more than four choices, or a stepped
 * rotary with more than six, becomes a dropdown. `as` is what it would be drawn as.
 */
export const usableChoice = (as, count) =>
  (as === "segmented" && count > SEGMENTED_MOST) || (as === "stepped_rotary" && count > ROTARY_MOST)
    ? "dropdown"
    : as;

/** What the library draws a choice as when nothing names a component (pick in pangea.js). */
const libraryChoice = (count, switchStyle, selectorStyle) =>
  switchStyle === "segmented" && count <= SEGMENTED_MOST
    ? "segmented"
    : selectorStyle === "tempo_sync"
      ? "dropdown"
      : selectorStyle;

/**
 * The component the planner preferred for a control (change 6), as `{ as }` when it can be
 * drawn so, or `{ why }` when it cannot: "kind" when the control's kind cannot take it (DRAWN_AS),
 * "names" when its choices are too many or too long for segmented buttons or a rotary (the limits
 * componentFor keeps), and "layout" for a rotary under a stage (hero_knob, display_first), which
 * has no room for its names. Anything else the kind takes is drawn; the fit guards the room.
 */
/** The longest choice name each of decision 155's choice components takes from the planner, in letters. */
const NAME_MOST = { three_way: 10, slide_switch: 6, button_column: 14 };

export function plannedComponent(p, wanted, family) {
  if (!drawableAs(p).includes(wanted)) return { why: "kind" };
  if (p.kind === "choice") {
    const n = p.choices.length;
    const longest = Math.max(0, ...p.choices.map((c) => String(c).length));
    if (wanted === "segmented" && (n > SEGMENTED_MOST || longest > SEGMENTED_NAME_MOST)) return { why: "names" };
    if (wanted === "stepped_rotary") {
      if (STAGE_FAMILIES.includes(family)) return { why: "layout" };
      if (n < 2 || n > ROTARY_MOST || longest > ROTARY_NAME_MOST) return { why: "names" };
    }
    // Decision 155: names that fit beside a three-way switch, under a slide switch, in a button column.
    if (NAME_MOST[wanted] && longest > NAME_MOST[wanted]) return { why: "names" };
  }
  return { as: wanted };
}

/** A level a player rides: the plugin's own output or volume. */
const RIDDEN = /^(output|out|volume|vol|master|level)\b/i;

/**
 * The component the code gives a control of a planned panel with a look (decision 97), from its
 * kind, its role, its family and the room (`count`, the controls the family sizes), or null to
 * leave it to the library. Two to four short choices are
 * a segmented control, more or longer ones a dropdown, and three to six a stepped rotary when the
 * look's selectors are rotaries, the names are short enough and the family has room for one. The one control a player rides as a level is a
 * fader when the look's faders are a channel strip and the family has room for medium controls.
 * Switches, momentary buttons and stepped controls take the look's own.
 */
export function componentFor(p, look, family, role, riddenTaken, count) {
  const stage = STAGE_FAMILIES.includes(family);
  if (p.kind === "choice") {
    const n = p.choices.length;
    const longest = Math.max(0, ...p.choices.map((c) => String(c).length));
    if (!stage && look.selector_style === "stepped_rotary" && n >= 3 && n <= ROTARY_MOST && longest <= ROTARY_NAME_MOST)
      return "stepped_rotary";
    return n <= SEGMENTED_MOST && longest <= SEGMENTED_NAME_MOST ? "segmented" : "dropdown";
  }
  // A fader is tall: only on a panel whose room gives its controls medium size or more.
  const roomy = (LIBRARY_SIZES[family] || LIBRARY_SIZES.flat_panel)(count || 0) !== "s";
  if (p.kind === "continuous" && role !== "hero" && !stage && !riddenTaken && roomy && look.fader_style === "channel_strip" &&
    ["hardware_unit", "synth_page"].includes(family) && RIDDEN.test(p.label)) return "fader";
  return null;
}

/**
 * No two controls show the same label (fault 2 of 12 November: "High Hz" and "High dB" were both
 * HIGH). Of each set of shown controls that would read the same, each is given the first of these
 * that no other control shows: its own label from the sound code, its section's name before its
 * label, then its label with a number. A label is at most 40 characters.
 */
export function uniqueLabels(shown, sectionOf, ownLabel) {
  const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
  const taken = new Map();
  for (const p of shown) {
    const k = norm(p.label);
    taken.set(k, (taken.get(k) || 0) + 1);
  }
  // Every control of a set that reads the same is given its own, not all but one of them.
  const clashing = shown.filter((p) => (taken.get(norm(p.label)) || 0) > 1);
  for (const p of clashing) {
    const k = norm(p.label);
    const section = sectionOf(p.id) || "";
    const words = [ownLabel(p.id), section && !norm(p.label).startsWith(norm(section)) ? section + " " + p.label : ""];
    let next = "";
    for (const w of words) {
      const c = String(w || "").trim().slice(0, 40);
      if (c && !taken.has(norm(c))) { next = c; break; }
    }
    for (let i = 2; !next; i += 1) {
      const c = (String(p.label).slice(0, 36) + " " + i).trim();
      if (!taken.has(norm(c))) next = c;
    }
    taken.set(k, taken.get(k) - 1);
    taken.set(norm(next), 1);
    p.label = next;
  }
}

/**
 * The display of an arrangement (decision 97), bound to the shown controls by key, as the library's
 * spec takes it (by id), or null when it is missing or bound to a control that is not shown. xy_pad
 * is always null: Pangea draws no XY pad since 17 Nov 2026. A display is a filter response with one handle per band or an envelope. The
 * library's own made-up spectrum is never asked for (`spectrum: false`, decision 76); the sound's real one is drawn behind a filter
 * response by spectrumDriver, from what the host sends (decision 163).
 */
export function partsOf(parts, byKey, shownIds) {
  const out = { display: null, xy_pad: null, pattern: null, trace: null };
  if (!parts || typeof parts !== "object") return out;
  // A trace as the hero (decision 137): the trace meter named by its label, resolved against the
  // code's meters when the panel is built (buildPanel), since meters are not controls.
  const tr = parts.trace;
  if (tr && typeof tr === "object" && typeof tr.label === "string" && tr.label.trim())
    out.trace = { label: tr.label.trim().slice(0, 40) };
  const id = (key, continuousOnly) => {
    const p = typeof key === "string" ? byKey[key] : null;
    if (!p || !shownIds.has(p.id)) return null;
    if (continuousOnly && p.kind !== "continuous") return null;
    return p.id;
  };
  // The pattern (the first hero object, 25 Nov 2026): a row of step controls drawn as one grid
  // of bars, each bar one control, in the order given. A step is continuous or stepped: a switch
  // or a choice cannot be a bar. Fewer than PATTERN_LEAST steps, or more than PATTERN_MOST, is no
  // pattern, and a control named twice counts once.
  const pat = parts.pattern;
  const seen = new Set();
  const stepIds = (keys) => {
    const controls = [];
    for (const key of keys.slice(0, PATTERN_MOST)) {
      const p = typeof key === "string" ? byKey[key] : null;
      if (!p || !shownIds.has(p.id) || seen.has(p.id)) continue;
      if (p.kind !== "continuous" && p.kind !== "stepped") continue;
      seen.add(p.id);
      controls.push(p.id);
    }
    return controls;
  };
  // A pattern of several rows (decision 169): each row a voice, its button named by the row's
  // label; a row with too few steps drawn is left out, and two rows or more make the selector.
  const rows = [];
  if (pat && typeof pat === "object" && Array.isArray(pat.rows)) {
    for (const row of pat.rows.slice(0, PATTERN_ROWS_MOST)) {
      if (!row || typeof row !== "object" || !Array.isArray(row.controls)) continue;
      const controls = stepIds(row.controls);
      if (controls.length < PATTERN_LEAST) continue;
      const label = typeof row.label === "string" && row.label.trim() ? row.label.trim().slice(0, 20) : "Row " + (rows.length + 1);
      rows.push({ label, controls });
    }
  }
  if (rows.length >= 2) {
    out.pattern = { controls: rows[0].controls, rows };
    // Whether the voices' controls follow the voice selector (decision 215).
    if (VOICE_CHOICES.includes(pat.voices)) out.pattern.voices = pat.voices;
    if (typeof pat.label === "string" && pat.label.trim()) out.pattern.label = pat.label.trim().slice(0, 20);
  } else if (pat && typeof pat === "object" && Array.isArray(pat.controls)) {
    seen.clear();
    const controls = stepIds(pat.controls);
    if (controls.length >= PATTERN_LEAST) {
      out.pattern = { controls };
      if (typeof pat.label === "string" && pat.label.trim()) out.pattern.label = pat.label.trim().slice(0, 20);
      // A note pattern (decision 174): note steps only, at most 16, each with its rest and its tie
      // switch where the arrangement names them, in step order; a list that does not match is left out.
      if (pat.notes === true && controls.length <= NOTE_PATTERN_MOST && controls.every((cid) => Object.values(byKey).some((q) => q && q.id === cid && q.kind === "stepped" && isNoteUnit(q.unit)))) {
        out.pattern.notes = true;
        const side = (keys) => {
          if (!Array.isArray(keys) || keys.length !== controls.length) return null;
          const ids = keys.map((key) => (typeof key === "string" && byKey[key] && shownIds.has(byKey[key].id) && isOnOff(byKey[key]) ? byKey[key].id : null));
          return ids.every((x) => x !== null && !seen.has(x)) && new Set(ids).size === ids.length ? ids : null;
        };
        const rests = side(pat.rests);
        if (rests) { out.pattern.rests = rests; rests.forEach((x) => seen.add(x)); }
        const ties = side(pat.ties);
        if (ties) out.pattern.ties = ties;
      }
    }
  }
  const d = parts.display;
  if (d && typeof d === "object" && d.type === "filter_response" && Array.isArray(d.handles)) {
    const seen = new Set();
    const handles = [];
    for (const h of d.handles.slice(0, 8)) {
      const x = h && id(h.x, true);
      if (!x || seen.has(x)) continue;
      seen.add(x);
      const handle = { x };
      const y = id(h.y, true), q = id(h.q, true);
      if (y) handle.y = y;
      if (q) handle.q = q;
      if (["bell", "ls", "hs", "hp", "lp"].includes(h.type)) handle.type = h.type;
      handles.push(handle);
    }
    if (handles.length) {
      out.display = { type: "filter_response", spectrum: false, handles };
      if (typeof d.label === "string" && d.label.trim()) out.display.label = d.label.trim().slice(0, 20);
    }
  } else if (d && typeof d === "object" && d.type === "envelope" && d.bind && typeof d.bind === "object") {
    const bind = {};
    for (const k of ["a", "d", "s", "r"]) {
      const b = id(d.bind[k], true);
      if (b) bind[k] = b;
    }
    if (Object.keys(bind).length >= 2) {
      out.display = { type: "envelope", bind };
      if (typeof d.label === "string" && d.label.trim()) out.display.label = d.label.trim().slice(0, 20);
    }
  }
  // The XY pad, back for every plugin (decision 160), from `xy`: two different continuous controls,
  // each written only when its own axis moves (decision 110). Never one stored before 17 Nov 2026 in
  // `xy_pad`, when a pad drawn here moved on one axis only.
  const xy = parts.xy;
  if (xy && typeof xy === "object") {
    const x = id(xy.x, true), y = id(xy.y, true);
    if (x && y && x !== y) {
      out.xy_pad = { x, y };
      if (typeof xy.label === "string" && xy.label.trim()) out.xy_pad.label = xy.label.trim().slice(0, 20);
    }
  }
  return out;
}

/**
 * The rows of a page of controls, for the builder's panel and the plugin's (decision 90). The
 * library lays a panel out on its own grid, a row being 8 of its units, and makes a new page, with
 * tabs, when the sections need more rows than a page holds: 46 unless the spec says otherwise
 * (`page_rows`, a Pangea patch to the library). At 46 the Step Drive Filter, 31 controls and its
 * meters, needed three pages at 900 pixels wide, planned or not. Drawn by the library, its plan
 * with the sizes the fit makes smaller (every medium control small and every large one medium)
 * needs 79 rows: with v4's eleven meters on the builder's page, with three on the convention's
 * version, and with none on the plugin's page. So 79 is the fewest rows that give it one page,
 * and 80 is the round number above. A unit is the panel's width over 900, so at 900 pixels wide a
 * page of controls is 640 pixels high, and a panel of one page, with the header bar, the title
 * and the footer, at most about 745. A plugin's window is 720 pixels wide: there at most about
 * 600. The hero_knob family keeps the rows its hero stands in out of a page, as the library
 * always has.
 */
export const PAGE_ROWS = 80;

/**
 * The sizes a panel planner may give a panel (decision 143), and each one's canvas: its width in
 * the library's units, which at one unit a pixel is the plugin window's width. Standard is the
 * library's own 900. Compact and wide are 36 columns (288 units) either side of it, so that every
 * layout keeps whole columns of 8 units. A larger canvas is more room, not larger controls: a unit
 * stays the same size. A panel with no size is drawn as before: a canvas of 900 at whatever width
 * its window has (720 in a plugin).
 */
export const PANEL_SIZES = ["compact", "standard", "wide"];
export const CANVAS = { compact: 612, standard: 900, wide: 1188 };
/** The size an arrangement names, or null. */
export const panelSizeOf = (arranged) =>
  arranged && typeof arranged === "object" && PANEL_SIZES.includes(arranged.size) ? arranged.size : null;

/** A control's key, as src/lib/ui/keys.ts makes it: the groups below the root, then the label. */
export const keyOf = (c) => [...c.groups.slice(1), c.label].join("/");

/**
 * The name of the member who built the plugin, for the footer ("Built by <name> with Pangea"): what
 * the site or the plugin sent as `creator`, on one line and at most 60 characters. Empty when they
 * sent none, and the library then writes "Pangea artist".
 */
export const creatorOf = (data) =>
  typeof data.creator === "string" ? data.creator.replace(/\s+/g, " ").trim().slice(0, 60) : "";

/**
 * The host's bypass as the page was sent it: `{ on }` when the host sent `bypass: { on: true }` or
 * `bypass: { on: false }`, and null when it sent none. The site's bench sends one, and so does a
 * plugin's editor, for the plugin's own bypass parameter (decision 75). A host that sends none
 * gets no header bar: a bypass button that does nothing is worse than no button.
 */
export const bypassOf = (data) => {
  const sent = data.bypass;
  return sent && typeof sent === "object" && typeof sent.on === "boolean" ? { on: sent.on } : null;
};

/**
 * Which of the library's meters each kind of meter is drawn as: a VU as the needle, gain
 * reduction as the library's gain reduction bar, any other level as the plain bar. Never the LED
 * ladder: at its medium and large sizes it draws a second column that is the first times 0.93,
 * which is no channel of the plugin's.
 */
export const METER_FACES = { vu: "vu_needle", gr: "gain_reduction", level: "flat_bar", trace: "trace" };

/**
 * The meters the host sent, as far as they are well formed: each `{ id, label, groups, min, max,
 * unit, kind }`, where `id` names the meter in the values the host sends later and `kind` is
 * "vu", "gr" or "level". Empty when the host sent none. The site's bench sends a version's own.
 * The plugin's own page finds them in its sound code's tree with faustMeters below, by the site's
 * rules, and its editor sends their values (decision 91).
 */
export const metersOf = (data) => {
  const seen = new Set();
  return (Array.isArray(data.meters) ? data.meters : []).filter((m) => {
    const ok =
      !!m && typeof m === "object" && typeof m.id === "string" && m.id !== "" && !seen.has(m.id) &&
      Number.isFinite(m.min) && Number.isFinite(m.max) &&
      Object.prototype.hasOwnProperty.call(METER_FACES, m.kind);
    if (ok) seen.add(m.id);
    return ok;
  });
};

// ---------- a plugin's own meters, found in its sound code's tree (decision 91) ----------
//
// The site finds a version's meters and step displays in the compiler's tree (flattenMeters and
// flattenPlayheadSources, src/lib/faust/controls.ts) and sends the page the meters. A plugin's
// editor has no site to ask: it sends its page the tree of the sound code that runs, made the
// way the compiler makes it (PangeaMeters.h), and the page finds them here by the same rules.
// So the plugin draws the meters the builder draws for the same code. A test runs both on the
// same trees and holds them to one answer (src/lib/faust/plugin-meters.test.ts).

const TREE_GROUPS = new Set(["hgroup", "vgroup", "tgroup"]);
const TREE_BAR_GRAPHS = new Set(["hbargraph", "vbargraph"]);
const SAYS_GAIN_REDUCTION = /\bgain[\s-]*reduction\b|\bgr\b/i;

/** An item's hints ([unit:dB] and the rest) as one object: the tree lists them as pairs. */
const hintsOf = (meta) => {
  const out = {};
  for (const entry of Array.isArray(meta) ? meta : [])
    if (entry && typeof entry === "object")
      for (const [key, value] of Object.entries(entry)) out[key] = String(value);
  return out;
};

/**
 * What a bar graph shows, as the site works it out (meterKind): its hint [meter:vu], [meter:gr]
 * or [meter:level] when it has one. With none, only a bar graph in decibels can be a VU or gain
 * reduction: one whose label says gain reduction or GR is gain reduction, one on a VU's own scale
 * (from 10 to 40 below zero up to no more than 6 above) is a VU, one that starts at zero and goes
 * up is gain reduction. Anything else is a plain level.
 */
export function meterKindOf(label, hints, min, max) {
  const hint = typeof hints.meter === "string" ? hints.meter.trim().toLowerCase() : undefined;
  if (hint === "vu" || hint === "gr" || hint === "level") return hint;
  if (typeof hints.unit !== "string" || hints.unit.trim().toLowerCase() !== "db") return "level";
  if (SAYS_GAIN_REDUCTION.test(label)) return "gr";
  if (min <= -10 && min >= -40 && max > 0 && max <= 6) return "vu";
  if (min === 0 && max > 0) return "gr";
  return "level";
}

/** The display slot a [playhead:N] hint names, 0 to 7, or null, as the site reads it (playheadSlot). */
const slotOf = (hints) => {
  const raw = typeof hints.playhead === "string" ? hints.playhead.trim() : undefined;
  return raw !== undefined && /^[0-7]$/.test(raw) ? Number(raw) : null;
};

/**
 * The meters and the step displays of a plugin, from its sound code's tree. `tree` lists the
 * roots of its stages in order: a plugin's one, or an instrument's voice and then its effect
 * section, as a version stores them (decision 22). `kind` is "effect" or "instrument".
 *
 * A bar graph counts only when its value is what is heard (decision 76): never one in an
 * instrument's voice, which would show one voice of a chord, and never one at an address an
 * earlier item of the tree already has, a control or another bar graph. One with [playhead:N]
 * is a step display (decision 89), the first for each slot; every other is a meter.
 *
 * Answers `meters`, each `{ id, key, label, groups, min, max, unit, kind }`, the form the site
 * sends them in, the id being the bar graph's address, and `playheads`, each `{ id, slot }`.
 */
export function faustMeters(tree, kind) {
  const meters = [], playheads = [];
  const taken = new Set();
  const walk = (items, groups, inVoice) => {
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || typeof item !== "object") continue;
      if (TREE_GROUPS.has(item.type)) {
        walk(item.items, [...groups, item.label], inVoice);
        continue;
      }
      if (!item.address) continue;
      const first = !taken.has(item.address);
      taken.add(item.address);
      if (!first || inVoice || !TREE_BAR_GRAPHS.has(item.type)) continue;
      const hints = hintsOf(item.meta);
      const slot = slotOf(hints);
      if (slot !== null) {
        if (!playheads.some((p) => p.slot === slot)) playheads.push({ id: item.address, slot });
        continue;
      }
      const min = item.min ?? 0, max = item.max ?? 1;
      meters.push({
        id: item.address,
        key: [...groups.slice(1), item.label].join("/"),
        label: item.label,
        groups,
        min,
        max,
        unit: typeof hints.unit === "string" ? hints.unit.trim() : "",
        kind: meterKindOf(item.label, hints, min, max),
      });
    }
  };
  (Array.isArray(tree) ? tree : []).forEach((root, index) => walk([root], [], kind === "instrument" && index === 0));
  return { meters, playheads };
}

/**
 * The display slots a plugin's step displays give, from the values its host sent by address:
 * slot N shows what the bar graph with [playhead:N] reports, and null while it reports nothing,
 * so every step is dark whenever the meters rest, as on the site (barGraphDisplay).
 */
export function stepSlots(playheads, values) {
  const slots = Array(8).fill(null);
  const sent = values && typeof values === "object" ? values : {};
  for (const p of Array.isArray(playheads) ? playheads : []) {
    const value = Object.prototype.hasOwnProperty.call(sent, p.id) ? sent[p.id] : null;
    slots[p.slot] = typeof value === "number" && !Number.isNaN(value) ? value : null;
  }
  return slots;
}

/** A meter's groups below the root, outermost first: its key without its label. */
const meterGroups = (m) => (Array.isArray(m.groups) ? m.groups.slice(1).map(String) : []);
/** A meter's label with its unit taken off its end ("In L dB" with unit dB is "In L"). */
const meterWords = (m) => {
  const label = typeof m.label === "string" ? m.label.trim() : "";
  const unit = typeof m.unit === "string" ? m.unit.trim() : "";
  return unit && label.toLowerCase().endsWith(" " + unit.toLowerCase()) ? label.slice(0, -unit.length - 1).trim() : label;
};
/**
 * Which side of a stereo pair a meter's label names: "In L" and "Out Left" are the left side of
 * "In" and "Out", "In R" and "Out Right" the right. The side is the last word, after a space, an
 * underscore or a hyphen, or the whole label ("L", "Right"), whose stem is then empty. Null for
 * any other label.
 */
export const sideOf = (m) => {
  const found = /^(?:(.*\S)[\s_-]+)?(l|left|r|right)$/i.exec(meterWords(m));
  if (!found) return null;
  return { stem: found[1] || "", side: found[2].toLowerCase().startsWith("l") ? "left" : "right" };
};

/**
 * The meters as they are drawn (decision 88): each meter the host sent once, in the order it was
 * sent, with a left and right pair made one stereo meter. A pair is two level meters whose labels
 * name the same stem and the two sides (sideOf), in the same group, with the same range and unit,
 * whichever of the two is sent first. Only a level is paired. Gain reduction is always one meter,
 * as the request asked, and a VU keeps its needle, which has one pointer and prints the VU's own
 * decibels. A pair takes the place of the first of its two, and its label is the stem, or its
 * group's name when the labels are the sides alone ("L" and "R"). Each answer is
 * `{ id, ids, stereo, kind, face, min, max, unit, groups, label }`: `ids` is the meter's own id,
 * or the left's and the right's, in that order, and `id` is the first of them.
 */
export function pairMeters(sent) {
  const out = [];
  const used = new Set();
  sent.forEach((m, i) => {
    if (used.has(i)) return;
    const side = m.kind === "level" ? sideOf(m) : null;
    let other = -1;
    if (side) {
      const groups = meterGroups(m).join("/");
      other = sent.findIndex((r, j) => {
        if (j <= i || used.has(j) || r.kind !== m.kind) return false;
        const theirs = sideOf(r);
        return !!theirs && theirs.side !== side.side && theirs.stem.toLowerCase() === side.stem.toLowerCase() &&
          meterGroups(r).join("/") === groups && r.min === m.min && r.max === m.max &&
          String(r.unit || "") === String(m.unit || "");
      });
    }
    used.add(i);
    if (other >= 0) used.add(other);
    const stereo = other >= 0;
    const ids = !stereo ? [m.id] : side.side === "left" ? [m.id, sent[other].id] : [sent[other].id, m.id];
    const groups = meterGroups(m);
    out.push({
      id: ids[0],
      ids,
      stereo,
      kind: m.kind,
      face: METER_FACES[m.kind],
      min: m.min,
      max: m.max,
      unit: typeof m.unit === "string" ? m.unit : "",
      groups,
      label: stereo ? side.stem || (groups.length ? groups[groups.length - 1] : "Level") : meterWords(m),
      key: typeof m.key === "string" ? m.key : null,
    });
  });
  return out;
}

/**
 * Which section a meter is drawn in (decision 88), as an index into `sections`, or -1 when none
 * fits. `sections` are the sections drawn, each `{ group, controls }`, and `groupsOf(id)` answers a
 * control's groups below the root. First the section that holds the most controls of the meter's
 * own group, the earliest of a tie. When no section holds any, the nearest section of the same top
 * group: the one whose controls share the most groups with the meter's, then the one that holds
 * most such controls, then the earliest. A meter at the root is in the root's section, as a control
 * there is. -1 when no section holds a control of the meter's top group either.
 */
export function meterSection(groups, sections, groupsOf) {
  const shared = (a) => {
    let n = 0;
    while (n < a.length && n < groups.length && a[n] === groups[n]) n += 1;
    return n;
  };
  let best = -1, bestDepth = -1, bestCount = 0, exact = false;
  sections.forEach((s, i) => {
    let own = 0, depth = -1, count = 0;
    for (const id of s.controls) {
      const g = groupsOf(id);
      if (!g) continue;
      if (g.length === groups.length && shared(g) === groups.length) own += 1;
      const d = shared(g);
      if (groups.length > 0 && d === 0) continue;
      if (d > depth) { depth = d; count = 1; } else if (d === depth) count += 1;
    }
    if (own > 0) {
      if (!exact || own > bestCount) { exact = true; best = i; bestCount = own; }
      return;
    }
    if (exact || depth < 0 || groups.length === 0) return;
    if (depth > bestDepth || (depth === bestDepth && count > bestCount)) { best = i; bestDepth = depth; bestCount = count; }
  });
  return best;
}

/** A section's name without a range of steps at its end: "Pattern 1-4" is "Pattern" (src/lib/ui/step-rows.ts). */
export function withoutStepRange(name) {
  return String(name).replace(/\s*\(?\s*\d+\s*(?:-|\u2013|\u2014|to)\s*\d+\s*\)?\s*$/i, "").trim();
}

/**
 * The sections with each row of steps in one of them (decision 98), as src/lib/ui/step-rows.ts
 * joins a planned arrangement before it is stored; a test holds the two together. This draws a
 * stored plan made before then whole: on 17 November 2026 the planner split every row of 8 steps
 * in two, "Pattern 1-4" and "Pattern 5-8". `sections` are `{ group, controls }` and `rows` the
 * ids of each row in step order. A row spread over two sections or more goes, in step order, to
 * the section that holds its first step, where that step was; a section left with no control
 * goes; and that section loses a range of steps at the end of its name, unless another section
 * already has the name that leaves. Sections whose rows are whole come back unchanged.
 */
export function joinStepRows(sections, rows) {
  const same = (a, b) => String(a).toLowerCase().replace(/\s+/g, "") === String(b).toLowerCase().replace(/\s+/g, "");
  let out = sections;
  for (const row of rows) {
    const inRow = new Set(row);
    const holding = out.filter((s) => s.controls.some((id) => inRow.has(id)));
    if (holding.length < 2) continue;
    const placedIds = new Set(out.flatMap((s) => s.controls).filter((id) => inRow.has(id)));
    const steps = row.filter((id) => placedIds.has(id));
    const target = out.find((s) => s.controls.includes(steps[0])) || holding[0];
    const at = target.controls.findIndex((id) => inRow.has(id));
    const joined = Object.assign({}, target, {
      controls: [
        ...target.controls.slice(0, at).filter((id) => !inRow.has(id)),
        ...steps,
        ...target.controls.slice(at).filter((id) => !inRow.has(id)),
      ],
    });
    const plain = withoutStepRange(joined.group);
    if (plain && plain !== joined.group && !out.some((s) => s !== target && same(s.group, plain))) joined.group = plain;
    out = out
      .map((s) => (s === target ? joined : Object.assign({}, s, { controls: s.controls.filter((id) => !inRow.has(id)) })))
      .filter((s) => s.controls.length > 0);
  }
  return out;
}

// ---------- the Felt look (docs/felt-look.md) ----------

/**
 * The Felt look, Pattern Player's (the Hand family's Theme.h, carried with its author's agreement):
 * the material felt, Jost, the felt_ring knob, lit buttons, cards and its palette, the ground
 * #181714, the cards a little lighter, bone text, brass for the accent and bone for the highlight.
 * A MIDI tool wears it with the side_columns family; any other plugin keeps its own family. The
 * site holds the same look (src/lib/ui/felt.ts; a test holds the two together).
 */
export const FELT_LOOK = {
  layout: "side_columns",
  material: "felt",
  variant: "dark",
  details: [],
  font: "jost",
  palette: { bg: "#181714", panel: "#1D1B18", text: "#EDE5D5", accent: "#B99A65", highlight: "#BDB5A3" },
  knob_style: "felt_ring",
  fader_style: "flat_line",
  switch_style: "lit_button",
  selector_style: "dropdown",
  group_style: "card",
  tab_style: "pill",
  header_bar: true,
};

/** The side a section's name gives it in side_columns: "left", "right", or null for the middle. */
export function handOf(group) {
  const name = String(group || "");
  if (/\bleft\b/i.test(name)) return "left";
  if (/\bright\b/i.test(name)) return "right";
  return null;
}

/**
 * Names that read well across and up the XY pad, in order of preference: Pattern Player's pad is
 * Tension across and Articulation up.
 */
export const XY_ACROSS = ["tension", "colour", "color", "weird", "drift", "swing", "tone", "bright"];
export const XY_UP = ["articulation", "length", "touch", "density", "feel", "glitch", "evolve", "legato"];

/**
 * The two controls for the XY pad, by id: those the sound code marks [xy:x] and [xy:y] (`xy` as the
 * host sends it); else, from the continuous controls in no group (or all of them, with fewer than
 * two there), one by its name for each axis, or the first two. Null with fewer than two. `controls`
 * are the host's, in order, each with `kind` its library kind.
 */
export function chooseXY(controls) {
  const knobs = controls.filter((c) => c.kind === "continuous" && c.style !== "bars");
  const hinted = (axis) => knobs.find((c) => String(c.xy || "").trim().toLowerCase() === axis);
  const free = knobs.filter((c) => (c.groups || []).length <= 1);
  const pool = free.length >= 2 ? free : knobs;
  const byName = (names, not) => {
    for (const name of names) {
      const found = pool.find((c) => c !== not && String(c.label).toLowerCase().includes(name));
      if (found) return found;
    }
    return undefined;
  };
  const x = hinted("x") || byName(XY_ACROSS) || pool[0];
  const y = hinted("y") || byName(XY_UP, x) || pool.find((c) => c !== x);
  return x && y && x !== y ? { x: x.id, y: y.id } : null;
}

/** A menu whose name says what the chord map reads or sets, by Faust label. */
const KEY_MENUS = { key: /^(key|root|tonic)$/i, mode: /^(mode|scale)$/i, chord: /^chord$/i };

/**
 * A MIDI tool's sections in side_columns (the Felt lab's rules, src/components/felt/layout.ts until
 * 19 November 2026): a section whose name says left or right goes to that side; the controls in no
 * group go in the middle, their menus and switches as Setup, their bars as Steps and their knobs
 * along a row of their own; the XY pad takes its two controls (chooseXY) and the variation goes to
 * the foot as Generate, so neither is drawn twice. A bar is drawn as a step bar and labelled with
 * its place in its row, as Pattern Player numbers a hand's steps. `shown` are the sections as
 * placed; `byId` the library's parameters; `controls` the host's; `arrange` sets a control's entry.
 */
export function sideColumns(shown, byId, controls, arrange) {
  const host = {};
  for (const c of controls) host[c.id] = c;
  const ids = shown.flatMap((s) => s.controls).filter((id) => byId[id] && host[id]);
  const generate = ids.find((id) => host[id].style === "generate") || null;
  const xy = chooseXY(ids.map((id) => Object.assign({}, host[id], { kind: byId[id].kind })));
  const taken = new Set([generate, xy && xy.x, xy && xy.y].filter((id) => !!id));
  const setup = { group: "Setup", controls: [] }, steps = { group: "Steps", controls: [] }, strip = { group: "", controls: [] };
  const grouped = [];
  for (const s of shown) {
    const own = { group: s.group, controls: [] };
    const side = handOf(s.group);
    if (side) own.side = side;
    for (const id of s.controls) {
      if (taken.has(id) || !byId[id] || !host[id]) continue;
      const inGroup = (host[id].groups || []).length > 1;
      if (inGroup) own.controls.push(id);
      else if (host[id].style === "bars") steps.controls.push(id);
      else if (byId[id].kind === "continuous" || byId[id].kind === "stepped") strip.controls.push(id);
      else setup.controls.push(id);
    }
    if (own.controls.length) grouped.push(own);
  }
  const sections = [setup, ...grouped, steps, strip].filter((s) => s.controls.length > 0);
  // Each bar a step bar, numbered by its place in its row; four to a side's row.
  const numbered = new Set();
  for (const s of sections) {
    let place = 0;
    for (const id of s.controls) {
      if (host[id].style !== "bars") continue;
      place += 1;
      arrange(id, { as: "bar", size: "m" });
      byId[id].label = String(place);
      // Named for a screen reader by its hand and its place: "Left hand, step 1".
      byId[id].aria = `${s.group ? `${s.group}, ` : ""}step ${place}`;
      numbered.add(id);
    }
  }
  if (generate) arrange(generate, { as: "generate" });
  // The menus the chord map reads: the key, the mode, and a chord it may set.
  const menus = {};
  for (const id of ids) {
    if (byId[id].kind !== "choice") continue;
    for (const [what, name] of Object.entries(KEY_MENUS))
      if (!menus[what] && name.test(String(host[id].label).trim())) menus[what] = id;
  }
  const chord = menus.chord && byId[menus.chord].choices.some((c) => parseTonic(c) !== null) ? menus.chord : null;
  return { sections, xy, generate, numbered, menus, chord };
}

/**
 * Tempo groups (decision 141). A synced time or rate is three controls in the code: a check box
 * that syncs it, a menu of note values and the free time or rate. Marked with the same
 * [tempo:name], the three are drawn as one control, the library's tempo_sync: its Sync button
 * switches it between the menu's note values and the free value's own range, so the panel never
 * holds a knob and a menu for one time. Each still sets its own parameter, so a host automates
 * all three. Answers `{ groups, problems }`: each group `{ key, sync, division, free }` by id,
 * and a problem in words for a mark that does not make one (the writer's checks send it back).
 * `controls` are the page's controls (kind checkBox, button, slider or numEntry; style).
 */
// ---------- range pairs (decision 160) ----------
// Two continuous controls in one section, of one range and unit, named alike but for a low word and
// the high word that answers it ("Low Cut" and "High Cut"), may be drawn as one range slider. The
// site has the same rule (src/lib/ui/ranges.ts; a test holds the two together).
export const RANGE_WORDS = { low: "high", lo: "hi", min: "max", minimum: "maximum", start: "end", begin: "end", bottom: "top", from: "to" };
const rangeWords = (label) => String(label).trim().split(/[\s_]+/).filter(Boolean);
/** The pair two names make, low first, or null. */
export function pairedNames(a, b) {
  const x = rangeWords(a), y = rangeWords(b);
  if (x.length !== y.length || x.length < 1) return null;
  let at = -1;
  for (let i = 0; i < x.length; i++) {
    if (x[i].toLowerCase() === y[i].toLowerCase()) continue;
    if (at >= 0) return null;
    at = i;
  }
  if (at < 0) return null;
  const p = x[at].toLowerCase(), q = y[at].toLowerCase();
  const lowFirst = RANGE_WORDS[p] === q;
  if (!lowFirst && RANGE_WORDS[q] !== p) return null;
  const rest = x.filter((_, i) => i !== at).join(" ");
  return { lowFirst, label: rest || "Range" };
}
const continuousControl = (c) =>
  c.kind !== "checkBox" && c.kind !== "button" && !menuOf(c.style || "") && !(c.step >= 1 && c.max - c.min <= 24);
/** Every range pair among the library's controls, as `{ low, high, label }` ids, each control in one at most. */
export function rangePairs(controls) {
  const out = [], used = new Set();
  const shown = controls.filter(continuousControl);
  for (let i = 0; i < shown.length; i++) {
    const a = shown[i];
    if (used.has(a.id)) continue;
    for (let j = i + 1; j < shown.length; j++) {
      const b = shown[j];
      if (used.has(b.id)) continue;
      if ((a.groups || []).join("/") !== (b.groups || []).join("/")) continue;
      if (a.min !== b.min || a.max !== b.max || (a.unit || "") !== (b.unit || "")) continue;
      const named = pairedNames(a.label, b.label);
      if (!named) continue;
      out.push({ low: named.lowFirst ? a.id : b.id, high: named.lowFirst ? b.id : a.id, label: named.label });
      used.add(a.id);
      used.add(b.id);
      break;
    }
  }
  return out;
}

export function tempoGroups(controls) {
  const by = new Map();
  for (const c of controls) {
    const key = typeof c.tempo === "string" ? c.tempo.trim().toLowerCase() : "";
    if (!key) continue;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(c);
  }
  const groups = [], problems = [];
  for (const [key, list] of by) {
    const sync = list.filter((c) => c.kind === "checkBox");
    const division = list.filter((c) => c.kind !== "checkBox" && c.kind !== "button" && !!menuOf(c.style || ""));
    const free = list.filter((c) => c.kind !== "checkBox" && c.kind !== "button" && !menuOf(c.style || ""));
    if (list.length === 3 && sync.length === 1 && division.length === 1 && free.length === 1) {
      groups.push({ key, sync: sync[0].id, division: division[0].id, free: free[0].id });
    } else {
      problems.push(
        `The controls marked [tempo:${key}] must be exactly three: a checkbox that syncs, a menu of note values and the free time or rate. They are ${list.map((c) => `"${c.label}"`).join(", ")}.`,
      );
    }
  }
  return { groups, problems };
}

/** [active:Name], [active:!Name] or [active:Name=1,2]: the switch or menu named, and the values. */
const ACTIVE = /^\s*(!)?\s*([^=!]+?)\s*(?:=\s*(-?[\d.]+(?:\s*,\s*-?[\d.]+)*))?\s*$/;

/**
 * When a control is in use (decision 141). A control marked [active:Name] matters only while the
 * switch Name is on, [active:!Name] only while it is off, [active:Name=1,2] only while the menu or
 * switch Name has one of those values (the menu's own values, as its style gives them). The panel
 * greys it out at once whenever it is not in use. Name is another control's label; one in the same
 * section wins over one elsewhere. Answers `{ links, problems }`: links by the marked control's id,
 * each `{ id, values }`, and a problem in words for a mark that names nothing usable.
 */
export function activeLinks(controls) {
  const links = {}, problems = [];
  const name = (s) => String(s || "").trim().toLowerCase();
  const sameGroups = (a, b) => JSON.stringify(a.groups || []) === JSON.stringify(b.groups || []);
  for (const c of controls) {
    if (typeof c.active !== "string" || !c.active.trim()) continue;
    const fail = (why) => problems.push(`"${c.label}" is marked [active:${c.active}], but ${why}.`);
    const m = ACTIVE.exec(c.active);
    if (!m || (m[1] && m[3] != null)) {
      fail("it must read [active:Name], [active:!Name] or [active:Name=1,2]");
      continue;
    }
    const named = controls.filter((o) => o !== c && name(o.label) === name(m[2]));
    const own = named.filter((o) => sameGroups(o, c));
    const target = own.length === 1 ? own[0] : named.length === 1 ? named[0] : null;
    if (!target) {
      fail(named.length ? `more than one control is named "${m[2]}"` : `no control is named "${m[2]}"`);
      continue;
    }
    const menu = menuOf(target.style || "");
    if (target.kind !== "checkBox" && !menu) {
      fail(`"${target.label}" is neither a checkbox nor a menu`);
      continue;
    }
    const values = m[3] != null ? m[3].split(",").map((v) => Number(v.trim())) : [m[1] ? 0 : 1];
    const allowed = menu ? menu.map((x) => x.value) : [0, 1];
    const unknown = values.filter((v) => !allowed.some((x) => Math.abs(x - v) < 1e-6));
    if (unknown.length) {
      fail(`"${target.label}" has no value ${unknown.join(" or ")}`);
      continue;
    }
    links[c.id] = { id: target.id, values };
  }
  return { links, problems };
}

/**
 * The meters as a person's arrangement has them (decision 146, `parts.meters`): the code's own
 * meters (`paired`, pairMeters'), less those hidden, each in the look chosen for it, and then the
 * meters added: the host's output and input levels, drawn only when the host says it measures them
 * (`host`: a plugin built before decision 146 does not, and its page leaves them out rather than
 * show them still), and a trace of one of the code's meters. An entry whose id is its source,
 * "faust:<key>", is about that meter; any other entry adds one. Each answer is pairMeters' shape
 * with `part`, the entry it came from, when it has one. A face that shows one channel (the VU
 * needle, gain reduction, a trace) is given one: a pair's left, or the host's louder side.
 */
export const HOST_LEVEL_DB = { min: -60, max: 0 };
export function arrangedMeters(paired, parts, host) {
  const list = Array.isArray(parts) ? parts.filter((p) => p && typeof p.id === "string" && typeof p.source === "string") : [];
  const can = host && typeof host === "object" ? host : {};
  const about = (key) => list.find((p) => p.id === p.source && p.source === "faust:" + key) || null;
  const looked = (m, p) => {
    if (!p) return m;
    const face = p.look && METER_LOOK_NAMES.includes(p.look) ? p.look : m.face;
    const two = m.stereo && (face === "flat_bar" || face === "led_ladder");
    return Object.assign({}, m, {
      face,
      kind: face === "trace" ? "trace" : m.kind === "trace" ? "level" : m.kind,
      stereo: two,
      ids: two ? m.ids : [m.mono || m.ids[0]],
      label: p.label || m.label,
      part: p,
    });
  };
  const out = [];
  for (const m of paired) {
    const p = m.key ? about(m.key) : null;
    if (p && p.hidden) continue;
    out.push(looked(m, p));
  }
  for (const p of list) {
    if (p.id === p.source || p.hidden) continue;
    if (p.source === "out" || p.source === "in") {
      if (can[p.source] !== true) continue;
      const base = {
        id: p.id, ids: ["pangea:" + p.source + ":l", "pangea:" + p.source + ":r"], mono: "pangea:" + p.source,
        stereo: true, kind: "level", face: "flat_bar", min: HOST_LEVEL_DB.min, max: HOST_LEVEL_DB.max, unit: "dB",
        groups: [], label: p.source === "out" ? "Out" : "In", key: null, host: p.source,
      };
      out.push(looked(base, Object.assign({ look: "led_ladder" }, p)));
    } else if (p.source.startsWith("faust:")) {
      const found = paired.find((m) => m.key && "faust:" + m.key === p.source);
      if (!found) continue;
      out.push(looked(Object.assign({}, found, { id: p.id }), Object.assign({ look: "trace" }, p)));
    }
  }
  return out;
}
export const METER_LOOK_NAMES = ["vu_needle", "led_ladder", "flat_bar", "gain_reduction", "trace", "status_light"];

export function buildPanel(data) {
const params = [], sections = [], byId = {}, arrangement = {}, playheads = {}, heads = {}, stepRowOf = {};
// The planner's preferred components (change 6), and why any was not drawn, by id.
const prefers = {}, refused = {};
const arrange = (id, more) => { arrangement[id] = Object.assign(arrangement[id] || {}, more); };
for (const c of data.controls) {
  const section = c.groups.length > 1 ? c.groups[c.groups.length - 1] : "Main";
  const style = c.style || "";
  const p = { id: c.id, label: shorten(c.label, section, c.unit || ""), unit: c.unit || "", min: c.min, max: c.max, default: c.init };
  const menu = menuOf(style);
  if (menu) {
    menu.sort((a, b) => a.value - b.value);
    Object.assign(p, { kind: "choice", choices: menu.map((m) => m.label), values: menu.map((m) => m.value) });
    p.default = Math.max(0, p.values.indexOf(c.init));
  } else if (c.kind === "checkBox") Object.assign(p, { kind: "toggle", min: 0, max: 1 });
  else if (c.kind === "button") Object.assign(p, { kind: "momentary", min: 0, max: 1 });
  else if (style === "generate") {
    // A variation number: whole numbers, typed or dragged, with no unit to show.
    p.kind = "stepped";
    arrange(c.id, { as: "number_box" });
  } else if (c.step >= 1 && (c.max - c.min <= 24 || isNoteUnit(c.unit))) p.kind = "stepped";
  else {
    p.kind = "continuous";
    if (c.logScale && c.min > 0) p.scale = "log";
    if (c.min < 0 && Math.abs(c.min + c.max) < 1e-6) p.bipolar = true;
  }
  // A level bar: a vertical fader.
  if (style === "bars") arrange(c.id, { as: "fader_v" });
  // Its playhead, if it has one, is counted per group and slot: a MIDI tool's bar, or any
  // control of a Faust plugin that marks a step (decision 89). The host sends `playhead` only
  // for a control that watches a slot.
  const slot = Number(c.playhead);
  if (c.playhead !== undefined && c.playhead !== null && Number.isInteger(slot) && slot >= 0 && slot < 8) {
    const key = c.groups.slice(1).join("/") + "|" + slot;
    const position = heads[key] || 0;
    heads[key] = position + 1;
    playheads[c.id] = { slot, position };
    stepRowOf[c.id] = key;
  }
  // [size:s] and [size:l] mark the secondary and the main controls. The site sends them; the plugin does not yet.
  // Added to what the control is drawn as (a bar's fader, a generate's number box), not in its place.
  if (c.size === "s" || c.size === "l") arrange(c.id, { size: c.size });
  p.key = keyOf(c);
  params.push(p);
  byId[c.id] = p;
  let s = sections.find((x) => x.group === section);
  if (!s) sections.push((s = { group: section, controls: [] }));
  s.controls.push(c.id);
}

// ---------- tempo groups and controls in use (decision 141) ----------
// The Sync switch and the note values of a tempo group are drawn inside its free control, so they
// are taken off the panel (absorbed); a control marked [active:...] is greyed out while unused.
const absorbed = new Set();
for (const g of tempoGroups(data.controls).groups) {
  const free = byId[g.free], division = byId[g.division];
  if (!free || !division || !byId[g.sync]) continue;
  free.tempo = { sync: g.sync, division: g.division, choices: division.choices };
  absorbed.add(g.sync);
  absorbed.add(g.division);
}
// Each range pair's low control knows its high one (decision 160); the pair is drawn as one only
// when the low control is asked to be a range slider, below.
for (const pair of rangePairs(data.controls)) {
  const low = byId[pair.low], high = byId[pair.high];
  if (!low || !high || low.tempo || absorbed.has(pair.low) || absorbed.has(pair.high)) continue;
  low.pair = { high: pair.high, label: pair.label };
}
for (const [id, link] of Object.entries(activeLinks(data.controls).links)) {
  const p = byId[id];
  if (p && !p.tempo && !absorbed.has(id)) p.active = link;
}

// ---------- the person's arrangement (ui.arrangement), over what the code gives ----------
const arranged = (data.ui && data.ui.arrangement) || null;
let placed = sections;
// The planner's role for each control (decision 97), by id.
const roles = {};
const byKey = {};
// The controls whose size a person set in the arrangement: it always wins (decision 79).
const personSized = new Set();
for (const p of params) byKey[p.key] = p;
if (arranged && typeof arranged === "object") {
  const hidden = new Set();
  const entries = arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  for (const key of Object.keys(entries)) {
    const p = byKey[key], e = entries[key];
    if (!p || !e || typeof e !== "object") continue;
    const a = arrangement[p.id] || {};
    // Medium means medium (decision 79), as Edit layout offers it beside "As written". Until then a
    // medium let the library choose a size by the number of controls, which drew it large on a small
    // panel and small on a large one.
    if (e.size === "s" || e.size === "m" || e.size === "l") {
      a.size = e.size;
      personSized.add(p.id);
    }
    if (typeof e.as === "string" && drawableAs(p).includes(e.as)) a.as = e.as;
    if (Object.keys(a).length) arrangement[p.id] = a; else delete arrangement[p.id];
    if (typeof e.label === "string" && e.label.trim()) p.label = e.label.trim().slice(0, 40);
    if (e.hidden === true) hidden.add(p.id);
    if (CONTROL_ROLES.includes(e.role)) roles[p.id] = e.role;
    if (typeof e.prefer === "string") prefers[p.id] = e.prefer;
  }
  if (Array.isArray(arranged.sections)) {
    // The person's sections in their order; a control they do not name keeps the section its code gives it.
    const used = new Set();
    placed = [];
    for (const sec of arranged.sections) {
      if (!sec || typeof sec.name !== "string" || !Array.isArray(sec.controls)) continue;
      const ids = [];
      for (const key of sec.controls) {
        const p = byKey[key];
        if (p && !used.has(p.id)) { used.add(p.id); ids.push(p.id); }
      }
      // The drawer's flag comes with the section (decision 156), and a unit's (decision 165).
      placed.push(
        Object.assign(
          { group: sec.name, controls: ids },
          sec.drawer === true ? { drawer: true } : {},
          sec.unit === true && sec.drawer !== true ? { unit: true } : {},
        ),
      );
    }
    // On a planner's panel a control it never placed, one an edit added (decision 139), goes beside
    // its nearest sibling of the same code group, wherever the planner put that one, so that it
    // stays on its page and does not start a section of its own at the end.
    // A sibling in the More drawer is no home (decision 150): the drawer is drawn closed, so a
    // control an edit added there was not seen, though the reply named it. Nor is the drawer the
    // section of its code group: such a control starts a section of its own, before the drawer.
    // On the hero model it is drawn small, as every control that is not a main (decision 156),
    // where it used to have no role and be drawn as large as the mains.
    const planner = arranged.madeBy === "planner";
    const heroModel = isPanelModel(arranged.model);
    const inDrawer = (x) => placed.some((sec) => sec.drawer && sec.controls.includes(x));
    for (const s of sections) {
      for (const id of s.controls) {
        if (used.has(id)) continue;
        if (planner && heroModel && !roles[id]) roles[id] = "other";
        if (planner) {
          const at = s.controls.indexOf(id);
          const near = (x) => used.has(x) && !inDrawer(x);
          const before = s.controls.slice(0, at).reverse().find(near);
          const after = before ? undefined : s.controls.slice(at + 1).find(near);
          const sibling = before || after;
          const home = sibling ? placed.find((x) => x.controls.includes(sibling)) : undefined;
          if (home) {
            home.controls.splice(home.controls.indexOf(sibling) + (before ? 1 : 0), 0, id);
            used.add(id);
            continue;
          }
        }
        let into = placed.find((x) => x.group === s.group && !x.drawer);
        if (!into) {
          into = { group: s.group, controls: [] };
          const drawerAt = placed.findIndex((x) => x.drawer);
          if (drawerAt >= 0) placed.splice(drawerAt, 0, into);
          else placed.push(into);
        }
        into.controls.push(id);
        used.add(id);
      }
    }
  }
  placed = placed
    .map((s) => Object.assign({}, s, { controls: s.controls.filter((id) => !hidden.has(id)) }))
    .filter((s) => s.controls.length > 0);
  // A row of steps a planned arrangement split is drawn whole (decision 98). A person's own
  // arrangement is drawn as they made it.
  if (arranged.madeBy === "planner") {
    const rows = {};
    for (const id of Object.keys(stepRowOf)) (rows[stepRowOf[id]] = rows[stepRowOf[id]] || []).push(id);
    const ordered = Object.values(rows)
      .map((ids) => ids.slice().sort((a, b) => playheads[a].position - playheads[b].position))
      .filter((ids) => ids.length > 1);
    placed = joinStepRows(placed, ordered);
  }
}

// A range pair whose low control a person, or the planner, asked to be a range slider is drawn as
// one (decision 160): the high control is drawn inside it, wherever an arrangement put it. Not when
// the low control is the hero of a stage, which draws its hero its own way.
const askedHeroId = arranged && typeof arranged.hero === "string" && byKey[arranged.hero] ? byKey[arranged.hero].id : null;
for (const p of params) {
  if (!p.pair || p.id === askedHeroId) continue;
  const a = arrangement[p.id] || {};
  const asked = a.as === "range_slider" || (!a.as && prefers[p.id] === "range_slider");
  if (!asked) continue;
  p.range = { high: p.pair.high, label: p.pair.label };
  absorbed.add(p.pair.high);
}
// A tempo group's Sync and note values are drawn inside its free control, wherever an arrangement put them.
if (absorbed.size) {
  placed = placed
    .map((s) => Object.assign({}, s, { controls: s.controls.filter((id) => !absorbed.has(id)) }))
    .filter((s) => s.controls.length > 0);
}

// ---------- the look: the version's own (decision 97), or one of the five presets ----------
// A version with a look (ui.look) is drawn in it, every field the library has. A version without
// one, every plugin built before decision 97, is drawn in its preset as it always was.
const ui = data.ui || {};
const own = lookOf(ui);
const look = own
  ? {
      layout: own.layout, material: own.material, variant: own.variant, font: own.font, details: own.details,
      knob_style: own.knob_style, fader_style: own.fader_style, switch_style: own.switch_style,
      selector_style: own.selector_style, group_style: own.group_style, tab_style: own.tab_style,
    }
  : PRESET_LOOKS[ui.style] || PRESET_LOOKS.vintage;
const pal = own
  ? Object.assign({}, own.palette)
  : Object.assign({ bg: "#131417", panel: "#24262c", text: "#e8e6e1", accent: "#ff6b3d" }, ui.palette || {});
pal.highlight = pal.highlight || pal.accent;
const lum = (hex) => {
  const v = hex.replace("#", "");
  const n = [0, 2, 4].map((i) => parseInt(v.length === 3 ? v[i / 2] + v[i / 2] : v.substr(i, 2), 16) / 255);
  return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2];
};
const bypass = bypassOf(data);
// The Felt look's side columns for a MIDI tool (docs/felt-look.md): its sections, its XY pad,
// its variation and its chord map, before the meters are placed in the sections.
const familyNamed = arranged && typeof arranged === "object" && PANEL_FAMILIES.includes(arranged.layout) ? arranged.layout : look.layout;
const sides = familyNamed === "side_columns" ? sideColumns(placed, byId, data.controls, arrange) : null;
if (sides) placed = sides.sections;
// Under the panel shapes (decision 164), as the arrangement says; read here, before the meters.
const shapesHere = !!arranged && typeof arranged === "object" && arranged.model === SHAPES_MODEL;
// Each unit's colour (decision 165): one hue a unit, turned from the accent's, so a unit's column
// and its handle on the curve match at a glance. Only under the panel shapes.
if (shapesHere) {
  const units = placed.filter((s) => s.unit && !s.drawer);
  units.forEach((s, i) => {
    s.colour = unitColour(pal.accent, i, units.length);
  });
}
// The plugin's own meters (decision 88): every one the host sent, a left and right pair as one
// stereo meter, each in the section that holds its Faust group (meterSection), last in it. A
// meter whose group no section holds, nor its top group, gets a section of its group's name at
// the end. Its label loses its unit and its section's name as a control's does. None is in the
// spec: drawPanel puts them there (drawnSpec), so a page that draws with Pangea.render itself
// gets no meter.
const controlGroups = {};
for (const c of data.controls) controlGroups[c.id] = c.groups.slice(1).map(String);
// A meter is never placed in the More drawer (decision 156), where it would be hidden: it goes
// in the section of its group among the sections on the page.
const onPage = placed.map((s, i) => (s.drawer ? -1 : i)).filter((i) => i >= 0);
const meterParts = arranged && typeof arranged === "object" && arranged.parts ? arranged.parts.meters : null;
const ledBy = arranged && typeof arranged === "object" && arranged.parts ? arranged.parts.display : null;
const curveLed = shapesHere && !!ledBy && (ledBy.type === "filter_response" || ledBy.type === "envelope");
const arrangedList = arrangedMeters(pairMeters(metersOf(data)), meterParts, data.host);
const meters = arrangedList.map((m) => {
  const own = m.groups.length ? m.groups[m.groups.length - 1] : "Main";
  // A section the person put it in (decision 146), while it is on the page; else the host's levels
  // go in the last section on the page, and the code's meters in their group's (meterSection).
  const named = m.part && typeof m.part.section === "string" ? onPage.find((i) => placed[i].group === m.part.section) : undefined;
  const found = named !== undefined ? -2 : m.host ? -3 : meterSection(m.groups, onPage.map((i) => placed[i]), (id) => controlGroups[id] || null);
  const section = found === -2 ? named : found === -3 ? (onPage.length ? onPage[onPage.length - 1] : -1) : found >= 0 ? onPage[found] : -1;
  return {
    id: m.id,
    ids: m.ids,
    stereo: m.stereo,
    kind: m.kind,
    face: m.face,
    min: m.min,
    max: m.max,
    // A meter beside its controls is drawn small: about as tall as a large knob. A trace is a
    // wide strip (decision 134), drawn large; under the panel shapes, on a panel led by a curve or
    // an envelope, small, so the meters take a short strip and the controls keep the page (decision 165).
    size: m.kind === "trace" && !curveLed ? "l" : "s",
    label: shorten(m.label, own, m.unit) || "Meter",
    section: section >= 0 ? placed[section].group : own,
    at: section,
  };
});
// What Edit layout needs to change each meter (decision 146), by its id: the code meter's key, the
// host level it shows, its unit, and the person's entry it came from.
const meterInfo = {};
for (const m of arrangedList)
  meterInfo[m.id] = {
    key: m.key || null,
    host: m.host || null,
    unit: m.unit || "",
    part: m.part ? { id: m.part.id, source: m.part.source } : null,
  };
// The sections with each meter's id last in its own, as drawPanel draws them.
const metered = placed.map((s) => Object.assign({}, s, { controls: s.controls.slice() }));
meters.forEach((m, i) => {
  let into = m.at >= 0 ? metered[m.at] : metered.slice(placed.length).find((s) => s.group === m.section);
  if (!into) metered.push((into = { group: m.section, controls: [] }));
  // Before the control or meter the person dropped it in front of, while that is in the same section.
  const part = arrangedList[i].part;
  const at = part && typeof part.before === "string" ? into.controls.indexOf(part.before) : -1;
  if (at >= 0) into.controls.splice(at, 0, m.id);
  else into.controls.push(m.id);
});
// The layout family and the hero (decisions 79 and 97). An arrangement may name a family in place
// of the look's own; the look keeps its materials, fonts and knobs. The hero is the control the
// arrangement names as its hero, or the one whose role is the hero. The hero_knob family draws one
// continuous control oversized at the top: the hero when it is shown and continuous, otherwise the
// first continuous control shown. With no continuous control at all there is nothing to be a hero,
// and the panel is a flat panel. (The library itself would take the first control of the first
// section, a switch or a menu as well.) The display_first family draws the hero, when it is
// continuous, as a fader beside the display; any other family of a version with a look draws it one
// size larger than the rest.
const named = arranged && typeof arranged === "object" ? arranged : {};
let layout = PANEL_FAMILIES.includes(named.layout) ? named.layout : look.layout;
// The hero panel model (decision 156) or the panel shapes (decision 164): only an arrangement
// that carries the marker.
const model = isPanelModel(named.model);
const shapes = named.model === SHAPES_MODEL;
const shown = placed.flatMap((s) => s.controls).map((id) => byId[id]).filter((p) => !!p);
const continuous = (p) => !!p && p.kind === "continuous";
const askedHero =
  typeof named.hero === "string"
    ? shown.filter((p) => p.key === named.hero).pop() || null
    : shown.find((p) => roles[p.id] === "hero") || null;
// The display (decision 97), bound to shown controls; a display_first family with no
// display to show is a flat panel, so the library never draws a display of nothing.
const parts = partsOf(named.parts, byKey, new Set(shown.map((p) => p.id)));
// A note pattern from the code (decision 174): a row of note steps, with its rests and ties, is
// drawn as one note pattern whether or not the arrangement names it, unless the arrangement draws
// a pattern of other steps or of several rows. No plugin before decision 174 marks [unit:note].
{
  const found = notePatternOf(params, stepRowOf, playheads, new Set(shown.map((p) => p.id)));
  const had = parts.pattern;
  if (found && (!had || (!had.rows && !had.notes && had.controls.every((x) => found.controls.includes(x)))))
    parts.pattern = Object.assign(found, had && had.label ? { label: had.label } : {});
}
if (layout === "display_first" && !parts.display) layout = "flat_panel";
// The pattern's steps leave their sections: the grid draws them, one bar each, so they are
// neither packed as knobs nor counted for the room the rest have. A section left empty goes.
const pattern = parts.pattern;
if (pattern) {
  const inPattern = new Set(
    pattern.rows ? pattern.rows.flatMap((row) => row.controls) : pattern.controls.concat(pattern.rests || [], pattern.ties || []),
  );
  placed = placed
    .map((s) => Object.assign({}, s, { controls: s.controls.filter((id) => !inPattern.has(id)) }))
    .filter((s) => s.controls.length > 0);
  for (const s of metered) s.controls = s.controls.filter((id) => !inPattern.has(id));
  for (let i = metered.length - 1; i >= 0; i -= 1) if (!metered[i].controls.length) metered.splice(i, 1);
  for (let i = shown.length - 1; i >= 0; i -= 1) if (inPattern.has(shown[i].id)) shown.splice(i, 1);
}
// The XY pad's two controls leave their sections too (decision 160): the pad draws and moves them.
// side_columns binds its own pad (sideColumns), so there the arrangement's is not drawn.
const xyPad = layout !== "side_columns" ? parts.xy_pad : null;
if (xyPad) {
  const inPad = new Set([xyPad.x, xyPad.y]);
  placed = placed
    .map((s) => Object.assign({}, s, { controls: s.controls.filter((id) => !inPad.has(id)) }))
    .filter((s) => s.controls.length > 0);
  for (const s of metered) s.controls = s.controls.filter((id) => !inPad.has(id));
  for (let i = metered.length - 1; i >= 0; i -= 1) if (!metered[i].controls.length) metered.splice(i, 1);
  for (let i = shown.length - 1; i >= 0; i -= 1) if (inPad.has(shown[i].id)) shown.splice(i, 1);
}
// A trace as the hero (decision 137): the trace meter the arrangement names by label leaves its
// section and is drawn first, across the panel, in the pattern's place (hero_trace, pangea.js).
// With a pattern the pattern is the hero and the trace stays in its section; a label no trace
// carries draws nothing more.
let heroTrace = null;
if (parts.trace && !pattern) {
  const want = parts.trace.label.toLowerCase();
  const m = meters.find((x) => x.face === "trace" && String(x.label).toLowerCase() === want);
  if (m) {
    heroTrace = { id: m.id, label: m.label };
    m.size = "hero";
    for (const s of metered) s.controls = s.controls.filter((id) => id !== m.id);
    for (let i = metered.length - 1; i >= 0; i -= 1) if (!metered[i].controls.length) metered.splice(i, 1);
  }
}
// The voice section (decision 215): when the pattern says its voices follow the voice selector,
// and every row has a section of its own. Only the first voice's controls are in view at once, so
// only they are counted for the room. Never in the side columns, which have no such section.
const voices = pattern && pattern.rows && pattern.voices === "follow" && !sides ? voicesOf(placed, pattern.rows, byId) : null;
const voiceHidden = new Set(voices ? voices.slice(1).flatMap((v) => (placed.find((sec) => sec.group === v.group) || { controls: [] }).controls) : []);
let hero = null;
if (layout === "hero_knob") {
  const chosen = continuous(askedHero) ? askedHero : shown.find(continuous);
  if (chosen) hero = chosen.id;
  else layout = "flat_panel";
} else if (layout === "display_first") {
  if (continuous(askedHero)) hero = askedHero.id;
} else if ((own || model) && askedHero) hero = askedHero.id;
// Each control's component and size from its kind, its role and the room (decision 97): for a
// control with a role and no size or component of its own, which a person's or an older plan's
// arrangement sets and which always wins. In a family with a stage no control below it is sized.
const sized = shown.filter((p) => !(hero && layout === "hero_knob" && p.id === hero) && !voiceHidden.has(p.id)).length;
// Under the model the main controls are counted, for their size (modelSizeForRole).
const mains = shown.filter((p) => roles[p.id] === "main").length;
// A component the planner preferred is drawn when the control's kind and the layout allow it
// (change 6); the hero of a stage is drawn in the stage, whatever was preferred.
let ridden = false;
for (const p of shown) {
  const role = roles[p.id];
  const wanted = prefers[p.id];
  if (!role && !wanted) continue;
  const a = arrangement[p.id] || {};
  if (role && (!a.size || (model && !personSized.has(p.id)))) {
    // Under the model (decision 156) every control is sized by its role alone, in every family,
    // but a hero on its stage, which the stage sizes; the code's own [size:] mark gives way to
    // the role, a person's size never does. Before the model, by its role and the room, never
    // under a stage, and only where nothing set a size.
    const onStage = hero === p.id && STAGE_FAMILIES.includes(layout);
    if (model) {
      if (!onStage) a.size = modelSizeForRole(role, mains, shapes);
    } else if (!a.size && !STAGE_FAMILIES.includes(layout)) a.size = sizeForRole(role, layout, sized);
  }
  if (!a.as) {
    const staged = hero === p.id && STAGE_FAMILIES.includes(layout);
    const chosen = wanted && !staged ? plannedComponent(p, wanted, layout) : null;
    if (chosen && chosen.as) a.as = chosen.as;
    else {
      if (chosen) refused[p.id] = chosen.why;
      const as = own && role ? componentFor(p, own, layout, role, ridden, sized) : null;
      if (as) a.as = as;
      if (as === "fader") ridden = true;
    }
  }
  if (Object.keys(a).length) arrangement[p.id] = a;
}
// A choice is never drawn as a segmented control with more than four choices or a rotary with more
// than six (fault 5): whatever would draw it so, the arrangement or the look, it is a dropdown.
const switchStyle = own ? own.switch_style : "toggle";
const selectorStyle = own ? own.selector_style : "dropdown";
for (const p of params) {
  if (p.kind !== "choice") continue;
  const a = arrangement[p.id] || {};
  const asked = a.as || libraryChoice(p.choices.length, switchStyle, selectorStyle);
  // A number box or a tempo selector shows no names: a choice is a dropdown there too.
  // An off and on menu drawn as a lit button stays one (decision 148).
  if (asked === "lit_button" && offOnChoice(p)) continue;
  const drawn = DRAWN_AS.choice.includes(asked) ? asked : "dropdown";
  const usable = usableChoice(drawn, p.choices.length);
  if (usable !== asked) arrangement[p.id] = Object.assign(a, { as: usable });
}
// No two controls show the same label (fault 2).
const sectionOfId = {};
for (const s of placed) for (const id of s.controls) sectionOfId[id] = s.group;
const faustLabel = {};
for (const c of data.controls) faustLabel[c.id] = c.label;
// A step bar's number under its hand's name reads as Pattern Player's does, and is found by its
// section and its place, so it is no second label of one name (sideColumns).
uniqueLabels(sides ? shown.filter((p) => !sides.numbered.has(p.id)) : shown, (id) => sectionOfId[id], (id) => faustLabel[id]);
// In the voice section a control drops its voice's name from its label (decision 215): the
// section is named for the voice lit, so "Kick Tune" reads "Tune" under Kick. A screen reader
// still hears the whole name. Two voices may then show one label, never at the same time.
if (voices) {
  for (const v of voices) {
    const sec = placed.find((x) => x.group === v.group);
    for (const id of sec ? sec.controls : []) {
      const p = byId[id];
      if (!p || voiceName(p.label).indexOf(voiceName(v.label) + " ") !== 0) continue;
      const rest = String(p.label).trim().slice(v.label.length).trim();
      if (!rest) continue;
      if (!p.aria) p.aria = p.label;
      p.label = rest;
    }
  }
}
// The header bar holds the bypass button, so it is drawn only for a host that supplies a bypass.
const headerBar = bypass !== null;
// The title: the look's name, or the version's, as a label, the library's small title, which with
// the header bar sits at the bar's left in the look's title font. An owner chose on 17 November
// to keep the plugin title the size it was before, so a look's own title size is not drawn. With no header bar a small title is too small to read on the panel (fault of
// 17 November), so it is medium.
const titleText = (own && own.title.text) || ui.title || data.name;
const title = { text: titleText, size: "small", placement: own ? own.title.placement : "top_left" };
if (!headerBar && title.size === "small") title.size = "medium";
const spec = Object.assign({}, look, {
  layout,
  ...(hero ? { hero: { control: hero } } : {}),
  variant: own ? own.variant : lum(pal.panel) < 0.5 ? "dark" : "light",
  palette: pal,
  switch_style: switchStyle,
  selector_style: selectorStyle,
  header_bar: headerBar,
  sections: withVoiceSection(placed, voices),
  arrangement,
  // A taller page than the library's own, so that a panel needs one page where it can (PAGE_ROWS).
  page_rows: PAGE_ROWS,
  // The panel's width in units, when its arrangement names a size (decision 143).
  ...(panelSizeOf(arranged) ? { canvas: CANVAS[panelSizeOf(arranged)] } : {}),
  title,
  // Who built it: the project's owner, by name. The footer says so, and links to Pangea (linkFooter).
  creator: creatorOf(data),
  ...(parts.display ? { display: parts.display } : {}),
  ...(xyPad ? { xy_pad: xyPad } : {}),
  // The model's marker, so a reader of the spec knows the sizes and the drawer are the model's.
  ...(model ? { model: named.model } : {}),
  // A trace drawn first as the panel's hero (decision 137): bound to the host by its id as every listed meter is.
  ...(heroTrace ? { hero_trace: { id: heroTrace.id, label: heroTrace.label } } : {}),
  // The pattern, drawn first as the panel's hero: its label, and its steps by id (pangea.js, ctx.steps).
  ...(pattern
    ? {
        step_grid: {
          steps: pattern.controls.length,
          controls: pattern.controls,
          label: pattern.label || (pattern.notes ? "Sequence" : "Pattern"),
          size: pattern.controls.length <= 16 ? "l" : "m",
          first: true,
          // The voices, each its steps by id: the voice selector picks the one the grid shows (decision 169).
          ...(pattern.rows ? { rows: pattern.rows.map((row) => ({ label: row.label, controls: row.controls })) } : {}),
          // A note pattern (decision 174): its bars read as notes, with a rest and a tie switch under each.
          ...(pattern.notes ? { notes: true, rests: pattern.rests || null, ties: pattern.ties || null } : {}),
        },
      }
    : {}),
});
// An XY pad only from the arrangement's `xy` (decision 160), never one a stored look carries (taken
// out on 17 Nov 2026), and in side_columns only the one it binds itself (docs/felt-look.md).
if (!xyPad) delete spec.xy_pad;
let harmony = null;
if (sides && layout === "side_columns") {
  if (sides.xy) spec.xy_pad = sides.xy;
  if (sides.generate) spec.generate = sides.generate;
  // The chord map and the notes, only for a host that sends the notes the tool plays.
  if (data.notes === true) {
    spec.chord_map = { label: "Chord map", choose: sides.chord };
    spec.note_roll = { label: "Notes", note: "the last 8 seconds" };
    harmony = { menus: sides.menus, chord: sides.chord };
  }
}
// The pattern's playhead: the slot its first step watches, so the host's display slot moves the grid.
// With rows (decision 169) each row has its own: the grid lights the step of the voice it shows,
// and each voice's button flashes as its own steps play.
const patternHead = pattern && playheads[pattern.controls[0]]
  ? {
      slot: playheads[pattern.controls[0]].slot,
      steps: pattern.controls.length,
      ...(pattern.rows
        ? { rows: pattern.rows.map((row) => (playheads[row.controls[0]] ? playheads[row.controls[0]].slot : null)) }
        : {}),
    }
  : null;
// Under the panel shapes a curve's handles take their unit's colour (decision 165), the unit whose
// column holds the band's frequency, and its name for the link between them; each is named for
// its band (HP, LS, 1, 2, HS, LP: bandLabels), and the curve draws its scales (decision 166).
if (shapesHere && spec.display && spec.display.type === "filter_response" && Array.isArray(spec.display.handles)) {
  const homes = spec.display.handles.map((hd) => placed.find((s) => s.unit && !s.drawer && s.controls.includes(hd.x)) || null);
  const labels = bandLabels(spec.display.handles.map((hd) => hd.type), homes.map((h) => (h ? h.group : null)));
  spec.display = Object.assign({}, spec.display, {
    axes: true,
    handles: spec.display.handles.map((hd, i) => {
      const home = homes[i];
      return Object.assign({}, hd, { label: labels[i] }, home ? { unit: home.group } : {}, home && home.colour ? { colour: home.colour } : {});
    }),
  });
}
// `sections` and `metered` keep a section for every voice, as Edit layout and the counts read
// them; `voices` says they are drawn as one voice section (spec.sections, and drawnSpec's).
return { params, sections: placed, byId, spec, playheads, bypass, meters, meterInfo, metered: meters.length ? metered : placed, prefers, refused, harmony, pattern: patternHead, voices };
}

/**
 * The footer ("Built by <name> with Pangea") as a link to Pangea, so that anyone shown a plugin can
 * find where it was made. The library draws the line as plain text and draws it once for each
 * Pangea.render, so the page puts what it drew inside a link after each drawing. `site` is Pangea's
 * address. `open`, when given, is called in place of following the link: the plugin's web view has
 * no tabs, so its editor hands the address to the system's browser. Without an address that is http
 * or https nothing is linked. Answers the link, or null. To go once the library draws the link itself.
 */
export function linkFooter(root, site, open) {
  const foot = root.querySelector(".pg-foot");
  if (!foot || foot.querySelector("a")) return null;
  if (typeof site !== "string" || !/^https?:\/\/[^\s/]/i.test(site)) return null;
  if (!document.getElementById("pangea-foot-link")) {
    const style = document.createElement("style");
    style.id = "pangea-foot-link";
    // The link is the footer's one child and lays the words out as the footer did, so a long name
    // still shortens with an ellipsis. It is as tall as the footer, to be easy to press, and keeps
    // the footer's ink: only its underline says link.
    style.textContent =
      ".pg-foot a{display:flex;align-items:center;align-self:stretch;min-width:0;color:inherit;text-decoration:none;" +
      "cursor:pointer;border-radius:calc(3*var(--u))}" +
      ".pg-foot a:hover,.pg-foot a:focus-visible{text-decoration:underline;text-underline-offset:calc(3*var(--u))}" +
      ".pg-foot a:focus-visible{outline:calc(2*var(--u)) solid var(--highlight,var(--accent));outline-offset:calc(3*var(--u))}";
    document.head.appendChild(style);
  }
  const link = document.createElement("a");
  link.href = site;
  link.target = "_blank";
  link.rel = "noopener";
  link.append(...foot.childNodes);
  foot.append(link);
  if (typeof open === "function") {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      open();
    });
  }
  return link;
}

/** What each bypass button tells of a press: the `ask` of the latest call for that button. */
const asks = new WeakMap();

/**
 * The header bar's bypass button, handed to the host (decision 74). The library draws the bar with
 * a preset stepper of made-up names, A and B buttons and a bypass button that only fades the panel
 * by itself, and draws it afresh for each Pangea.render. So after each drawing the page takes the
 * stepper and A and B out, since they do nothing, and takes the button over. A press never runs the
 * library's own toggle: it calls `ask` with what was asked for, true to bypass and false to bring
 * the plugin back. The button, the word "Bypassed" beside it and the panel's fade change only here,
 * from `on`, the state the host gave: the host's state is the truth. Call it again when the host's
 * state changes; a drawing it has already trimmed is not trimmed again. Answers the button, or null
 * when the drawing has no header bar, and no fade is left on then. To go once the library has a
 * bypass that a host can drive.
 */
export function hostBypass(root, on, ask) {
  const bar = root.querySelector(".pg-hdr");
  const button = bar ? bar.querySelector(".pg-byp") : null;
  const bypassed = !!button && on === true;
  // The library's stylesheet fades everything but the bar while the root has this class. The root
  // outlives a drawing, so the class is settled here every time, header bar or none.
  root.classList.toggle("is-bypassed", bypassed);
  if (!button) return null;
  if (!document.getElementById("pangea-bypass")) {
    const style = document.createElement("style");
    style.id = "pangea-bypass";
    // The word takes the bar's own type and never wraps or shrinks: the name beside it shortens
    // first. The library strips a button of its focus ring, so the keyboard's focus is drawn here.
    style.textContent =
      ".pg-byp-word{flex:none;white-space:nowrap}" +
      ".pg-byp-word[hidden]{display:none}" +
      ".pg-hdr .pg-byp:focus-visible{outline:calc(2*var(--u)) solid var(--highlight,var(--accent));" +
      "outline-offset:calc(3*var(--u))}";
    document.head.appendChild(style);
  }
  for (const part of [".pg-preset", ".pg-ab"]) {
    const el = bar.querySelector(part);
    if (el) el.remove();
  }
  let word = bar.querySelector(".pg-byp-word");
  if (!word) {
    word = document.createElement("span");
    word.className = "pg-byp-word";
    word.textContent = "Bypassed";
    bar.insertBefore(word, button);
  }
  word.hidden = !bypassed;
  // As the library draws it, the button is lit (is-on) while the plugin is in and dark while it is
  // bypassed. To a screen reader it is a toggle named Bypass, pressed while bypassed.
  button.classList.toggle("is-on", !bypassed);
  button.setAttribute("aria-label", "Bypass");
  button.setAttribute("aria-pressed", bypassed ? "true" : "false");
  if (!asks.has(button)) {
    // On the button itself, so it runs before the press reaches the bar, where the library listens.
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      const tell = asks.get(button);
      if (typeof tell === "function") tell(button.getAttribute("aria-pressed") !== "true");
    });
  }
  asks.set(button, ask);
  return button;
}

/**
 * Lights the controls whose playhead slot shows their place: a MIDI tool's bar, or a Faust
 * plugin's step (decision 89), while its step plays. The library keeps no such state, so the
 * page finds each control's element by its section and label, once, and again whenever the
 * library has drawn it afresh. `show` takes the eight display slots, a negative number or null
 * where a slot shows nothing.
 */
export function playheadLighter(root, panel) {
  if (!document.getElementById("pangea-playhead")) {
    const style = document.createElement("style");
    style.id = "pangea-playhead";
    style.textContent =
      ".pg-ctl.pg-playhead{outline:calc(2*var(--u)) solid var(--highlight,var(--accent));" +
      "outline-offset:calc(3*var(--u));border-radius:calc(6*var(--u))}";
    document.head.appendChild(style);
  }
  const ids = Object.keys(panel.playheads || {});
  let found = null;
  const labelOf = (el) => {
    const lbl = el.querySelector(".pg-lbl");
    const span = lbl && lbl.querySelector("span");
    return ((span || lbl) ? (span || lbl).textContent : "").trim();
  };
  const find = () => {
    found = {};
    const bySection = {}, byLabel = {};
    for (const s of panel.sections)
      for (const id of s.controls) {
        const label = panel.byId[id].label;
        bySection[s.group + "\u0000" + label] = id;
        (byLabel[label] = byLabel[label] || []).push(id);
      }
    root.querySelectorAll(".pg-ctl").forEach((el) => {
      const label = labelOf(el);
      const group = el.closest(".pg-group");
      const title = group && group.querySelector(".pg-g-t") ? group.querySelector(".pg-g-t").textContent.trim() : null;
      let id = title !== null ? bySection[title + "\u0000" + label] : undefined;
      if (!id && byLabel[label] && byLabel[label].length === 1) id = byLabel[label][0];
      if (id && panel.playheads[id]) found[id] = el;
    });
  };
  return {
    /** How many bars have a playhead, and how many of them the page found. */
    count() {
      if (!found) find();
      return { bars: ids.length, found: Object.keys(found).length };
    },
    show(slots) {
      // The pattern's grid lights its own step (pangea.js, setPlay): the slot's value is the
      // step playing, counted from 0, and null rests it.
      if (panel.pattern) {
        const grid = root.querySelector("[data-pattern]");
        const at = (slot) => {
          const v = slots && slot !== null && slot !== undefined ? slots[slot] : null;
          return v !== null && v !== undefined && v >= 0 ? v : null;
        };
        // A pattern of rows (decision 169) takes each voice's step: the grid shows the selected
        // voice's, and each voice's button flashes on a step of its own that is set.
        if (grid && grid.setRows && panel.pattern.rows) grid.setRows(panel.pattern.rows.map(at));
        else if (grid && grid.setPlay) grid.setPlay(at(panel.pattern.slot));
      }
      if (!ids.length) return;
      if (!found || ids.some((id) => found[id] && !found[id].isConnected)) find();
      for (const id of ids) {
        const head = panel.playheads[id];
        const v = slots ? slots[head.slot] : null;
        const lit = v !== null && v !== undefined && v >= 0 && Math.round(v) === head.position;
        if (found[id]) found[id].classList.toggle("pg-playhead", lit);
      }
    },
  };
}

// ---------- the plugin's own meter (decision 76) ----------

/**
 * The marks on the library's VU dial, each as decibels and where along the needle's sweep it is
 * drawn, from 0 at the far left to 1 at the far right. They are not evenly spaced in decibels,
 * so a value is placed between its two neighbours. A test reads the library's file and holds
 * this table to the marks it draws: a library with another dial fails the test, and does not
 * quietly point at the wrong number.
 */
export const VU_MARKS = [[-20, 0], [-10, 0.2], [-7, 0.32], [-5, 0.42], [-3, 0.54], [0, 0.72], [3, 1]];
/**
 * The gain reduction, in decibels, at which the library's gain reduction bar is full: its scale
 * prints 0, 3, 6, 12 and 20 at even steps of the bar. Held to the library's file by the same test.
 */
export const GR_FULL_DB = 20;
/**
 * How far the plain bar's peak line falls each time the bar is set: the library's own step, a
 * part of the bar's whole height. Held to the library's file by the same test.
 */
export const BAR_PEAK_FALL = 0.004;

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * A meter's value, in the meter's own unit, as the 0 to 1 its face is drawn from. `meter` is
 * buildPanel's. The needle goes through the dial's own marks, with a straight line between
 * neighbours, and stops at the first and the last. Gain reduction is decibels over the bar's 20,
 * whichever sign the code reports it with. The plain bar is the value's place in the meter's own
 * range. What is not a number is 0, where a meter rests.
 */
export function meterLevel(meter, value) {
  if (typeof value !== "number" || Number.isNaN(value)) return 0;
  if (meter.face === "vu_needle") {
    for (let i = 0; i < VU_MARKS.length; i += 1) {
      const [db, at] = VU_MARKS[i];
      if (value > db) continue;
      if (i === 0) return at;
      const [below, atBelow] = VU_MARKS[i - 1];
      return atBelow + ((value - below) / (db - below)) * (at - atBelow);
    }
    return VU_MARKS[VU_MARKS.length - 1][1];
  }
  if (meter.face === "gain_reduction") return clamp01(Math.abs(value) / GR_FULL_DB);
  return meter.max > meter.min ? clamp01((value - meter.min) / (meter.max - meter.min)) : 0;
}

/**
 * The driver moves a meter in steps of this many milliseconds, a sixtieth of a second, whatever
 * the screen's own rate. A step is one setting of the library's meter, so the plain bar's peak
 * line, which falls by a fixed part at each setting, falls at one speed on every screen: its
 * whole height in a little over four seconds.
 */
export const METER_STEP_MS = 1000 / 60;
/**
 * How each face follows a value, so that a raw value reads as that kind of meter does: the time
 * in milliseconds in which it covers all but a third or so (1/e) of the way to a higher level
 * (rise) and to a lower one (fall), and 0 for at once.
 *
 * - The needle: 65 both ways, which takes it 99 percent of the way in 300 ms. That is the
 *   movement a VU meter is built to, so a level the code did not smooth still reads as a VU.
 * - Gain reduction: 15 up and 150 down. The bar shows a reduction as it bites and lets go
 *   slowly enough for a short one to be seen.
 * - The plain bar: up at once and 250 down, as a peak meter moves, so a short peak is not missed.
 *
 * A meter falls to rest the same way it falls to any lower level.
 */
export const METER_BALLISTICS = {
  vu_needle: { rise: 65, fall: 65 },
  gain_reduction: { rise: 15, fall: 150 },
  flat_bar: { rise: 0, fall: 250 },
  // A trace takes each value as it comes (decision 134): the line is the values, not a needle.
  trace: { rise: 0, fall: 0 },
  // A status light is on or off at once (decision 160): a lamp that lags would say the wrong thing.
  status_light: { rise: 0, fall: 0 },
};
/** Nearer its value than this part of its travel, a meter is put on the value and stops. */
export const METER_SETTLED = 0.0005;
/** The most steps taken in one animation frame, after a wait such as a hidden tab's: a second. */
const METER_MAX_STEPS = 60;

/**
 * One step of a meter's movement: where a face that is drawn at `shown` is drawn one step later
 * (METER_STEP_MS), on its way to `target`. Both are the face's 0 to 1.
 */
export function meterStep(face, shown, target) {
  const times = METER_BALLISTICS[face] || METER_BALLISTICS.flat_bar;
  const time = target > shown ? times.rise : times.fall;
  const next = time > 0 ? shown + (target - shown) * (1 - Math.exp(-METER_STEP_MS / time)) : target;
  return Math.abs(target - next) < METER_SETTLED ? target : next;
}

/** In place of the library's own animation of a part: nothing. */
const still = () => {};
/** A place on a face that the last drawing's driver answered: 0 to 1, and 0 for anything else. */
const stoodAt = (x) => (typeof x === "number" && x >= 0 && x <= 1 ? x : 0);
/** Each column's place from what the last drawing's driver answered: `n` of them, each 0 to 1. */
const stoodEach = (x, n) => Array.from({ length: n }, (_, k) => stoodAt(Array.isArray(x) ? x[k] : undefined));

/**
 * The plugin's own meters, driven from outside the library (decisions 76 and 88). The library
 * draws a meter for each that the spec lists (drawnSpec), bound to its host: it starts at rest,
 * at the left end of its dial or as an empty bar with its peak line down, and it runs no demo
 * animation. The library's animation of anything else it draws is switched off here all the
 * same, for the whole page, and taken away from each part it animates, so that a frame the
 * library had already asked for moves nothing. From then on each meter moves only when `show` is
 * given its value, a step at a time (meterStep), and stops as soon as it is where the value puts
 * it. With no value it falls to rest and stops there. A stereo meter has two columns, the left's
 * value and the right's, each moving on its own.
 *
 * A drawing is not a change in the sound. A change to the layout draws the panel again while
 * the plugin plays on, and a meter that began each drawing at rest would drop and climb back by
 * itself. So `from`, when given, is what the last drawing's driver answered when it was stopped:
 * where each meter stood, by id. A meter of this drawing that is the same one (the same id, the
 * same face, and stereo or not alike) begins where that one stood, the bar's peak lines too, and
 * goes on towards the values the host last sent. Any other meter, and every meter of the first
 * drawing, begins at rest.
 *
 * `panel` is buildPanel's, and `ctx` is what Pangea.render answered for the drawing: its
 * `meterOf(id)` answers each meter's element. Call `stop` when the drawing goes, before the next.
 * Answers `show` (the host's values by meter id: a number moves a meter's column, anything else
 * rests it), `stop`, and `elements`: the meters drawn, in the order buildPanel answered them.
 * `stop` moves the meters no more and answers where each stood, for the next drawing's `from`, or
 * null when the drawing has none. To go once the library has meters that a host can drive.
 */
export function meterDriver(root, panel, from, ctx) {
  const library = typeof window !== "undefined" ? window.Pangea : null;
  if (library && typeof library.setAnimate === "function") library.setAnimate(false);
  for (const part of [".pg-meter", ".pg-disp", ".pg-steps"])
    for (const el of root.querySelectorAll(part)) if (typeof el.frame === "function") el.frame = still;

  const find = ctx && typeof ctx.meterOf === "function" ? (id) => ctx.meterOf(id) : () => null;
  const before = from && typeof from === "object" ? from : {};
  const driven = [];
  for (const meter of Array.isArray(panel.meters) ? panel.meters : []) {
    const el = find(meter.id);
    if (!el || typeof el.setLevel !== "function") continue;
    const n = meter.stereo ? 2 : 1;
    const d = {
      meter, el, n, bar: meter.face === "flat_bar",
      // A trace (decision 134) is pushed a sample on each of the host's values and cleared with
      // none, by `show`; it never moves by itself, and a new drawing starts it empty.
      trace: meter.face === "trace" && typeof el.push === "function",
      shown: Array(n).fill(0), target: Array(n).fill(0), peak: Array(n).fill(0),
    };
    const was = Object.prototype.hasOwnProperty.call(before, meter.id) ? before[meter.id] : null;
    if (!d.trace && was && typeof was === "object" && was.face === meter.face && was.stereo === meter.stereo) {
      // Where that one stood. The peak lines are put back first, and the bar's own setting then
      // leaves them a step lower, as one more frame would.
      if (d.bar) setMeter(d, stoodEach(was.peak, n));
      d.shown = stoodEach(was.shown, n);
      d.target = stoodEach(was.target, n);
      setMeter(d, d.shown);
    }
    driven.push(d);
  }
  let last = null, waiting = 0, live = true;
  const moving = (d) => !d.trace && d.shown.some((s, k) => s !== d.target[k] || (d.bar && d.peak[k] > s));
  const wake = () => {
    if (!live || waiting) return;
    if (!driven.some(moving)) { last = null; return; }
    waiting = requestAnimationFrame(tick);
  };
  const tick = (now) => {
    waiting = 0;
    if (!live) return;
    // The first frame after a wait takes one step.
    if (last === null) last = now - METER_STEP_MS;
    let steps = Math.round((now - last) / METER_STEP_MS);
    if (steps > METER_MAX_STEPS) { steps = METER_MAX_STEPS; last = now - steps * METER_STEP_MS; }
    for (const d of driven)
      for (let i = 0; i < steps && moving(d); i += 1) {
        d.shown = d.shown.map((s, k) => meterStep(d.meter.face, s, d.target[k]));
        setMeter(d, d.shown);
      }
    last += steps * METER_STEP_MS;
    wake();
  };
  // A meter that goes on from the last drawing's may still be on its way.
  wake();
  return {
    elements: driven.map((d) => d.el),
    /** Where each meter stands now, 0 to 1 for each column, by its id: for the plugin's own checks. */
    levels() {
      const out = {};
      for (const d of driven) out[d.meter.id] = d.shown.slice();
      return out;
    },
    show(values) {
      const sent = values && typeof values === "object" ? values : {};
      for (const d of driven) {
        const given = d.meter.ids.map((id) => (Object.prototype.hasOwnProperty.call(sent, id) ? sent[id] : null));
        d.target = given.map((value) =>
          typeof value === "number" && !Number.isNaN(value) ? meterLevel(d.meter, value) : 0,
        );
        if (d.trace) {
          const value = given[0];
          if (typeof value === "number" && !Number.isNaN(value)) d.el.push(d.target[0]);
          else d.el.rest();
          d.shown = d.target.slice();
        }
      }
      wake();
    },
    stop() {
      live = false;
      if (waiting) cancelAnimationFrame(waiting);
      waiting = 0;
      if (!driven.length) return null;
      const stood = {};
      for (const d of driven)
        stood[d.meter.id] = {
          face: d.meter.face, stereo: d.meter.stereo,
          shown: d.shown.slice(), target: d.target.slice(), peak: d.peak.slice(),
        };
      return stood;
    },
  };
}

/** Sets a driven meter's face, its columns at `levels`, and keeps the bar's peak lines as the library does. */
function setMeter(d, levels) {
  if (d.n === 2) d.el.setLevel(levels[0], levels[1]);
  else d.el.setLevel(levels[0]);
  // The library's own sum for the bar's peak line, kept here to know when the line has landed.
  if (d.bar) d.peak = d.peak.map((p, k) => Math.max(levels[k], p - BAR_PEAK_FALL));
}

/**
 * Draws a panel with the library (Pangea.render), and hands its meters to the host (decisions 76
 * and 82). `panel` is buildPanel's. Meters are asked for here and nowhere else, in the same call
 * that starts their driver: the spec the library is given is drawnSpec's, with every meter in its
 * section, and whatever was drawn, meterDriver stops the library's animation and moves the meters
 * from the host's values only, beginning at rest, or where the last drawing's stood when `from`
 * says they are the same. A page that draws with Pangea.render itself gets no meter, so no page
 * can show one that nothing drives. Answers `ctx`, what Pangea.render answers, and `meter`, the
 * driver: give its `show` the host's values, call its `stop` before the next drawing, and give
 * what that answers to the next drawing as `from`.
 */
export function drawPanel(root, panel, from) {
  const ctx = window.Pangea.render(root, drawnSpec(panel), panel.params);
  return {
    ctx,
    meter: meterDriver(root, panel, from, ctx),
    stage: stageDriver(panel, ctx),
    spectrum: spectrumDriver(root),
  };
}

// ---------- the sound's spectrum behind a filter response (decision 163) ----------

/**
 * How many bands a host sends: points spread evenly along the display's own frequency axis, 20 Hz
 * to 20 kHz on a log scale, the first at 20 Hz and the last at 20 kHz. Each is the mean power, in
 * decibels, of the bins of a Blackman-windowed transform of the plugin's output that fall in its
 * band (a full-scale sine reads about -13.6). The site's bench and the plugin's shell both send
 * that (src/lib/audio/spectrum.ts, shell/platform/PangeaSpectrum.h).
 */
export const SPECTRUM_BANDS = 96;
/** The level drawn at the foot of the display and at its top, after the tilt, in decibels. */
export const SPECTRUM_FLOOR_DB = -90;
export const SPECTRUM_CEILING_DB = -18;
/**
 * Decibels added for each octave above 1 kHz, and taken away below it. Music falls away towards
 * the top by about this much, so with the tilt a full mix lies level across the display, as it does
 * on the analysers people know, and a boost or a cut is seen against a level line.
 */
export const SPECTRUM_TILT_DB = 4.5;
/** How the drawn spectrum follows the sound: quickly up, slowly down, as meterStep's times are. */
export const SPECTRUM_RISE_MS = 40;
export const SPECTRUM_FALL_MS = 240;

/** A host's bands, in decibels, as the heights the display draws: 0 to 1 each, 0 for no number. */
export function spectrumHeights(bands) {
  const n = bands.length;
  const span = Math.log2(1000), low = Math.log2(50);
  return Array.from(bands, (db, i) => {
    if (typeof db !== "number" || Number.isNaN(db)) return 0;
    const octaves = (n > 1 ? i / (n - 1) : 0) * span - low;
    return clamp01((db + SPECTRUM_TILT_DB * octaves - SPECTRUM_FLOOR_DB) / (SPECTRUM_CEILING_DB - SPECTRUM_FLOOR_DB));
  });
}

/**
 * The plugin's own sound behind its EQ or filter curve. A panel with a filter response display
 * shows, behind the curve, the spectrum of what the plugin puts out, and it shows that or nothing
 * (decision 76): the host sends its bands (`show`, SPECTRUM_BANDS decibel values) while the plugin
 * is heard and null while it is not, and the driver draws them through the library's own display
 * (setSpectrum), following the sound quickly up and slowly down, and falling to nothing at rest.
 * Nothing here moves by itself, and a new drawing starts empty.
 *
 * `has` says whether this drawing has such a display, so that a host sends nothing to a panel
 * with none. `levels` answers the heights as drawn, or null at rest, for the checks. Call `stop`
 * before the next drawing.
 */
export function spectrumDriver(root) {
  // The library gives setSpectrum to a filter response display and to no other.
  const displays = root && typeof root.querySelectorAll === "function" ? Array.from(root.querySelectorAll(".pg-disp")) : [];
  const el = displays.find((d) => typeof d.setSpectrum === "function") || null;
  const has = el !== null;
  let shown = null, target = null, last = null, waiting = 0, live = true;
  const step = (s, t) => {
    const next = s + (t - s) * (1 - Math.exp(-METER_STEP_MS / (t > s ? SPECTRUM_RISE_MS : SPECTRUM_FALL_MS)));
    return Math.abs(t - next) < METER_SETTLED ? t : next;
  };
  const moving = () => shown !== null && shown.some((s, k) => s !== target[k]);
  const wake = () => {
    if (!live || waiting) return;
    if (!moving()) { last = null; return; }
    waiting = requestAnimationFrame(tick);
  };
  const tick = (now) => {
    waiting = 0;
    if (!live || shown === null) return;
    if (last === null) last = now - METER_STEP_MS;
    let steps = Math.round((now - last) / METER_STEP_MS);
    if (steps > METER_MAX_STEPS) { steps = METER_MAX_STEPS; last = now - steps * METER_STEP_MS; }
    for (let i = 0; i < steps && moving(); i += 1) shown = shown.map((s, k) => step(s, target[k]));
    last += steps * METER_STEP_MS;
    if (shown.every((s) => s === 0)) {
      // Fallen to rest: nothing is drawn, as before the first sound.
      el.setSpectrum(null);
      shown = null;
      target = null;
      last = null;
      return;
    }
    el.setSpectrum(shown);
    wake();
  };
  return {
    has,
    levels() { return shown ? shown.slice() : null; },
    show(bands) {
      if (!has || !live) return;
      if (Array.isArray(bands) && bands.length > 1) {
        target = spectrumHeights(bands);
        if (shown === null || shown.length !== target.length) shown = target.map(() => 0);
      } else if (shown !== null) target = shown.map(() => 0);
      wake();
    },
    stop() {
      live = false;
      if (waiting) cancelAnimationFrame(waiting);
      waiting = 0;
    },
  };
}

// ---------- the chord map and the notes (docs/felt-look.md) ----------

/** How many seconds of notes the roll shows. */
export const ROLL_SECONDS = 8;
/** How often the chord map reads the notes, in milliseconds. */
export const HARMONY_MS = 250;
/**
 * How many seconds of notes the stage keeps: the twelve the key is read from (harmony.js, keyNow)
 * and one more. Older notes are forgotten as notes arrive and on the chord map's tick, whether
 * or not a roll is drawn, so nothing grows behind a covered window (the review of 19 November).
 */
export const KEEP_SECONDS = 13;

/**
 * Drives a drawing's chord map and notes from the notes its host sends (`notes(events)`, as
 * [on, note, velocity, channel] fours, heard now). The chord and the key are read from them four
 * times a second (./harmony.js), with the tool's own Key, Mode and Chord menus where it has them;
 * the roll is drawn each frame while it has notes to show, and not otherwise. A press on a chord
 * sets the tool's Chord menu to it, where the tool has one, and does nothing where it has none.
 * `quiet()` ends what sounds (the host stopped, or bypassed the tool); `stop()` lets the drawing go.
 * `clock` is the time in seconds. A drawing with neither part answers a driver that does nothing.
 */
export function stageDriver(panel, ctx, clock) {
  const parts = ctx && ctx.parts ? ctx.parts : {};
  const map = parts.chord_map || null, roll = parts.note_roll || null;
  const now = clock || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000);
  if (!map && !roll) return { notes() {}, quiet() {}, stop() {}, book: null, harmony: () => null };
  const book = new NotesBook();
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
  const menus = (panel.harmony && panel.harmony.menus) || {};
  let shown = null, frame = 0, stopped = false;
  // The label a menu shows now. A Chord menu the map sets is read by its first chord, its home,
  // so the ring stays where it is while the player chooses chords on it.
  const chordMenu = panel.harmony && panel.harmony.chord;
  const chosen = (what) => {
    const id = menus[what];
    const p = id ? panel.byId[id] : null;
    if (!p || !p.choices) return null;
    if (what === "chord" && id === chordMenu) return p.choices[0] ?? null;
    const at = Math.round(ctx.n(id) * Math.max(0, p.choices.length - 1));
    return p.choices[at] ?? null;
  };
  const think = () => {
    if (stopped) return;
    const t = now();
    book.prune(t - KEEP_SECONDS);
    shown = harmonyNow(chosen, book, t, shown);
    if (map) map.show(Object.assign({}, shown, { playing: book.notesIn(t - ROLL_SECONDS, t).length > 0 }));
  };
  const draw = () => {
    frame = 0;
    if (stopped || !roll) return;
    const t = now();
    const list = book.notesIn(t - ROLL_SECONDS, t);
    book.prune(t - KEEP_SECONDS);
    roll.draw(list, t, ROLL_SECONDS, (n) => noteName(n, shown && shown.key), "Press Play: the notes appear here");
    if (list.length > 0 && raf) frame = raf(draw);
  };
  const timer = setInterval(think, HARMONY_MS);
  think();
  draw();
  if (map && chordMenu) {
    ctx.onChoose = (degree, state) => {
      const entry = state && Array.isArray(state.ring) ? state.ring.find((r) => r.number === degree) : null;
      const p = panel.byId[chordMenu];
      if (!entry || !p || !p.choices) return;
      const minor = /^[A-G][#b]?m(?!aj)/.test(entry.name);
      const same = p.choices.map((c, i) => ({ c: String(c), i })).filter((x) => parseTonic(x.c) === entry.pitches[0]);
      const pick = same.find((x) => /^\s*[A-Ga-g][#b♯♭]?m(?!aj)/.test(x.c) === minor) || same[0];
      if (pick) ctx.user(chordMenu, p.choices.length > 1 ? pick.i / (p.choices.length - 1) : 0);
    };
  }
  return {
    notes(events) {
      if (stopped || !Array.isArray(events)) return;
      const t = now();
      book.add(events, t);
      book.prune(t - KEEP_SECONDS);
      if (roll && !frame) {
        if (raf) frame = raf(draw);
        else draw();
      }
    },
    quiet() {
      book.endAll(now());
      think();
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      frame = 0;
    },
    book,
    harmony: () => shown,
  };
}

/**
 * The spec drawPanel gives the library: buildPanel's, with the meters when buildPanel answered
 * any. Each is listed in `meters`, bound to the host by its id, and named last in its section's
 * controls, so the library packs it there beside them. A page that draws with Pangea.render itself
 * gives the library `panel.spec`, with no meter.
 */
export function drawnSpec(panel) {
  if (!Array.isArray(panel.meters) || panel.meters.length === 0) return panel.spec;
  return Object.assign({}, panel.spec, {
    // With the voices' sections as one voice section when the panel draws one (decision 215).
    sections: withVoiceSection(panel.metered, panel.voices),
    meters: panel.meters.map((m) => ({ id: m.id, type: m.face, label: m.label, size: m.size, stereo: m.stereo })),
  });
}

// ---------- fitting a planned panel to its pages (decision 79) ----------

/**
 * How many pages a drawing has. The library lays a panel out on pages of a fixed number of grid
 * rows, and when the sections need more than one page it draws a row of tabs, one for each. So a
 * drawing with no tabs is one page, and one with tabs has a page for each tab.
 */
export const pagesIn = (root) => root.querySelectorAll(".pg-tab").length || 1;

/**
 * How many pages the library needs for `spec` and `params`, drawn into an element that is never
 * on the page, so nobody sees it. The library packs a panel by fixed footprints on its own grid,
 * and never measures the screen, so the count is exact and the same wherever the panel is drawn.
 * What the drawing started is let go: the library's watch on its size, and the animation of any
 * part it animates, which is stopped and taken out of the drawing.
 * `library` is the library (Pangea).
 */
export function countPages(library, spec, params) {
  const box = document.createElement("div");
  library.render(box, spec, params);
  const pages = pagesIn(box);
  if (box._ro && typeof box._ro.disconnect === "function") box._ro.disconnect();
  for (const part of [".pg-meter", ".pg-disp", ".pg-steps"])
    for (const el of box.querySelectorAll(part)) {
      if (typeof el.frame === "function") el.frame = still;
      el.remove();
    }
  box.replaceChildren();
  return pages;
}

/** An arrangement with each control's entry changed by `change`, which may drop its size. */
const resized = (arranged, change) => {
  const controls = {};
  const entries = arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  for (const key of Object.keys(entries)) {
    const e = entries[key];
    if (!e || typeof e !== "object") continue;
    const next = Object.assign({}, e);
    const size = change(e.size);
    if (size === "s" || size === "m" || size === "l") next.size = size;
    else delete next.size;
    controls[key] = next;
  }
  return Object.assign({}, arranged, { controls });
};

/**
 * The fit's ladder, tried in order until a drawing needs one page (decision 90). Each step names
 * what it does to the planner's arrangement. Only sizes, the layout family and the hero change:
 * the sections, their order, the labels and what each control is drawn as stay. The merge of
 * sections (MERGE_STEP) comes after the ladder, and only for 24 controls or fewer.
 *
 * - `plan`: the plan as it is.
 * - `medium_small`: every medium control small.
 * - `one_smaller`: as `medium_small`, and every large control medium.
 * - `library_sizes`: no size in the arrangement, so the library chooses each size itself, as it
 *   does for the automatic panel (a size the code marks with [size:s] or [size:l] stays).
 * - `look_family`: as `library_sizes`, with the look's own layout family and no hero named.
 */
export const FIT_STEPS = [
  { step: "plan", make: (a) => a },
  { step: "medium_small", make: (a) => resized(a, (s) => (s === "m" ? "s" : s)) },
  { step: "one_smaller", make: (a) => resized(a, (s) => (s === "m" ? "s" : s === "l" ? "m" : s)) },
  { step: "library_sizes", make: (a) => resized(a, () => null) },
  {
    step: "look_family",
    make: (a) => {
      const next = resized(a, () => null);
      delete next.layout;
      delete next.hero;
      return next;
    },
  },
];

/** `data` with `arrangement` in its ui, or with none when it is null. */
const withArrangement = (data, arrangement) => {
  const ui = Object.assign({}, data.ui || {});
  if (arrangement) ui.arrangement = arrangement;
  else delete ui.arrangement;
  return Object.assign({}, data, { ui });
};

/**
 * The owners' UI guidelines, R1 and R2: what a typical use needs fits in view, and no tabs unless a
 * panel has more than 24 controls, and then at most two pages.
 */
export const ONE_PAGE_CONTROLS = 24;
export const MOST_PAGES = 2;

/** The fit's last step, after the ladder: the smallest sections merged into their neighbours. */
export const MERGE_STEP = "merge_sections";

/**
 * The most pages a planned panel may need (decision 90): one with 24 controls or fewer, two above
 * that (R1 and R2), and never more than `automatic`, the pages of the same plugin's panel with no
 * plan. The fit aims at one page whatever the count: R2 allows tabs above 24 controls, and R1
 * still asks for what a typical use needs to be in view.
 */
export const fitTarget = (controls, automatic) =>
  Math.min(controls <= ONE_PAGE_CONTROLS ? 1 : MOST_PAGES, automatic);

/** The words of a section's name: "Mix and Output" is Mix and Output, "A, B and C" three. */
const namesIn = (name) => name.split(/, | and /).filter((part) => part.length > 0);

/**
 * The name of two sections merged, in panel order: "Filter and Sequencer", or "Input, Drive and
 * Filter" when one was merged before. Longer than a section's name may be (40 characters), it is
 * the name of the section that held more controls, the first of a tie.
 */
export const mergedName = (first, second) => {
  const parts = [...namesIn(first.name), ...namesIn(second.name)];
  const joined =
    parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts.join("");
  if (joined.length > 0 && joined.length <= 40) return joined;
  return second.controls.length > first.controls.length ? second.name : first.name;
};

/**
 * The arrangement with its smallest section merged into a neighbour, or null when it has one
 * section or none. The smallest holds the fewest controls, the first of a tie. It goes into the
 * smaller of its two neighbours, the one before it in a tie, or into its only one. The controls
 * keep their order, and nothing else changes: labels, sizes, what each is drawn as, the family.
 */
export function mergeSmallest(arranged) {
  const sections = Array.isArray(arranged.sections) ? arranged.sections.filter((x) => x && Array.isArray(x.controls)) : [];
  if (sections.length < 2) return null;
  let at = 0;
  sections.forEach((sec, i) => {
    if (sec.controls.length < sections[at].controls.length) at = i;
  });
  const before = at > 0 ? sections[at - 1] : null;
  const after = at < sections.length - 1 ? sections[at + 1] : null;
  const into = !after || (before && before.controls.length <= after.controls.length) ? at - 1 : at + 1;
  const first = sections[Math.min(at, into)];
  const second = sections[Math.max(at, into)];
  const merged = { name: mergedName(first, second), controls: [...first.controls, ...second.controls] };
  const next = sections.slice();
  next.splice(Math.min(at, into), 2, merged);
  return Object.assign({}, arranged, { sections: next });
}

/**
 * buildPanel, and for an arrangement the panel planner made (`madeBy: "planner"`) the fit. The
 * planner chooses sizes and cannot see how the library packs a panel, and in its first live run
 * six of 25 planned panels needed more pages than the same plugin's panel with no plan: a large
 * control is much larger. So a planned panel is fitted to the owners' UI guidelines, R1 and R2
 * (decision 90): what a typical use needs fits in view, and no tabs unless there are more than 24
 * controls, and then at most two. The ladder (FIT_STEPS) is tried in order until a drawing needs
 * one page, and the step with the fewest pages is used, the earliest of those that tie. So a plan
 * that needs one page is drawn as it is, and sizes are made smaller only as far as one page needs.
 *
 * Only when the ladder cannot bring a panel of 24 controls or fewer to one page, one last step
 * (`merge_sections`) merges the smallest section into a neighbour (mergeSmallest), one at a time,
 * from the ladder's best drawing, until one page is enough or one section is left. A merge is
 * kept only when it needs fewer pages than the best drawing before it.
 *
 * `pagesOf(panel)` answers how many pages a panel needs: countPages with the spec the page will
 * draw. A person's arrangement, and a panel with none, is built as it is, with no extra drawing:
 * a person's sizes are never changed (decision 79).
 *
 * Answers `panel`, buildPanel's for the arrangement drawn, and `fit`: null when no fit ran, and
 * otherwise `{ step, pages, target, arrangement }`: the step used, its pages, the most pages the
 * guidelines allow it (fitTarget), and the arrangement drawn, which Edit layout starts from.
 */
export function fitPanel(data, pagesOf) {
  const whole = fitSized(data, pagesOf, false);
  // The voice section (decision 215) only when showing every voice needs a second page at every
  // size the panel may take: then the same fit again with the voice section as one of its steps.
  if (!whole.fit || whole.fit.pages <= 1 || !followingVoices((data.ui && data.ui.arrangement) || {})) return whole;
  const voiced = fitSized(data, pagesOf, true);
  return voiced.fit && voiced.fit.pages < whole.fit.pages ? voiced : whole;
}

/** fitPanel with or without the voice section as a step (`voiceStep`). */
function fitSized(data, pagesOf, voiceStep) {
  const fitted = fitPlanned(data, pagesOf, voiceStep);
  const arranged = data.ui && data.ui.arrangement;
  const planned = panelSizeOf(arranged);
  if (!fitted.fit || !planned) return fitted;
  // A planned size grows only to save a page (decision 143, an owner's choice from pictures of both
  // ways): when the panel needs more than one page at it, each larger size is tried and drawn when
  // it needs fewer pages. A panel that fits on one page at its size with smaller controls keeps
  // its size and the smaller controls. A smaller size is never tried.
  let best = fitted, size = planned;
  for (const larger of PANEL_SIZES.slice(PANEL_SIZES.indexOf(planned) + 1)) {
    if (best.fit.pages <= 1) break;
    const tried = fitPlanned(withArrangement(data, Object.assign({}, arranged, { size: larger })), pagesOf, voiceStep);
    if (tried.fit.pages < best.fit.pages) {
      best = tried;
      size = larger;
    }
  }
  const arrangement = best.fit.arrangement && typeof best.fit.arrangement === "object" ? Object.assign({}, best.fit.arrangement, { size }) : best.fit.arrangement;
  return { panel: best.panel, fit: Object.assign({}, best.fit, { arrangement, size, plannedSize: planned }) };
}

/** fitPanel at the arrangement's own size. */
function fitPlanned(data, pagesOf, voiceStep) {
  const arranged = data.ui && data.ui.arrangement;
  if (!arranged || typeof arranged !== "object" || arranged.madeBy !== "planner") {
    return { panel: buildPanel(data), fit: null };
  }
  // A plan with roles (decision 97) is fitted from the sizes its roles give, whatever the look.
  const entries = arranged.controls && typeof arranged.controls === "object" ? Object.values(arranged.controls) : [];
  const roled = entries.some((e) => e && typeof e === "object" && CONTROL_ROLES.includes(e.role));
  // An arrangement under the model (decision 156) is fitted by the model's fit, which moves
  // sections into the More drawer before it makes anything smaller.
  // Under the panel shapes (decision 164) by fitShapesPanel, which makes controls smaller first
  // and moves a section into More last.
  const fitOnce = (a) =>
    a.model === SHAPES_MODEL
      ? fitShapesPanel(data, a, pagesOf, voiceStep)
      : a.model === HERO_MODEL
        ? fitModelPanel(data, a, pagesOf)
        : fitLookPanel(data, a, pagesOf);
  const order = arranged.model === SHAPES_MODEL ? SHAPES_FIT_ORDER : LOOK_FIT_ORDER;
  if (lookOf(data.ui) || roled || isPanelModel(arranged.model)) {
    const fitted = fitOnce(arranged);
    // The planner's components (docs/panel-planner.md, change 6) never cost a page, nor the
    // sizes of the controls: when its fit needs more than one page, or had to make controls smaller
    // than the plan's (any step after "plan"), the same fit with the code's own components is
    // tried, and drawn when it needs fewer pages, or as many with larger controls (an earlier step
    // of LOOK_FIT_ORDER). So a fader is drawn only where it costs neither.
    if (
      (fitted.fit.pages > 1 || fitted.fit.step !== "plan") &&
      entries.some((e) => e && typeof e === "object" && typeof e.prefer === "string")
    ) {
      const plain = fitOnce(withoutPreferences(arranged));
      const earlier = order.indexOf(plain.fit.step) < order.indexOf(fitted.fit.step);
      if (plain.fit.pages < fitted.fit.pages || (plain.fit.pages === fitted.fit.pages && earlier)) return plain;
    }
    return fitted;
  }
  const automatic = buildPanel(withArrangement(data, null));
  const controls = automatic.sections.reduce((n, s) => n + s.controls.length, 0);
  const target = fitTarget(controls, pagesOf(automatic));
  let best = null;
  for (const { step, make } of FIT_STEPS) {
    const arrangement = make(arranged);
    const panel = buildPanel(withArrangement(data, arrangement));
    const pages = pagesOf(panel);
    if (!best || pages < best.pages) best = { step, pages, panel, arrangement };
    if (pages <= 1) break;
  }
  if (best.pages > 1 && controls <= ONE_PAGE_CONTROLS) {
    let arrangement = best.arrangement;
    for (;;) {
      arrangement = mergeSmallest(arrangement);
      if (!arrangement) break;
      const panel = buildPanel(withArrangement(data, arrangement));
      const pages = pagesOf(panel);
      if (pages < best.pages) best = { step: MERGE_STEP, pages, panel, arrangement };
      if (pages <= 1) break;
    }
  }
  return {
    panel: best.panel,
    fit: { step: best.step, pages: best.pages, target, arrangement: best.arrangement },
  };
}

// ---------- fitting a planned panel with a look (decision 97) ----------

/**
 * The arrangement with the size each control was drawn at written into its entry, for a control
 * whose role chose its size (sizeForRole), so that the fit's steps can make it smaller. `panel` is
 * buildPanel's for `arranged`. A size an entry already has, and a control drawn at the library's
 * own size, stay as they are.
 */
export function withDrawnSizes(arranged, panel) {
  const controls = {};
  const entries = arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  const byKey = {};
  for (const p of panel.params) byKey[p.key] = p;
  for (const key of Object.keys(entries)) {
    const e = entries[key];
    if (!e || typeof e !== "object") continue;
    const next = Object.assign({}, e);
    const p = byKey[key];
    const drawn = p && panel.spec.arrangement[p.id];
    if (!next.size && next.role && drawn && drawn.size) next.size = drawn.size;
    controls[key] = next;
  }
  return Object.assign({}, arranged, { controls });
}

/**
 * The fit's size steps for a planned panel with a look, from the sizes it was drawn at (decision
 * 97): as planned, then every medium control small, then also every large control medium, then
 * every control at the library's own size for the family. Only sizes change.
 */
export const LOOK_SIZE_STEPS = [
  { step: "plan", make: (a) => a },
  { step: "medium_small", make: (a) => resized(a, (s) => (s === "m" ? "s" : s)) },
  { step: "one_smaller", make: (a) => resized(a, (s) => (s === "m" ? "s" : s === "l" ? "m" : s)) },
  {
    step: "library_sizes",
    make: (a, panel) => {
      const family = panel.spec.layout;
      const count = panel.sections.reduce((n, s) => n + s.controls.length, 0);
      const room = (LIBRARY_SIZES[family] || LIBRARY_SIZES.flat_panel)(count);
      const heroId = panel.spec.hero && panel.spec.hero.control;
      const controls = {};
      for (const key of Object.keys(a.controls || {})) {
        const e = Object.assign({}, a.controls[key]);
        const p = panel.params.find((x) => x.key === key);
        if (e.role) e.size = p && p.id === heroId ? SIZE_UP[room] : room;
        controls[key] = e;
      }
      return Object.assign({}, a, { controls });
    },
  },
];

/** The fit's step that moves a stage family's panel to a flat panel (decision 97). */
export const FLAT_STEP = "flat_panel";
/** The fit's step that draws each control as its most compact component (decision 97). */
export const COMPACT_STEP = "compact";
/** The most compact component of each wide one the code or the library may draw. */
const COMPACT = {
  fader: "knob", fader_h: "knob", segmented: "dropdown", stepped_rotary: "dropdown",
  // Decision 155: a pad's compact form is the lit button; a choice's three-way switch, slide switch
  // and button column a dropdown.
  pad: "lit_button", three_way: "dropdown", slide_switch: "dropdown", button_column: "dropdown",
};

/**
 * The arrangement with every control the drawing shows as a wide component given its most compact
 * one, the last of the smaller controls (decision 97): a fader a knob, a segmented choice or a
 * rotary a dropdown, a switch drawn as segmented buttons a plain toggle. Only the planner's
 * controls change, those with a role and no component of their own; a person's never.
 */
export function compactComponents(arranged, panel) {
  const controls = {};
  const entries = arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  const byKey = {};
  for (const p of panel.params) byKey[p.key] = p;
  for (const key of Object.keys(entries)) {
    const e = entries[key];
    if (!e || typeof e !== "object") continue;
    const next = Object.assign({}, e);
    const p = byKey[key];
    if (p && e.role && !e.as) {
      // What the control is drawn as: its arrangement's component, or the library's own for its kind.
      const set = (panel.spec.arrangement[p.id] || {}).as;
      const drawn =
        set ||
        (p.kind === "toggle"
          ? panel.spec.switch_style
          : p.kind === "choice"
            ? libraryChoice(p.choices.length, panel.spec.switch_style, panel.spec.selector_style)
            : null);
      if (p.kind === "toggle" && (drawn === "segmented" || drawn === "slide_switch")) next.as = "toggle";
      // A held button's compact form is the round lit button (decision 153).
      else if (p.kind === "momentary" && drawn === "segmented") next.as = "lit_button";
      else if (drawn && COMPACT[drawn] && drawableAs(p).includes(COMPACT[drawn])) next.as = COMPACT[drawn];
    }
    controls[key] = next;
  }
  return Object.assign({}, arranged, { controls });
}
/** The most controls a section may hold for the fit to merge it into a neighbour. */
export const MERGE_MOST = 2;

/**
 * The arrangement with its smallest section of one or two controls merged into a neighbour, as
 * mergeSmallest merges, or null when no section that small is left beside another.
 */
export function mergeSmallSection(arranged) {
  const sections = Array.isArray(arranged.sections) ? arranged.sections.filter((x) => x && Array.isArray(x.controls)) : [];
  if (sections.length < 2) return null;
  const smallest = Math.min(...sections.map((s) => s.controls.length));
  if (smallest > MERGE_MOST) return null;
  return mergeSmallest(Object.assign({}, arranged, { sections }));
}

/**
 * Tries the size steps on `arranged`, then its smallest drawing with every wide component its most
 * compact one (COMPACT_STEP), and answers `best`, the drawing with the fewest pages (the earliest of
 * a tie, so the largest controls that fit), and `smallest`, the last drawing tried, which the next
 * steps of the fit start from.
 */
const sizeLadder = (data, arranged, pagesOf, step) => {
  const first = buildPanel(withArrangement(data, arranged));
  const sized = withDrawnSizes(arranged, first);
  let best = null;
  let smallest = null;
  for (const s of LOOK_SIZE_STEPS) {
    const arrangement = s.make(sized, first);
    const panel = buildPanel(withArrangement(data, arrangement));
    const pages = pagesOf(panel);
    smallest = { step: step || s.step, pages, panel, arrangement };
    if (!best || pages < best.pages) best = smallest;
    if (pages <= 1) return { best, smallest };
  }
  const arrangement = compactComponents(smallest.arrangement, smallest.panel);
  const panel = buildPanel(withArrangement(data, arrangement));
  const pages = pagesOf(panel);
  smallest = { step: step || COMPACT_STEP, pages, panel, arrangement };
  if (pages < best.pages) best = smallest;
  return { best, smallest };
};

/**
 * The fit of a planned panel with a look (decision 97), in the order the owners' brief of 17 November
 * gives: smaller controls (LOOK_SIZE_STEPS, then COMPACT_STEP); then sections of one or two controls
 * merged into a neighbour, one at a time, whatever the number of controls; then, for a hero_knob or a
 * display_first panel, a flat panel, with the smaller controls again. Each step starts from the
 * smallest drawing before it, and the fit stops at the first drawing that needs one page. Otherwise
 * it keeps the drawing with the fewest pages, the earliest of a tie. The look is never changed, only
 * the sizes, the components, the sections and, last, the family. A panel that still needs more than
 * two pages is kept as the best there is, and its page says so (builder.js and host.js log it).
 */
function fitLookPanel(data, arranged, pagesOf) {
  const automatic = buildPanel(withArrangement(data, null));
  const controls = automatic.sections.reduce((n, s) => n + s.controls.length, 0);
  const target = fitTarget(controls, pagesOf(automatic));
  const done = (best) => ({
    panel: best.panel,
    fit: { step: best.step, pages: best.pages, target, arrangement: best.arrangement },
  });
  const ladder = sizeLadder(data, arranged, pagesOf);
  let best = ladder.best;
  let from = ladder.smallest;
  if (best.pages <= 1) return done(best);
  for (let arrangement = mergeSmallSection(from.arrangement); arrangement; arrangement = mergeSmallSection(arrangement)) {
    const panel = buildPanel(withArrangement(data, arrangement));
    const pages = pagesOf(panel);
    from = { step: MERGE_STEP, pages, panel, arrangement };
    if (pages < best.pages) best = from;
    if (pages <= 1) return done(best);
  }
  if (STAGE_FAMILIES.includes(from.panel.spec.layout)) {
    // The flat panel starts from the merged sections, with each role's own size for the new
    // family: the sizes the steps chose were for the stage family's room.
    const flat = Object.assign({}, resized(from.arrangement, () => null), { layout: "flat_panel" });
    for (const key of Object.keys(flat.controls)) {
      const before = from.arrangement.controls[key];
      if (before && before.size && !before.role) flat.controls[key].size = before.size;
      if (before && before.as && !before.role) flat.controls[key].as = before.as;
      else delete flat.controls[key].as;
    }
    const tried = sizeLadder(data, flat, pagesOf, FLAT_STEP);
    if (tried.best.pages < best.pages) best = tried.best;
  }
  return done(best);
}

// ---------- the hero panel model's fit (decision 156) ----------

/** The fit's step that moved a section of other controls into the More drawer (decision 156). */
export const MORE_STEP = "more";

/** The keys of the note pattern a panel found in the code (decision 174): its notes, rests and ties. */
const noteKeysOf = (panel) => {
  const G = panel && panel.spec && panel.spec.step_grid;
  if (!G || !G.notes) return [];
  return [].concat(G.controls, G.rests || [], G.ties || []).map((id) => panel.byId[id] && panel.byId[id].key).filter(Boolean);
};
/** The keys of a section the panel draws: not the pattern's steps, which the grid draws. */
const drawnKeys = (section, steps) => section.controls.filter((key) => !steps.has(key));
/** Whether every control of a section is other (an entry with no role counts as other). */
const allOther = (section, entries) =>
  section.controls.every((key) => !entries[key] || typeof entries[key] !== "object" || !entries[key].role || entries[key].role === "other");
const sectionsOf = (arranged) => (Array.isArray(arranged.sections) ? arranged.sections.filter((x) => x && Array.isArray(x.controls)) : []);
const entriesOf = (arranged) => (arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {});

/**
 * The arrangement with each section of one or two drawn controls, all of them other, merged into
 * the neighbouring section with fewer drawn controls (the one before it in a tie), as decision
 * 97's fit began to do, repeated until no such section is left. The drawer is never merged, and
 * nothing is merged into it; a section that holds the hero or a main control is never merged
 * away, but may take a small neighbour. `steps` are the keys of the pattern's steps, which no
 * section is counted for.
 */
export function mergeOtherSections(arranged, steps) {
  const entries = entriesOf(arranged);
  let sections = sectionsOf(arranged);
  for (let guard = 0; guard < 64; guard += 1) {
    const flow = sections.map((s, i) => ({ s, i })).filter(({ s }) => !s.drawer);
    if (flow.length < 2) break;
    // A unit (decision 165) is never merged away, nor is anything merged into it.
    const notUnit = (x) => x && !x.s.unit;
    let small = null, into = null;
    for (let k = 0; k < flow.length && !small; k += 1) {
      const { s } = flow[k];
      const n = drawnKeys(s, steps).length;
      if (s.unit || n < 1 || n > MERGE_MOST || !allOther(s, entries)) continue;
      const before = notUnit(flow[k - 1]) ? flow[k - 1] : null;
      const after = notUnit(flow[k + 1]) ? flow[k + 1] : null;
      if (!before && !after) continue;
      small = flow[k];
      into = !after || (before && drawnKeys(before.s, steps).length <= drawnKeys(after.s, steps).length) ? before : after;
    }
    if (!small) break;
    const first = Math.min(small.i, into.i), second = Math.max(small.i, into.i);
    const merged = { name: mergedName(sections[first], sections[second]), controls: [...sections[first].controls, ...sections[second].controls] };
    const next = sections.filter((_, i) => i !== first && i !== second);
    next.splice(first, 0, merged);
    sections = next;
  }
  return Object.assign({}, arranged, { sections });
}

/**
 * The arrangement with its smallest section of other controls (the fewest drawn, the first in a
 * tie) moved into the More drawer, which is made last when there is none; or null when no such
 * section can move: a section that holds the hero or a main control never does, nor one named
 * in `keep` (a section with a meter: the live plan of 26 November 2026 lost its output meters
 * and its gain reduction to the drawer), nor the last section outside the drawer.
 */
export function moveSmallestToMore(arranged, steps, keep) {
  const entries = entriesOf(arranged);
  const sections = sectionsOf(arranged);
  const flow = sections.map((s, i) => ({ s, i })).filter(({ s }) => !s.drawer);
  if (flow.length < 2) return null;
  // A section named in `keep` (one that holds a meter, which the drawer would hide) never moves.
  const movable = flow.filter(
    // A unit (decision 165) is something a player shapes the sound with: never into More.
    ({ s }) => !s.unit && drawnKeys(s, steps).length >= 1 && allOther(s, entries) && !(keep && keep.has(s.name)),
  );
  if (!movable.length) return null;
  let pick = movable[0];
  for (const m of movable) if (drawnKeys(m.s, steps).length < drawnKeys(pick.s, steps).length) pick = m;
  const drawerAt = sections.findIndex((s) => s.drawer);
  const drawer = drawerAt >= 0 ? sections[drawerAt] : { name: MORE_NAME, controls: [], drawer: true };
  const moved = Object.assign({}, drawer, { controls: [...drawer.controls, ...pick.s.controls] });
  const next = sections.filter((_, i) => i !== pick.i && i !== drawerAt);
  next.push(moved);
  return Object.assign({}, arranged, { sections: next });
}

/**
 * The fit of a panel under the model (decision 156): the sections of one or two other controls
 * are merged first, as the model asks; then, while the drawing needs more than one page, the
 * smallest section of other controls is moved into the More drawer, one at a time, before
 * anything is made smaller; then the look's own fit (fitLookPanel) from there. The drawer is
 * never counted: its controls are not in the flow. The hero and the main controls stay in their
 * sections, so they are on the first page whenever the panel is one page.
 */
function fitModelPanel(data, arranged, pagesOf) {
  const pattern = arranged.parts && arranged.parts.pattern;
  const automatic = buildPanel(withArrangement(data, null));
  const steps = new Set(patternStepKeys(pattern).concat(noteKeysOf(automatic)));
  const controls = automatic.sections.reduce((n, s) => n + s.controls.length, 0);
  const target = fitTarget(controls, pagesOf(automatic));
  // The arrangement drawn carries the sizes the model gave (withDrawnSizes), so Edit layout
  // starts from them, as it starts from the look's fit.
  const done = (best) => ({
    panel: best.panel,
    fit: { step: best.step, pages: best.pages, target, arrangement: withDrawnSizes(best.arrangement, best.panel) },
  });
  let arrangement = mergeOtherSections(arranged, steps);
  let panel = buildPanel(withArrangement(data, arrangement));
  let pages = pagesOf(panel);
  let best = { step: "plan", pages, panel, arrangement };
  if (pages <= 1) return done(best);
  // The sections that hold a meter stay on the page.
  const keep = new Set(panel.meters.map((m) => m.section));
  for (let next = moveSmallestToMore(arrangement, steps, keep); next; next = moveSmallestToMore(next, steps, keep)) {
    arrangement = next;
    panel = buildPanel(withArrangement(data, arrangement));
    pages = pagesOf(panel);
    if (pages < best.pages) best = { step: MORE_STEP, pages, panel, arrangement };
    if (pages <= 1) return done(best);
  }
  const rest = fitLookPanel(data, arrangement, pagesOf);
  return rest.fit.pages < best.pages ? rest : done(best);
}

/**
 * The fit of a panel under the panel shapes (decision 164), from what changes least to what hides
 * most: the plan as it is; then smaller controls and compact components (sizeLadder, as the look's
 * fit); then the sections of one or two other controls merged into a neighbour (mergeOtherSections,
 * which never merges away a section with the hero or a main control); and only then, while the
 * drawing still needs more than one page, the smallest section of other controls moved into the
 * More drawer, one at a time, each time with the size steps again, never a section with a meter. Small sections are not merged up front
 * as under the hero model: the planner's sections stand while they fit. It stops at the first
 * drawing that needs one page, or keeps the one with the fewest pages, the earliest of a tie.
 */
function fitShapesPanel(data, arranged, pagesOf, voiceStep) {
  const pattern = arranged.parts && arranged.parts.pattern;
  const automatic = buildPanel(withArrangement(data, null));
  const steps = new Set(patternStepKeys(pattern).concat(noteKeysOf(automatic)));
  const controls = automatic.sections.reduce((n, s) => n + s.controls.length, 0);
  const target = fitTarget(controls, pagesOf(automatic));
  const done = (best) => ({
    panel: best.panel,
    fit: { step: best.step, pages: best.pages, target, arrangement: withDrawnSizes(best.arrangement, best.panel) },
  });
  const ladder = sizeLadder(data, arranged, pagesOf);
  let best = ladder.best;
  let from = ladder.smallest;
  if (best.pages <= 1) return done(best);
  // The voice section (decision 215), only now that every voice in view needs a second page, only
  // when fitPanel asks for it (`voiceStep`: no size of the panel fits every voice on one page), and
  // only where the plan does not say which it wants: the voices' sections drawn as one, with the
  // size steps again from the plan's own sizes, so the controls are the largest that fit. Kept
  // when it needs fewer pages; the steps after it then start from it.
  const voiced = voiceStep ? followingVoices(arranged) : null;
  if (voiced) {
    const tried = sizeLadder(data, voiced, pagesOf, VOICE_STEP);
    if (tried.best.panel.voices && tried.best.pages < best.pages) {
      best = tried.best;
      from = tried.smallest;
      arranged = voiced;
      if (best.pages <= 1) return done(best);
    }
  }
  const merged = mergeOtherSections(from.arrangement, steps);
  if (sectionsOf(merged).length < sectionsOf(from.arrangement).length) {
    const panel = buildPanel(withArrangement(data, merged));
    from = { step: MERGE_STEP, pages: pagesOf(panel), panel, arrangement: merged };
    if (from.pages < best.pages) best = from;
    if (from.pages <= 1) return done(best);
  }
  // Only now does the smallest section of other controls go into More, one at a time, each time
  // with the size steps again from the plan's own sizes, so the controls left on the page are
  // the largest that fit. The sections that hold a meter stay.
  const keep = new Set(from.panel.meters.map((m) => m.section));
  const base = Object.assign({}, arranged, { sections: sectionsOf(from.arrangement) });
  for (let next = moveSmallestToMore(base, steps, keep); next; next = moveSmallestToMore(next, steps, keep)) {
    const tried = sizeLadder(data, next, pagesOf, MORE_STEP).best;
    if (tried.pages < best.pages) best = tried;
    if (tried.pages <= 1) return done(best);
  }
  return done(best);
}

/**
 * The arrangement with its pattern's voices following the voice selector, or null when it has no
 * pattern of rows or already says which it wants (`parts.pattern.voices`).
 */
export function followingVoices(arranged) {
  const pattern = arranged.parts && arranged.parts.pattern;
  if (!pattern || typeof pattern !== "object" || !Array.isArray(pattern.rows) || pattern.rows.length < 2) return null;
  if (VOICE_CHOICES.includes(pattern.voices)) return null;
  return Object.assign({}, arranged, { parts: Object.assign({}, arranged.parts, { pattern: Object.assign({}, pattern, { voices: "follow" }) }) });
}

/** The steps of the panel shapes' fit (decision 164), in its order: More after everything that hides nothing. */
export const SHAPES_FIT_ORDER = ["plan", "medium_small", "one_smaller", "library_sizes", "compact", VOICE_STEP, "merge_sections", MORE_STEP];

/**
 * The steps of a planned panel's fit with a look, from the plan's own sizes to the most it changes:
 * sections moved into the More drawer (the model's fit), smaller controls, compact components,
 * merged sections, a flat panel (fitLookPanel).
 */
export const LOOK_FIT_ORDER = ["plan", MORE_STEP, "medium_small", "one_smaller", "library_sizes", "compact", "merge_sections", "flat_panel"];

/** The arrangement with no component the planner preferred (change 6): the code chooses each. */
export function withoutPreferences(arranged) {
  const controls = {};
  const entries = arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  for (const key of Object.keys(entries)) {
    const e = entries[key];
    if (!e || typeof e !== "object") continue;
    const { prefer: _prefer, ...rest } = e;
    controls[key] = rest;
  }
  return Object.assign({}, arranged, { controls });
}

// ---------- what was drawn (docs/panel-planner.md, change 7) ----------

/** The most fallbacks a drawing lists; any more are counted (`moreFallbacks`). */
export const DRAWN_FALLBACKS_MOST = 128;

/**
 * What the library draws a control as, by its own rules (pangea.js: `pick`, then `ctx.ctl`, which
 * draws a segmented, dropdown or rotary control of the wrong kind as a knob or a toggle), in the
 * library's names, with a vertical fader as "fader". A test holds this to pangea.js.
 */
// The kinds each of decision 155's components draws; the library draws anything else as its kind's
// plain component (pangea.js, ONLY and canDraw).
const LIBRARY_ONLY = {
  push_button: ["momentary"], spring_switch: ["momentary"], pad: ["momentary"],
  three_way: ["choice"], slide_switch: ["toggle", "choice"], button_column: ["choice"],
};
const libraryDraws = (type, p) => {
  // A range slider draws a pair the page joined (decision 160).
  if (type === "range_slider") return !!p.range;
  const kinds = LIBRARY_ONLY[type];
  if (!kinds) return true;
  if (!kinds.includes(p.kind)) return false;
  if (p.kind !== "choice") return true;
  const range = CHOICES_FOR[type], n = (p.choices || []).length;
  return n >= range[0] && n <= range[1];
};

export function drawnComponent(p, spec) {
  const a = (spec.arrangement || {})[p.id] || {};
  const S = Object.assign({ switch_style: "toggle", selector_style: "dropdown" }, spec);
  let type;
  if (a.as) type = a.as;
  // A tempo group is drawn as a knob with a Sync pill (decision 141, ctx.ctl in pangea.js).
  else if (p.tempo) type = "knob";
  else if (p.kind === "momentary") type = "lit_button";
  else if (p.kind === "toggle") type = S.switch_style === "segmented" ? "segmented" : S.switch_style;
  else if (p.kind === "choice")
    type = S.switch_style === "segmented" && p.choices.length <= 4 ? "segmented" : S.selector_style === "tempo_sync" ? "dropdown" : S.selector_style;
  else if (p.kind === "stepped") type = S.selector_style === "number_box" ? "number_box" : "knob";
  else type = "knob";
  if (type === "segmented" && p.kind !== "toggle" && p.kind !== "choice" && p.kind !== "momentary") type = "knob";
  if ((type === "dropdown" || type === "stepped_rotary") && p.kind !== "choice") type = p.kind === "toggle" ? "toggle" : "knob";
  // Decision 155's components draw only their kinds and counts (pangea.js, canDraw).
  if (!libraryDraws(type, p)) type = p.kind === "toggle" ? "toggle" : p.kind === "momentary" ? "lit_button" : p.kind === "choice" ? "dropdown" : "knob";
  return type === "fader_v" ? "fader" : type;
}

/**
 * What a drawing shows, for the site to keep with the version so that the variety of panels can
 * be measured (docs/panel-planner.md, change 7): the family, the pages, how many controls
 * each component and each size drew, the display, and each component the planner preferred
 * (`arranged`, the arrangement as stored) that was drawn otherwise, with why: "kind", "names" or
 * "layout" when the code could not draw it (plannedComponent), "stage" for the hero of a stage,
 * and "fit" when the fit drew a more compact one so that the panel needs fewer pages; and, when
 * the fit ran (`fit`), its step and the pages it aimed at. The hero of
 * a hero_knob panel is a knob and of a display_first panel a fader, both large, as the library
 * draws them.
 */
export function drawnOf(panel, arranged, pages, fit) {
  const S = panel.spec;
  const family = S.layout;
  const ids = panel.sections.flatMap((s) => s.controls).filter((id) => panel.byId[id]);
  let hero = S.hero && S.hero.control;
  if (family === "hero_knob" && !hero) hero = ids[0];
  const room = (LIBRARY_SIZES[family] || LIBRARY_SIZES.flat_panel)(family === "hero_knob" ? ids.length - 1 : ids.length);
  const components = {}, sizes = {}, fallbacks = [];
  const entries = arranged && typeof arranged === "object" && arranged.controls && typeof arranged.controls === "object" ? arranged.controls : {};
  for (const id of ids) {
    const p = panel.byId[id];
    const staged = id === hero && STAGE_FAMILIES.includes(family);
    const as = staged ? (family === "hero_knob" ? "knob" : "fader") : drawnComponent(p, S);
    const a = (S.arrangement || {})[id] || {};
    const size = staged ? "l" : a.size || ((family === "flat_panel" || family === "hardware_unit") && id === hero ? SIZE_UP[room] : room);
    components[as] = (components[as] || 0) + 1;
    sizes[size] = (sizes[size] || 0) + 1;
    const e = entries[p.key];
    const wanted = e && typeof e === "object" && typeof e.prefer === "string" ? e.prefer : null;
    if (wanted && wanted !== as) {
      const why = staged ? "stage" : (panel.refused && panel.refused[id]) || "fit";
      fallbacks.push({ key: p.key, wanted, drawn: as, why });
    }
  }
  return {
    family,
    pages,
    step: fit ? fit.step : null,
    target: fit ? fit.target : null,
    controls: ids.length,
    components,
    sizes,
    display: S.display ? S.display.type : null,
    pattern: S.step_grid && S.step_grid.controls ? S.step_grid.controls.length : null,
    heroTrace: !!S.hero_trace,
    // The size drawn and the size planned (decision 143); null for a panel with no size.
    size: Object.keys(CANVAS).find((k) => CANVAS[k] === S.canvas) || null,
    plannedSize: fit && fit.plannedSize ? fit.plannedSize : null,
    // The model (decision 156), and how many controls its More drawer holds.
    model: isPanelModel(S.model) ? S.model : null,
    drawer: panel.sections.filter((s) => s.drawer).reduce((n, s) => n + s.controls.filter((id) => panel.byId[id]).length, 0),
    // At most DRAWN_FALLBACKS_MOST are listed; the rest are counted (decision 109).
    fallbacks: fallbacks.slice(0, DRAWN_FALLBACKS_MOST),
    moreFallbacks: Math.max(0, fallbacks.length - DRAWN_FALLBACKS_MOST),
  };
}

/** A control's real value as the library's 0 to 1. */
export const toN = (p, v) => {
  if (p.values) return p.values.length > 1 ? Math.max(0, p.values.indexOf(v)) / (p.values.length - 1) : 0;
  const lo = p.min, hi = p.max;
  if (p.scale === "log") return Math.log(v / lo) / Math.log(hi / lo);
  return hi > lo ? (v - lo) / (hi - lo) : 0;
};
