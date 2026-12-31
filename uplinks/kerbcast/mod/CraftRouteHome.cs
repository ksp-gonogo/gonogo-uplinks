using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The route a craft's signal has home now. <see cref="Stands"/> is null when
    /// no route could be asked for, and <see cref="Metres"/> is null with no route
    /// to measure. Used to date the loss and return of the command cameras on a
    /// craft that is not loaded, and for their signal delay until news of the
    /// craft arrives.
    /// </summary>
    public readonly struct CraftRouteHome
    {
        public CraftRouteHome(bool? stands, double? metres)
        {
            Stands = stands;
            Metres = metres;
        }

        /// <summary>Whether a route carries the craft's signal home.</summary>
        public bool? Stands { get; }

        /// <summary>The length of the shortest such route.</summary>
        public double? Metres { get; }

        /// <param name="homes">Every home node of the network.</param>
        /// <param name="routeTo">The comms mod's own route from the craft to a node, or null when it has none.</param>
        public static CraftRouteHome Solve(IReadOnlyList<CommsNodeHandle> homes, Func<CommsNodeHandle, IReadOnlyList<CommsRouteHop>?> routeTo)
        {
            bool? stands = homes.Count == 0 ? (bool?)null : false;
            double? shortest = null;
            foreach (var home in homes)
            {
                if (!(routeTo(home) is { } hops))
                {
                    continue;
                }
                var metres = 0.0;
                var carried = CommsDirection.Forward;
                var unread = false;
                foreach (var hop in hops)
                {
                    metres += hop.DistanceMeters;
                    carried &= hop.Carries | hop.Unread;
                    unread |= hop.Unread.HasFlag(CommsDirection.Forward);
                }
                if (carried == CommsDirection.None)
                {
                    continue;
                }
                if (unread)
                {
                    stands = stands == true ? true : (bool?)null;
                    continue;
                }
                stands = true;
                if (hops.Count > 0 && !(metres >= shortest))
                {
                    shortest = metres;
                }
            }
            return new CraftRouteHome(stands, shortest);
        }
    }
}
