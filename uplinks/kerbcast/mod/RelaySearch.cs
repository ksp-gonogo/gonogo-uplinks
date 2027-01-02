using System;
using System.Collections.Generic;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// Which craft the relays of each searching network look for next. A network's pass
    /// pairs each of its relays with each craft home knows of. Every network draws on
    /// one allowance of looks a tick, in turn. Main thread only.
    /// </summary>
    internal sealed class RelaySearch
    {
        /// <summary>Real seconds a craft found is kept in what its relay knows, so Kerbcast, which looks for a better member every half second, has looked at it.</summary>
        private const double HoldSeconds = 1.0;

        /// <summary>The fewest real seconds between two passes that found nothing.</summary>
        private const double MinRestSeconds = 10.0;

        /// <summary>
        /// How many times its own length a pass that found nothing rests for. Four keeps a
        /// craft that stays out of sight to a fifth of the full cost, while a craft overhead
        /// for a few minutes is still met by a pass.
        /// </summary>
        private const double RestsPerPass = 4.0;

        private readonly Dictionary<uint, Pass> _passes = new Dictionary<uint, Pass>();
        private readonly List<Find> _finds = new List<Find>();

        public void Clear()
        {
            _passes.Clear();
            _finds.Clear();
        }

        /// <summary>Ends the search of every network not in <paramref name="searching"/>, with all it found, and lets go of each find held long enough.</summary>
        public void Keep(ICollection<uint> searching, double realSeconds)
        {
            foreach (var network in new List<uint>(_passes.Keys))
            {
                if (!searching.Contains(network))
                {
                    _passes.Remove(network);
                }
            }
            _finds.RemoveAll(f => !searching.Contains(f.Network) || realSeconds < f.RealSeconds || realSeconds - f.RealSeconds >= HoldSeconds);
        }

        /// <summary>The craft found that are still held, each with the relay that saw it.</summary>
        public IReadOnlyList<Find> Finds => _finds;

        public void Found(uint network, string scope, uint craft, double realSeconds)
        {
            if (!_finds.Exists(f => f.Scope == scope && f.Craft == craft))
            {
                _finds.Add(new Find(network, scope, craft, realSeconds));
            }
        }

        /// <summary>The next pairs to look at, at most <paramref name="most"/>, leaving out each one <paramref name="known"/> says is being looked at already.</summary>
        /// <param name="searching">Each searching network with the relays it can look from.</param>
        /// <param name="craft">Every craft to look for, the likeliest first.</param>
        public List<(uint Network, string Scope, uint Craft)> Next(
            IReadOnlyDictionary<uint, List<string>> searching, IReadOnlyList<uint> craft, Func<string, uint, bool> known, int most, double realSeconds)
        {
            var next = new List<(uint, string, uint)>();
            var turns = new Queue<(uint Network, Pass Pass)>();
            foreach (var network in searching)
            {
                if (network.Value.Count == 0 || craft.Count == 0)
                {
                    continue;
                }
                if (!_passes.TryGetValue(network.Key, out var pass))
                {
                    _passes[network.Key] = pass = new Pass { RestUntil = realSeconds };
                }
                if (pass.Ahead.Count == 0 && realSeconds >= pass.RestUntil)
                {
                    pass.Started = realSeconds;
                    foreach (var pid in craft)
                    {
                        foreach (var scope in network.Value)
                        {
                            pass.Ahead.Enqueue((scope, pid));
                        }
                    }
                }
                if (pass.Ahead.Count > 0)
                {
                    turns.Enqueue((network.Key, pass));
                }
            }
            while (turns.Count > 0 && next.Count < most)
            {
                var (network, pass) = turns.Dequeue();
                while (pass.Ahead.Count > 0)
                {
                    var (scope, pid) = pass.Ahead.Dequeue();
                    if (!known(scope, pid) && !next.Exists(n => n.Item2 == scope && n.Item3 == pid))
                    {
                        next.Add((network, scope, pid));
                        break;
                    }
                }
                if (pass.Ahead.Count > 0)
                {
                    turns.Enqueue((network, pass));
                }
                else
                {
                    pass.RestUntil = realSeconds + Math.Max(MinRestSeconds, RestsPerPass * (realSeconds - pass.Started));
                }
            }
            return next;
        }

        private sealed class Pass
        {
            public readonly Queue<(string Scope, uint Craft)> Ahead = new Queue<(string, uint)>();

            public double Started;

            public double RestUntil;
        }

        internal readonly struct Find
        {
            public Find(uint network, string scope, uint craft, double realSeconds)
            {
                Network = network;
                Scope = scope;
                Craft = craft;
                RealSeconds = realSeconds;
            }

            public uint Network { get; }

            public string Scope { get; }

            public uint Craft { get; }

            public double RealSeconds { get; }
        }
    }

    /// <summary>The craft one network was last known to watch, remembered because Kerbcast names it only while the member on air knows it.</summary>
    internal sealed class NetworkWatch
    {
        public NetworkWatch(uint craft, bool kept, double arrivedUt = double.NaN)
        {
            Craft = craft;
            Kept = kept;
            ArrivedUt = arrivedUt;
            Certain = true;
        }

        public uint Craft { get; set; }

        /// <summary>Whether Kerbcast has yet to take this aim, because no member saw the craft when the player chose it.</summary>
        public bool Kept { get; set; }

        /// <summary>The game time a player's order for the craft arrived at; NaN when that is not known.</summary>
        public double ArrivedUt { get; }

        /// <summary>False once the network may be watching another craft, as after a load; its relays then also look for others.</summary>
        public bool Certain { get; set; }

        /// <summary>When a member first saw the craft with Kerbcast naming none; null while that is not so.</summary>
        public double? UnnamedSince { get; set; }
    }
}
