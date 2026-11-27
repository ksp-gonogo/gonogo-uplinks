using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The wire shape of <c>realantennas.editor.power</c>: one row for each
    /// antenna on the craft in the vehicle editor, keys camelCase to match the
    /// generated TS shape. KSP-free, so it is exercised headlessly.
    /// </summary>
    public static class RaEditorPower
    {
        /// <summary>
        /// The payload for the editor craft's modules, each given with the id of
        /// the part it is on. A module that holds no antenna is skipped.
        /// </summary>
        internal static Dictionary<string, object?> Build(RaReflection ra, IEnumerable<KeyValuePair<string, object?>> modulesByPart)
        {
            var rows = new List<object?>();
            foreach (var entry in modulesByPart)
            {
                var antenna = ra.AntennaOfModule(entry.Value);
                if (antenna == null)
                {
                    continue;
                }

                rows.Add(new Dictionary<string, object?>
                {
                    ["partId"] = entry.Key,
                    ["idlePowerDrawEc"] = ra.IdlePowerDrawEcPerSecond(antenna),
                    ["condition"] = ra.ConditionOfModule(entry.Value),
                });
            }
            return new Dictionary<string, object?> { ["antennas"] = rows };
        }

        /// <summary>The payload that withdraws the last craft's rows: a reading with no antennas list.</summary>
        public static Dictionary<string, object?> Withdrawn() => new Dictionary<string, object?> { ["antennas"] = null };
    }
}
