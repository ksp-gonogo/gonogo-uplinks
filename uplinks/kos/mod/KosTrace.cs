// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;

namespace Gonogo.KosUplink
{
    /// <summary>The path rules a run's error trace needs. KSP-free, so tested headlessly.</summary>
    public static class KosTrace
    {
        /// <summary>
        /// The Archive path of a script kOS names as <c>0:/lib/x.ks</c> or
        /// <c>Archive:/lib/x.ks</c>, such as <c>lib/x.ks</c>; null for a script
        /// on any other volume.
        /// </summary>
        public static string? ArchivePathOf(string kosPath)
        {
            var colon = kosPath.IndexOf(':');
            if (colon <= 0)
            {
                return null;
            }
            var volume = kosPath.Substring(0, colon);
            if (volume != "0" && !string.Equals(volume, "Archive", StringComparison.OrdinalIgnoreCase))
            {
                return null;
            }
            var path = kosPath.Substring(colon + 1).TrimStart('/');
            return path.Length == 0 ? null : path;
        }
    }
}
