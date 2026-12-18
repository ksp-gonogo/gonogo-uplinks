using System;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// What an antenna is aimed at, in words. RealAntennas labels a craft target
    /// with the craft's stored name, which for a stock craft can be a
    /// localisation tag, so a tag goes through KSP's Localizer.
    /// </summary>
    internal static class RaCraftNames
    {
        /// <summary>Resolves a tag. Found on first use when nothing has set it.</summary>
        internal static Func<string, string?>? Localize;

        internal static string? Label(object? target)
        {
            var label = target?.ToString();
            if (string.IsNullOrEmpty(label) || label![0] != '#')
            {
                return label;
            }
            Localize ??= FindLocalizer();
            var shown = Localize?.Invoke(label);
            return string.IsNullOrEmpty(shown) ? label : shown;
        }

        private static Func<string, string?>? FindLocalizer()
        {
            foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                var format = assembly.GetType("KSP.Localization.Localizer")
                    ?.GetMethod("Format", new[] { typeof(string) });
                if (format != null)
                {
                    return tag => format.Invoke(null, new object[] { tag }) as string;
                }
            }
            return null;
        }
    }
}
