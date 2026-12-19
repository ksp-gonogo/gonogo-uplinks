using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;
using kOS.Safe.Exceptions;
using kOS.Safe.Function;

namespace Gonogo.KosUplink.Sim
{
    /*
     * Each structure here reads the craft as it is at the tick it is asked,
     * as kOS's own do, so one a script keeps in a variable follows the craft.
     */

    /// <summary>SHIP:ORBIT: the craft's own orbit about the body it is in.</summary>
    sealed class ShipOrbit : Answered
    {
        static readonly SuffixTable<ShipOrbit> Suffixes = new SuffixTable<ShipOrbit>()
            .Add<StringValue>("NAME", _ => new StringValue("Predicted craft"))
            .Add<ScalarValue>("APOAPSIS", o => o.s.State.Apoapsis)
            .Add<ScalarValue>("PERIAPSIS", o => o.s.State.Periapsis)
            .Add<ScalarValue>("SEMIMAJORAXIS", o => o.Now.SemiMajorAxis)
            .Add<ScalarValue>("SEMIMINORAXIS", o => o.Now.Eccentricity < 1
                ? o.Now.SemiMajorAxis * Math.Sqrt(1 - o.Now.Eccentricity * o.Now.Eccentricity)
                : throw FlightBindings.Unanswered("SHIP:ORBIT:SEMIMINORAXIS on a path that does not close"))
            .Add<ScalarValue>("ECCENTRICITY", o => o.Now.Eccentricity)
            .Add<ScalarValue>("INCLINATION", o => o.Now.Inclination)
            .Add<ScalarValue>("LAN", o => o.Now.Lan)
            .Add<ScalarValue>("LONGITUDEOFASCENDINGNODE", o => o.Now.Lan)
            .Add<ScalarValue>("ARGUMENTOFPERIAPSIS", o => o.Now.ArgumentOfPeriapsis)
            .Add<ScalarValue>("TRUEANOMALY", o => o.Now.TrueAnomaly)
            .Add<ScalarValue>("MEANANOMALYATEPOCH", o => o.Now.MeanAnomaly)
            .Add<ScalarValue>("EPOCH", o => o.s.State.T)
            .Add<ScalarValue>("PERIOD", o => o.Now.Period ?? throw FlightBindings.Unanswered("SHIP:ORBIT:PERIOD on a path that does not close"))
            .Add<Body>("BODY", o => new Body(o.s))
            .Add<OrbitEta>("ETA", o => new OrbitEta(o.s))
            .Add<Vector>("POSITION", _ => new Vector(new Vec(0, 0, 0)))
            .Add<OrbitableVelocity>("VELOCITY", o => new OrbitableVelocity(o.s));
        readonly KosSession s;
        protected override string Path => "SHIP:ORBIT";
        protected override ISuffixTable Shared => Suffixes;

        public ShipOrbit(KosSession s)
        {
            this.s = s;
            _ = Now;
        }

        ShipOrbitState Now => s.State.Orbit ?? throw FlightBindings.Unanswered("SHIP:ORBIT");

        public override string ToString() => "ORBIT(\"Predicted craft\")";
    }

    /// <summary>SHIP:DELTAV, SHIP:STAGEDELTAV(n) and STAGE:DELTAV: the Δv of one stage still to burn, or of all of them.</summary>
    sealed class DeltaV : Answered
    {
        static readonly SuffixTable<DeltaV> Suffixes = new SuffixTable<DeltaV>()
            .Add<ScalarValue>("CURRENT", d => d.Sum(r => r.Current))
            .Add<ScalarValue>("VACUUM", d => d.Sum(r => r.Vacuum))
            .Add<ScalarValue>("ASL", d => d.Sum(r => r.SeaLevel))
            .Add<ScalarValue>("DURATION", d => d.Sum(r => r.Duration));
        readonly KosSession s;
        readonly Func<CraftState, int?> stage;
        readonly string path;
        protected override string Path => path;
        protected override ISuffixTable Shared => Suffixes;

        /// <param name="stage">The stage to read, from the state at the tick it is read, or null for every stage.</param>
        public DeltaV(KosSession s, Func<CraftState, int?> stage, string path)
        {
            this.s = s;
            this.stage = stage;
            this.path = path;
            AddSuffix("FORCECALC", new NoArgsVoidSuffix(() => { }));
        }

        /* A stage that burns nothing has no row, and kOS reads it as 0. */
        double Sum(Func<StageDeltaVState, double> pick)
        {
            var rows = s.State.StageDeltaV ?? throw FlightBindings.Unanswered(path);
            var only = stage(s.State);
            return rows.Where(r => only == null || r.Stage == only).Sum(pick);
        }
    }

    /// <summary>One part of the craft, with an engine's suffixes where it has one.</summary>
    sealed class Part : Answered
    {
        readonly KosSession s;
        readonly string id;
        readonly string name;
        readonly bool engine;
        protected override string Path => engine ? "ENGINE" : "PART";

        public Part(KosSession s, PartState part)
        {
            this.s = s;
            id = part.Id;
            name = part.Name;
            engine = part.Engine != null;
            AddSuffix("NAME", new Suffix<StringValue>(() => new StringValue(name)));
            AddSuffix("TITLE", new Suffix<StringValue>(() => new StringValue(Now().Title)));
            AddSuffix("UID", new Suffix<StringValue>(() => new StringValue(id)));
            AddSuffix("STAGE", new Suffix<ScalarValue>(() => Now().Stage));
            AddSuffix("DECOUPLEDIN", new Suffix<ScalarValue>(() => Now().DecoupledIn));
            AddSuffix("MASS", new Suffix<ScalarValue>(() => Now().Mass));
            AddSuffix("DRYMASS", new Suffix<ScalarValue>(() => Now().DryMass));
            AddSuffix("WETMASS", new Suffix<ScalarValue>(() => Now().WetMass));
            AddSuffix("RESOURCES", new Suffix<ListValue>(() => ListValue.CreateList(Now().Resources.Keys.Select(r => new PartResource(s, id, r)))));
            AddSuffix("HASPARENT", new Suffix<BooleanValue>(() => Now().ParentId != null));
            AddSuffix("PARENT", new Suffix<Part>(() => Now().ParentId is string parent
                ? new Part(s, Find(s, parent, "PART:PARENT"))
                : throw new KOSException("The root part has no parent")));
            AddSuffix("CHILDREN", new Suffix<ListValue>(() =>
            {
                Now();
                return ListValue.CreateList(s.State.Parts!.Where(p => p.ParentId == id).Select(p => new Part(s, p)));
            }));
            AddSuffix("SHIP", new Suffix<Vessel>(() => new Vessel(s)));
            if (!engine)
            {
                return;
            }
            AddSuffix("THRUST", new Suffix<ScalarValue>(() => Engine().Thrust));
            AddSuffix("AVAILABLETHRUST", new Suffix<ScalarValue>(() => Engine().AvailableThrust));
            AddSuffix("MAXTHRUST", new Suffix<ScalarValue>(() => Engine().MaxThrust));
            AddSuffix("MASSFLOW", new Suffix<ScalarValue>(() => Engine().MassFlow));
            AddSuffix("ISP", new Suffix<ScalarValue>(() => Engine().Isp));
            AddSuffix(new[] { "VISP", "VACUUMISP" }, new Suffix<ScalarValue>(() => Engine().IspVacuum));
            AddSuffix(new[] { "SLISP", "SEALEVELISP" }, new Suffix<ScalarValue>(() => Engine().IspSeaLevel));
            AddSuffix("IGNITION", new Suffix<BooleanValue>(() => Engine().State != "inactive"));
            AddSuffix("FLAMEOUT", new Suffix<BooleanValue>(() => Engine().State == "flamed-out"));
        }

        /* A part the craft has dropped flies on as another craft, which the prediction does not follow. */
        PartState Now() => Find(s, id, $"{Path} of a part the craft has dropped");

        EngineState Engine() => Now().Engine!;

        public static PartState Find(KosSession s, string id, string what) =>
            (s.State.Parts ?? throw FlightBindings.Unanswered("SHIP:PARTS")).FirstOrDefault(p => p.Id == id)
            ?? throw FlightBindings.Unanswered(what);

        public static ListValue List(KosSession s, Func<PartState, bool> keep, string path) =>
            ListValue.CreateList((s.State.Parts ?? throw FlightBindings.Unanswered(path)).Where(keep).Select(p => new Part(s, p)));

        public override string ToString() => $"{(engine ? "ENGINE" : "PART")}(\"{name}\", uid={id})";
    }

    /// <summary>One resource of one part: what it holds and the most it can hold.</summary>
    sealed class PartResource : Answered
    {
        readonly KosSession s;
        readonly string part;
        readonly string name;
        protected override string Path => "RESOURCE";

        public PartResource(KosSession s, string part, string name)
        {
            this.s = s;
            this.part = part;
            this.name = name;
            AddSuffix("NAME", new Suffix<StringValue>(() => new StringValue(this.name)));
            AddSuffix("AMOUNT", new Suffix<ScalarValue>(() => Held().Amount));
            AddSuffix("CAPACITY", new Suffix<ScalarValue>(() => Held().Capacity));
        }

        (double Amount, double Capacity) Held() =>
            Part.Find(s, part, "RESOURCE of a part the craft has dropped").Resources.TryGetValue(name, out var held) ? held : (0, 0);

        public override string ToString() => $"RESOURCE(\"{name}\")";
    }

    /// <summary>
    /// A place on the body by latitude and longitude, as SHIP:GEOPOSITION and
    /// LATLNG() give it. The ground's height is known only under the craft, so
    /// TERRAINHEIGHT, POSITION and DISTANCE answer only for the place the craft
    /// was over when it was read.
    /// </summary>
    sealed class GeoCoordinates : Answered
    {
        const double Deg = Math.PI / 180;
        static readonly SuffixTable<GeoCoordinates> Suffixes = new SuffixTable<GeoCoordinates>()
            .Add<ScalarValue>("LAT", g => g.lat)
            .Add<ScalarValue>("LNG", g => g.lng)
            .Add<Body>("BODY", g => new Body(g.s))
            .Add<ScalarValue>("TERRAINHEIGHT", g => g.Terrain("TERRAINHEIGHT"))
            .Add<Vector>("POSITION", g => new Vector(g.At(g.Terrain("POSITION"))))
            .Add<ScalarValue>("DISTANCE", g => g.At(g.Terrain("DISTANCE")).Length)
            .Add<ScalarValue>("HEADING", g => g.Heading());
        readonly KosSession s;
        readonly double lat;
        readonly double lng;
        readonly double? terrain;
        protected override string Path => "GEOPOSITION";
        protected override ISuffixTable Shared => Suffixes;

        public GeoCoordinates(KosSession s, double lat, double lng, double? terrain)
        {
            this.s = s;
            this.lat = lat;
            this.lng = lng;
            this.terrain = terrain;
            AddSuffix("ALTITUDEPOSITION", new OneArgsSuffix<Vector, ScalarValue>(alt => new Vector(At(alt))));
        }

        /// <summary>The place the craft is over now, with the ground's height there where the prediction gives it.</summary>
        public static GeoCoordinates Under(KosSession s) =>
            new(s, s.State.Latitude, s.State.Longitude, s.State.Radar is double radar ? s.State.Altitude - radar : null);

        double Terrain(string suffix) => terrain ?? throw FlightBindings.Unanswered($"GEOPOSITION:{suffix} away from the craft");

        /* The body turns under the craft, so the place sits its difference in longitude east of the craft's own meridian now. */
        Vec At(double altitude)
        {
            var craft = s.State.Position;
            var azimuth = Math.Atan2(craft.Y, craft.X) + (lng - s.State.Longitude) * Deg;
            var r = s.State.BodyRadius + altitude;
            var place = new Vec(r * Math.Cos(lat * Deg) * Math.Cos(azimuth), r * Math.Cos(lat * Deg) * Math.Sin(azimuth), r * Math.Sin(lat * Deg));
            return place - craft;
        }

        /* The compass heading of the great circle from the place under the craft to this one. */
        double Heading()
        {
            var from = s.State.Latitude * Deg;
            var to = lat * Deg;
            var dl = (lng - s.State.Longitude) * Deg;
            var y = Math.Sin(dl) * Math.Cos(to);
            var x = Math.Cos(from) * Math.Sin(to) - Math.Sin(from) * Math.Cos(to) * Math.Cos(dl);
            return (Math.Atan2(y, x) / Deg + 360) % 360;
        }

        public override string ToString() => $"LATLNG({lat}, {lng})";
    }

    /// <summary>BODY:ATM: whether the body has air and how high it reaches.</summary>
    sealed class Atmosphere : Answered
    {
        static readonly SuffixTable<Atmosphere> Suffixes = new SuffixTable<Atmosphere>()
            .Add<StringValue>("BODY", a => new StringValue(a.s.State.Body))
            .Add<BooleanValue>("EXISTS", a => a.s.State.AtmosphereDepth > 0)
            .Add<ScalarValue>("HEIGHT", a => a.s.State.AtmosphereDepth);
        readonly KosSession s;
        protected override string Path => "BODY:ATM";
        protected override ISuffixTable Shared => Suffixes;

        public Atmosphere(KosSession s) { this.s = s; }
    }

    /// <summary>LATLNG(lat, lng): a place on the body the craft is about.</summary>
    sealed class LatLngFunction : SafeFunctionBase
    {
        public override void Execute(kOS.Safe.SafeSharedObjects shared)
        {
            var lng = GetDouble(PopValueAssert(shared));
            var lat = GetDouble(PopValueAssert(shared));
            AssertArgBottomAndConsume(shared);
            ReturnValue = new GeoCoordinates(((SimShared)shared).Owner.Session, lat, lng, null);
        }
    }

    /// <summary>LIST PARTS IN x and LIST ENGINES IN x. Every other kind of list stops the script with its name.</summary>
    sealed class BuildListFunction : SafeFunctionBase
    {
        public override void Execute(kOS.Safe.SafeSharedObjects shared)
        {
            var kind = PopValueAssert(shared).ToString();
            AssertArgBottomAndConsume(shared);
            var session = ((SimShared)shared).Owner.Session;
            ReturnValue = kind.ToLowerInvariant() switch
            {
                "parts" => Part.List(session, _ => true, "LIST PARTS"),
                "engines" => Part.List(session, p => p.Engine != null, "LIST ENGINES"),
                _ => throw FlightBindings.Unanswered($"LIST {kind.ToUpperInvariant()}"),
            };
        }
    }

    /// <summary>The SHIP suffixes that pick parts by name or title, exactly or by pattern.</summary>
    static class PartPicks
    {
        public static void AddTo(Vessel ship, KosSession s, Action<string, ISuffix> add)
        {
            add("PARTSNAMED", new OneArgsSuffix<ListValue, StringValue>(n => Part.List(s, p => Same(p.Name, n), "SHIP:PARTSNAMED")));
            add("PARTSTITLED", new OneArgsSuffix<ListValue, StringValue>(t => Part.List(s, p => Same(p.Title, t), "SHIP:PARTSTITLED")));
            add("PARTSNAMEDPATTERN", new OneArgsSuffix<ListValue, StringValue>(n => Part.List(s, p => Matches(p.Name, n), "SHIP:PARTSNAMEDPATTERN")));
            add("PARTSTITLEDPATTERN", new OneArgsSuffix<ListValue, StringValue>(t => Part.List(s, p => Matches(p.Title, t), "SHIP:PARTSTITLEDPATTERN")));
        }

        static bool Same(string a, StringValue b) => string.Equals(a, b.ToString(), StringComparison.OrdinalIgnoreCase);

        static bool Matches(string a, StringValue pattern) => Regex.IsMatch(a, pattern.ToString(), RegexOptions.IgnoreCase);
    }
}
