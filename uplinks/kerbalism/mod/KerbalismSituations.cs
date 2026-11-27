namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Which science situations a body can have, as Kerbalism's own
    /// <c>ScienceSituationUtils.IsAvailableOnBody</c> decides it: nothing on the
    /// ground of a body with no solid surface, such as a star or a gas giant, a
    /// splash only where there is an ocean as well, and flying only where there
    /// is air. Kerbalism makes no science subject for a situation a body cannot
    /// have, so an experiment never records in one. KSP-free: the live half
    /// reads the three facts off the body and hands them in.
    /// </summary>
    public static class KerbalismSituations
    {
        /// <summary>
        /// Whether a body's own biomes split a subject: only where its biome map
        /// has more than one, as <c>ScienceDB</c> makes one subject for each
        /// biome then and a single subject with no biome otherwise. A body with
        /// no map, such as a star or a gas giant, gives null.
        /// </summary>
        public static bool SplitsByMap(int? biomes) => biomes > 1;

        public static bool OnBody(string situation, bool hasSolidSurface, bool ocean, bool atmosphere)
        {
            switch (situation)
            {
                case "SrfLanded":
                case "Surface":
                    return hasSolidSurface;
                case "SrfSplashed":
                    return ocean && hasSolidSurface;
                case "FlyingLow":
                case "FlyingHigh":
                case "Flying":
                    return atmosphere;
                default:
                    return true;
            }
        }
    }
}
