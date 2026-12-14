#pragma once

// Pangea plugin: a slot that follows a control whose key changed (decision 223). A version records
// the controls whose layout key changed only because the plugin's top-level groups changed
// (ui.json "renamed": earlier key to key now, src/lib/ui/keys.ts). The plugin's slots go by each
// control's parameter id, which comes from its label and is untouched by that, unless two controls
// share a label: then the id comes from the control's whole path, which a new top-level group
// changes. On a swap to the next version, such a control's slot is moved to its new id here, so a
// song's automation and the knob's place stay with it.
//
// No JUCE: tools/test-platform.cpp tests it with a bare clang++.

#include <map>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace pangea::renames
{

/** One control of a version: the key its slot is held by, and its layout key. */
struct Bound
{
    std::string slotKey;
    std::string controlKey;
};

/**
 * The slot keys to move on a swap from `before` to `after`, as (from, to) pairs. A control of
 * `after` whose slot key the map lacks is paired by its layout key with a control of `before`:
 * one the new version's record renames to it (forward), or the one the old version's record says
 * it was renamed to (back to an earlier version). Its slot key moves when the map has it and no
 * other control of `after` holds it.
 */
inline std::vector<std::pair<std::string, std::string>> movedSlotKeys (
    const std::vector<Bound>& before,
    const std::vector<Bound>& after,
    const std::map<std::string, std::string>& renamedNow,
    const std::map<std::string, std::string>& renamedBefore,
    const std::map<std::string, int>& slotMap)
{
    std::map<std::string, std::string> slotOfKey;   // layout key to slot key, in the old version
    for (const auto& b : before)
        slotOfKey.emplace (b.controlKey, b.slotKey);
    std::set<std::string> held;                       // slot keys the new version holds as they are
    for (const auto& a : after)
        if (slotMap.count (a.slotKey) != 0)
            held.insert (a.slotKey);

    std::vector<std::pair<std::string, std::string>> moves;
    std::set<std::string> taken;
    for (const auto& a : after)
    {
        if (slotMap.count (a.slotKey) != 0)
            continue;
        std::string from;
        for (const auto& [earlier, now] : renamedNow)
            if (now == a.controlKey && slotOfKey.count (earlier) != 0)
            {
                from = slotOfKey[earlier];
                break;
            }
        if (from.empty())
            if (const auto it = renamedBefore.find (a.controlKey); it != renamedBefore.end() && slotOfKey.count (it->second) != 0)
                from = slotOfKey[it->second];
        if (from.empty() || from == a.slotKey || slotMap.count (from) == 0 || held.count (from) != 0 || taken.count (from) != 0)
            continue;
        taken.insert (from);
        moves.emplace_back (from, a.slotKey);
    }
    return moves;
}

} // namespace pangea::renames
