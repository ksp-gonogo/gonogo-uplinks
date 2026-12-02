using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// The simulation's one door: a request as JSON in, an answer as JSON out.
    /// The plugin reaches it by reflection once it has loaded this assembly, so
    /// nothing else of it is bound at compile time.
    ///
    /// Requests, by <c>op</c>:
    /// <list type="bullet">
    /// <item><c>open</c> with <c>cpus</c> (each a tag, a boot path, a capacity and its files by path) and an optional <c>archive</c> folder: answers <c>session</c>, <c>packs</c> true for a simulation that takes packed reviews, <c>batches</c> true for one that takes a <c>batch</c>, <c>rates</c> true for one that reviews a held command that moves at a rate and <c>wholes</c> true for one that takes a packed review marked <c>whole</c></item>
    /// <item><c>review</c> with <c>session</c>, <c>states</c>, <c>held</c>, <c>throttleTolerance</c> and <c>steeringDegrees</c>: answers <c>held</c>, <c>command</c>, <c>events</c> and <c>running</c>, with <c>stepped</c>, the ticks the CPUs were stepped through, and <c>work</c>, the milliseconds that took. With <c>ticks</c> and <c>at</c> its states are packed, as <see cref="SimPacking"/> reads them, and <c>held</c> counts the unpacked ticks; with <c>whole</c> its first key state builds on nothing. With <c>rate</c> (<c>from</c> in run seconds, <c>throttle</c> a second, <c>heading</c> and <c>pitch</c> in degrees a second) each tick is compared against <c>held</c> moved on to that tick's time at it</item>
    /// <item><c>close</c> with <c>session</c></item>
    /// <item><c>batch</c> with <c>requests</c>, each a <c>requestId</c> and the <c>body</c> of one request other than an <c>open</c>: answers each in turn under its own id, as if it had come alone, and nothing for the batch itself</item>
    /// <item><c>check</c> with <c>text</c> and an optional <c>path</c>: compiles the text without running it, needing no session, and answers <c>diagnostics</c>, each a 1-based <c>line</c>, a 1-based <c>column</c> or null, and kOS's <c>message</c></item>
    /// </list>
    /// A request that fails answers <c>error</c>.
    /// </summary>
    public static class KosSimEntry
    {
        static readonly object Gate = new();
        /// <summary>
        /// The most sessions kept before an open starts dropping abandoned ones:
        /// about twice the 33 runs a prediction can fly at once (four workers
        /// sharing batches of eight, plus the main run).
        /// </summary>
        public const int MaxSessions = 64;

        /// <summary>
        /// The most sessions open at all. Past <see cref="MaxSessions"/> an open
        /// drops only a session idle for <see cref="IdleMilliseconds"/>; if none is,
        /// the open is refused up to here, so a run still flying is never dropped
        /// and memory stays bounded.
        /// </summary>
        public const int HardLimit = 256;

        /// <summary>How long a session goes unused before it counts as abandoned by a prediction that never closed it.</summary>
        public const long IdleMilliseconds = 60_000;

        /// <summary>The clock idleness is read from, in milliseconds. Replaced by tests.</summary>
        public static Func<long> Clock = Real;

        /// <summary>The real clock, in milliseconds from an arbitrary start.</summary>
        public static long Real() => System.Diagnostics.Stopwatch.GetTimestamp() * 1000 / System.Diagnostics.Stopwatch.Frequency;

        static readonly Dictionary<int, KosSession> Sessions = new();
        static readonly Dictionary<int, long> LastUsed = new();
        static int next = 1;
        /* Every session numbered below this was opened before the editor was last left. */
        static int retiredBelow = 1;

        /// <summary>How many sessions are open, for the host to know when its thread can stop.</summary>
        public static int Open
        {
            get
            {
                lock (Gate)
                {
                    return Sessions.Count;
                }
            }
        }

        /// <summary>
        /// Answers one request. A request for a session opened before the last
        /// <c>closeAll</c> belongs to an editor already left and answers null,
        /// for the host to send nothing.
        /// </summary>
        public static string? Handle(string request)
        {
            try
            {
                return Handle(MiniJson.Parse(request, "states") as Dictionary<string, object?> ?? throw new FormatException("a request is an object"));
            }
            catch (Exception e)
            {
                return Failed(e);
            }
        }

        /// <summary>
        /// Answers what one command carried, through <paramref name="answer"/>
        /// by request id: its one request under <paramref name="requestId"/>,
        /// or each request of a <c>batch</c> under its own id as it is done. A
        /// request that <see cref="Handle(string)"/> would leave unanswered is
        /// left unanswered here. With <paramref name="sessionOnly"/> only a
        /// <c>review</c> and a <c>close</c> are taken, alone or in a batch, and
        /// anything else is answered with an error.
        /// </summary>
        public static void Answer(string requestId, string request, bool sessionOnly, Action<string, string> answer)
        {
            Dictionary<string, object?> body;
            try
            {
                body = MiniJson.Parse(request, "states") as Dictionary<string, object?> ?? throw new FormatException("a request is an object");
            }
            catch (Exception e)
            {
                answer(requestId, Failed(e));
                return;
            }
            if (Text(body, "op") != "batch")
            {
                var reply = sessionOnly && !StepsASession(body) ? Failed(NotAStep(body)) : Handle(body);
                if (reply != null)
                {
                    answer(requestId, reply);
                }
                return;
            }
            foreach (var entry in List(body, "requests"))
            {
                if (entry is not Dictionary<string, object?> one || Text(one, "requestId") == "")
                {
                    continue;
                }
                var inner = one.TryGetValue("body", out var b) ? b as Dictionary<string, object?> : null;
                /* An open reads the craft in the editor, which only the game's own thread can, so it comes alone. */
                var reply = inner == null ? Failed(new FormatException("a request is an object"))
                    : Text(inner, "op") == "open" ? Failed(new FormatException("an open is asked on its own"))
                    : sessionOnly && !StepsASession(inner) ? Failed(NotAStep(inner))
                    : Handle(inner);
                if (reply != null)
                {
                    answer(Text(one, "requestId"), reply);
                }
            }
        }

        static bool StepsASession(Dictionary<string, object?> body) => Text(body, "op") == "review" || Text(body, "op") == "close";

        static Exception NotAStep(Dictionary<string, object?> body) => new FormatException($"{Text(body, "op")} is asked over kos.sim");

        static string? Handle(Dictionary<string, object?> body)
        {
            try
            {
                KosSession? stepped = null;
                lock (Gate)
                {
                    if (Text(body, "op") != "open" && Text(body, "op") != "closeAll" && body.ContainsKey("session")
                        && (int)Number(body, "session", 0) < retiredBelow)
                    {
                        return null;
                    }
                    if (Text(body, "op") != "review")
                    {
                        return MiniJson.Write(SimLog.Quiet(() => Dispatch(body)));
                    }
                    stepped = Session(body);
                }
                /* A review holds only its own session while it steps, so sessions are stepped on several threads at once. */
                lock (stepped)
                {
                    return MiniJson.Write(SimLog.Quiet(() => Review(stepped, body)));
                }
            }
            catch (Exception e)
            {
                return Failed(e);
            }
        }

        static string Failed(Exception e) => MiniJson.Write(new Dictionary<string, object?> { ["error"] = e.Message });

        /// <summary>Closes every session, as the editor is left.</summary>
        public static void CloseAll()
        {
            lock (Gate)
            {
                Sessions.Clear();
                LastUsed.Clear();
                retiredBelow = next;
            }
        }

        static Dictionary<string, object?> Dispatch(Dictionary<string, object?> body)
        {
            var op = Text(body, "op");
            switch (op)
            {
                case "open":
                {
                    var cpus = List(body, "cpus").Select(c => Cpu((Dictionary<string, object?>)c!)).ToList();
                    var archive = body.TryGetValue("archive", out var a) ? a as string : null;
                    var session = new KosSession(cpus, archive);
                    var now = Clock();
                    while (Sessions.Count >= MaxSessions)
                    {
                        var oldest = LastUsed.OrderBy(kv => kv.Value).First();
                        if (now - oldest.Value < IdleMilliseconds)
                        {
                            break;
                        }
                        Sessions.Remove(oldest.Key);
                        LastUsed.Remove(oldest.Key);
                    }
                    if (Sessions.Count >= HardLimit)
                    {
                        throw new InvalidOperationException($"{HardLimit} simulation sessions are open and all are in use");
                    }
                    var id = next++;
                    Sessions[id] = session;
                    LastUsed[id] = now;
                    return new Dictionary<string, object?> { ["session"] = id, ["packs"] = true, ["batches"] = true, ["sessions"] = true, ["rates"] = true, ["wholes"] = true };
                }
                case "check":
                {
                    var path = Text(body, "path");
                    var found = SimCheck.Diagnose(Text(body, "text"), path == "" ? "script.ks" : path);
                    return new Dictionary<string, object?>
                    {
                        ["diagnostics"] = found.Select(d => (object?)new Dictionary<string, object?>
                        {
                            ["line"] = d.Line,
                            ["column"] = d.Column,
                            ["message"] = d.Message,
                        }).ToList(),
                    };
                }
                case "closeAll":
                {
                    Sessions.Clear();
                    LastUsed.Clear();
                    retiredBelow = next;
                    return new Dictionary<string, object?>();
                }
                case "close":
                {
                    Sessions.Remove((int)Number(body, "session", 0));
                    LastUsed.Remove((int)Number(body, "session", 0));
                    return new Dictionary<string, object?>();
                }
                default:
                    throw new FormatException($"no request named {op}");
            }
        }

        /* One review of a session already found. The caller holds the session, so two threads never step it together. */
        static Dictionary<string, object?> Review(KosSession session, Dictionary<string, object?> body)
        {
            var raw = List(body, "states");
            SimPacking.Reader? packed = null;
            if (body.ContainsKey("ticks"))
            {
                var whole = body.TryGetValue("whole", out var w) && w is true;
                packed = new SimPacking.Reader(raw, List(body, "ticks"), List(body, "at"), whole ? null : session.LastKey);
            }
            var states = packed != null
                ? new Ticks(packed.Count, i => State(packed.Tick(i)))
                : new Ticks(raw.Count, i => State((Dictionary<string, object?>)(raw[i] is MiniJson.Unread unread ? unread.Read() : raw[i])!));
            var held = Command(body.TryGetValue("held", out var h) ? h as Dictionary<string, object?> : null);
            var rate = body.TryGetValue("rate", out var r) && r is Dictionary<string, object?> moving
                ? new CommandRate { From = Number(moving, "from", 0), Throttle = Number(moving, "throttle", 0), Heading = Number(moving, "heading", 0), Pitch = Number(moving, "pitch", 0) }
                : null;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var result = session.Review(states, held, Number(body, "throttleTolerance", 0.01), Number(body, "steeringDegrees", 0.5), rate);
            /* The keys past the tick the review stopped at are read only if the next review builds on them. */
            if (packed != null)
            {
                session.Unread = packed;
            }
            return new Dictionary<string, object?>
            {
                ["held"] = result.Held,
                ["command"] = result.Command == null ? null : Wire(result.Command),
                ["events"] = result.Events.Select(Wire).ToList(),
                ["running"] = result.Running,
                ["stepped"] = Math.Min(states.Count, result.Held + 1),
                ["work"] = Math.Round(clock.Elapsed.TotalMilliseconds, 3),
            };
        }

        /* A review's ticks, each read and made a state when the review comes to it. */
        sealed class Ticks : IReadOnlyList<CraftState>
        {
            readonly Func<int, CraftState> read;
            /* The tick read last, kept because a review reads each tick more than once before it moves on. */
            CraftState? last;
            int at = -1;

            public Ticks(int count, Func<int, CraftState> read)
            {
                Count = count;
                this.read = read;
            }

            public int Count { get; }

            public CraftState this[int i]
            {
                get
                {
                    if (i != at || last == null)
                    {
                        last = read(i);
                        at = i;
                    }
                    return last;
                }
            }

            public IEnumerator<CraftState> GetEnumerator()
            {
                for (var i = 0; i < Count; i++)
                {
                    yield return read(i);
                }
            }

            System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
        }

        static KosSession Session(Dictionary<string, object?> body)
        {
            var id = (int)Number(body, "session", 0);
            if (!Sessions.TryGetValue(id, out var s))
            {
                throw new KeyNotFoundException($"no session {id}");
            }
            LastUsed[id] = Clock();
            return s;
        }

        static OrbitState TargetOrbit(Dictionary<string, object?> o) => new()
        {
            Body = Text(o, "body"),
            SemiMajorAxis = Number(o, "sma", 0),
            Eccentricity = Number(o, "ecc", 0),
            Inclination = Number(o, "inc", 0),
            Lan = Number(o, "lan", 0),
            ArgumentOfPeriapsis = Number(o, "argPe", 0),
            Apoapsis = Number(o, "apoapsis", 0),
            Periapsis = Number(o, "periapsis", 0),
            Period = Number(o, "period", 0),
        };

        static string Text(Dictionary<string, object?> o, string key) => o.TryGetValue(key, out var v) && v is string s ? s : "";

        static double Number(Dictionary<string, object?> o, string key, double fallback) => o.TryGetValue(key, out var v) && v is double d ? d : fallback;

        static double? Maybe(Dictionary<string, object?> o, string key) => o.TryGetValue(key, out var v) && v is double d ? d : null;

        static List<object?> List(Dictionary<string, object?> o, string key) => o.TryGetValue(key, out var v) && v is List<object?> l ? l : new List<object?>();

        static CpuSetup Cpu(Dictionary<string, object?> o) => new()
        {
            Tag = Text(o, "tag"),
            Boot = o.TryGetValue("boot", out var b) ? b as string : null,
            Capacity = (int)Number(o, "capacity", 10_000),
            Files = o.TryGetValue("files", out var f) && f is Dictionary<string, object?> files
                ? files.ToDictionary(kv => kv.Key, kv => kv.Value as string ?? "")
                : new Dictionary<string, string>(),
        };

        static CraftState State(Dictionary<string, object?> o)
        {
            var state = new CraftState
            {
                T = Number(o, "t", 0),
                Body = Text(o, "body"),
                BodyMu = Number(o, "bodyMu", 0),
                BodyRadius = Number(o, "bodyRadius", 0),
                RotationPeriod = Maybe(o, "rotationPeriod"),
                Altitude = Number(o, "altitude", 0),
                Apoapsis = Number(o, "apoapsis", 0),
                Periapsis = Number(o, "periapsis", 0),
                TimeToApoapsis = Maybe(o, "timeToApoapsis"),
                TimeToPeriapsis = Maybe(o, "timeToPeriapsis"),
                VerticalSpeed = Number(o, "verticalSpeed", 0),
                SurfaceSpeed = Number(o, "surfaceSpeed", 0),
                OrbitalSpeed = Number(o, "orbitalSpeed", 0),
                Latitude = Number(o, "latitude", 0),
                Longitude = Number(o, "longitude", 0),
                Mass = Number(o, "mass", 0),
                AvailableThrust = Number(o, "availableThrust", 0),
                Pressure = Number(o, "pressure", 0),
                DynamicPressure = Number(o, "dynamicPressure", 0),
                Heading = Number(o, "heading", 0),
                Pitch = Number(o, "pitch", 0),
                Stage = (int)Number(o, "stage", 0),
                Status = Text(o, "status"),
                Position = Vector(o, "position"),
                Velocity = Vector(o, "velocity"),
                SurfaceVelocity = Vector(o, "surfaceVelocity"),
            };
            if (o.TryGetValue("nodes", out var ns) && ns is List<object?> nodes)
            {
                foreach (var n in nodes.OfType<Dictionary<string, object?>>())
                {
                    state.Nodes.Add(new NodeState
                    {
                        Id = Text(n, "id"),
                        At = Number(n, "at", 0),
                        BurnVector = Vector(n, "burnVector"),
                        Prograde = Number(n, "prograde", 0),
                        Normal = Number(n, "normal", 0),
                        Radial = Number(n, "radial", 0),
                    });
                }
            }
            if (o.TryGetValue("target", out var t) && t is Dictionary<string, object?> target)
            {
                state.Target = new TargetState
                {
                    Name = Text(target, "name"),
                    Vessel = Text(target, "kind") == "vessel",
                    Position = Vector(target, "position"),
                    Velocity = Vector(target, "velocity"),
                    Orbit = target.TryGetValue("orbit", out var to) && to is Dictionary<string, object?> orbit ? TargetOrbit(orbit) : null,
                };
            }
            if (o.TryGetValue("stageResources", out var r) && r is Dictionary<string, object?> resources)
            {
                foreach (var kv in resources)
                {
                    state.StageResources[kv.Key] = kv.Value is double d ? d : 0;
                }
            }
            foreach (var g in List(o, "actionGroups"))
            {
                if (g is double d)
                {
                    state.ActionGroups.Add((int)d);
                }
            }
            foreach (var g in List(o, "planGroups"))
            {
                if (g is double d)
                {
                    state.PlanGroups.Add((int)d);
                }
            }
            if (o.TryGetValue("start", out var s) && s is Dictionary<string, object?> start)
            {
                state.Start = new ProgramStart
                {
                    Cpu = Text(start, "cpu"),
                    File = Text(start, "file"),
                    Args = List(start, "args").Select(x => x is double d ? (object)d : Convert.ToString(x, CultureInfo.InvariantCulture) ?? "").ToList(),
                };
            }
            return state;
        }

        static Vec Vector(Dictionary<string, object?> o, string key) =>
            o.TryGetValue(key, out var v) && v is List<object?> xyz && xyz.Count == 3 && xyz[0] is double x && xyz[1] is double y && xyz[2] is double z
                ? new Vec(x, y, z)
                : default;

        static CraftCommand Command(Dictionary<string, object?>? o)
        {
            if (o == null)
            {
                return new CraftCommand();
            }
            return new CraftCommand
            {
                Throttle = Number(o, "throttle", 0),
                HoldsThrottle = o.TryGetValue("holdsThrottle", out var t) && t is true,
                HoldsSteering = o.TryGetValue("holdsSteering", out var st) && st is true,
                WillStage = o.TryGetValue("willStage", out var w) && w is true,
                Steering = o.TryGetValue("steering", out var s) && s is Dictionary<string, object?> steering
                    ? new Steering { Kind = Text(steering, "kind"), Frame = Text(steering, "frame"), Heading = Number(steering, "heading", 0), Pitch = Number(steering, "pitch", 0), Vector = Vector(steering, "vector") }
                    : null,
            };
        }

        static Dictionary<string, object?> Wire(CraftCommand c) => new()
        {
            ["throttle"] = c.Throttle,
            ["holdsThrottle"] = c.HoldsThrottle,
            ["holdsSteering"] = c.HoldsSteering,
            ["willStage"] = c.WillStage,
            ["steering"] = c.Steering == null ? null : new Dictionary<string, object?>
            {
                ["kind"] = c.Steering.Kind,
                ["frame"] = c.Steering.Frame,
                ["heading"] = c.Steering.Heading,
                ["pitch"] = c.Steering.Pitch,
                ["vector"] = new List<object?> { c.Steering.Vector.X, c.Steering.Vector.Y, c.Steering.Vector.Z },
            },
            ["stage"] = c.Stage,
            ["parachutes"] = c.Parachutes,
            ["actionGroups"] = c.ActionGroups.Select(g => (object?)g).ToList(),
        };

        static Dictionary<string, object?> Wire(SimEvent e) => new()
        {
            ["t"] = e.T,
            ["kind"] = e.Kind,
            ["text"] = e.Text,
            ["cpu"] = e.Cpu,
            ["file"] = e.File,
            ["line"] = e.Line,
            ["gap"] = e.Gap,
            ["unrun"] = e.Unrun,
        };
    }
}
