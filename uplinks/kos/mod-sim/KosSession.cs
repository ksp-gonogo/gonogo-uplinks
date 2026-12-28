using System;
using System.Collections.Generic;
using System.Linq;
using kOS.Safe;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>What a review of a stretch of ticks found: how many the held command stood for, and the command at the first it did not.</summary>
    public sealed class ReviewResult
    {
        /// <summary>The ticks, from the first, the held command stood for. Equal to the ticks given when it stood for all of them.</summary>
        public int Held;
        /// <summary>The command at tick <see cref="Held"/>, when it did not stand there.</summary>
        public CraftCommand? Command;
        /// <summary>What the scripts did up to and including that tick.</summary>
        public List<SimEvent> Events = new();
        /// <summary>The name tags of the CPUs running a program after the last tick stepped.</summary>
        public List<string> Running = new();
    }

    /// <summary>
    /// The craft's kOS CPUs for one predicted run, each running on the player's
    /// own kOS.Safe against the predicted craft. Every CPU steps on every tick,
    /// in the order given, as kOS steps them on one craft in the game, so
    /// scripts on two CPUs act on the craft together.
    /// </summary>
    public sealed class KosSession
    {
        /// <summary>The seconds after a STAGE before the craft can stage again, standing in for KSP's own separation check.</summary>
        public const double StageInterval = 0.5;

        readonly List<SimCpu> cpus = new();
        readonly List<SimEvent> events = new();
        readonly HashSet<string> conflicts = new();
        double lastStageAt = double.NegativeInfinity;
        int stagedThisTick;
        bool started;
        ProgramStart? waiting;
        readonly HashSet<string> removedNodes = new();

        public CraftState State { get; private set; } = new();

        /// <summary>The last packed review, whose last key state the next packed review's first key builds on unless it is whole.</summary>
        public SimPacking.Reader? Unread { get; set; }

        /// <summary>The last key state of the last packed review.</summary>
        public Dictionary<string, object?>? LastKey => Unread?.Last();

        /// <summary>The plan's manoeuvre nodes still in the flight plan, soonest first: those a script has removed are gone for good.</summary>
        public List<NodeState> Nodes => State.Nodes.Where(n => !removedNodes.Contains(n.Id)).ToList();

        /// <summary>Takes a node out of the flight plan, as REMOVE does in the game.</summary>
        public void RemoveNode(string id) => removedNodes.Add(id);

        public bool Removed(string id) => removedNodes.Contains(id);

        /// <summary>The run's random generators by the name a script gives them, apart from every other run's and from the player's own CPUs'.</summary>
        internal Dictionary<string, Random> Randoms { get; } = new(StringComparer.OrdinalIgnoreCase);

        /// <summary>
        /// Sets up the CPUs. <paramref name="archiveDir"/> is the player's Archive
        /// (Ships/Script), or null for none. Every CPU reads it as <c>0:</c> and
        /// none writes to it: what a script writes there is kept for this run alone.
        /// kOS must already be running: the session reads its config and never
        /// sets it up.
        /// </summary>
        public KosSession(IEnumerable<CpuSetup> setups, string? archiveDir)
        {
            if (SafeHouse.Config == null)
            {
                throw new InvalidOperationException("kOS has not started");
            }
            KosShared.Prepare();
            var archive = archiveDir == null ? null : new SessionArchive(archiveDir);
            foreach (var setup in setups)
            {
                cpus.Add(new SimCpu(this, setup, archive));
            }
        }

        public void Add(SimEvent e) => events.Add(e);

        public SimCpu? Cpu(string tag) => cpus.FirstOrDefault(c => string.Equals(c.Tag, tag, StringComparison.OrdinalIgnoreCase));

        public bool StageReady => State.T - lastStageAt >= StageInterval;

        /// <summary>Straight up from the body's centre through the craft, and north and east along the ground there.</summary>
        public Vec Up => State.Position.Normalized;
        public Vec East => Vec.Cross(new Vec(0, 0, 1), Up).Normalized;
        public Vec North => Vec.Cross(Up, East);

        /// <summary>The way `steering` points the craft now, as a unit vector.</summary>
        public Vec Along(Steering steering)
        {
            const double Deg = Math.PI / 180;
            switch (steering.Kind)
            {
                case "heading":
                    var pitch = steering.Pitch * Deg;
                    var heading = steering.Heading * Deg;
                    return Up * Math.Sin(pitch) + North * (Math.Cos(pitch) * Math.Cos(heading)) + East * (Math.Cos(pitch) * Math.Sin(heading));
                case "prograde":
                case "retrograde":
                    var along = (steering.Frame == "surface" ? State.SurfaceVelocity : State.Velocity).Normalized;
                    return steering.Kind == "prograde" ? along : -along;
                default:
                    return steering.Vector;
            }
        }

        public int StagesLeft => State.Stage - stagedThisTick;

        public void Staged()
        {
            lastStageAt = State.T;
            stagedThisTick++;
        }

        /// <summary>The name tags of the CPUs running a program now.</summary>
        public List<string> Running => cpus.Where(c => c.Running).Select(c => c.Tag).ToList();

        /// <summary>Steps every CPU one tick against <paramref name="state"/> and answers what the scripts do with the craft.</summary>
        public CraftCommand Step(CraftState state)
        {
            State = state;
            stagedThisTick = 0;
            if (!started)
            {
                started = true;
                foreach (var cpu in cpus.Where(c => c.HasBoot))
                {
                    cpu.Boot();
                }
            }
            if (state.Start != null)
            {
                waiting = state.Start;
            }
            if (waiting != null)
            {
                var cpu = Cpu(waiting.Cpu);
                if (cpu == null)
                {
                    Add(new SimEvent { T = state.T, Kind = "error", Text = $"No CPU with the name tag {waiting.Cpu} on this craft", Cpu = waiting.Cpu, File = waiting.File });
                    waiting = null;
                }
                else if (cpu.Run(waiting.File, waiting.Args) || cpu.Error != null)
                {
                    waiting = null;
                }
            }
            foreach (var cpu in cpus)
            {
                cpu.Tick();
            }
            return Merged();
        }

        /*
         * Where two CPUs hold one control, the one later in the list wins, as the
         * later fly-by-wire callback does in the game, and the overlap is a fact
         * kept as a conflict event at the tick it begins.
         */
        CraftCommand Merged()
        {
            var command = new CraftCommand();
            var throttle = cpus.Where(c => !c.Parked && c.Locked.Contains("THROTTLE")).ToList();
            var steering = cpus.Where(c => !c.Parked && c.Locked.Contains("STEERING")).ToList();
            if (throttle.Count > 0)
            {
                command.HoldsThrottle = true;
                command.Throttle = throttle[throttle.Count - 1].Throttle;
            }
            if (steering.Count > 0)
            {
                command.HoldsSteering = true;
                command.Steering = steering[steering.Count - 1].Steering;
                command.SteeringLocks = cpus.Sum(c => c.SteeringLocks);
            }
            Overlap("throttle", throttle);
            Overlap("steering", steering);
            foreach (var cpu in cpus)
            {
                command.Stage += cpu.Stages;
                command.WillStage |= cpu.WillStage;
                command.Parachutes |= cpu.Parachutes;
                command.ActionGroups.AddRange(cpu.ActionGroups);
            }
            return command;
        }

        void Overlap(string control, List<SimCpu> holders)
        {
            var key = control + ":" + string.Join(",", holders.Select(c => c.Tag));
            var now = holders.Count > 1;
            var known = conflicts.Any(k => k.StartsWith(control + ":", StringComparison.Ordinal));
            if (now && !conflicts.Contains(key))
            {
                conflicts.RemoveWhere(k => k.StartsWith(control + ":", StringComparison.Ordinal));
                conflicts.Add(key);
                Add(new SimEvent { T = State.T, Kind = "conflict", Text = control, Cpu = string.Join(",", holders.Select(c => c.Tag)) });
            }
            else if (!now && known)
            {
                conflicts.RemoveWhere(k => k.StartsWith(control + ":", StringComparison.Ordinal));
            }
        }

        /// <summary>The kinds of event that change what the craft or the plan does, so a review stops at the tick of one.</summary>
        static readonly HashSet<string> Turning = new() { "stage", "lock", "unlock", "start", "end", "idle", "waits", "waiting", "parked", "keeps", "stands", "error", "conflict" };

        /// <summary>
        /// Steps the CPUs through <paramref name="states"/> while the command they
        /// give stands for <paramref name="held"/>, and stops at the first tick it
        /// does not: a control moves past its tolerance, something happens once,
        /// or a program starts, ends or stops. Nothing after that tick is stepped.
        /// With a <paramref name="rate"/>, each tick is compared against
        /// <paramref name="held"/> moved on to that tick's time at it.
        /// </summary>
        public ReviewResult Review(IReadOnlyList<CraftState> states, CraftCommand held, double throttleTolerance, double steeringDegrees, CommandRate? rate = null)
        {
            var result = new ReviewResult { Held = states.Count };
            for (var i = 0; i < states.Count; i++)
            {
                var from = events.Count;
                var command = Step(states[i]);
                var turned = events.Skip(from).Any(e => Turning.Contains(e.Kind));
                var flown = rate == null ? held : held.MovedTo(rate, states[i].T);
                if (turned || command.Departs(flown, throttleTolerance, steeringDegrees))
                {
                    result.Held = i;
                    result.Command = command;
                    break;
                }
            }
            result.Events.AddRange(events);
            events.Clear();
            result.Running = Running;
            return result;
        }
    }
}
