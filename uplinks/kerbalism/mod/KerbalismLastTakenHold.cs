using System;
using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Keeps the game time each kerbal last took each rule that runs at an interval, so the time stands
    /// still between one taking and the next. A new time a whole number of intervals from the held one,
    /// to within a second, is that many intervals on from it. Any other new time replaces the held one.
    /// Safe to call from any thread. No KSP access.
    /// </summary>
    public sealed class LastTakenHold
    {
        /*
         * Kerbalism's count of the seconds since and the clock it is taken from are read a few physics
         * steps apart, so their difference wanders by a tenth of a second from one reading to the next
         * while the time it stands for has not moved.
         */
        private const double WithinSeconds = 1;

        private readonly Dictionary<string, double> _held = new();

        /// <summary>The time to give for <paramref name="kerbal"/> and <paramref name="rule"/>, now read as <paramref name="last"/>, the rule running every <paramref name="interval"/> seconds.</summary>
        public double Held(string kerbal, string rule, double last, double interval)
        {
            var key = kerbal + "\n" + rule;
            lock (_held)
            {
                if (_held.TryGetValue(key, out var held) && interval > 0)
                {
                    var whole = held + Math.Round((last - held) / interval) * interval;
                    if (Math.Abs(last - whole) <= WithinSeconds) last = whole;
                }
                _held[key] = last;
                return last;
            }
        }
    }
}
