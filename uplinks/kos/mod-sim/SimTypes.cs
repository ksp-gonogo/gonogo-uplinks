using System.Collections.Generic;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// The predicted craft at one physics tick, as the scripts read it. Distances
    /// in metres, speeds in m/s, mass in tonnes, thrust in kN, pressure in kPa,
    /// angles in degrees.
    /// </summary>
    public sealed class CraftState
    {
        /// <summary>Seconds since the run began.</summary>
        public double T;
        public string Body = "Kerbin";
        public double BodyMu;
        public double BodyRadius;
        /// <summary>Seconds the body takes to turn once, or null for one that does not turn.</summary>
        public double? RotationPeriod;
        public double Altitude;
        public double Apoapsis;
        public double Periapsis;
        public double? TimeToApoapsis;
        public double? TimeToPeriapsis;
        public double VerticalSpeed;
        public double SurfaceSpeed;
        public double OrbitalSpeed;
        public double Latitude;
        public double Longitude;
        public double Mass;
        /// <summary>The craft's mass with its resources taken out, or null where the prediction did not give it.</summary>
        public double? DryMass;
        public double AvailableThrust;
        /// <summary>Thrust at the throttle the craft last flew, or null where the prediction did not give it.</summary>
        public double? Thrust;
        /// <summary>Height above the ground the prediction lands on, or null where the prediction did not give it.</summary>
        public double? Radar;
        public double Pressure;
        public double DynamicPressure;
        public double Heading;
        public double Pitch;
        /// <summary>The next stage to fire is this number minus one.</summary>
        public int Stage;
        /// <summary>Units of each propellant the lit engines can still draw, by resource name.</summary>
        public Dictionary<string, double> StageResources = new();
        /// <summary>Units of each resource on the whole craft, by resource name, or null where the prediction did not give them.</summary>
        public Dictionary<string, double>? CraftResources;
        /// <summary>kOS's STATUS words: PRELAUNCH, FLYING, SUB_ORBITAL or ORBITING.</summary>
        public string Status = "PRELAUNCH";
        /// <summary>The action groups that are on, by number, as the plan has switched them.</summary>
        public HashSet<int> ActionGroups = new();
        /// <summary>The action groups a step of the plan fires, by number, so a script waiting on one of them waits for that step.</summary>
        public List<int> PlanGroups = new();
        /// <summary>A program the plan starts on a CPU at this tick, as a player typing RUNPATH in its terminal.</summary>
        public ProgramStart? Start;
        /// <summary>The craft's place and velocity about the body's centre, and its velocity through the air, on the prediction's axes (z toward the north pole).</summary>
        public Vec Position;
        public Vec Velocity;
        public Vec SurfaceVelocity;
        /// <summary>The target the plan has picked, or null before it picks one.</summary>
        public TargetState? Target;
        /// <summary>The plan's manoeuvre nodes still to fly, soonest first.</summary>
        public List<NodeState> Nodes = new();
        /// <summary>The height the body's air reaches, 0 for a body with none.</summary>
        public double AtmosphereDepth;
        /// <summary>The craft's mass with every tank full, or null where the prediction did not give it.</summary>
        public double? WetMass;
        /// <summary>The craft's own orbit about the body, or null where the prediction did not give it.</summary>
        public ShipOrbitState? Orbit;
        /// <summary>The Δv of each stage still to burn, in firing order, or null where the prediction did not give it.</summary>
        public List<StageDeltaVState>? StageDeltaV;
        /// <summary>Every part on the craft, root first, or null where the prediction did not give them.</summary>
        public List<PartState>? Parts;
    }

    /// <summary>The craft's own orbit, in degrees, metres and seconds. The period is null on a path that does not close.</summary>
    public sealed class ShipOrbitState
    {
        public double SemiMajorAxis;
        public double Eccentricity;
        public double Inclination;
        public double Lan;
        public double ArgumentOfPeriapsis;
        public double TrueAnomaly;
        public double MeanAnomaly;
        public double? Period;
    }

    /// <summary>One stage's Δv in m/s, in vacuum, in the air the craft is in now and at the body's datum, and its burn time at full throttle.</summary>
    public sealed class StageDeltaVState
    {
        public int Stage;
        public double Vacuum;
        public double Current;
        public double SeaLevel;
        public double Duration;
    }

    /// <summary>One part of the craft. Masses are in tonnes; a stage number of -1 is none.</summary>
    public sealed class PartState
    {
        public string Id = "";
        public string Name = "";
        public string Title = "";
        /// <summary>The part it is attached to, or null for the root part.</summary>
        public string? ParentId;
        public int Stage;
        public int DecoupledIn;
        public double Mass;
        public double DryMass;
        public double WetMass;
        /// <summary>The units of each resource held now and the most the part can hold, by resource name.</summary>
        public Dictionary<string, (double Amount, double Capacity)> Resources = new();
        /// <summary>The part's engine, or null for a part with none.</summary>
        public EngineState? Engine;
    }

    /// <summary>One engine's figures in the air the craft is in now: thrust in kN, specific impulse in seconds, mass flow in tonnes a second.</summary>
    public sealed class EngineState
    {
        /// <summary>"inactive", "active" or "flamed-out".</summary>
        public string State = "inactive";
        public double Thrust;
        public double AvailableThrust;
        public double MaxThrust;
        public double MassFlow;
        public double Isp;
        public double IspVacuum;
        public double IspSeaLevel;
    }

    /// <summary>The plan's picked target: its name, whether it is a craft, its place and velocity from the craft, and its own orbit.</summary>
    public sealed class TargetState
    {
        public string Name = "";
        /// <summary>True for another craft, false for a body.</summary>
        public bool Vessel;
        public Vec Position;
        public Vec Velocity;
        /// <summary>Its orbit about its own body, or null for the star and an orbit that does not close.</summary>
        public OrbitState? Orbit;
    }

    /// <summary>A manoeuvre node: when it is, in the run's seconds, and the Δv still to burn there, as a vector on the prediction's axes and along the craft's orbit.</summary>
    public sealed class NodeState
    {
        public string Id = "";
        public double At;
        public Vec BurnVector;
        public double Prograde;
        public double Normal;
        public double Radial;
    }

    /// <summary>An orbit in the game's terms: metres, degrees and seconds, apoapsis and periapsis as heights above its body.</summary>
    public sealed class OrbitState
    {
        public string Body = "";
        public double SemiMajorAxis;
        public double Eccentricity;
        public double Inclination;
        public double Lan;
        public double ArgumentOfPeriapsis;
        public double Apoapsis;
        public double Periapsis;
        public double Period;
    }

    /// <summary>A vector on the prediction's axes.</summary>
    public readonly struct Vec
    {
        public readonly double X, Y, Z;
        public Vec(double x, double y, double z) { X = x; Y = y; Z = z; }
        public double Length => System.Math.Sqrt(X * X + Y * Y + Z * Z);
        public static Vec operator +(Vec a, Vec b) => new(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
        public static Vec operator -(Vec a, Vec b) => new(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
        public static Vec operator -(Vec a) => new(-a.X, -a.Y, -a.Z);
        public static Vec operator *(Vec a, double k) => new(a.X * k, a.Y * k, a.Z * k);
        public static double Dot(Vec a, Vec b) => a.X * b.X + a.Y * b.Y + a.Z * b.Z;
        public static Vec Cross(Vec a, Vec b) => new(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X);
        public Vec Normalized => Length > 0 ? this * (1 / Length) : this;

        /// <summary>Degrees between two vectors.</summary>
        public static double Angle(Vec a, Vec b)
        {
            var n = a.Length * b.Length;
            return n == 0 ? 0 : System.Math.Acos(System.Math.Max(-1, System.Math.Min(1, Dot(a, b) / n))) * 180 / System.Math.PI;
        }
    }

    /// <summary>A program run on a CPU from its terminal: the CPU's name tag, the file and its parameters.</summary>
    public sealed class ProgramStart
    {
        public string Cpu = "";
        public string File = "";
        public List<object> Args = new();
    }

    /// <summary>Where a script steers the craft: a compass heading and pitch, or along the craft's path.</summary>
    public sealed class Steering
    {
        /// <summary>"heading", "prograde", "retrograde" or "direction".</summary>
        public string Kind = "heading";
        /// <summary>For "direction": the way to point, on the prediction's axes.</summary>
        public Vec Vector;
        /// <summary>For prograde and retrograde: "orbit" or "surface".</summary>
        public string Frame = "orbit";
        public double Heading;
        public double Pitch;

        public bool Near(Steering? other, double degrees)
        {
            if (other == null || other.Kind != Kind || other.Frame != Frame)
            {
                return false;
            }
            if (Kind == "direction")
            {
                return Vec.Angle(Vector, other.Vector) <= degrees;
            }
            if (Kind != "heading")
            {
                return true;
            }
            var turn = System.Math.Abs(((other.Heading - Heading) % 360 + 540) % 360 - 180);
            return turn <= degrees && System.Math.Abs(other.Pitch - Pitch) <= degrees;
        }
    }

    /// <summary>
    /// How fast a held command moves between the ticks a review compares it at:
    /// its throttle in parts of full throttle a second, and its heading and
    /// pitch in degrees a second, counted from the run second <see cref="From"/>.
    /// </summary>
    public sealed class CommandRate
    {
        public double From;
        public double Throttle;
        public double Heading;
        public double Pitch;
    }

    /// <summary>
    /// What the craft's scripts do with it at one tick. Throttle and steering
    /// carry over from tick to tick; a stage, the parachutes and an action group
    /// happen once, at the tick they are asked.
    /// </summary>
    public sealed class CraftCommand
    {
        public double Throttle;
        public Steering? Steering;
        /// <summary>True while a script has the throttle locked; otherwise the plan's own pilot has it.</summary>
        public bool HoldsThrottle;
        /// <summary>True while a script has the steering locked.</summary>
        public bool HoldsSteering;
        /// <summary>How many times the craft's scripts have locked the steering, which kOS starts afresh at each lock. It is no departure by itself, so a script that locks the same steering over and over is still flown ahead.</summary>
        public int SteeringLocks;
        /// <summary>True while a script is going to stage, by <see cref="SimCpu.WillStage"/>.</summary>
        public bool WillStage;
        public int Stage;
        public bool Parachutes;
        public List<int> ActionGroups = new();

        /// <summary>True when this command differs from <paramref name="held"/> by more than the tolerances, or asks anything that happens once.</summary>
        public bool Departs(CraftCommand held, double throttleTolerance, double steeringDegrees)
        {
            if (Stage > 0 || Parachutes || ActionGroups.Count > 0)
            {
                return true;
            }
            if (HoldsThrottle != held.HoldsThrottle || HoldsSteering != held.HoldsSteering || WillStage != held.WillStage)
            {
                return true;
            }
            if (HoldsThrottle && System.Math.Abs(Throttle - held.Throttle) > throttleTolerance)
            {
                return true;
            }
            return HoldsSteering && Steering != null && !Steering.Near(held.Steering, steeringDegrees);
        }

        /// <summary>
        /// This command as it stands at the run second <paramref name="t"/>, moved
        /// on at <paramref name="rate"/>: the throttle stops at closed and full,
        /// the pitch at straight down and up, and the heading turns through
        /// north. Steering that is not a heading and pitch stays as it is.
        /// </summary>
        public CraftCommand MovedTo(CommandRate rate, double t)
        {
            var dt = t - rate.From;
            var moved = Carried();
            moved.Throttle = System.Math.Min(1, System.Math.Max(0, Throttle + rate.Throttle * dt));
            if (Steering != null && Steering.Kind == "heading")
            {
                moved.Steering = new Steering
                {
                    Kind = Steering.Kind,
                    Frame = Steering.Frame,
                    Vector = Steering.Vector,
                    Heading = ((Steering.Heading + rate.Heading * dt) % 360 + 360) % 360,
                    Pitch = System.Math.Min(90, System.Math.Max(-90, Steering.Pitch + rate.Pitch * dt)),
                };
            }
            return moved;
        }

        /// <summary>The part of this command that carries over to the ticks after it.</summary>
        public CraftCommand Carried() => new()
        {
            Throttle = Throttle,
            Steering = Steering,
            HoldsThrottle = HoldsThrottle,
            HoldsSteering = HoldsSteering,
            WillStage = WillStage,
        };
    }

    /// <summary>
    /// Something a script did, at the tick it did it: a stage, a lock taken or
    /// released, a PRINT, a program starting or ending, a stop.
    /// </summary>
    public sealed class SimEvent
    {
        public double T;
        /// <summary>"stage", "lock", "unlock", "print", "start", "end", "idle", "sleeps", "wakes", "waits", "resumes", "waiting", "parked", "keeps", "stands", "error", "conflict" or "note". "resumes" ends a "waits", and "wakes" a "sleeps", which is a timed wait that has lasted a second. "waiting" ends a program at a wait for an action group no step of the plan fires. "parked" is a program that can never act again, holding nothing, and "keeps" one that goes on holding the controls it names. "stands" is a program on the pad at a wait only a "stage" or a "launch" can end, whichever its text names.</summary>
        public string Kind = "";
        /// <summary>For an error: true when it is a value the prediction does not carry, rather than a fault in the script the game would also stop on.</summary>
        public bool Gap;
        /// <summary>For an error: true when the file the CPU was booted from or given would not compile, so none of it ran.</summary>
        public bool Unrun;
        public string Text = "";
        /// <summary>The name tag of the CPU it happened on.</summary>
        public string Cpu = "";
        /// <summary>The file and line running when it happened, where kOS knows them.</summary>
        public string File = "";
        public int Line;
    }

    /// <summary>One kOS CPU on the craft as it leaves the editor: its name tag, its boot file and the files on its drive.</summary>
    public sealed class CpuSetup
    {
        public string Tag = "";
        /// <summary>The path of the boot file on the CPU's drive, or null for a CPU that boots to its terminal.</summary>
        public string? Boot;
        /// <summary>The drive's size in bytes.</summary>
        public int Capacity = 10_000;
        /// <summary>The files copied onto the drive at launch, by path, with their text.</summary>
        public Dictionary<string, string> Files = new();
        /// <summary>The compiled and other binary files copied onto the drive at launch, by path, with their bytes.</summary>
        public Dictionary<string, byte[]> Compiled = new();
    }
}
