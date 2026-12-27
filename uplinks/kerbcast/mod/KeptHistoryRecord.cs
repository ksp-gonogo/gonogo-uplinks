using System.Collections.Generic;
using System.Globalization;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// What the game's save keeps about the camera history: the longest delay it
    /// covers, so the next load can ask for enough before any craft is flown,
    /// and the delay each camera was last shown at.
    /// </summary>
    public static class KeptHistoryRecord
    {
        /// <summary>The name of the node the figure is stored under in the game's save.</summary>
        public const string NodeName = "GONOGO_KERBCAST_HISTORY";

        /// <summary>The key of the figure, in game seconds.</summary>
        public const string LongestDelayKey = "longestDelaySeconds";

        /// <summary>The key of one camera's delay, repeated once for each camera.</summary>
        public const string CameraKey = "camera";

        /// <summary>One camera's delay as written to the save: its id, the delay and the game time.</summary>
        public static string WriteCamera(uint flightId, CameraDelay delay) =>
            string.Join(" ", flightId.ToString(CultureInfo.InvariantCulture), Write(delay.Seconds), Write(delay.AtUt));

        /// <summary>The camera delays read from the save, leaving out any entry that does not read.</summary>
        public static IReadOnlyDictionary<uint, CameraDelay> ReadCameras(IEnumerable<string>? values)
        {
            var cameras = new Dictionary<uint, CameraDelay>();
            if (values == null) return cameras;
            foreach (var value in values)
            {
                var parts = value.Split(' ');
                if (parts.Length != 3) continue;
                if (!uint.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out var id)) continue;
                var seconds = Read(parts[1]);
                var atUt = Read(parts[2]);
                if (seconds.HasValue && atUt.HasValue) cameras[id] = new CameraDelay(seconds.Value, atUt.Value);
            }
            return cameras;
        }

        /// <summary>The figure as written to the save.</summary>
        public static string Write(double longestDelaySeconds) =>
            longestDelaySeconds.ToString("R", CultureInfo.InvariantCulture);

        /// <summary>The figure read from the save, or null when it is missing or not a positive number.</summary>
        public static double? Read(string? value)
        {
            if (value == null) return null;
            if (!double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds)) return null;
            if (double.IsNaN(seconds) || double.IsInfinity(seconds) || seconds <= 0) return null;
            return seconds;
        }
    }
}
