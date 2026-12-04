declare name "Many Controls";
declare version "0.1.0";
declare author "Pangea";
declare description "A test effect with 140 controls, more than the 128 slots the Pangea plugin had before decision 175.";
import("stdfaust.lib");

// 140 gains, Gain 0 to Gain 139, all 0 at first: the input is heard at the sum of them. Decision
// 175's check (tools/host-check, manyControlsChecks) opens one that has a slot past the first 128.
level = sum(i, 140, hslider("Gain %i [style:knob]", 0, 0, 1, 0.01)) : min(1);

process = hgroup("Many Controls", *(level), *(level));
