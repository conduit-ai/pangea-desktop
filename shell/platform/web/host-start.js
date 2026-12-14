// The plugin's page starts here (index.html). A theme with drawing of its own is a pack
// (decisions 212 and 213, theme-pack.js), and the page registers the packs the panel's look
// names before the page script (host.js) runs, which draws the panel as it loads.
//
// The packs come from two places. The version brought its own (`themes`, the module's
// themes.json, which the desktop app fetched with the version and checked): those are taken
// first, so a plugin draws a theme made after it was built, and a song opens with the theme its
// version was built with. A pack the version did not bring is fetched from beside this page,
// where the packs of the plugin's own day are compiled in. Every pack is checked here before it
// is used, whoever checked it before (registerThemePack). Only a look that names a pack waits;
// every other panel starts host.js at once.
import { ensureThemePacks, registerThemePack, themePacksNeeded } from "./mapping.js";

const sent = window.__JUCE__.initialisationData.pangea[0];
if (sent && Array.isArray(sent.themes)) {
  const needed = themePacksNeeded(sent.ui);
  for (const pack of sent.themes.slice(0, 2)) {
    // Only a pack the look names: a version cannot register a theme it does not draw.
    if (!pack || !needed.includes(pack.id)) continue;
    try { registerThemePack(pack); } catch (error) { console.warn("Pangea: " + ((error && error.message) || error)); }
  }
}
if (sent && themePacksNeeded(sent.ui).length) await ensureThemePacks(sent.ui);
await import("./host.js");
