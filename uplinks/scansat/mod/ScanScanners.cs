using System.Collections.Generic;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// Pure (SCANsat/KSP-type-free) builder for the wire payload of
    /// <c>scansat.editor.scanners</c> and <c>scansat.vessel.scanners</c>: one
    /// dictionary per scanner part, keyed with the exact camelCase field names
    /// the client decodes. <see cref="ScansatUplink"/> reads the part modules
    /// on the Unity main thread and passes plain scalars in here.
    /// </summary>
    public static class ScanScanners
    {
        /// <summary>The wire dictionary for one scanner part, with whether the craft is in the light SCANsat checks (<c>null</c> in the editor). A zero <paramref name="types"/> mask names no scan type, so it is not a scanner and is skipped by the caller.</summary>
        public static Dictionary<string, object?> Row(
            string partId,
            string partTitle,
            int types,
            double fov,
            double minAlt,
            double maxAlt,
            double bestAlt,
            bool requireLight,
            double? rate,
            bool scanning,
            bool? lit = null,
            string? startAction = null,
            string? stopAction = null,
            string? toggleAction = null,
            string? startEvent = null,
            string? stopEvent = null)
        {
            return new Dictionary<string, object?>
            {
                ["partId"] = partId,
                ["partTitle"] = partTitle,
                ["types"] = types,
                ["fov"] = fov,
                ["minAlt"] = minAlt,
                ["maxAlt"] = maxAlt,
                ["bestAlt"] = bestAlt,
                ["requireLight"] = requireLight,
                ["rate"] = rate,
                ["scanning"] = scanning,
                ["lit"] = lit,
                ["startAction"] = startAction,
                ["stopAction"] = stopAction,
                ["toggleAction"] = toggleAction,
                ["startEvent"] = startEvent,
                ["stopEvent"] = stopEvent,
            };
        }

        /// <summary>
        /// The topic payload around the rows, with the two SCANsat figures that
        /// apply to every scanner: whether its daylight check is on, and the
        /// home body's radius in metres.
        /// </summary>
        public static Dictionary<string, object?> Build(
            IReadOnlyList<Dictionary<string, object?>> rows,
            bool daylightCheck,
            double homeRadius)
        {
            return new Dictionary<string, object?>
            {
                ["daylightCheck"] = daylightCheck,
                ["homeRadius"] = homeRadius,
                ["scanners"] = new List<Dictionary<string, object?>>(rows),
            };
        }

        /// <summary>
        /// Whether a scanner reading is published now: while there is one, and
        /// once more after the last, so leaving the scene withdraws the Topic
        /// rather than leaving the last craft as current.
        /// </summary>
        public static bool ShouldPublish(bool wasLive, bool hasPayload) => hasPayload || wasLive;

        /// <summary>
        /// The charge a scanner draws a second from the part's declared
        /// resource inputs, or <c>null</c> when it declares no
        /// <c>ElectricCharge</c> input. Absence is not a zero draw.
        /// </summary>
        public static double? ChargeRate(IEnumerable<KeyValuePair<string, double>> inputs)
        {
            foreach (var input in inputs)
            {
                if (input.Key == "ElectricCharge")
                {
                    return input.Value;
                }
            }
            return null;
        }
    }
}
