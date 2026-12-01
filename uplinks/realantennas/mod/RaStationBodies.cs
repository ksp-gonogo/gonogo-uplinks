using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// Which body a ground station stands on, by its place in the game's list of
    /// bodies, read from the station's own home rather than assumed to be the
    /// home body: a base on the Mun or a mod's off-world site is not on Kerbin.
    /// </summary>
    internal static class RaStationBodies
    {
        /// <summary>
        /// The index of <paramref name="body"/> in <paramref name="bodies"/>, or null
        /// when the station names no body or the list does not hold it.
        /// </summary>
        public static int? IndexOf<T>(T? body, IReadOnlyList<T>? bodies) where T : class
        {
            if (body == null || bodies == null)
            {
                return null;
            }

            for (var i = 0; i < bodies.Count; i++)
            {
                if (ReferenceEquals(bodies[i], body))
                {
                    return i;
                }
            }

            return null;
        }
    }
}
