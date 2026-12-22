using System;
using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Whether a device in Kerbalism's computer is switched on. Kerbalism gives a
    /// device a status text and no such flag, so this reads the part module's own
    /// flag where the text can say something else, and the text everywhere else.
    /// </summary>
    public static class KerbalismDeviceState
    {
        /// <summary>The fields of Kerbalism's <c>Local</c> that hold its words for a device that is on.</summary>
        public static readonly IReadOnlyList<string> OnFields = new[]
        {
            "Generic_ON", "Generic_ENABLED", "Generic_ACTIVE", "Generic_RUNNING", "Generic_EXTENDED", "Generic_DEPLOYED",
        };

        /// <summary>The fields of Kerbalism's <c>Local</c> that hold its words for a device that is off.</summary>
        public static readonly IReadOnlyList<string> OffFields = new[]
        {
            "Generic_OFF", "Generic_DISABLED", "Generic_INACTIVE", "Generic_STOPPED", "Generic_RETRACTED",
        };

        private static readonly Dictionary<string, string> Flags = new(StringComparer.Ordinal)
        {
            ["ExperimentDevice"] = "Running",
            ["HarvesterDevice"] = "running",
            ["SystemHeatHarvesterDevice"] = "running",
            ["KerbalismScansatDevice"] = "IsScanning",
            ["SentinelDevice"] = "isTrackingEnabled",
        };

        /// <summary>
        /// The member on the part module that says whether this type of device is on,
        /// for the types whose status text can be an issue or a mission's own words
        /// while they run. Null for every other type.
        /// </summary>
        public static string? FlagOf(string deviceType) =>
            Flags.TryGetValue(deviceType, out var flag) ? flag : null;

        /// <summary>
        /// The status texts that mean on (true) and off (false). A word a translation
        /// uses for both says neither, so it is left out.
        /// </summary>
        public static IReadOnlyDictionary<string, bool> Words(IEnumerable<string?> on, IEnumerable<string?> off)
        {
            var onWords = new HashSet<string>(on.OfType<string>().Where(w => w.Length > 0), StringComparer.Ordinal);
            var offWords = new HashSet<string>(off.OfType<string>().Where(w => w.Length > 0), StringComparer.Ordinal);
            var words = new Dictionary<string, bool>(StringComparer.Ordinal);
            foreach (var w in onWords) if (!offWords.Contains(w)) words[w] = true;
            foreach (var w in offWords) if (!onWords.Contains(w)) words[w] = false;
            return words;
        }

        /// <summary>
        /// The module's own flag when it was read, otherwise what the status text
        /// says. Null for any other text: moving, always on, broken, unknown.
        /// </summary>
        public static bool? On(bool? moduleFlag, string? status, IReadOnlyDictionary<string, bool> words)
        {
            if (moduleFlag != null) return moduleFlag;
            return status != null && words.TryGetValue(status, out var on) ? on : null;
        }
    }
}
