using System;
using System.Collections.Generic;
using System.Linq;
using kOS.Safe.Binding;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;
using kOS.Safe.Exceptions;

namespace Gonogo.KosUplink.Sim
{
    /*
     * The structures here are named as kOS names them (Vessel, Body, Direction)
     * and carry no kOS attribute: kOS falls back to a type's own name in its
     * messages, and an attribute would register them into the player's kOS.
     */

    /// <summary>
    /// The half of kOS that lives in kOS.dll and reads the game, written against
    /// the predicted craft. Every other global kOS.dll binds is bound to a stop
    /// that names it, so a script stops on the first value the prediction cannot
    /// give rather than reading a wrong one.
    /// </summary>
    static class FlightBindings
    {
        /// <summary>Every global kOS.dll binds, the SHIP shortcuts included.</summary>
        static readonly string[] GameGlobals =
        {
            "ABORT", "ACTIVESHIP", "ADDONS", "CONSTANT", "ALLNODES", "ALT", "ANGULARVELOCITY", "ARCHIVE", "BAYS", "BRAKES", "CHUTES",
            "CHUTESSAFE", "CONFIG", "CONTROLCONNECTION", "CORE", "DEPLOYDRILLS", "DONOTHING", "DRILLS", "ENCOUNTER", "ETA",
            "FUELCELLS", "GEAR", "HASNODE", "HASTARGET", "HOMECONNECTION", "INTAKES", "ISRU", "KUNIVERSE", "LADDERS", "LEGS",
            "LIGHTS", "MAPVIEW", "MISSIONTIME", "NAVMODE", "NEXTNODE", "OPCODESLEFT", "PANELS", "RADIATORS", "RCS", "SAS",
            "SASMODE", "SESSIONTIME", "SHIP", "SHIPNAME", "SOLARPRIMEVECTOR", "STAGE", "STATUS", "STEERING", "STEERINGMANAGER",
            "TARGET", "TERMINAL", "THROTTLE", "TIME", "VERSION", "WARP", "WARPMODE", "WHEELSTEERING", "WHEELSTEERINGPID",
            "WHEELTHROTTLE", "OBT", "ORBIT",
            "HEADING", "PROGRADE", "RETROGRADE", "FACING", "MAXTHRUST", "AVAILABLETHRUST", "VELOCITY", "GEOPOSITION",
            "LATITUDE", "LONGITUDE", "UP", "NORTH", "BODY", "ANGULARMOMENTUM", "ANGULARVEL", "MASS", "VERTICALSPEED",
            "SURFACESPEED", "GROUNDSPEED", "AIRSPEED", "ALTITUDE", "APOAPSIS", "PERIAPSIS", "SENSOR", "SRFPROGRADE",
            "SRFRETROGRADE",
            "AG1", "AG2", "AG3", "AG4", "AG5", "AG6", "AG7", "AG8", "AG9", "AG10",
            "KERBIN", "MUN", "MINMUS", "SUN", "MOHO", "EVE", "GILLY", "DUNA", "IKE", "DRES", "JOOL", "LAYTHE", "VALL",
            "TYLO", "BOP", "POL", "EELOO",
        };

        /// <summary>Switches whose effect on the predicted craft is nothing: recorded as a note, never a stop.</summary>
        static readonly string[] Cosmetic = { "LIGHTS", "GEAR", "BRAKES", "SAS", "RCS", "LEGS", "PANELS", "RADIATORS", "LADDERS", "BAYS", "INTAKES", "DEPLOYDRILLS", "DRILLS", "FUELCELLS", "ISRU" };

        /// <summary>The stop for a value the prediction does not carry, naming it.</summary>
        /// <summary>The end of every stop for a value the prediction does not carry, which tells such a stop from a fault in the script.</summary>
        public const string NotPredicted = " is not in the prediction";

        public static KOSException Unanswered(string what) => new(what + NotPredicted);

        public static void AddTo(SimShared shared, SimBindingManager mgr)
        {
            var cpu = shared.Owner;
            var session = cpu.Session;
            foreach (var name in GameGlobals)
            {
                var n = name;
                mgr.AddGetter(n, () => throw Unanswered(n));
            }

            var ship = new Vessel(session);
            mgr.AddGetter(new[] { "SHIP", "ACTIVESHIP" }, () => ship);
            foreach (var shortcut in Vessel.Shortcuts)
            {
                var s = shortcut;
                mgr.AddGetter(s, () => ship.GetSuffix(s).Value);
            }
            var stage = new StageValues(session);
            mgr.AddGetter("STAGE", () => stage);
            var alt = new Altitudes(session);
            mgr.AddGetter("ALT", () => alt);
            mgr.AddGetter(new[] { "MISSIONTIME", "SESSIONTIME" }, () => ScalarValue.Create(session.State.T));
            mgr.AddGetter("TIME", () => new TimeStamp(session));
            mgr.AddGetter("STATUS", () => new StringValue(session.State.Status));
            mgr.AddGetter("ETA", () => new OrbitEta(session));
            mgr.AddGetter("ADDONS", () => new Addons(session));
            var constants = new ConstantValue();
            mgr.AddGetter("CONSTANT", () => constants);
            mgr.AddGetter("BODY", () => new Body(session));
            mgr.AddGetter("UP", () => new Direction(new Steering { Kind = "direction", Vector = session.Up }, session));
            mgr.AddGetter("NORTH", () => new Direction(new Steering { Kind = "direction", Vector = session.North }, session));
            mgr.AddGetter("FACING", () => new Direction(new Steering { Kind = "heading", Heading = session.State.Heading, Pitch = session.State.Pitch }, session));
            mgr.AddGetter("HASTARGET", () =>
            {
                var has = session.State.Target != null;
                cpu.Waits("target", !has);
                return new BooleanValue(has);
            });
            mgr.AddGetter("TARGET", () => session.State.Target is TargetState target
                ? new Target(session)
                : throw new KOSException("No target set"));
            mgr.AddGetter("HASNODE", () =>
            {
                var has = session.Nodes.Count > 0;
                cpu.Waits("node", !has);
                return new BooleanValue(has);
            });
            mgr.AddGetter("NEXTNODE", () => session.Nodes.FirstOrDefault() is NodeState next
                ? new Node(session, next)
                : throw new KOSException("No maneuver nodes present!"));
            mgr.AddGetter("ALLNODES", () => ListValue.CreateList(session.Nodes.Select(n => new Node(session, n))));
            mgr.AddGetter("CORE", () => new KOSProcessor(cpu, cpu));
            var steering = new SteeringManager(cpu);
            mgr.AddGetter("STEERINGMANAGER", () => steering);
            foreach (var kind in new[] { ("PROGRADE", "prograde", "orbit"), ("RETROGRADE", "retrograde", "orbit"), ("SRFPROGRADE", "prograde", "surface"), ("SRFRETROGRADE", "retrograde", "surface") })
            {
                var k = kind;
                mgr.AddGetter(k.Item1, () => new Direction(new Steering { Kind = k.Item2, Frame = k.Item3 }, session));
            }
            for (var i = 1; i <= 10; i++)
            {
                var n = i;
                mgr.AddGetter("AG" + n, () =>
                {
                    var on = session.State.ActionGroups.Contains(n);
                    cpu.WaitsForGroup(n, on);
                    return new BooleanValue(on);
                });
            }

            mgr.AddSetter("THROTTLE", v => cpu.Throttle = Math.Max(0, Math.Min(1, Convert.ToDouble(v))));
            mgr.AddGetter("THROTTLE", () => ScalarValue.Create(cpu.Throttle));
            mgr.AddSetter("STEERING", v =>
            {
                if (v is Direction d)
                {
                    cpu.Steering = d.Steering;
                    return;
                }
                if (v is Vector vector)
                {
                    cpu.Steering = new Steering { Kind = "direction", Vector = vector.Value.Normalized };
                    return;
                }
                throw Unanswered($"LOCK STEERING TO a {v?.GetType().Name ?? "value"}");
            });
            mgr.AddSetter(new[] { "CHUTES", "CHUTESSAFE" }, v =>
            {
                if (Convert.ToBoolean(v) && !cpu.Parachutes)
                {
                    cpu.Parachutes = true;
                    cpu.Event("note", "chutes armed");
                }
            });
            foreach (var toggle in Cosmetic)
            {
                var t = toggle;
                mgr.AddSetter(t, v => cpu.Event("note", $"{t} {(Convert.ToBoolean(v) ? "on" : "off")}"));
            }
            for (var i = 1; i <= 10; i++)
            {
                var n = i;
                mgr.AddSetter("AG" + n, v =>
                {
                    if (Convert.ToBoolean(v) != session.State.ActionGroups.Contains(n))
                    {
                        cpu.ActionGroups.Add(n);
                        cpu.Event("note", $"AG{n} {(Convert.ToBoolean(v) ? "on" : "off")}");
                    }
                });
            }
            mgr.AddSetter("ABORT", _ => throw Unanswered("ABORT"));
            mgr.AddSetter("SASMODE", v => cpu.Event("note", $"SASMODE {v}"));
        }
    }

    /// <summary>kOS.dll's BindingManager without the game: bound variables go straight onto the CPU.</summary>
    sealed class SimBindingManager : IBindingManager
    {
        readonly SimShared shared;
        readonly Dictionary<string, BoundVariable> variables = new(StringComparer.OrdinalIgnoreCase);
        public SimBindingManager(SimShared shared) { this.shared = shared; }

        public void Load()
        {
            variables.Clear();
            FlightBindings.AddTo(shared, this);
        }

        public void AddBoundVariable(string name, BindingGetDlg? getDelegate, BindingSetDlg? setDelegate)
        {
            if (!variables.TryGetValue(name, out var v))
            {
                v = new BoundVariable { Name = name };
                variables.Add(name, v);
                shared.Cpu.AddVariable(v, name, local: false);
            }
            if (getDelegate != null)
            {
                v.Get = getDelegate;
            }
            if (setDelegate != null)
            {
                v.Set = setDelegate;
            }
        }

        /// <summary>Every variable bound so far.</summary>
        internal IEnumerable<BoundVariable> Variables => variables.Values;

        public void AddGetter(string name, BindingGetDlg dlg) => AddBoundVariable(name, dlg, null);
        public void AddGetter(IEnumerable<string> names, BindingGetDlg dlg) { foreach (var n in names) AddGetter(n, dlg); }
        public void AddSetter(string name, BindingSetDlg dlg) => AddBoundVariable(name, null, dlg);
        public void AddSetter(IEnumerable<string> names, BindingSetDlg dlg) { foreach (var n in names) AddSetter(n, dlg); }
        public bool HasGetter(string name) => variables.TryGetValue(name, out var v) && v.Get != null;
        public bool HasSetter(string name) => variables.TryGetValue(name, out var v) && v.Set != null;
        public void MarkVolatile(string name) => variables[name].Volatile = true;
        public void PreUpdate() { foreach (var v in variables.Values) v.ClearCache(); }
        public void PostUpdate() { }
        public void ToggleFlyByWire(string paramName, bool enabled) => shared.Owner.FlyByWire(paramName, enabled);
        public void SelectAutopilotMode(string autopilotMode) => shared.Owner.Event("note", $"SASMODE {autopilotMode}");
    }

    /// <summary>A structure whose unknown suffixes stop the script with their full name.</summary>
    abstract class Answered : Structure
    {
        protected abstract string Path { get; }

        /// <summary>The suffixes this type keeps in one table for all its instances, where it keeps any.</summary>
        protected virtual ISuffixTable? Shared => null;

        public override ISuffixResult GetSuffix(string suffixName, bool failOkay = false)
        {
            var shared = Shared?.Read(this, suffixName);
            if (shared != null)
            {
                return new SuffixResult(shared);
            }
            var r = base.GetSuffix(suffixName, failOkay: true);
            if (r != null || failOkay)
            {
                return r!;
            }
            throw FlightBindings.Unanswered($"{Path}:{suffixName.ToUpperInvariant()}");
        }

        public override BooleanValue HasSuffix(StringValue suffixName) =>
            Shared?.Has(suffixName.ToString()) == true ? true : base.HasSuffix(suffixName);

        public override ListValue GetSuffixNames()
        {
            var names = base.GetSuffixNames();
            if (Shared == null)
            {
                return names;
            }
            var all = names.OfType<StringValue>().ToList();
            foreach (var name in Shared.Names)
            {
                all.Add(name);
            }
            all.Sort((a, b) => string.CompareOrdinal(a.ToString(), b.ToString()));
            return new ListValue(all);
        }

        public override bool SetSuffix(string suffixName, object value, bool failOkay = false)
        {
            if (Shared?.Has(suffixName) != true)
            {
                return base.SetSuffix(suffixName, value, failOkay);
            }
            if (failOkay)
            {
                return false;
            }
            throw new KOSSuffixUseException("set", suffixName, this);
        }
    }

    /// <summary>One type's suffixes, read off whichever instance is asked.</summary>
    interface ISuffixTable
    {
        IEnumerable<string> Names { get; }
        bool Has(string name);
        Structure? Read(Answered of, string name);
    }

    /// <summary>
    /// The suffixes of <typeparamref name="T"/>, built once for the type. Every
    /// suffix here only reads, and none shares a name with the suffixes kOS
    /// gives every structure.
    /// </summary>
    sealed class SuffixTable<T> : ISuffixTable where T : Answered
    {
        /*
         * kOS keeps a structure's suffixes on the instance and builds them
         * again for each one. A script makes several of these structures every
         * tick, so their suffixes are kept here instead.
         */
        readonly Dictionary<string, Func<T, Structure>> read = new(StringComparer.OrdinalIgnoreCase);

        public SuffixTable<T> Add<R>(string name, Func<T, R> get) where R : Structure
        {
            read[name] = get;
            return this;
        }

        public IEnumerable<string> Names => read.Keys;
        public bool Has(string name) => read.ContainsKey(name);
        public Structure? Read(Answered of, string name) => read.TryGetValue(name, out var get) ? get((T)of) : null;
    }

    sealed class Vessel : Answered
    {
        public static readonly string[] Shortcuts = { "ALTITUDE", "APOAPSIS", "PERIAPSIS", "VERTICALSPEED", "AIRSPEED", "GROUNDSPEED", "SURFACESPEED", "MAXTHRUST", "AVAILABLETHRUST", "MASS", "LATITUDE", "LONGITUDE", "SHIPNAME", "VELOCITY", "GEOPOSITION", "ORBIT", "OBT" };
        readonly KosSession s;
        protected override string Path => "SHIP";

        public Vessel(KosSession s)
        {
            this.s = s;
            AddSuffix("ALTITUDE", new Suffix<ScalarValue>(() => s.State.Altitude));
            AddSuffix("APOAPSIS", new Suffix<ScalarValue>(() => s.State.Apoapsis));
            AddSuffix("PERIAPSIS", new Suffix<ScalarValue>(() => s.State.Periapsis));
            AddSuffix("VERTICALSPEED", new Suffix<ScalarValue>(() => s.State.VerticalSpeed));
            AddSuffix(new[] { "AIRSPEED", "GROUNDSPEED", "SURFACESPEED" }, new Suffix<ScalarValue>(() => s.State.SurfaceSpeed));
            AddSuffix(new[] { "MAXTHRUST", "AVAILABLETHRUST" }, new Suffix<ScalarValue>(() => s.State.AvailableThrust));
            AddSuffix("MASS", new Suffix<ScalarValue>(() => s.State.Mass));
            AddSuffix("LATITUDE", new Suffix<ScalarValue>(() => s.State.Latitude));
            AddSuffix("LONGITUDE", new Suffix<ScalarValue>(() => s.State.Longitude));
            AddSuffix("STATUS", new Suffix<StringValue>(() => new StringValue(s.State.Status)));
            AddSuffix(new[] { "NAME", "SHIPNAME" }, new Suffix<StringValue>(() => new StringValue("Predicted craft")));
            AddSuffix(new[] { "Q", "DYNAMICPRESSURE" }, new Suffix<ScalarValue>(() => s.State.DynamicPressure / 101.325));
            AddSuffix("VELOCITY", new Suffix<OrbitableVelocity>(() => new OrbitableVelocity(s)));
            AddSuffix("BODY", new Suffix<Body>(() => new Body(s)));
            AddSuffix("FACING", new Suffix<Direction>(() => new Direction(new Steering { Kind = "heading", Heading = s.State.Heading, Pitch = s.State.Pitch }, s)));
            AddSuffix("UP", new Suffix<Direction>(() => new Direction(new Steering { Kind = "direction", Vector = s.Up }, s)));
            AddSuffix("NORTH", new Suffix<Direction>(() => new Direction(new Steering { Kind = "direction", Vector = s.North }, s)));
            AddSuffix("POSITION", new Suffix<Vector>(() => new Vector(new Vec(0, 0, 0))));
            AddSuffix("STAGENUM", new Suffix<ScalarValue>(() => s.State.Stage));
            AddSuffix("THRUST", new Suffix<ScalarValue>(() => s.State.Thrust ?? throw FlightBindings.Unanswered("SHIP:THRUST")));
            AddSuffix("DRYMASS", new Suffix<ScalarValue>(() => s.State.DryMass ?? throw FlightBindings.Unanswered("SHIP:DRYMASS")));
            AddSuffix("RESOURCES", new Suffix<ListValue>(() => ResourceEntry.List(() => s.State.CraftResources, "SHIP:RESOURCES")));
            AddSuffix("WETMASS", new Suffix<ScalarValue>(() => s.State.WetMass ?? throw FlightBindings.Unanswered("SHIP:WETMASS")));
            AddSuffix(new[] { "ORBIT", "OBT" }, new Suffix<ShipOrbit>(() => new ShipOrbit(s)));
            AddSuffix("GEOPOSITION", new Suffix<GeoCoordinates>(() => GeoCoordinates.Under(s)));
            foreach (var kind in new[] { ("PROGRADE", "prograde", "orbit"), ("RETROGRADE", "retrograde", "orbit"), ("SRFPROGRADE", "prograde", "surface"), ("SRFRETROGRADE", "retrograde", "surface") })
            {
                var k = kind;
                AddSuffix(k.Item1, new Suffix<Direction>(() => new Direction(new Steering { Kind = k.Item2, Frame = k.Item3 }, s)));
            }
            AddSuffix("DELTAV", new Suffix<DeltaV>(() => new DeltaV(s, _ => null, "SHIP:DELTAV")));
            AddSuffix("STAGEDELTAV", new OneArgsSuffix<DeltaV, ScalarValue>(n => new DeltaV(s, _ => n.GetIntValue(), $"SHIP:STAGEDELTAV({n})")));
            AddSuffix("PARTS", new Suffix<ListValue>(() => Part.List(s, _ => true, "SHIP:PARTS")));
            AddSuffix("ENGINES", new Suffix<ListValue>(() => Part.List(s, p => p.Engine != null, "SHIP:ENGINES")));
            AddSuffix("ROOTPART", new Suffix<Part>(() => Part.List(s, _ => true, "SHIP:ROOTPART").FirstOrDefault() as Part
                ?? throw FlightBindings.Unanswered("SHIP:ROOTPART")));
            PartPicks.AddTo(this, s, AddSuffix);
        }

        /* kOS reads any resource name as a SHIP suffix, the whole craft's units of it, and a resource the craft has none of as 0. */
        public override ISuffixResult GetSuffix(string suffixName, bool failOkay = false)
        {
            var r = base.GetSuffix(suffixName, failOkay: true);
            if (r != null)
            {
                return r;
            }
            if (s.State.CraftResources is { } carried)
            {
                foreach (var kv in carried)
                {
                    if (string.Equals(kv.Key, suffixName, StringComparison.OrdinalIgnoreCase))
                    {
                        return new SuffixResult(ScalarValue.Create(kv.Value));
                    }
                }
                if (StageValues.KnownResources.Contains(suffixName))
                {
                    return new SuffixResult(ScalarValue.Create(0));
                }
            }
            if (failOkay)
            {
                return null!;
            }
            throw FlightBindings.Unanswered($"SHIP:{suffixName.ToUpperInvariant()}");
        }

        public override string ToString() => "VESSEL(\"Predicted craft\")";
    }

    /// <summary>ALT:APOAPSIS, ALT:PERIAPSIS and ALT:RADAR, the heights kOS gathers under ALT.</summary>
    sealed class Altitudes : Answered
    {
        static readonly SuffixTable<Altitudes> Suffixes = new SuffixTable<Altitudes>()
            .Add<ScalarValue>("APOAPSIS", a => a.s.State.Apoapsis)
            .Add<ScalarValue>("PERIAPSIS", a => a.s.State.Periapsis)
            .Add<ScalarValue>("RADAR", a => a.s.State.Radar ?? throw FlightBindings.Unanswered("ALT:RADAR"));
        readonly KosSession s;
        protected override string Path => "ALT";
        protected override ISuffixTable Shared => Suffixes;

        public Altitudes(KosSession s) { this.s = s; }
    }

    /// <summary>SHIP:VELOCITY, against the body and against the air.</summary>
    sealed class OrbitableVelocity : Answered
    {
        static readonly SuffixTable<OrbitableVelocity> Suffixes = new SuffixTable<OrbitableVelocity>()
            .Add<Vector>("SURFACE", v => new Vector(v.s.State.SurfaceVelocity))
            .Add<Vector>("ORBIT", v => new Vector(v.s.State.Velocity));
        readonly KosSession s;
        protected override string Path => "SHIP:VELOCITY";
        protected override ISuffixTable Shared => Suffixes;

        public OrbitableVelocity(KosSession s) { this.s = s; }
    }

    sealed class StageValues : Answered
    {
        public static readonly HashSet<string> KnownResources = new(StringComparer.OrdinalIgnoreCase) { "LIQUIDFUEL", "OXIDIZER", "SOLIDFUEL", "MONOPROPELLANT", "XENONGAS", "ELECTRICCHARGE", "ORE", "INTAKEAIR", "ABLATOR" };
        readonly KosSession s;
        protected override string Path => "STAGE";

        public StageValues(KosSession s)
        {
            this.s = s;
            AddSuffix("NUMBER", new Suffix<ScalarValue>(() => s.State.Stage));
            AddSuffix("READY", new Suffix<BooleanValue>(() => s.StageReady));
            AddSuffix("RESOURCES", new Suffix<ListValue>(() => ResourceEntry.List(() => s.State.StageResources, "STAGE:RESOURCES")));
            AddSuffix("RESOURCESLEX", new Suffix<Lexicon>(() => ResourceEntry.Lexicon(() => s.State.StageResources, "STAGE:RESOURCESLEX")));
            AddSuffix("DELTAV", new Suffix<DeltaV>(() => new DeltaV(s, now => now.Stage, "STAGE:DELTAV")));
        }

        /* kOS reads any resource name as a STAGE suffix, and a resource the stage has none of as 0. */
        public override ISuffixResult GetSuffix(string suffixName, bool failOkay = false)
        {
            var r = base.GetSuffix(suffixName, failOkay: true);
            if (r != null)
            {
                return r;
            }
            foreach (var kv in s.State.StageResources)
            {
                if (string.Equals(kv.Key, suffixName, StringComparison.OrdinalIgnoreCase))
                {
                    return new SuffixResult(ScalarValue.Create(kv.Value));
                }
            }
            if (KnownResources.Contains(suffixName))
            {
                return new SuffixResult(ScalarValue.Create(0));
            }
            if (failOkay)
            {
                return null!;
            }
            throw FlightBindings.Unanswered($"STAGE:{suffixName.ToUpperInvariant()}");
        }
    }

    /// <summary>
    /// One entry of a RESOURCES list or RESOURCESLEX lexicon. The prediction
    /// sends an amount per resource and no capacity, so CAPACITY and every other
    /// suffix stops the script naming it.
    /// </summary>
    sealed class ResourceEntry : Answered
    {
        readonly string name;
        protected override string Path => "RESOURCE";

        /* An entry a script holds in a variable reads the current state by name on every AMOUNT, as a kOS one does. */
        ResourceEntry(string name, Func<Dictionary<string, double>?> source)
        {
            this.name = name;
            AddSuffix("NAME", new Suffix<StringValue>(() => new StringValue(this.name)));
            AddSuffix("AMOUNT", new Suffix<ScalarValue>(() =>
            {
                var now = source();
                if (now != null)
                {
                    foreach (var kv in now)
                    {
                        if (string.Equals(kv.Key, this.name, StringComparison.OrdinalIgnoreCase))
                        {
                            return kv.Value;
                        }
                    }
                }
                return 0;
            }));
        }

        public static ListValue List(Func<Dictionary<string, double>?> source, string path) =>
            ListValue.CreateList((source() ?? throw FlightBindings.Unanswered(path)).Keys.Select(k => new ResourceEntry(k, source)));

        public static Lexicon Lexicon(Func<Dictionary<string, double>?> source, string path)
        {
            var lex = new Lexicon();
            foreach (var k in (source() ?? throw FlightBindings.Unanswered(path)).Keys)
            {
                lex.Add(new StringValue(k), new ResourceEntry(k, source));
            }
            return lex;
        }

        public override string ToString() => $"RESOURCE(\"{name}\")";
    }

    /// <summary>The body the craft is about, from the prediction's own figures for it.</summary>
    sealed class Body : Answered
    {
        static readonly SuffixTable<Body> Suffixes = new SuffixTable<Body>()
            .Add<StringValue>("NAME", b => new StringValue(b.s.State.Body))
            .Add<ScalarValue>("MU", b => b.s.State.BodyMu)
            .Add<ScalarValue>("RADIUS", b => b.s.State.BodyRadius)
            .Add<Vector>("POSITION", b => new Vector(-b.s.State.Position));
        readonly KosSession s;
        readonly string name;
        protected override string Path => name.ToUpperInvariant();
        protected override ISuffixTable Shared => Suffixes;

        public Body(KosSession s)
        {
            this.s = s;
            name = s.State.Body;
            AddSuffix("ATM", new Suffix<Atmosphere>(() => new Atmosphere(s)));
            /* KSP's own gravitational constant, which it divides the body's gravitational parameter by. */
            AddSuffix("MASS", new Suffix<ScalarValue>(() => s.State.BodyMu / 6.67408e-11));
            if (s.State.RotationPeriod is double period)
            {
                AddSuffix("ROTATIONPERIOD", new Suffix<ScalarValue>(() => period));
            }
        }

        public override string ToString() => $"BODY(\"{name}\")";
    }

    sealed class TimeStamp : Answered
    {
        static readonly SuffixTable<TimeStamp> Suffixes = new SuffixTable<TimeStamp>()
            .Add<ScalarValue>("SECONDS", t => t.s.State.T);
        readonly KosSession s;
        protected override string Path => "TIME";
        protected override ISuffixTable Shared => Suffixes;

        public TimeStamp(KosSession s) { this.s = s; }
    }

    /// <summary>ETA:APOAPSIS and ETA:PERIAPSIS, where the predicted path has them ahead.</summary>
    sealed class OrbitEta : Answered
    {
        static readonly SuffixTable<OrbitEta> Suffixes = new SuffixTable<OrbitEta>()
            .Add<ScalarValue>("APOAPSIS", e => e.s.State.TimeToApoapsis ?? throw FlightBindings.Unanswered("ETA:APOAPSIS on a path with no apoapsis ahead"))
            .Add<ScalarValue>("PERIAPSIS", e => e.s.State.TimeToPeriapsis ?? throw FlightBindings.Unanswered("ETA:PERIAPSIS on a path with no periapsis ahead"));
        readonly KosSession s;
        protected override string Path => "ETA";
        protected override ISuffixTable Shared => Suffixes;

        public OrbitEta(KosSession s) { this.s = s; }
    }

    /// <summary>Where the craft steers or points: HEADING(), PROGRADE, RETROGRADE and their surface forms, UP, NORTH and FACING, each with the vector it points along.</summary>
    sealed class Direction : Answered
    {
        static readonly SuffixTable<Direction> Suffixes = new SuffixTable<Direction>()
            .Add<Vector>("VECTOR", d => new Vector(d.session.Along(d.Steering)))
            .Add<Vector>("FOREVECTOR", d => new Vector(d.session.Along(d.Steering)));
        public readonly Steering Steering;
        readonly KosSession session;
        protected override string Path => ToString();
        protected override ISuffixTable Shared => Suffixes;

        public Direction(Steering steering, KosSession session)
        {
            Steering = steering;
            this.session = session;
        }

        public override string ToString() => Steering.Kind switch
        {
            "heading" => $"HEADING({Steering.Heading:0.##}, {Steering.Pitch:0.##})",
            "direction" => "DIRECTION",
            _ => $"{(Steering.Frame == "surface" ? "SRF" : "")}{Steering.Kind.ToUpperInvariant()}",
        };
    }

    /// <summary>The plan's picked target, as TARGET gives it.</summary>
    sealed class Target : Answered
    {
        readonly string name;
        protected override string Path => "TARGET";

        public Target(KosSession s)
        {
            var target = s.State.Target!;
            name = target.Name;
            AddSuffix("NAME", new Suffix<StringValue>(() => new StringValue(name)));
            AddSuffix("POSITION", new Suffix<Vector>(() => new Vector(s.State.Target?.Position ?? target.Position)));
            AddSuffix("DISTANCE", new Suffix<ScalarValue>(() => (s.State.Target?.Position ?? target.Position).Length));
            AddSuffix("VELOCITY", new Suffix<TargetVelocity>(() => new TargetVelocity(s.State.Target?.Velocity ?? target.Velocity, s.State.Velocity)));
            if (target.Orbit is OrbitState orbit)
            {
                AddSuffix(new[] { "ORBIT", "OBT" }, new Suffix<TargetOrbit>(() => new TargetOrbit(orbit)));
                if (target.Vessel)
                {
                    AddSuffix("APOAPSIS", new Suffix<ScalarValue>(() => orbit.Apoapsis));
                    AddSuffix("PERIAPSIS", new Suffix<ScalarValue>(() => orbit.Periapsis));
                }
            }
            if (target.Vessel)
            {
                AddSuffix("SHIPNAME", new Suffix<StringValue>(() => new StringValue(name)));
            }
        }

        public override string ToString() => $"TARGET(\"{name}\")";
    }

    /// <summary>
    /// A manoeuvre node of the plan. Each suffix reads the node as it is at
    /// that tick, so a script that keeps the node in a variable sees its Δv
    /// shrink as the craft burns toward it. A node the plan has flown stays
    /// in the game until it is removed, asking for the velocity it aimed at
    /// less the craft's velocity now. A removed node keeps the time and
    /// components it last read, and its Δv is kOS's own error.
    /// </summary>
    sealed class Node : Answered
    {
        readonly KosSession session;
        readonly string id;
        NodeState last;
        Vec seenAt;
        NodeState? removed;
        protected override string Path => "NODE";

        public Node(KosSession s, NodeState node)
        {
            session = s;
            id = node.Id;
            last = node;
            seenAt = s.State.Velocity;
            AddSuffix("ETA", new Suffix<ScalarValue>(() => Now().At - s.State.T));
            AddSuffix("TIME", new Suffix<ScalarValue>(() => Now().At));
            AddSuffix(new[] { "DELTAV", "BURNVECTOR" }, new Suffix<Vector>(() => s.Removed(id)
                ? throw new KOSException("Must attach node first")
                : new Vector(Now().BurnVector)));
            AddSuffix("PROGRADE", new Suffix<ScalarValue>(() => Now().Prograde));
            AddSuffix("NORMAL", new Suffix<ScalarValue>(() => Now().Normal));
            AddSuffix("RADIALOUT", new Suffix<ScalarValue>(() => Now().Radial));
        }

        public override string ToString() => $"NODE({last.At:0}, {last.Prograde:0.#}, {last.Normal:0.#}, {last.Radial:0.#})";

        NodeState Now()
        {
            if (session.Removed(id))
            {
                return removed ??= last;
            }
            if (session.State.Nodes.FirstOrDefault(n => n.Id == id) is NodeState listed)
            {
                seenAt = session.State.Velocity;
                return last = listed;
            }
            return Left(session.State, last, seenAt);
        }

        /// <summary>REMOVE: takes this node out of the flight plan, keeping what it last read.</summary>
        public void Remove()
        {
            if (!session.Removed(id))
            {
                removed = Now();
                session.RemoveNode(id);
            }
        }

        /* What is left of a node last listed when the craft's velocity was `seenAt`, along the craft's orbit as it is now. */
        static NodeState Left(CraftState now, NodeState listed, Vec seenAt)
        {
            var burn = listed.BurnVector - (now.Velocity - seenAt);
            var prograde = now.Velocity.Normalized;
            var normal = Vec.Cross(now.Position, now.Velocity).Normalized;
            var radial = Vec.Cross(prograde, normal).Normalized;
            return new NodeState
            {
                Id = listed.Id,
                At = listed.At,
                BurnVector = burn,
                Prograde = Vec.Dot(burn, prograde),
                Normal = Vec.Dot(burn, normal),
                Radial = Vec.Dot(burn, radial),
            };
        }
    }

    /// <summary>TARGET:ORBIT: the target's own orbit about its body.</summary>
    sealed class TargetOrbit : Answered
    {
        /* The target flies on rails, so its orbit is the one the game lists, answered as given. */
        static readonly SuffixTable<TargetOrbit> Suffixes = new SuffixTable<TargetOrbit>()
            .Add<ScalarValue>("APOAPSIS", t => t.o.Apoapsis)
            .Add<ScalarValue>("PERIAPSIS", t => t.o.Periapsis)
            .Add<ScalarValue>("SEMIMAJORAXIS", t => t.o.SemiMajorAxis)
            .Add<ScalarValue>("ECCENTRICITY", t => t.o.Eccentricity)
            .Add<ScalarValue>("INCLINATION", t => t.o.Inclination)
            .Add<ScalarValue>("LAN", t => t.o.Lan)
            .Add<ScalarValue>("LONGITUDEOFASCENDINGNODE", t => t.o.Lan)
            .Add<ScalarValue>("ARGUMENTOFPERIAPSIS", t => t.o.ArgumentOfPeriapsis)
            .Add<ScalarValue>("PERIOD", t => t.o.Period)
            .Add<OrbitBody>("BODY", t => new OrbitBody(t.o.Body));
        readonly OrbitState o;
        protected override string Path => "TARGET:ORBIT";
        protected override ISuffixTable Shared => Suffixes;

        public TargetOrbit(OrbitState o) { this.o = o; }
    }

    /// <summary>TARGET:ORBIT:BODY, answered by its name.</summary>
    sealed class OrbitBody : Answered
    {
        static readonly SuffixTable<OrbitBody> Suffixes = new SuffixTable<OrbitBody>()
            .Add<StringValue>("NAME", b => new StringValue(b.name));
        readonly string name;
        protected override string Path => "TARGET:ORBIT:BODY";
        protected override ISuffixTable Shared => Suffixes;

        public OrbitBody(string name) { this.name = name; }

        public override string ToString() => $"BODY(\"{name}\")";
    }

    /// <summary>TARGET:VELOCITY: the target's own velocity, with the craft's added back to the velocity against it.</summary>
    sealed class TargetVelocity : Answered
    {
        static readonly SuffixTable<TargetVelocity> Suffixes = new SuffixTable<TargetVelocity>()
            .Add<Vector>("ORBIT", v => new Vector(v.relative + v.craft));
        readonly Vec relative;
        readonly Vec craft;
        protected override string Path => "TARGET:VELOCITY";
        protected override ISuffixTable Shared => Suffixes;

        public TargetVelocity(Vec relative, Vec craft)
        {
            this.relative = relative;
            this.craft = craft;
        }
    }

    /// <summary>
    /// ADDONS. The add-ons kOS ships bindings for answer AVAILABLE as false, as
    /// in a game without them. ADDONS:GONOGO is there, and RETURN notes what
    /// it is handed.
    /// </summary>
    sealed class Addons : Answered
    {
        static readonly string[] Known = { "AGX", "KAC", "RT", "TR", "KERBCAST" };
        protected override string Path => "ADDONS";

        public Addons(KosSession s)
        {
            foreach (var name in Known)
            {
                var n = name;
                AddSuffix(n, new Suffix<Addon>(() => new Addon(n)));
            }
            AddSuffix("GONOGO", new Suffix<GonogoAddon>(() => new GonogoAddon()));
            AddSuffix(new[] { "AVAILABLE", "HASADDON" }, new OneArgsSuffix<BooleanValue, StringValue>(name => string.Equals(name.ToString(), "GONOGO", StringComparison.OrdinalIgnoreCase)));
        }
    }

    sealed class Addon : Answered
    {
        readonly string name;
        protected override string Path => $"ADDONS:{name}";

        public Addon(string name)
        {
            this.name = name;
            AddSuffix("AVAILABLE", new Suffix<BooleanValue>(() => false));
        }
    }

    sealed class GonogoAddon : Answered
    {
        protected override string Path => "ADDONS:GONOGO";

        public GonogoAddon()
        {
            AddSuffix("AVAILABLE", new Suffix<BooleanValue>(() => true));
            AddSuffix(new[] { "RETURN", "LOG" }, new OneArgsSuffix<Structure>(_ => { }));
        }
    }
}
