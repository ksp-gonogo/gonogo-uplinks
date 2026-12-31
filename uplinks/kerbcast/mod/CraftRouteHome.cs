using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The route a craft's signal has home. <see cref="Stands"/> is null when that
    /// cannot be said, and <see cref="Metres"/> is null with no route to measure.
    /// Found by <see cref="HomeRoutes"/>.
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

        /// <summary>The length of that route.</summary>
        public double? Metres { get; }

        /// <summary>What the comms mod's route from a craft to one home says; <paramref name="hops"/> is null when it has none.</summary>
        public static CraftRouteHome Of(IReadOnlyList<CommsRouteHop>? hops)
        {
            if (hops == null)
            {
                return new CraftRouteHome(false, null);
            }
            var metres = 0.0;
            var unread = false;
            foreach (var hop in hops)
            {
                metres += hop.DistanceMeters;
                if (hop.Unread.HasFlag(CommsDirection.Forward))
                {
                    unread = true;
                }
                else if (!hop.Carries.HasFlag(CommsDirection.Forward))
                {
                    return new CraftRouteHome(false, null);
                }
            }
            return unread ? default : new CraftRouteHome(true, hops.Count == 0 ? (double?)null : metres);
        }
    }
}
