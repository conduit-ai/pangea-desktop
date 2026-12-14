declare name "Two Mixes";
declare version "0.1.0";
declare author "Pangea";
declare description "Decision 223's fixture: an echo with two controls named Mix in one top-level group, Echo.";
import("stdfaust.lib");

// One top-level group, Echo, which the compiler makes the root: the layout keys are "Time",
// "Wet/Mix" and "Dry/Mix". The two Mix controls share a label, so the second one's parameter id
// comes from its whole path. tools/test-host.sh builds a v2 that adds an Out group beside Echo.
time = hslider("h:Echo/[0] Time [unit:ms] [style:knob]", 300, 20, 1000, 1) : si.smoo;
wet  = hslider("h:Echo/v:[1] Wet/Mix [style:knob]", 0.5, 0, 1, 0.01) : si.smoo;
dry  = hslider("h:Echo/v:[2] Dry/Mix [style:knob]", 0.8, 0, 1, 0.01) : si.smoo;

echo = + ~ (de.fdelay(65536, time * ma.SR / 1000) : *(0.4));
safe = max(-1) : min(1);

process = par(i, 2, _ <: (echo * wet), *(dry) :> safe);
