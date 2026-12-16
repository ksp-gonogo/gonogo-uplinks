using System;
using System.Collections.Generic;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// STEERINGMANAGER. The predicted craft is always steered at kOS's own
    /// defaults, so a setting is kept and read back as the script left it and
    /// changes nothing else, and one that would have changed the steering in
    /// the game is noted. What kOS measures of the steering as it flies, such as
    /// ANGLEERROR, still stops the script.
    /// </summary>
    sealed class SteeringManager : Answered
    {
        static readonly string[] Drawn = { "SHOWFACINGVECTORS", "SHOWANGULARVECTORS", "SHOWSTEERINGSTATS", "WRITECSVFILES" };

        static readonly Dictionary<string, double> Defaults = new(StringComparer.OrdinalIgnoreCase)
        {
            ["PITCHTS"] = 2, ["YAWTS"] = 2, ["ROLLTS"] = 2,
            ["TORQUEEPSILONMIN"] = 0.0002, ["TORQUEEPSILONMAX"] = 0.001,
            ["MAXSTOPPINGTIME"] = 2, ["ROLLCONTROLANGLERANGE"] = 5,
            ["PITCHTORQUEADJUST"] = 0, ["YAWTORQUEADJUST"] = 0, ["ROLLTORQUEADJUST"] = 0,
            ["PITCHTORQUEFACTOR"] = 1, ["YAWTORQUEFACTOR"] = 1, ["ROLLTORQUEFACTOR"] = 1,
        };

        static readonly string[] Loops = { "PITCHPID", "YAWPID", "ROLLPID" };

        readonly SimCpu cpu;
        readonly Dictionary<string, double> values = new(Defaults, StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, PIDLoop> loops = new(StringComparer.OrdinalIgnoreCase);
        protected override string Path => "STEERINGMANAGER";

        public SteeringManager(SimCpu cpu)
        {
            this.cpu = cpu;
            foreach (var name in Drawn)
            {
                var shown = false;
                AddSuffix(name, new SetSuffix<BooleanValue>(() => shown, v => shown = v));
            }
            foreach (var name in Defaults.Keys)
            {
                var n = name;
                AddSuffix(n, new SetSuffix<ScalarValue>(() => values[n], v =>
                {
                    values[n] = v;
                    NotPredicted(n + " " + v);
                }));
            }
            foreach (var name in Loops)
            {
                var n = name;
                AddSuffix(n, new Suffix<PIDLoop>(() =>
                {
                    /* A script reads the loop to change its gains, and kOS tells no one when it does. */
                    NotPredicted(n);
                    return loops[n];
                }));
            }
            AddSuffix("RESETPIDS", new NoArgsVoidSuffix(() => { }));
            AddSuffix("RESETTODEFAULT", new NoArgsVoidSuffix(Reset));
            Reset();
        }

        void Reset()
        {
            foreach (var setting in Defaults)
            {
                values[setting.Key] = setting.Value;
            }
            foreach (var name in Loops)
            {
                loops[name] = new PIDLoop(1, 0.1, 0);
            }
        }

        void NotPredicted(string setting) => cpu.Event("note", $"{Path}:{setting}, not predicted");
    }
}
