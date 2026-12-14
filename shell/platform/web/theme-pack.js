// A theme pack (decision 212): a theme that has drawing of its own, as data. One JSON file holds
// what such a theme adds to the component library: its material (the name and the two numbers the
// library shifts the faceplate by), its font pair, the font faces it needs from files the library
// already has, and the rules that draw it. The library takes a pack with Pangea.registerTheme
// (pangea.js), through registerThemePack (mapping.js), so a new theme is a file and not a new
// copy of the library.
//
// A pack ends in the page of a member's plugin, so it is checked like a plugin's code is, here,
// before anything of it is used. The check is text only: no DOM, no network, the same in the
// page, in the site's tests and in Node. What it holds a pack to:
//   - rules and fonts only: no script, no markup, nothing but the fields below;
//   - every rule starts at the theme's own material, `.pg[data-material=<id>]`, and goes down
//     from there (never sideways to what stands after the panel), so a pack cannot change another
//     theme or the page;
//   - at-rules: only `@keyframes pg-<id>-…`, and `@media` and `@supports` around rules that keep
//     the rule above. No @import, no @font-face (faces are data, below), nothing else;
//   - nothing from the network: no url() but an SVG picture written into the rule itself
//     (`url("data:image/svg+xml,…")`), and that picture holds no script, no link out of itself
//     and no picture from anywhere else;
//   - no backslash (a CSS escape can spell anything), no `<`, no image-set(), no expression();
//   - a size limit.

export const THEME_PACK_V = 1;
/** The most a pack's rules may weigh, in characters. Hyperspace's are about 78,000. */
export const THEME_PACK_CSS_MOST = 300_000;
export const THEME_PACK_ID = /^[a-z][a-z0-9_]{1,31}$/;

const GROUPS = ["grotesk", "condensed", "serif", "mono", "display"];
const CASES = ["uppercase", "lowercase", "none"];
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ]{0,39}$/;
const FONT_FILE = /^[A-Za-z0-9][A-Za-z0-9_.,[\]-]{0,79}\.woff2$/;
const TRACKING = /^-?(?:\d{1,2})?(?:\.\d{1,3})?em$/;
const RANGE = /^[U+0-9A-Fa-f?, -]{1,600}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 '&.-]{0,39}$/;
const FIELDS = ["v", "id", "name", "version", "material", "font", "faces", "css"];
const FONT_FIELDS = ["group", "title", "ui", "titleWeight", "labelWeight", "labelCase", "labelTracking", "size", "titleCase", "titleTracking", "files"];
const FACE_FIELDS = ["family", "weight", "file", "range"];
/** The two addresses an SVG picture may name: its own namespaces, which load nothing. */
const SVG_NAMESPACES = ["http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink"];

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const only = (o, fields, what, out) => {
  for (const k of Object.keys(o)) if (!fields.includes(k)) out.push(what + " has a field the pack format does not know: " + k);
};
const weight = (w) => Number.isInteger(w) && w >= 100 && w <= 900;

/** A rule's selectors, split at the commas that stand outside brackets, parentheses and strings. */
function splitTop(text, at) {
  const parts = [];
  let depth = 0, quote = "", from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === at && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  parts.push(text.slice(from));
  return parts;
}

/** Whether one selector starts at the theme's material and goes only down from it. */
function selectorHolds(selector, root) {
  const s = selector.trim();
  if (!s.startsWith(root)) return false;
  // What follows on the same element, up to the first step to another element.
  let depth = 0, i = root.length;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (c === " " || c === ">" || c === "+" || c === "~")) break;
  }
  // The root's own name must end there: `.pg[data-material=x]y` is another selector.
  const same = s.slice(root.length, i);
  if (same && !/^[.:[]/.test(same)) return false;
  // A step sideways from the panel's own element reaches what stands after the panel.
  const step = /^\s*([>+~]?)/.exec(s.slice(i));
  return !(step && (step[1] === "+" || step[1] === "~"));
}

/** The problems of an SVG picture written into a rule, percent signs and all. */
function pictureProblems(body) {
  // A picture whose percent signs do not decode cannot be read as the browser will read it.
  let text;
  try { text = decodeURIComponent(body); } catch (_) { return ["a picture in the rules is not written as an address is"]; }
  text = text.toLowerCase();
  const out = [];
  for (const bad of ["<script", "<foreignobject", "<image", "<a ", "<a>", "<iframe", "<style", "@import", "javascript:", "data:", "<!entity", "<!doctype"]) {
    if (text.includes(bad)) out.push("a picture in the rules holds " + bad.trim());
  }
  if (/\bon[a-z]+\s*=/.test(text)) out.push("a picture in the rules holds an event handler");
  // A shape may be used again by its own name (`<use href='#name'>`), and by nothing else.
  if (/href\s*=\s*(?:['"](?!#)|[^'"#\s])/.test(text)) out.push("a picture in the rules links outside itself");
  if (/url\(\s*(?:['"](?!#)|[^'"#\s])/.test(text)) out.push("a picture in the rules points outside itself with url()");
  let rest = text;
  for (const ns of SVG_NAMESPACES) rest = rest.split(ns).join("");
  if (/[a-z][a-z0-9+.-]*:\/\//.test(rest) || rest.includes("//")) out.push("a picture in the rules names an address");
  return out;
}

/** The problems of a pack's rules: an empty list for rules a page may take. */
export function themeCssProblems(css, id) {
  const out = [];
  if (typeof css !== "string" || !css.trim()) return ["the pack has no rules"];
  if (css.length > THEME_PACK_CSS_MOST) return ["the rules are longer than " + THEME_PACK_CSS_MOST + " characters"];
  const root = ".pg[data-material=" + id + "]";

  // Comments go first; one that never ends would hide the rest.
  let text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  if (text.includes("/*")) return ["a comment in the rules never ends"];

  // The pictures: each is judged, then taken out, so that what is left has no url() at all.
  text = text.replace(/url\(\s*"data:image\/svg\+xml,([^"]*)"\s*\)/g, (_, body) => {
    out.push(...pictureProblems(body));
    return "none";
  });
  const lower = text.toLowerCase();
  if (lower.includes("\\")) out.push("the rules hold a backslash");
  if (lower.includes("<")) out.push("the rules hold markup");
  for (const bad of ["url(", "image-set(", "expression(", "-moz-binding", "behavior:", "javascript:", "src("]) {
    if (lower.includes(bad)) out.push("the rules hold " + bad);
  }
  if (/[a-z][a-z0-9+.-]*:\/\//.test(lower)) out.push("the rules name an address");
  if (out.length) return [...new Set(out)];

  // The rules, one after another. A block's own text is declarations (or, for @media and
  // @supports, more rules), read with strings and nested braces kept whole.
  const walk = (block, where) => {
    let i = 0;
    while (i < block.length) {
      let quote = "", j = i;
      for (; j < block.length; j++) {
        const c = block[j];
        if (quote) { if (c === quote) quote = ""; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === "{" || c === "}" || c === ";") break;
      }
      const head = block.slice(i, j).trim();
      if (j >= block.length) {
        if (head) out.push("the rules end in the middle of a rule" + where);
        return;
      }
      if (block[j] !== "{") { out.push("the rules hold a stray " + block[j] + where); return; }
      // The matching closing brace.
      let depth = 1, k = j + 1;
      quote = "";
      for (; k < block.length && depth > 0; k++) {
        const c = block[k];
        if (quote) { if (c === quote) quote = ""; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === "{") depth++;
        else if (c === "}") depth--;
      }
      if (depth > 0) { out.push("a rule is never closed" + where); return; }
      const body = block.slice(j + 1, k - 1);
      if (head.startsWith("@")) {
        const at = /^@([a-z-]+)\s*(.*)$/i.exec(head);
        const kind = at ? at[1].toLowerCase() : "";
        if (kind === "keyframes") {
          if (!new RegExp("^pg-" + id + "-[a-z0-9-]+$").test(at[2].trim())) out.push("a @keyframes is not named pg-" + id + "-…: " + at[2].trim().slice(0, 40));
          if (!/^[\s0-9.%,a-z]*$/i.test(body.replace(/\{[^{}]*\}/g, " "))) out.push("a @keyframes holds more than its steps");
        } else if (kind === "media" || kind === "supports") walk(body, where || " (inside @" + kind + ")");
        else out.push("the rules hold @" + (kind || head.slice(1, 20)));
      } else {
        if (!head) out.push("a rule has no selector" + where);
        for (const selector of splitTop(head, ",")) {
          if (!selectorHolds(selector, root)) out.push("a rule does not start at " + root + " and go down from it: " + selector.trim().slice(0, 80));
        }
        if (body.includes("{")) out.push("a rule holds a rule inside it: " + head.slice(0, 80));
      }
      i = k;
    }
  };
  walk(text, "");
  return [...new Set(out)];
}

/** The problems of a pack: an empty list for a pack a page may register. */
export function themePackProblems(pack) {
  const out = [];
  if (!isObject(pack)) return ["the pack is not an object"];
  only(pack, FIELDS, "the pack", out);
  if (pack.v !== THEME_PACK_V) out.push("the pack's format is not version " + THEME_PACK_V);
  if (typeof pack.id !== "string" || !THEME_PACK_ID.test(pack.id)) return [...out, "the pack's id is not a plain lower case name"];
  if (typeof pack.name !== "string" || !NAME.test(pack.name)) out.push("the pack's name is not a plain name");
  if (!Number.isInteger(pack.version) || pack.version < 1) out.push("the pack's version is not a whole number from 1");

  const m = pack.material;
  if (!isObject(m) || !Array.isArray(m.shift) || m.shift.length !== 2 || !m.shift.every((n) => typeof n === "number" && n >= 0 && n <= 0.5)) {
    out.push("the material's shift is not two numbers from 0 to 0.5");
  } else only(m, ["shift"], "the material", out);

  const f = pack.font;
  if (!isObject(f)) out.push("the pack has no font pair");
  else {
    only(f, FONT_FIELDS, "the font pair", out);
    if (!GROUPS.includes(f.group)) out.push("the font pair's group is not one the library has");
    if (typeof f.title !== "string" || !FAMILY.test(f.title) || typeof f.ui !== "string" || !FAMILY.test(f.ui)) out.push("a font family is not a plain name");
    if (!weight(f.titleWeight) || !weight(f.labelWeight)) out.push("a font weight is not a whole number from 100 to 900");
    if (!CASES.includes(f.labelCase) || !CASES.includes(f.titleCase)) out.push("a case is not uppercase, lowercase or none");
    if (typeof f.labelTracking !== "string" || !TRACKING.test(f.labelTracking) || typeof f.titleTracking !== "string" || !TRACKING.test(f.titleTracking)) out.push("a tracking is not a length in em");
    if (typeof f.size !== "number" || f.size < 0.8 || f.size > 1.3) out.push("the font size factor is not from 0.8 to 1.3");
    if (!Array.isArray(f.files) || !f.files.length || f.files.length > 4 || !f.files.every((n) => typeof n === "string" && FONT_FILE.test(n))) out.push("the font pair's files are not one to four plain .woff2 names");
  }

  const faces = pack.faces === undefined ? [] : pack.faces;
  if (!Array.isArray(faces) || faces.length > 16) out.push("the faces are not a list of at most 16");
  else {
    for (const a of faces) {
      if (!isObject(a)) { out.push("a face is not an object"); continue; }
      only(a, FACE_FIELDS, "a face", out);
      if (typeof a.family !== "string" || !FAMILY.test(a.family)) out.push("a face's family is not a plain name");
      if (!weight(a.weight)) out.push("a face's weight is not a whole number from 100 to 900");
      if (typeof a.file !== "string" || !FONT_FILE.test(a.file)) out.push("a face's file is not a plain .woff2 name");
      if (a.range !== undefined && (typeof a.range !== "string" || !RANGE.test(a.range))) out.push("a face's range is not a unicode range");
    }
  }

  out.push(...themeCssProblems(pack.css, pack.id));
  return [...new Set(out)];
}
