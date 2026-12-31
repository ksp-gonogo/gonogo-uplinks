using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The routes home of the craft that are not loaded, asked of the comms mod no
    /// more often than the cameras on them need. A route solve is costly on a
    /// network with many ground stations, so a craft in contact is asked about the
    /// home it last reached alone, every home is searched only when that route
    /// breaks or is old, and all craft together share one allowance of solves.
    /// Used for the loss, the return and the first delay of command cameras.
    /// Main thread only.
    /// </summary>
    public sealed class HomeRoutes
    {
        /// <summary>How long an answer stands before its craft is asked about again, in real seconds.</summary>
        public const double CheckSeconds = 0.5;

        /// <summary>How long a craft keeps to the home it reached before every home is searched for a shorter route, in real seconds.</summary>
        public const double SearchSeconds = 30.0;

        /// <summary>The most routes solved in any <see cref="CheckSeconds"/>, whatever the number of craft and homes.</summary>
        public const int SolvesPerCheck = 40;

        private const double ForgetSeconds = 60.0;

        private readonly Dictionary<Guid, Entry> _craft = new Dictionary<Guid, Entry>();
        private double _windowReal = double.NegativeInfinity;
        private int _window;
        private int _solves;
        private int _asked;
        private int _share = SolvesPerCheck;

        private sealed class Entry
        {
            public CraftRouteHome Route;
            public CommsNodeHandle? Home;
            public double AskedReal;
            public double DueReal = double.NegativeInfinity;
            public double SearchedReal = double.NegativeInfinity;
            public int Window = -1;
            public int Solves;
            /* The home a search has come to, or -1 with none going on, and what it has found so far. */
            public int At = -1;
            public int Homes;
            public CraftRouteHome Best;
            public CommsNodeHandle? BestHome;
            public bool Unread;
        }

        /// <summary>
        /// The route <paramref name="craft"/> has home, solved now where an answer is
        /// due and the allowance lasts, otherwise as last found. Nothing is known of
        /// a craft until a route is found or every home has been searched.
        /// </summary>
        /// <param name="homes">Every home node of the network, asked for only when a route is solved.</param>
        /// <param name="routeTo">The comms mod's own route from the craft to a home, or null when it has none.</param>
        public CraftRouteHome Read(Guid craft, double realSeconds, Func<IReadOnlyList<CommsNodeHandle>> homes, Func<CommsNodeHandle, IReadOnlyList<CommsRouteHop>?> routeTo)
        {
            if (realSeconds - _windowReal >= CheckSeconds || realSeconds < _windowReal)
            {
                NextWindow(realSeconds);
            }
            if (!_craft.TryGetValue(craft, out var entry))
            {
                _craft[craft] = entry = new Entry();
            }
            entry.AskedReal = realSeconds;
            if (entry.Window != _window)
            {
                entry.Window = _window;
                entry.Solves = 0;
                _asked++;
            }
            if ((entry.At < 0 && realSeconds < entry.DueReal) || !Allowed(entry))
            {
                return entry.Route;
            }
            var all = homes();
            if (all.Count == 0)
            {
                entry.At = -1;
                return entry.Route = default;
            }
            CraftRouteHome Solve(CommsNodeHandle home)
            {
                _solves++;
                entry.Solves++;
                return CraftRouteHome.Of(routeTo(home));
            }
            if (entry.At < 0 && entry.Home != null && realSeconds - entry.SearchedReal < SearchSeconds && all.Contains(entry.Home))
            {
                var kept = Solve(entry.Home);
                if (kept.Stands == true)
                {
                    entry.DueReal = realSeconds + CheckSeconds;
                    return entry.Route = kept;
                }
            }
            if (entry.At < 0 || entry.Homes != all.Count)
            {
                entry.At = 0;
                entry.Homes = all.Count;
                entry.Best = default;
                entry.BestHome = null;
                entry.Unread = false;
            }
            while (entry.At < all.Count && Allowed(entry))
            {
                var home = all[entry.At++];
                var found = Solve(home);
                entry.Unread |= found.Stands == null;
                if (found.Stands != true || (entry.BestHome != null && !(found.Metres < (entry.Best.Metres ?? double.PositiveInfinity))))
                {
                    continue;
                }
                entry.Best = found;
                entry.BestHome = home;
                if (entry.Route.Stands != true)
                {
                    entry.Route = found;
                }
            }
            if (entry.At >= all.Count)
            {
                entry.At = -1;
                entry.SearchedReal = realSeconds;
                entry.DueReal = realSeconds + CheckSeconds;
                entry.Home = entry.BestHome;
                entry.Route = entry.BestHome != null ? entry.Best : new CraftRouteHome(entry.Unread ? (bool?)null : false, null);
            }
            return entry.Route;
        }

        private bool Allowed(Entry entry) => _solves < SolvesPerCheck && entry.Solves < _share;

        /* The craft asked about in the last window share the next one alike, so a long search for one never keeps another waiting. */
        private void NextWindow(double realSeconds)
        {
            _windowReal = realSeconds;
            _window++;
            _share = Math.Max(1, SolvesPerCheck / Math.Max(1, _asked));
            _asked = 0;
            _solves = 0;
            foreach (var gone in _craft.Where(c => Math.Abs(realSeconds - c.Value.AskedReal) > ForgetSeconds).Select(c => c.Key).ToList())
            {
                _craft.Remove(gone);
            }
        }
    }
}
