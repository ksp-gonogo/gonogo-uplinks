Puts a full-fidelity aerodynamic model's own numbers on the flight board rather
than the stock drag approximation: angle of attack, sideslip, stall fraction,
lift, drag and dynamic pressure, as
[Ferram Aerospace Research](https://github.com/dkavolis/Ferram-Aerospace-Research)
computes them. FAR has to be installed in the same KSP; without it the Uplink
reports itself unavailable and the widget says so instead of drawing zeros.

Three contributions ride alongside the widget: a descent-corridor plot layer on the
landing view, stall and alpha badges on the landing-status panel, and an Aerodynamics
section in the Planning pane with the craft's lift, drag and pitching moment against
angle of attack and Mach number, read from FAR's own table for the stage the Timeline
cursor is in.
Planning flies a FAR craft both in the editor and in flight: the editor's tables cover
each stage of the craft, and the flight tables cover the vessel as it is arranged now,
rebuilt when that changes. The flight tables need FAR 0.17.0.0 or later.
