using System;
using System.Collections;
using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// The <c>kerbalism.editorPlan</c> reading last reported, given again until a new one differs from it
    /// by more than a figure's threshold, so that figures Kerbalism recomputes by tiny amounts do not
    /// make an unchanged craft a new reading. Anything without a threshold counts as soon as it differs,
    /// as does a figure reaching or leaving zero. Each figure is measured from what was last reported, so
    /// a slow drift is reported once it adds up. No KSP access.
    /// </summary>
    internal sealed class EditorPlanHold
    {
        /* One hundredth of an area is a quarter of a percent of the temperature worked out from it, since temperature goes as its fourth root. The floor, in square metres, covers an area near zero. */
        private const double AreaShare = 0.01;
        private const double AreaFloor = 0.01;

        /* Emissivity runs from 0 to 1. */
        private const double Emissivity = 0.005;

        /* Science points: less than a tenth left to collect does not change what a plan is worth. */
        private const double Science = 0.1;

        /* Megabytes of free file space, about 100 kB, on drives that hold hundreds. */
        private const double FileSpace = 0.1;

        private Dictionary<string, object?>? _held;

        /// <summary>The reading to report for <paramref name="reading"/>: the one held while it still stands for it, and otherwise <paramref name="reading"/>, which is then held. A null reading lets go of the held one.</summary>
        public Dictionary<string, object?>? Take(Dictionary<string, object?>? reading)
        {
            if (reading == null || _held == null || !Stands(_held, reading, ""))
                _held = reading;
            return _held;
        }

        private static bool Stands(object? held, object? read, string field)
        {
            if (held is IDictionary<string, object?> heldMap)
            {
                if (read is not IDictionary<string, object?> readMap || readMap.Count != heldMap.Count) return false;
                foreach (var pair in heldMap)
                    if (!readMap.TryGetValue(pair.Key, out var other) || !Stands(pair.Value, other, pair.Key))
                        return false;
                return true;
            }
            if (held is IList heldList)
            {
                if (read is not IList readList || readList.Count != heldList.Count) return false;
                for (var i = 0; i < heldList.Count; i++)
                    if (!Stands(heldList[i], readList[i], field))
                        return false;
                return true;
            }
            if (held is double was && read is double now)
                return was.Equals(now) || ((was == 0) == (now == 0) && Math.Abs(now - was) <= Threshold(field, was));
            return Equals(held, read);
        }

        private static double Threshold(string field, double held)
        {
            switch (field)
            {
                case "solarCrossSection":
                case "bodyCrossSection":
                case "bodyCrossSectionOrbitAverage":
                case "crossSectionLeast":
                case "crossSectionMost":
                case "crossSectionMean":
                case "surfaceArea":
                    return Math.Max(AreaFloor, AreaShare * Math.Abs(held));
                case "emissivity":
                    return Emissivity;
                case "scienceRemaining":
                    return Science;
                case "driveFileCapacity":
                    return FileSpace;
                default:
                    return 0;
            }
        }
    }
}
