using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>The flying craft as one tick sees it, in plain numbers beside the game objects FAR is asked with.</summary>
    internal sealed class FlightCraft
    {
        /// <summary>The game's vessel.</summary>
        public object Vessel = null!;

        /// <summary>The body whose sphere of influence the vessel is in.</summary>
        public object Body = null!;

        public string BodyName = "";

        /// <summary>The height of the body's atmosphere in metres, zero for a body with none.</summary>
        public double AtmosphereDepth;

        /// <summary>True while the vessel is loaded and under physics, which is when FAR's figures for its parts are its own.</summary>
        public bool UnderPhysics;

        /// <summary>The parts attached now, each at its original position in the root part's frame.</summary>
        public IReadOnlyList<ConfigPart> Parts = Array.Empty<ConfigPart>();

        /// <summary>The directions, in the world, of the root part frame's x, y and z.</summary>
        public double[][] CraftAxesInWorld = null!;

        /// <summary>The craft's forward, right-hand and upward directions in the world, from the part it is controlled from.</summary>
        public double[][] BodyAxesInWorld = null!;

        /// <summary>The centre of mass in the root part's frame, in metres.</summary>
        public double[] CentreOfMass = null!;

        public double Latitude;
        public double Longitude;

        /// <summary>The parachutes on the craft, read only when a table is built.</summary>
        public Func<IReadOnlyList<BuiltParachute>> Parachutes = () => Array.Empty<BuiltParachute>();
    }

    /// <summary>
    /// Builds the <c>aero.flightTables</c> payload for the craft in flight from
    /// FAR's own snapshot of it, one step per game tick on the main thread. It
    /// waits for the craft to hold still, takes a snapshot, waits for FAR to keep
    /// that snapshot current, and then asks it for the forces at every point of
    /// the grid, on worker threads where FAR allows that and in short slices of
    /// the main thread where it does not. Nothing on the live craft is written.
    /// </summary>
    /// <remarks>
    /// Only the arrangement of parts attached now is built: FAR's snapshot is of
    /// the vessel as it is shaped, and shaping it as it will be after a stage
    /// would mean revoxelising a craft under physics.
    /// </remarks>
    internal sealed class AeroFlightService
    {
        /// <summary>How long the craft's parts must hold still, in seconds, before a snapshot is taken.</summary>
        internal const double DebounceSeconds = 1.0;

        /// <summary>How long FAR must keep the snapshot current, in seconds, before it is sampled.</summary>
        internal const double CalmSeconds = 2.0;

        /// <summary>How long to leave a craft alone after a build of it failed, in seconds.</summary>
        internal const double RetrySeconds = 10.0;

        private const int HoldOutPoints = 256;
        private const uint HoldOutSeed = 20260101;

        /// <summary>How long one tick may spend sampling when FAR allows only the main thread, in milliseconds.</summary>
        private const double MainThreadSliceMilliseconds = 5.0;

        /// <summary>
        /// FAR hands out fifteen prediction slots to every caller off the main
        /// thread together, so a build takes only a few of them.
        /// </summary>
        private const int MaxWorkers = 4;

        /// <summary>The heights, as fractions of the atmosphere's depth, the density axis is sampled at.</summary>
        private static readonly double[] HeightFractions = { 0, 0.3, 0.7 };

        private readonly FarFlightSim _far;
        private readonly Func<double> _clock;
        private readonly AeroWithdrawal _withdrawal = new AeroWithdrawal();

        private string? _pendingKey;
        private double _pendingSince;
        private double _retryAt;
        private Held? _held;
        private Sweep? _sweep;
        private string? _builtKey;
        private object? _builtSnapshot;

        public AeroFlightService(FarFlightSim far, Func<double> clock)
        {
            _far = far;
            _clock = clock;
        }

        /// <summary>What the last build did, for the health rows.</summary>
        public string State { get; private set; } = "idle";

        public double LastBuildSeconds { get; private set; } = double.NaN;
        public double LastHoldOutError { get; private set; } = double.NaN;

        /// <summary>The sweep in progress, for a test to wait on.</summary>
        internal Task? Working => _sweep?.Task;

        /// <summary>
        /// One tick. Answers null while there is nothing to publish, a payload
        /// when a build finished, or a null payload when flight was left.
        /// </summary>
        public AeroTablesCaptured? Step(FlightCraft? craft, double ut)
        {
            if (craft == null)
            {
                return Left(ut);
            }

            var now = _clock();
            var craftKey = AeroConfigurations.CraftKey(craft.Parts);
            var key = BuildKey(craftKey, craft);

            if (_sweep != null)
            {
                if (_sweep.Key != key)
                {
                    Abandon();
                    State = "the craft changed during a build";
                }
                else
                {
                    return Advance(_sweep, ut);
                }
            }

            if (key == _builtKey && (!craft.UnderPhysics || _far.IsCurrent(_builtSnapshot!)))
            {
                return null;
            }

            if (key != _pendingKey)
            {
                _pendingKey = key;
                _pendingSince = now;
                _held = null;
                _retryAt = 0;
            }

            if (!craft.UnderPhysics)
            {
                _held = null;
                State = "waiting for the craft to be under physics";
                return null;
            }

            if (craft.AtmosphereDepth <= 0)
            {
                State = "no atmosphere to sample at " + craft.BodyName;
                return null;
            }

            if (now - _pendingSince < DebounceSeconds || now < _retryAt)
            {
                return null;
            }

            try
            {
                if (_held == null)
                {
                    var snapshot = _far.Capture(craft.Vessel);
                    if (snapshot == null)
                    {
                        State = "FAR has no shape for the craft yet";
                        return null;
                    }

                    _held = new Held(snapshot, craft, ut, now);
                    State = "waiting for FAR to finish shaping the craft";
                    return null;
                }

                if (!_far.IsCurrent(_held.Snapshot))
                {
                    _held = null;
                    return null;
                }

                if (now - _held.At < CalmSeconds)
                {
                    return null;
                }

                _sweep = Start(key, craftKey, _held, now);
                _held = null;
                State = "sampling";
            }
            catch (Exception ex)
            {
                Fail("starting a build threw: " + ex.GetBaseException().Message);
            }

            return null;
        }

        private AeroTablesCaptured? Left(double ut)
        {
            Abandon();
            _pendingKey = null;
            _builtKey = null;
            _builtSnapshot = null;
            _held = null;
            State = "idle";
            return _withdrawal.Take(false) ? new AeroTablesCaptured { Ut = ut, Payload = null } : null;
        }

        /*
         * The craft key alone does not say which air the table was sampled in or
         * which part the craft is controlled from, and the table depends on both.
         */
        private static string BuildKey(string craftKey, FlightCraft craft)
        {
            var axes = craft.BodyAxesInWorld.SelectMany(axis => AeroFrame.ToCraft(axis, craft.CraftAxesInWorld))
                .Select(v => (Math.Round(v, 2) + 0.0).ToString(CultureInfo.InvariantCulture));
            return craftKey + "|" + craft.BodyName + "|" + string.Join(",", axes);
        }

        private Sweep Start(string key, string craftKey, Held held, double now)
        {
            var craft = held.Craft;
            var heights = HeightFractions.Select(f => f * craft.AtmosphereDepth).ToArray();
            var air = heights.Select(h => _far.Gas(craft.Body, Place(craft, h), held.Ut)).ToArray();
            if (air.Any(g => !(g.Density > 0) || !(g.SpeedOfSound > 0)))
            {
                throw new InvalidOperationException("FAR reads no air at a sampled height over " + craft.BodyName);
            }

            var grid = new AeroTableGrid(_far.CriticalMach(held.Snapshot), air.Select(g => g.Density).ToArray());
            var points = grid.Points();
            var gridCount = points.Count;
            points.AddRange(grid.HoldOutPoints(HoldOutPoints, HoldOutSeed));

            var sweep = new Sweep(key, craftKey, held, grid, points, gridCount, heights, air)
            {
                StartedAt = now,
                Chutes = craft.Parachutes(),
                FarVersion = _far.Version,
            };

            if (_far.OffMainThread(held.Snapshot))
            {
                var workers = Math.Max(1, Math.Min(MaxWorkers, Environment.ProcessorCount / 2));
                var cancel = sweep.Cancel.Token;
                sweep.Task = Task.Run(() =>
                {
                    Parallel.For(0, points.Count, new ParallelOptions { MaxDegreeOfParallelism = workers, CancellationToken = cancel },
                        i => Sample(sweep, i));
                    return Pack(sweep);
                });
            }

            return sweep;
        }

        private AeroTablesCaptured? Advance(Sweep sweep, double ut)
        {
            if (sweep.Task == null)
            {
                var slice = Stopwatch.StartNew();
                try
                {
                    while (sweep.Next < sweep.Points.Count && slice.Elapsed.TotalMilliseconds < MainThreadSliceMilliseconds)
                    {
                        Sample(sweep, sweep.Next);
                        sweep.Next++;
                    }
                }
                catch (Exception ex)
                {
                    Fail(ex.GetBaseException().Message);
                    return null;
                }

                if (sweep.Next < sweep.Points.Count)
                {
                    return null;
                }

                sweep.Task = Task.Run(() => Pack(sweep));
            }

            if (!sweep.Task.IsCompleted)
            {
                return null;
            }

            if (sweep.Task.IsFaulted || sweep.Task.IsCanceled)
            {
                Fail(sweep.Task.Exception?.Flatten().InnerExceptions.FirstOrDefault()?.GetBaseException().Message ?? "the sweep was cancelled");
                return null;
            }

            var (payload, error) = sweep.Task.Result;
            _sweep = null;
            _builtKey = sweep.Key;
            _builtSnapshot = sweep.Held.Snapshot;
            LastBuildSeconds = _clock() - sweep.StartedAt;
            LastHoldOutError = error;
            State = "built";
            _withdrawal.Published();
            return new AeroTablesCaptured { Ut = ut, Payload = payload, BuildSeconds = LastBuildSeconds };
        }

        private static double[] Place(FlightCraft craft, double height) => new[] { craft.Latitude, craft.Longitude, height };

        private void Sample(Sweep sweep, int index)
        {
            var craft = sweep.Held.Craft;
            var point = sweep.Points[index];
            var air = sweep.Air[point.Density];
            var axes = craft.BodyAxesInWorld;
            var (direction, _, _) = AeroFrame.WindAxes(point.Alpha, point.Beta, axes[0], axes[1], axes[2]);
            var speed = point.Mach * air.SpeedOfSound;
            var loads = _far.Forces(sweep.Held.Snapshot, direction.Select(v => v * speed).ToArray(),
                Place(craft, sweep.Heights[point.Density]), sweep.Held.Ut, point.Pitch)
                ?? throw new InvalidOperationException("FAR reshaped the craft during a build");
            /* Dynamic pressure in kPa, so that kilonewtons leave square metres. */
            var q = 0.5 * air.Density * speed * speed / 1000;
            sweep.Values[index] = AeroFrame.EntryToCraft(loads.Select(v => v / q).ToArray(), craft.CraftAxesInWorld);
        }

        private static (Dictionary<string, object?> Payload, double HoldOutError) Pack(Sweep sweep)
        {
            var craft = sweep.Held.Craft;
            var data = AeroTableData.Assemble(sweep.Grid, sweep.Values.Take(sweep.GridCount).ToList());
            var held = Enumerable.Range(sweep.GridCount, sweep.Points.Count - sweep.GridCount)
                .Select(i => (sweep.Points[i], sweep.Values[i]))
                .ToList();
            var error = data.HoldOutError(held);
            var body = craft.BodyAxesInWorld.Select(axis => AeroFrame.ToCraft(axis, craft.CraftAxesInWorld)).ToArray();
            var table = new BuiltTable(
                craft.Parts.Select(p => p.Id).OrderBy(id => id, StringComparer.Ordinal).ToList(),
                craft.CentreOfMass, body[0], body[1], body[2], data, error);
            return (AeroTableWire.Build(sweep.CraftKey, sweep.FarVersion, sweep.Air[0].AdiabaticIndex, new[] { table }, sweep.Chutes), error);
        }

        private void Fail(string why)
        {
            Abandon();
            _held = null;
            _retryAt = _clock() + RetrySeconds;
            State = "the last build failed: " + why;
        }

        private void Abandon()
        {
            _sweep?.Cancel.Cancel();
            _sweep = null;
        }

        /// <summary>A snapshot waiting to be sampled, with the craft exactly as it was when the snapshot was taken.</summary>
        private sealed class Held
        {
            public Held(object snapshot, FlightCraft craft, double ut, double at)
            {
                Snapshot = snapshot;
                Craft = craft;
                Ut = ut;
                At = at;
            }

            public object Snapshot { get; }
            public FlightCraft Craft { get; }
            public double Ut { get; }
            public double At { get; }
        }

        private sealed class Sweep
        {
            public Sweep(string key, string craftKey, Held held, AeroTableGrid grid, List<SamplePoint> points, int gridCount,
                double[] heights, FarGas[] air)
            {
                Key = key;
                CraftKey = craftKey;
                Held = held;
                Grid = grid;
                Points = points;
                GridCount = gridCount;
                Heights = heights;
                Air = air;
                Values = new double[points.Count][];
            }

            public string Key { get; }
            public string CraftKey { get; }
            public Held Held { get; }
            public AeroTableGrid Grid { get; }
            public List<SamplePoint> Points { get; }
            public int GridCount { get; }
            public double[] Heights { get; }
            public FarGas[] Air { get; }
            public double[][] Values { get; }
            public CancellationTokenSource Cancel { get; } = new CancellationTokenSource();
            public Task<(Dictionary<string, object?> Payload, double HoldOutError)>? Task { get; set; }
            public int Next;
            public double StartedAt;
            public IReadOnlyList<BuiltParachute> Chutes = Array.Empty<BuiltParachute>();
            public string FarVersion = "";
        }
    }
}
