using System;
using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// Whether a borrowed dish is still on the aim the loan gave it, so a restore
    /// puts back only what a turn did and never an aim someone chose since.
    /// KSP-free, so every case is reachable headlessly.
    /// </summary>
    internal static class RaBorrowedAim
    {
        /// <summary>
        /// Whether <paramref name="now"/> is the borrowed aim, or one of the aims
        /// RealAntennas itself moved the dish to when the craft it was borrowed for
        /// left (<paramref name="gameAims"/>). False for anything else, which is an
        /// aim chosen in the game or through Gonogo and is kept.
        /// </summary>
        internal static bool StillBorrowed(RealAntennasTargetStepArgs? now, RealAntennasTargetStepArgs? borrowed, IEnumerable<RealAntennasTargetStepArgs> gameAims)
        {
            if (now == null || borrowed == null)
            {
                return false;
            }
            if (SameAim(now, borrowed))
            {
                return true;
            }
            foreach (var aim in gameAims)
            {
                if (SameAim(now, aim))
                {
                    return true;
                }
            }
            return false;
        }

        /// <summary>The aim RealAntennas gives a dish with nothing valid to point at: the centre of the home body.</summary>
        internal static RealAntennasTargetStepArgs GameDefault(string homeBody, double homeRadius) => new RealAntennasTargetStepArgs
        {
            Mode = RaTargetPlan.ModeBodyLatLonAlt,
            BodyName = homeBody,
            Latitude = 0.0,
            Longitude = 0.0,
            Altitude = -homeRadius,
        };

        /// <summary>The aim RealAntennas gives a dish whose target craft docked into another: that craft.</summary>
        internal static RealAntennasTargetStepArgs Craft(string vesselGuid) => new RealAntennasTargetStepArgs
        {
            Mode = RaTargetPlan.ModeVessel,
            VesselId = vesselGuid,
        };

        /// <summary>Whether two aims are the same place, to the precision a target is saved at.</summary>
        internal static bool SameAim(RealAntennasTargetStepArgs a, RealAntennasTargetStepArgs b)
        {
            if (!string.Equals(a.Mode, b.Mode, StringComparison.Ordinal))
            {
                return false;
            }
            if (a.Mode == RaTargetPlan.ModeVessel)
            {
                return string.Equals(a.VesselId, b.VesselId, StringComparison.OrdinalIgnoreCase);
            }
            return Close(a.Latitude, b.Latitude) && Close(a.Longitude, b.Longitude) && Close(a.Altitude, b.Altitude)
                && string.Equals(a.BodyName, b.BodyName, StringComparison.Ordinal);
        }

        private static bool Close(double? a, double? b) =>
            a != null && b != null && Math.Abs(a.Value - b.Value) <= 1e-3 * Math.Max(1.0, Math.Abs(b.Value));
    }
}
