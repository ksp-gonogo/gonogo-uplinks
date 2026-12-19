using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using kOS.Safe.Encapsulation;
using kOS.Safe.Exceptions;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// What the prediction answers of kOS, read off the bindings themselves: each
    /// global, each structure's suffixes and the structure each leads to, the
    /// functions only the game provides, and the kinds LIST can build. The Script
    /// Editor marks every read outside it, so the editor and a run stop on the
    /// same reads.
    /// </summary>
    public static class SimCoverage
    {
        /// <summary>The coverage as a TypeScript module, the file the Script Editor imports.</summary>
        public static string Module()
        {
            var c = Read();
            var b = new StringBuilder();
            b.Append("// kosCoverage.g.ts (generated from the kOS simulation's bindings by SimCoverageTests, do not edit)\n");
            b.Append("export const KOS_COVERAGE = {\n");
            b.Append("  globals: {\n");
            foreach (var g in c.Globals)
            {
                b.Append("    ").Append(g.Key).Append(": ").Append(g.Value == null ? "null" : Quote(g.Value)).Append(",\n");
            }
            b.Append("  },\n");
            b.Append("  notPredicted: [").Append(string.Join(", ", c.NotPredicted.Select(Quote))).Append("],\n");
            b.Append("  settable: [").Append(string.Join(", ", c.Settable.Select(Quote))).Append("],\n");
            b.Append("  types: {\n");
            foreach (var t in c.Types)
            {
                b.Append("    ").Append(t.Key).Append(": {\n");
                foreach (var s in t.Value)
                {
                    b.Append("      ").Append(s.Key).Append(": ").Append(s.Value == null ? "null" : Quote(s.Value)).Append(",\n");
                }
                b.Append("    },\n");
            }
            b.Append("  },\n");
            b.Append("  gameOnlyFunctions: [").Append(string.Join(", ", c.GameOnlyFunctions.Select(Quote))).Append("],\n");
            b.Append("  listKinds: [").Append(string.Join(", ", c.ListKinds.Select(Quote))).Append("],\n");
            b.Append("} as const;\n");
            return b.ToString();
        }

        sealed class Coverage
        {
            /* Each global the prediction answers, with the structure it gives where it is one of the prediction's own. */
            public readonly SortedDictionary<string, string?> Globals = new(StringComparer.Ordinal);
            public readonly SortedSet<string> NotPredicted = new(StringComparer.Ordinal);
            /* Each global a script may set, LOCK or switch ON and OFF, whether or not reading it is predicted. */
            public readonly SortedSet<string> Settable = new(StringComparer.Ordinal);
            public readonly SortedDictionary<string, SortedDictionary<string, string?>> Types = new(StringComparer.Ordinal);
            public readonly SortedSet<string> GameOnlyFunctions = new(StringComparer.Ordinal);
            public readonly SortedSet<string> ListKinds = new(StringComparer.Ordinal) { "ENGINES", "PARTS" };
        }

        static Coverage Read()
        {
            var c = new Coverage();
            var session = new KosSession(new[] { new CpuSetup { Tag = "coverage" } }, null);
            session.Step(Full());
            var cpu = session.Cpu("coverage")!;
            cpu.Boot();
            var bindings = (SimBindingManager)cpu.Shared.BindingMgr;

            var reached = new Queue<Answered>();
            foreach (var v in bindings.Variables.OrderBy(v => v.Name, StringComparer.Ordinal))
            {
                var name = v.Name.ToUpperInvariant();
                if (v.Set != null)
                {
                    c.Settable.Add(name);
                }
                if (v.Get == null)
                {
                    continue;
                }
                object? value;
                try
                {
                    value = v.Get();
                }
                catch (KOSException e) when (e.Message.EndsWith(FlightBindings.NotPredicted))
                {
                    c.NotPredicted.Add(name);
                    continue;
                }
                c.Globals[name] = value is Answered a ? Enqueue(a) : null;
            }

            while (reached.Count > 0)
            {
                var structure = reached.Dequeue();
                var type = structure.GetType().Name;
                if (c.Types.ContainsKey(type))
                {
                    continue;
                }
                var suffixes = new SortedDictionary<string, string?>(StringComparer.Ordinal);
                c.Types[type] = suffixes;
                var names = structure.GetSuffixNames().OfType<StringValue>().Select(n => n.ToString().ToUpperInvariant())
                    .Concat(StageValues.KnownResources.Where(r => Answers(structure, r)).Select(r => r.ToUpperInvariant()));
                foreach (var name in names.Distinct())
                {
                    var (value, item) = Leads(structure, name);
                    if (item is Answered listed)
                    {
                        Enqueue(listed);
                    }
                    suffixes[name] = value is Answered next ? Enqueue(next) : null;
                }
            }

            foreach (var f in FlightFunctions.GameOnly.Where(f => !FlightFunctions.Make().ContainsKey(f)))
            {
                c.GameOnlyFunctions.Add(f.ToUpperInvariant());
            }
            return c;

            string Enqueue(Answered a)
            {
                reached.Enqueue(a);
                return a.GetType().Name;
            }
        }

        static bool Answers(Structure s, string suffix)
        {
            try
            {
                return s.GetSuffix(suffix, failOkay: true) != null;
            }
            catch (KOSException)
            {
                return false;
            }
        }

        /*
         * What a suffix gives, read on the full craft, and for a list its first
         * item, whose suffixes are described too. A suffix that takes arguments
         * gives nothing until called.
         */
        static (object? Value, object? Item) Leads(Structure s, string suffix)
        {
            try
            {
                var r = s.GetSuffix(suffix, failOkay: true);
                if (r == null || !r.HasValue)
                {
                    return (null, null);
                }
                return r.Value is ListValue list && list.Count() > 0 ? (r.Value, list[0]) : (r.Value, null);
            }
            catch (Exception)
            {
                return (null, null);
            }
        }

        /* A craft carrying every figure the prediction can carry, with a target and a node, so every binding that can answer does. */
        static CraftState Full()
        {
            var engine = new EngineState { State = "active", Thrust = 200, AvailableThrust = 215, MaxThrust = 215, MassFlow = 0.07, Isp = 310, IspVacuum = 320, IspSeaLevel = 290 };
            return new CraftState
            {
                T = 1,
                BodyMu = 3.5316e12,
                BodyRadius = 600_000,
                RotationPeriod = 21_549.425,
                Altitude = 80_000,
                Apoapsis = 90_000,
                Periapsis = 75_000,
                TimeToApoapsis = 300,
                TimeToPeriapsis = 1200,
                Mass = 10,
                DryMass = 4,
                WetMass = 10,
                AvailableThrust = 215,
                Thrust = 200,
                Radar = 80_000,
                Stage = 1,
                Status = "ORBITING",
                Position = new Vec(680_000, 0, 0),
                Velocity = new Vec(0, 2280, 0),
                SurfaceVelocity = new Vec(0, 2100, 0),
                AtmosphereDepth = 70_000,
                StageResources = new Dictionary<string, double> { ["LiquidFuel"] = 90, ["Oxidizer"] = 110 },
                CraftResources = new Dictionary<string, double> { ["LiquidFuel"] = 90, ["Oxidizer"] = 110, ["ElectricCharge"] = 100 },
                Orbit = new ShipOrbitState { SemiMajorAxis = 682_500, Eccentricity = 0.01, Inclination = 0.1, Period = 1900 },
                StageDeltaV = new List<StageDeltaVState> { new() { Stage = 1, Vacuum = 900, Current = 900, SeaLevel = 700, Duration = 60 } },
                Parts = new List<PartState>
                {
                    new() { Id = "1", Name = "mk1pod", Title = "Mk1 Command Pod", Mass = 0.84, DryMass = 0.84, WetMass = 0.84, Resources = { ["ElectricCharge"] = (50, 50) } },
                    new() { Id = "2", ParentId = "1", Name = "liquidEngine", Title = "LV-909", Mass = 0.5, DryMass = 0.5, WetMass = 0.5, Engine = engine },
                },
                Target = new TargetState
                {
                    Name = "Mun",
                    Position = new Vec(0, 12_000_000, 0),
                    Velocity = new Vec(-540, 0, 0),
                    Orbit = new OrbitState { Body = "Kerbin", SemiMajorAxis = 12_000_000, Apoapsis = 11_400_000, Periapsis = 11_400_000, Period = 138_984 },
                },
                Nodes = { new NodeState { Id = "node:a", At = 600, BurnVector = new Vec(0, 100, 0), Prograde = 100 } },
            };
        }

        static string Quote(string s) => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }
}
