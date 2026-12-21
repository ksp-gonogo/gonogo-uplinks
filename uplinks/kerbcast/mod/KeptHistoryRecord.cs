using System.Globalization;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The longest delay the camera history covers, as stored in the game's
    /// save, so the next load can ask for enough history before any craft is
    /// flown.
    /// </summary>
    public static class KeptHistoryRecord
    {
        /// <summary>The name of the node the figure is stored under in the game's save.</summary>
        public const string NodeName = "GONOGO_KERBCAST_HISTORY";

        /// <summary>The key of the figure, in game seconds.</summary>
        public const string LongestDelayKey = "longestDelaySeconds";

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
