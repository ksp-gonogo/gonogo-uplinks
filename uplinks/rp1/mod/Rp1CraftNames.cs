using System;
using System.Reflection;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// A vehicle's name as the player reads it. RP-1 keeps the craft file's
    /// name, which for a stock craft is a localisation tag.
    /// </summary>
    internal static class Rp1CraftNames
    {
        private static MethodInfo? _format;

        /// <summary>A stored name as the player reads it, or null when it is null. A tag nothing resolves is kept.</summary>
        internal static string? Display(string? stored)
        {
            if (string.IsNullOrEmpty(stored) || stored![0] != '#')
            {
                return stored;
            }
            try
            {
                if (_format == null)
                {
                    var localizer = Rp1Types.Find("KSP.Localization.Localizer");
                    _format = localizer == null ? null : Rp1Types.StaticMethod(localizer, "Format", 1);
                }
                var shown = _format?.Invoke(null, new object[] { stored }) as string;
                return string.IsNullOrEmpty(shown) ? stored : shown;
            }
            catch (Exception)
            {
                return stored;
            }
        }
    }
}
