using System;
using System.Collections.Generic;
using System.Threading;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// The body grids being read, one body at a time, for at most <see cref="FrameBudgetMs"/> a frame however many bodies
    /// are waiting. A body's grids are some half a million terrain and biome reads, which in one frame would stop the
    /// game for seconds. Main thread only, apart from <see cref="RequestForget"/>.
    /// </summary>
    internal sealed class BodyGridWork
    {
        /// <summary>
        /// Milliseconds of reading in one frame: under a third of a frame at 60 a second, and enough to
        /// finish a body whose reads take four seconds in all within about 800 frames.
        /// </summary>
        public const double FrameBudgetMs = 5.0;

        /// <summary>A grid is whole: the body, which grid, its cells, the milliseconds spent reading it and the frames that took.</summary>
        public delegate void GridRead(string bodyName, string grid, int cells, double readMs, int frames);

        private readonly Func<double> _nowMs;
        private readonly GridRead? _onGridRead;
        private readonly List<string> _order = new List<string>();
        private readonly Dictionary<string, Reading> _sweeps = new Dictionary<string, Reading>();
        private int _forgetRequested;
        private int _forgotten;

        /// <param name="nowMs">Real milliseconds, from any clock that does not run backwards.</param>
        /// <param name="onGridRead">Told of each grid as it is finished.</param>
        public BodyGridWork(Func<double>? nowMs = null, GridRead? onGridRead = null)
        {
            _onGridRead = onGridRead;
            _nowMs = nowMs ?? (() => System.Diagnostics.Stopwatch.GetTimestamp() * 1000.0 / System.Diagnostics.Stopwatch.Frequency);
        }

        /// <summary>Drop every grid, finished or not, before anything else is answered. Safe from any thread.</summary>
        public void RequestForget() => Interlocked.Increment(ref _forgetRequested);

        /// <summary>Whether the body's grids are being read, or are read and not yet taken.</summary>
        public bool Has(string bodyName)
        {
            ApplyForget();
            return _sweeps.ContainsKey(bodyName);
        }

        /// <summary>Queue a body's grids. Reads nothing itself.</summary>
        public void Start(string bodyName, BodyGridSweep sweep)
        {
            ApplyForget();
            if (_sweeps.ContainsKey(bodyName))
            {
                return;
            }
            _sweeps.Add(bodyName, new Reading(sweep));
            _order.Add(bodyName);
        }

        /// <summary>The body's grids once both are whole, handed over once. Reads nothing itself.</summary>
        public bool TryTake(string bodyName, out BodyGridSweep? finished)
        {
            ApplyForget();
            finished = null;
            if (!_sweeps.TryGetValue(bodyName, out var reading) || !reading.Sweep.Finished)
            {
                return false;
            }
            finished = reading.Sweep;
            Drop(bodyName);
            return true;
        }

        /// <summary>
        /// One frame's reading, for the bodies <paramref name="wanted"/> answers true for, in the order they were
        /// queued. A body nobody wants keeps its place. An abandoned sweep is dropped, so the body can be queued again,
        /// and so is one whose read throws, which is thrown on.
        /// </summary>
        public void RunFrame(Func<string, bool> wanted)
        {
            ApplyForget();
            if (_order.Count == 0)
            {
                return;
            }

            var until = _nowMs() + FrameBudgetMs;
            bool OutOfTime() => _nowMs() >= until;

            foreach (var bodyName in _order.ToArray())
            {
                var reading = _sweeps[bodyName];
                var sweep = reading.Sweep;
                if (sweep.Finished || !wanted(bodyName))
                {
                    continue;
                }
                try
                {
                    // Each pass reads one grid, so a frame that finishes the terrain goes on to the biomes.
                    while (!sweep.Finished && !sweep.Abandoned)
                    {
                        ReadOn(bodyName, reading, OutOfTime);
                        if (OutOfTime())
                        {
                            break;
                        }
                    }
                }
                catch
                {
                    Drop(bodyName);
                    throw;
                }
                if (sweep.Abandoned)
                {
                    Drop(bodyName);
                }
                if (OutOfTime())
                {
                    return;
                }
            }
        }

        private void ReadOn(string bodyName, Reading reading, Func<bool> outOfTime)
        {
            var sweep = reading.Sweep;
            var onTerrain = sweep.Heights == null;
            var from = _nowMs();
            sweep.Advance(outOfTime);
            reading.Ms += _nowMs() - from;
            reading.Frames++;
            if (onTerrain ? sweep.Heights == null : sweep.BiomeIndices == null)
            {
                return;
            }
            _onGridRead?.Invoke(bodyName, onTerrain ? "terrain" : "biome", sweep.Cells, reading.Ms, reading.Frames);
            reading.Ms = 0;
            reading.Frames = 0;
        }

        /// <summary>A body's sweep, with what the grid it is on has cost so far.</summary>
        private sealed class Reading
        {
            public readonly BodyGridSweep Sweep;
            public double Ms;
            public int Frames;

            public Reading(BodyGridSweep sweep)
            {
                Sweep = sweep;
            }
        }

        private void Drop(string bodyName)
        {
            _sweeps.Remove(bodyName);
            _order.Remove(bodyName);
        }

        private void ApplyForget()
        {
            var requested = Volatile.Read(ref _forgetRequested);
            if (requested == _forgotten)
            {
                return;
            }
            _forgotten = requested;
            _sweeps.Clear();
            _order.Clear();
        }
    }
}
