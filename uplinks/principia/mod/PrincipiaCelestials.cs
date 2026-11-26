using System;
using System.Collections.Generic;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// The celestials a Principia plugin holds, by the city its reads key them by: the
    /// CityHash of each name its own list gives. A read that reaches <c>FindOrDie</c> on
    /// a city is made only for one in this set, so the precondition is established from
    /// the plugin's answer rather than asserted by the caller.
    /// </summary>
    internal sealed class PrincipiaCelestials
    {
        /// <summary>More names than any solar system has: a walk that reaches it is not a list.</summary>
        private const int MostCelestials = 4_096;

        private readonly HashSet<ulong> _cities;

        private PrincipiaCelestials(HashSet<ulong> cities) => _cities = cities;

        /// <summary>Whether the plugin holds the celestial keyed by <paramref name="city"/>.</summary>
        public bool Holds(ulong city) => _cities.Contains(city);

        /// <summary>How many celestials the plugin holds.</summary>
        public int Count => _cities.Count;

        /// <summary>
        /// The plugin's celestials, or null when the build has no list or any name could
        /// not be read. A list missing a name would make a held body read as unknown,
        /// which is safe, but one read wrongly could make an unknown body read as held,
        /// so no partial list is kept. The iterator is disposed however the walk ends.
        /// </summary>
        public static PrincipiaCelestials? Read(IPrincipiaPlugin plugin, IntPtr handle)
        {
            var iterator = plugin.CelestialGetAllNames(handle);
            if (iterator == null)
            {
                return null;
            }
            try
            {
                var cities = new HashSet<ulong>();
                for (var read = 0; !plugin.IteratorAtEnd(iterator); read++)
                {
                    if (read >= MostCelestials)
                    {
                        return null;
                    }
                    var name = plugin.IteratorGetCelestialName(iterator);
                    if (string.IsNullOrEmpty(name))
                    {
                        return null;
                    }
                    cities.Add(CityHash.Hash64(name!));
                    plugin.IteratorIncrement(iterator);
                }
                return new PrincipiaCelestials(cities);
            }
            finally
            {
                (iterator as IDisposable)?.Dispose();
            }
        }

        /// <summary>
        /// The celestial's rotation now, in Principia's own frames, with its rotation
        /// period in seconds, or null for a city the plugin does not hold and for an
        /// answer that could not be read. An unknown city never reaches the plugin.
        /// </summary>
        public (PrincipiaQuaternion Rotation, double PeriodSeconds)? RotationOf(
            IPrincipiaPlugin plugin, IntPtr handle, ulong city)
        {
            if (!Holds(city))
            {
                return null;
            }
            var rotation = plugin.CelestialRotation(handle, city);
            var period = plugin.CelestialRotationPeriod(handle, city);
            if (rotation == null || !(period is double seconds) || !(seconds > 0.0) || double.IsInfinity(seconds))
            {
                return null;
            }
            return (rotation.Value, seconds);
        }
    }
}
