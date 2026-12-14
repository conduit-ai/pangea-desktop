//! Theme packs (decisions 212 and 213). A theme with drawing of its own is a pack: one JSON
//! object with its material, its font pair, the font faces it needs and the rules that draw it.
//! The site sends a version with the packs its look names; the app checks each here before it
//! writes them beside `ui.json` as `themes.json`, a JSON list, which the shell copies into the
//! module and the plugin hands to its page.
//!
//! A pack ends in the page of the member's plugin, so it is held to the same rules as the page
//! holds it to: this file is `shell/platform/web/theme-pack.js` again, rule for rule, and the
//! two are held together by one list of cases (`shell/tools/fixtures/theme-packs/cases.json`).
//! Rules and fonts only; every rule starts at the theme's own material and goes down from it;
//! no at-rule but `@keyframes pg-<id>-…`, `@media` and `@supports`; nothing from the network;
//! no backslash, no markup; a size limit.

use crate::safety::Violation;
use serde_json::Value;
use std::path::Path;

/// The most a pack's rules may weigh, in UTF-16 units, as the page counts them.
pub const CSS_MOST: usize = 300_000;
/// A version's look names a material and a font pair, so at most two packs.
pub const PACKS_MOST: usize = 2;
/// The most `themes.json` may weigh on disk.
pub const FILE_MAX_BYTES: usize = 2 * 1024 * 1024;
pub const FILE_NAME: &str = "themes.json";

const FIELDS: &[&str] = &["v", "id", "name", "version", "material", "font", "faces", "css"];
const FONT_FIELDS: &[&str] = &[
    "group", "title", "ui", "titleWeight", "labelWeight", "labelCase", "labelTracking", "size", "titleCase",
    "titleTracking", "files",
];
const FACE_FIELDS: &[&str] = &["family", "weight", "file", "range"];
const GROUPS: &[&str] = &["grotesk", "condensed", "serif", "mono", "display"];
const CASES: &[&str] = &["uppercase", "lowercase", "none"];
const SVG_NAMESPACES: &[&str] = &["http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink"];
const PICTURE_OPEN: &str = "\"data:image/svg+xml,";

fn violation(reason: String) -> Violation {
    Violation { file: FILE_NAME.into(), line: 0, reason }
}

/// What JavaScript's `\s` matches.
fn is_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{FEFF}'
}
fn trim(s: &str) -> &str {
    s.trim_matches(is_space)
}
fn alnum(c: char) -> bool {
    c.is_ascii_alphanumeric()
}

fn is_id(s: &str) -> bool {
    let mut c = s.chars();
    let n = s.chars().count();
    (2..=32).contains(&n)
        && c.next().is_some_and(|f| f.is_ascii_lowercase())
        && c.all(|x| x.is_ascii_lowercase() || x.is_ascii_digit() || x == '_')
}
fn first_then(s: &str, most_after: usize, rest: impl Fn(char) -> bool) -> bool {
    let mut c = s.chars();
    c.next().is_some_and(alnum) && s.chars().count() <= most_after + 1 && c.all(rest)
}
fn is_family(s: &str) -> bool {
    first_then(s, 39, |c| alnum(c) || c == ' ')
}
fn is_name(s: &str) -> bool {
    first_then(s, 39, |c| alnum(c) || " '&.-".contains(c))
}
fn is_font_file(s: &str) -> bool {
    match s.strip_suffix(".woff2") {
        Some(stem) => first_then(stem, 79, |c| alnum(c) || "_.,[]-".contains(c)),
        None => false,
    }
}
/// `-?(\d{1,2})?(\.\d{1,3})?em`
fn is_tracking(s: &str) -> bool {
    let Some(n) = s.strip_suffix("em") else { return false };
    let n = n.strip_prefix('-').unwrap_or(n);
    let (whole, frac) = match n.split_once('.') {
        Some((w, f)) => (w, Some(f)),
        None => (n, None),
    };
    let digits = |t: &str, most: usize| t.len() <= most && t.chars().all(|c| c.is_ascii_digit());
    digits(whole, 2) && frac.is_none_or(|f| !f.is_empty() && digits(f, 3))
}
fn is_range(s: &str) -> bool {
    let n = s.chars().count();
    (1..=600).contains(&n) && s.chars().all(|c| c.is_ascii_hexdigit() || "U+?, -".contains(c))
}
fn whole(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|n| n.fract() == 0.0)
}
fn is_weight(v: Option<&Value>) -> bool {
    whole(v).is_some_and(|n| (100.0..=900.0).contains(&n))
}
fn text<'a>(o: &'a serde_json::Map<String, Value>, key: &str) -> Option<&'a str> {
    o.get(key).and_then(Value::as_str)
}
fn only(o: &serde_json::Map<String, Value>, fields: &[&str], what: &str, out: &mut Vec<String>) {
    for k in o.keys() {
        if !fields.contains(&k.as_str()) {
            out.push(format!("{what} has a field the pack format does not know: {k}"));
        }
    }
}

/// A rule's selectors, split at the commas outside brackets, parentheses and strings.
fn split_top(text: &[char], at: char) -> Vec<Vec<char>> {
    let mut parts = Vec::new();
    let (mut depth, mut quote, mut from) = (0i32, None::<char>, 0usize);
    for (i, &c) in text.iter().enumerate() {
        if let Some(q) = quote {
            if c == q {
                quote = None;
            }
            continue;
        }
        match c {
            '"' | '\'' => quote = Some(c),
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            _ if c == at && depth == 0 => {
                parts.push(text[from..i].to_vec());
                from = i + 1;
            }
            _ => {}
        }
    }
    parts.push(text[from..].to_vec());
    parts
}

/// Whether one selector starts at the theme's material and goes only down from it.
fn selector_holds(selector: &[char], root: &str) -> bool {
    let s: String = selector.iter().collect();
    let s: Vec<char> = trim(&s).chars().collect();
    let root: Vec<char> = root.chars().collect();
    if s.len() < root.len() || s[..root.len()] != root[..] {
        return false;
    }
    let (mut depth, mut i) = (0i32, root.len());
    while i < s.len() {
        let c = s[i];
        if c == '(' || c == '[' {
            depth += 1;
        } else if c == ')' || c == ']' {
            depth -= 1;
        } else if depth == 0 && (c == ' ' || c == '>' || c == '+' || c == '~') {
            break;
        }
        i += 1;
    }
    // The root's own name must end there: `.pg[data-material=x]y` is another selector.
    if i > root.len() && !matches!(s[root.len()], '.' | ':' | '[') {
        return false;
    }
    // A step sideways from the panel's own element reaches what stands after the panel.
    let mut j = i;
    while j < s.len() && is_space(s[j]) {
        j += 1;
    }
    !(j < s.len() && (s[j] == '+' || s[j] == '~'))
}

/// `decodeURIComponent`: `None` where JavaScript throws.
fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = b.get(i + 1..i + 3)?;
            let hex = std::str::from_utf8(hex).ok()?;
            if !hex.bytes().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Whether the text holds `[a-z][a-z0-9+.-]*://`.
fn names_address(lower: &[char]) -> bool {
    let scheme = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || "+.-".contains(c);
    let mut i = 0;
    while i + 2 < lower.len() {
        if lower[i] == ':' && lower[i + 1] == '/' && lower[i + 2] == '/' {
            let mut j = i;
            while j > 0 && scheme(lower[j - 1]) {
                j -= 1;
                if lower[j].is_ascii_lowercase() {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

/// After `word` (and, with `equals`, spaces, `=` and spaces): a quote not followed by `#`, or
/// anything that is not a quote, `#` or a space. That is, something that points out of the picture.
fn points_out(text: &[char], word: &str, equals: bool) -> bool {
    let w: Vec<char> = word.chars().collect();
    let mut i = 0;
    while i + w.len() <= text.len() {
        if text[i..i + w.len()] == w[..] {
            let mut j = i + w.len();
            let mut ok = true;
            if equals {
                while j < text.len() && is_space(text[j]) {
                    j += 1;
                }
                ok = j < text.len() && text[j] == '=';
                j += 1;
            }
            if ok {
                while j < text.len() && is_space(text[j]) {
                    j += 1;
                }
                if j < text.len() {
                    let c = text[j];
                    if c == '\'' || c == '"' {
                        if text.get(j + 1) != Some(&'#') {
                            return true;
                        }
                    } else if c != '#' {
                        return true;
                    }
                }
            }
        }
        i += 1;
    }
    false
}

/// `\bon[a-z]+\s*=`
fn holds_handler(text: &[char]) -> bool {
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let mut i = 0;
    while i + 2 < text.len() {
        if text[i] == 'o' && text[i + 1] == 'n' && (i == 0 || !word(text[i - 1])) {
            let mut j = i + 2;
            while j < text.len() && text[j].is_ascii_lowercase() {
                j += 1;
            }
            // `[a-z]+` may give letters back, so any spaces must follow the last letter taken.
            if j > i + 2 {
                let mut k = j;
                while k < text.len() && is_space(text[k]) {
                    k += 1;
                }
                if k < text.len() && text[k] == '=' {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

/// The problems of an SVG picture written into a rule.
fn picture_problems(body: &str, out: &mut Vec<String>) {
    let Some(decoded) = percent_decode(body) else {
        out.push("a picture in the rules is not written as an address is".into());
        return;
    };
    let text = decoded.to_lowercase();
    for bad in [
        "<script", "<foreignobject", "<image", "<a ", "<a>", "<iframe", "<style", "@import", "javascript:", "data:",
        "<!entity", "<!doctype",
    ] {
        if text.contains(bad) {
            out.push(format!("a picture in the rules holds {}", bad.trim()));
        }
    }
    let chars: Vec<char> = text.chars().collect();
    if holds_handler(&chars) {
        out.push("a picture in the rules holds an event handler".into());
    }
    if points_out(&chars, "href", true) {
        out.push("a picture in the rules links outside itself".into());
    }
    if points_out(&chars, "url(", false) {
        out.push("a picture in the rules points outside itself with url()".into());
    }
    let mut rest = text.clone();
    for ns in SVG_NAMESPACES {
        rest = rest.replace(ns, "");
    }
    let rest_chars: Vec<char> = rest.chars().collect();
    if names_address(&rest_chars) || rest.contains("//") {
        out.push("a picture in the rules names an address".into());
    }
}

/// Takes each `url("data:image/svg+xml,…")` out of the rules, judging it on the way.
fn take_pictures(text: &str, out: &mut Vec<String>) -> String {
    let c: Vec<char> = text.chars().collect();
    let open: Vec<char> = PICTURE_OPEN.chars().collect();
    let mut kept = String::with_capacity(text.len());
    let mut i = 0;
    while i < c.len() {
        if c[i..].starts_with(&['u', 'r', 'l', '(']) {
            let mut j = i + 4;
            while j < c.len() && is_space(c[j]) {
                j += 1;
            }
            if c[j..].starts_with(&open) {
                let start = j + open.len();
                if let Some(len) = c[start..].iter().position(|&x| x == '"') {
                    let mut k = start + len + 1;
                    while k < c.len() && is_space(c[k]) {
                        k += 1;
                    }
                    if k < c.len() && c[k] == ')' {
                        let body: String = c[start..start + len].iter().collect();
                        picture_problems(&body, out);
                        kept.push_str("none");
                        i = k + 1;
                        continue;
                    }
                }
            }
        }
        kept.push(c[i]);
        i += 1;
    }
    kept
}

fn clip(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// The rules of one block, one after another.
fn walk(block: &[char], where_: &str, id: &str, root: &str, out: &mut Vec<String>) {
    let mut i = 0;
    while i < block.len() {
        let (mut quote, mut j) = (None::<char>, i);
        while j < block.len() {
            let c = block[j];
            if let Some(q) = quote {
                if c == q {
                    quote = None;
                }
            } else if c == '"' || c == '\'' {
                quote = Some(c);
            } else if c == '{' || c == '}' || c == ';' {
                break;
            }
            j += 1;
        }
        let head_raw: String = block[i..j].iter().collect();
        let head = trim(&head_raw).to_string();
        if j >= block.len() {
            if !head.is_empty() {
                out.push(format!("the rules end in the middle of a rule{where_}"));
            }
            return;
        }
        if block[j] != '{' {
            out.push(format!("the rules hold a stray {}{where_}", block[j]));
            return;
        }
        let (mut depth, mut k) = (1i32, j + 1);
        quote = None;
        while k < block.len() && depth > 0 {
            let c = block[k];
            if let Some(q) = quote {
                if c == q {
                    quote = None;
                }
            } else if c == '"' || c == '\'' {
                quote = Some(c);
            } else if c == '{' {
                depth += 1;
            } else if c == '}' {
                depth -= 1;
            }
            k += 1;
        }
        if depth > 0 {
            out.push(format!("a rule is never closed{where_}"));
            return;
        }
        let body = &block[j + 1..k - 1];
        if let Some(after) = head.strip_prefix('@') {
            let kind: String = after.chars().take_while(|c| c.is_ascii_alphabetic() || *c == '-').collect();
            let rest = trim(&after[kind.len()..]).to_string();
            // As the page reads it: an at-rule's own words stand on one line.
            let one_line = !after[kind.len()..].trim_start_matches(is_space).contains(['\n', '\r', '\u{2028}', '\u{2029}']);
            let kind = if one_line { kind.to_ascii_lowercase() } else { String::new() };
            match kind.as_str() {
                "keyframes" => {
                    let prefix = format!("pg-{id}-");
                    let named = rest.strip_prefix(&prefix).is_some_and(|tail| {
                        !tail.is_empty() && tail.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
                    });
                    if !named {
                        out.push(format!("a @keyframes is not named pg-{id}-…: {}", clip(&rest, 40)));
                    }
                    // Its steps taken out, nothing may be left but their names.
                    let mut left = String::new();
                    let mut m = 0;
                    while m < body.len() {
                        if body[m] == '{' {
                            let close = body[m + 1..].iter().position(|&x| x == '{' || x == '}');
                            if let Some(n) = close {
                                if body[m + 1 + n] == '}' {
                                    left.push(' ');
                                    m += n + 2;
                                    continue;
                                }
                            }
                        }
                        left.push(body[m]);
                        m += 1;
                    }
                    if !left.chars().all(|c| is_space(c) || c.is_ascii_alphanumeric() || ".%,".contains(c)) {
                        out.push("a @keyframes holds more than its steps".into());
                    }
                }
                "media" | "supports" => {
                    let inner = if where_.is_empty() { format!(" (inside @{kind})") } else { where_.to_string() };
                    walk(body, &inner, id, root, out);
                }
                _ => out.push(format!("the rules hold @{}", if kind.is_empty() { clip(after, 19) } else { kind })),
            }
        } else {
            if head.is_empty() {
                out.push(format!("a rule has no selector{where_}"));
            }
            let head_chars: Vec<char> = head.chars().collect();
            for selector in split_top(&head_chars, ',') {
                if !selector_holds(&selector, root) {
                    let s: String = selector.iter().collect();
                    out.push(format!("a rule does not start at {root} and go down from it: {}", clip(trim(&s), 80)));
                }
            }
            if body.contains(&'{') {
                out.push(format!("a rule holds a rule inside it: {}", clip(&head, 80)));
            }
        }
        i = k;
    }
}

fn dedup(found: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for f in found {
        if !out.contains(&f) {
            out.push(f);
        }
    }
    out
}

/// The problems of a pack's rules: none for rules a page may take.
pub fn css_problems(css: &str, id: &str) -> Vec<String> {
    if trim(css).is_empty() {
        return vec!["the pack has no rules".into()];
    }
    if css.encode_utf16().count() > CSS_MOST {
        return vec![format!("the rules are longer than {CSS_MOST} characters")];
    }
    let root = format!(".pg[data-material={id}]");
    // Comments go first; one that never ends would hide the rest.
    let mut text = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(a) = rest.find("/*") {
        text.push_str(&rest[..a]);
        match rest[a + 2..].find("*/") {
            Some(b) => {
                text.push(' ');
                rest = &rest[a + 2 + b + 2..];
            }
            None => return vec!["a comment in the rules never ends".into()],
        }
    }
    text.push_str(rest);

    let mut out = Vec::new();
    let text = take_pictures(&text, &mut out);
    let lower = text.to_lowercase();
    if lower.contains('\\') {
        out.push("the rules hold a backslash".into());
    }
    if lower.contains('<') {
        out.push("the rules hold markup".into());
    }
    for bad in ["url(", "image-set(", "expression(", "-moz-binding", "behavior:", "javascript:", "src("] {
        if lower.contains(bad) {
            out.push(format!("the rules hold {bad}"));
        }
    }
    let lower_chars: Vec<char> = lower.chars().collect();
    if names_address(&lower_chars) {
        out.push("the rules name an address".into());
    }
    if !out.is_empty() {
        return dedup(out);
    }
    let chars: Vec<char> = text.chars().collect();
    walk(&chars, "", id, &root, &mut out);
    dedup(out)
}

/// The problems of one pack: none for a pack the app may write.
pub fn pack_problems(pack: &Value) -> Vec<String> {
    let Some(o) = pack.as_object() else { return vec!["the pack is not an object".into()] };
    let mut out = Vec::new();
    only(o, FIELDS, "the pack", &mut out);
    if o.get("v").and_then(Value::as_f64) != Some(1.0) {
        out.push("the pack's format is not version 1".into());
    }
    let Some(id) = text(o, "id").filter(|s| is_id(s)) else {
        out.push("the pack's id is not a plain lower case name".into());
        return out;
    };
    if !text(o, "name").is_some_and(is_name) {
        out.push("the pack's name is not a plain name".into());
    }
    if !whole(o.get("version")).is_some_and(|n| n >= 1.0) {
        out.push("the pack's version is not a whole number from 1".into());
    }

    let shift_ok = |m: &serde_json::Map<String, Value>| {
        m.get("shift").and_then(Value::as_array).is_some_and(|s| {
            s.len() == 2 && s.iter().all(|n| n.is_number() && n.as_f64().is_some_and(|x| (0.0..=0.5).contains(&x)))
        })
    };
    match o.get("material").and_then(Value::as_object) {
        Some(m) if shift_ok(m) => only(m, &["shift"], "the material", &mut out),
        _ => out.push("the material's shift is not two numbers from 0 to 0.5".into()),
    }

    match o.get("font").and_then(Value::as_object) {
        None => out.push("the pack has no font pair".into()),
        Some(f) => {
            only(f, FONT_FIELDS, "the font pair", &mut out);
            if !text(f, "group").is_some_and(|g| GROUPS.contains(&g)) {
                out.push("the font pair's group is not one the library has".into());
            }
            if !text(f, "title").is_some_and(is_family) || !text(f, "ui").is_some_and(is_family) {
                out.push("a font family is not a plain name".into());
            }
            if !is_weight(f.get("titleWeight")) || !is_weight(f.get("labelWeight")) {
                out.push("a font weight is not a whole number from 100 to 900".into());
            }
            let case = |k: &str| text(f, k).is_some_and(|c| CASES.contains(&c));
            if !case("labelCase") || !case("titleCase") {
                out.push("a case is not uppercase, lowercase or none".into());
            }
            if !text(f, "labelTracking").is_some_and(is_tracking) || !text(f, "titleTracking").is_some_and(is_tracking) {
                out.push("a tracking is not a length in em".into());
            }
            if !f.get("size").filter(|n| n.is_number()).and_then(Value::as_f64).is_some_and(|n| (0.8..=1.3).contains(&n)) {
                out.push("the font size factor is not from 0.8 to 1.3".into());
            }
            let files_ok = f.get("files").and_then(Value::as_array).is_some_and(|l| {
                (1..=4).contains(&l.len()) && l.iter().all(|n| n.as_str().is_some_and(is_font_file))
            });
            if !files_ok {
                out.push("the font pair's files are not one to four plain .woff2 names".into());
            }
        }
    }

    match o.get("faces") {
        None => {}
        Some(Value::Array(faces)) if faces.len() <= 16 => {
            for a in faces {
                let Some(a) = a.as_object() else {
                    out.push("a face is not an object".into());
                    continue;
                };
                only(a, FACE_FIELDS, "a face", &mut out);
                if !text(a, "family").is_some_and(is_family) {
                    out.push("a face's family is not a plain name".into());
                }
                if !is_weight(a.get("weight")) {
                    out.push("a face's weight is not a whole number from 100 to 900".into());
                }
                if !text(a, "file").is_some_and(is_font_file) {
                    out.push("a face's file is not a plain .woff2 name".into());
                }
                if a.get("range").is_some_and(|r| !r.as_str().is_some_and(is_range)) {
                    out.push("a face's range is not a unicode range".into());
                }
            }
        }
        Some(_) => out.push("the faces are not a list of at most 16".into()),
    }

    match text(o, "css") {
        Some(css) => out.extend(css_problems(css, id)),
        None => out.push("the pack has no rules".into()),
    }
    dedup(out)
}

/// The text the app writes as `themes.json`, or `None` when the version names no pack: then no
/// file is written and the plugin draws with the packs compiled into it.
pub fn themes_json_text(themes: &[Value]) -> Option<String> {
    if themes.is_empty() {
        None
    } else {
        serde_json::to_string(&Value::Array(themes.to_vec())).ok()
    }
}

/// Checks the packs of a version: how many, each pack, and that no two share an id.
pub fn check_themes(themes: &[Value]) -> Vec<Violation> {
    if themes.len() > PACKS_MOST {
        return vec![violation(format!("a version may bring at most {PACKS_MOST} theme packs (it has {})", themes.len()))];
    }
    let mut out = Vec::new();
    let mut ids: Vec<&str> = Vec::new();
    for pack in themes {
        let id = pack.get("id").and_then(Value::as_str).unwrap_or("?");
        if ids.contains(&id) {
            out.push(violation(format!("the theme pack {id} is there twice")));
        }
        ids.push(id);
        for p in pack_problems(pack) {
            out.push(violation(format!("theme pack {}: {p}", clip(id, 32))));
        }
    }
    out
}

/// Checks `themes.json` as written: its size, that it is a JSON list, then each pack.
pub fn check_themes_json(text: &str) -> Vec<Violation> {
    if text.len() > FILE_MAX_BYTES {
        return vec![violation("the file is larger than 2 MB".into())];
    }
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Array(packs)) => check_themes(&packs),
        Ok(_) => vec![violation("the file must hold a JSON list of theme packs".into())],
        Err(e) => vec![violation(format!("the file is not valid JSON: {e}"))],
    }
}

/// Checks a `themes.json` found in a project directory; nothing to check when there is none.
pub fn check_themes_file(path: &Path) -> anyhow::Result<Vec<Violation>> {
    let meta = match std::fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    if !meta.file_type().is_file() {
        return Ok(vec![violation("the file must be a plain file, not a link or a directory".into())]);
    }
    if meta.len() > FILE_MAX_BYTES as u64 {
        return Ok(vec![violation("the file is larger than 2 MB".into())]);
    }
    match String::from_utf8(std::fs::read(path)?) {
        Ok(text) => Ok(check_themes_json(&text)),
        Err(_) => Ok(vec![violation("the file is not UTF-8 text".into())]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CASES_JSON: &str = include_str!("../../../shell/tools/fixtures/theme-packs/cases.json");
    const HYPERSPACE: &str = include_str!("../../../shell/platform/web/themes/hyperspace.json");

    fn pack(css: &str) -> Value {
        json!({
            "v": 1, "id": "aurora", "name": "Aurora", "version": 1,
            "material": { "shift": [0.02, 0.03] },
            "font": {
                "group": "display", "title": "Unbounded", "ui": "Hanken Grotesk", "titleWeight": 300, "labelWeight": 500,
                "labelCase": "lowercase", "labelTracking": ".04em", "size": 1.02, "titleCase": "none",
                "titleTracking": "-.01em", "files": ["Unbounded[wght].woff2"]
            },
            "faces": [{ "family": "Unbounded", "weight": 300, "file": "Unbounded-400-latin.woff2", "range": "U+0000-00FF" }],
            "css": css
        })
    }

    #[test]
    fn the_shared_cases_pass_and_fail_as_the_page_has_them() {
        let cases: Value = serde_json::from_str(CASES_JSON).unwrap();
        let id = cases["id"].as_str().unwrap();
        for good in cases["good"].as_array().unwrap() {
            let css = good.as_str().unwrap();
            assert_eq!(css_problems(css, id), Vec::<String>::new(), "refused: {css}");
        }
        for bad in cases["bad"].as_array().unwrap() {
            let (what, css) = (bad[0].as_str().unwrap(), bad[1].as_str().unwrap());
            assert!(!css_problems(css, id).is_empty(), "passed: {what}");
        }
        let good = cases["good"][0].as_str().unwrap();
        assert_eq!(pack_problems(&pack(good)), Vec::<String>::new());
        for bad in cases["badFields"].as_array().unwrap() {
            let mut p = pack(good);
            for (k, v) in bad[1].as_object().unwrap() {
                p[k] = v.clone();
            }
            assert!(!pack_problems(&p).is_empty(), "passed: {}", bad[0]);
        }
    }

    #[test]
    fn hyperspace_passes() {
        let pack: Value = serde_json::from_str(HYPERSPACE).unwrap();
        assert_eq!(pack_problems(&pack), Vec::<String>::new());
        assert!(check_themes(&[pack.clone()]).is_empty());
        let text = themes_json_text(&[pack]).unwrap();
        assert!(check_themes_json(&text).is_empty());
    }

    #[test]
    fn the_drift_packs_pass() {
        for text in [
            include_str!("../../../shell/platform/web/themes/drift_ambient.json"),
            include_str!("../../../shell/platform/web/themes/drift_creative.json"),
        ] {
            let pack: Value = serde_json::from_str(text).unwrap();
            assert_eq!(pack_problems(&pack), Vec::<String>::new());
            assert!(check_themes(&[pack]).is_empty());
        }
    }

    #[test]
    fn a_version_brings_few_packs_each_once_and_only_as_a_list() {
        let good = pack(".pg[data-material=aurora]{--a:1}");
        assert!(themes_json_text(&[]).is_none());
        assert!(check_themes(&[good.clone()]).is_empty());
        assert!(!check_themes(&[good.clone(), good.clone()]).is_empty());
        assert!(!check_themes(&[good.clone(), good.clone(), good.clone()]).is_empty());
        assert!(!check_themes_json("{}").is_empty());
        assert!(!check_themes_json("[1]").is_empty());
        assert!(!check_themes_json("not json").is_empty());
        let unsafe_pack = pack("body{display:none}");
        let found = check_themes(&[unsafe_pack]);
        assert!(found[0].to_string().starts_with("themes.json: theme pack aurora: a rule does not start at"));
    }

    #[test]
    fn the_small_matchers() {
        assert!(is_tracking(".04em") && is_tracking("-.01em") && is_tracking("0em") && is_tracking("12.125em") && is_tracking("em"));
        assert!(!is_tracking("1em;color:red") && !is_tracking("1.em") && !is_tracking("123em") && !is_tracking("1.2345em"));
        assert!(is_font_file("Unbounded[wght].woff2") && !is_font_file("../x.woff2") && !is_font_file(".woff2"));
        assert!(is_id("hyperspace") && !is_id("a") && !is_id("Aurora") && !is_id("../x"));
        assert_eq!(percent_decode("%3Csvg%3E").as_deref(), Some("<svg>"));
        assert_eq!(percent_decode("%ZZ"), None);
        assert_eq!(percent_decode("%3"), None);
    }
}
