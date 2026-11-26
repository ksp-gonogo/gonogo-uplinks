using System;
using System.Reflection;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// What one RealAntennas antenna adds to a craft's charge draw, as RealAntennas' own Kerbalism
    /// handler bills it (<c>RealAntennas.Kerbalism.Kerbalism.RAKerbalismLinkHandler</c>): every antenna
    /// whose <c>Condition</c> is <c>Enabled</c> idles at <c>RAAntenna.IdlePowerDraw</c> EC/s, deployed or
    /// not, and the one antenna sending home adds <c>RAAntenna.PowerDrawLinear</c> mW, which is
    /// <c>PowerDrawLinear x 1e-6</c> EC/s. Kerbalism takes both figures as given, with neither of its
    /// transmitter factors. KSP-free, so it reads any object carrying those members.
    /// </summary>
    public static class KerbalismRealAntennaDraw
    {
        /// <summary>The RealAntennas part module's class name, which replaces every stock antenna on an install with RealAntennas.</summary>
        public const string ModuleName = "ModuleRealAntenna";

        /// <summary>
        /// Adds <paramref name="module"/>'s draw to <paramref name="raw"/>: its idle draw to the sum, and its
        /// sending draw to the least and most across the craft's antennas, since which antenna sends home
        /// is not known before flight. An antenna that is not enabled adds nothing. A member that cannot be
        /// read leaves <see cref="AntennaRaw.NotRead"/> naming it.
        /// </summary>
        public static void Add(AntennaRaw raw, object module)
        {
            raw.RealAntennasIdleDraw ??= 0;
            var condition = Member(module, "Condition");
            if (condition == null)
            {
                raw.NotRead ??= "a RealAntennas antenna's Condition could not be read";
                return;
            }

            if (condition.ToString() != "Enabled") return;
            var antenna = Member(module, "RAAntenna");
            if (antenna == null)
            {
                raw.NotRead ??= "a RealAntennas antenna's RAAntenna could not be read";
                return;
            }

            var idle = Finite(Member(antenna, "IdlePowerDraw"));
            if (idle == null)
            {
                raw.NotRead ??= "a RealAntennas antenna's RAAntenna.IdlePowerDraw could not be read";
                return;
            }

            var linear = Finite(Member(antenna, "PowerDrawLinear"));
            if (linear == null)
            {
                raw.NotRead ??= "a RealAntennas antenna's RAAntenna.PowerDrawLinear could not be read";
                return;
            }

            var sending = linear.Value * 1e-6;
            raw.RealAntennasIdleDraw += idle.Value;
            raw.RealAntennasSendingLeast = raw.RealAntennasSendingLeast is double least ? Math.Min(least, sending) : sending;
            raw.RealAntennasSendingMost = raw.RealAntennasSendingMost is double most ? Math.Max(most, sending) : sending;
        }

        private static object? Member(object obj, string name)
        {
            var t = obj.GetType();
            try
            {
                var f = t.GetField(name, BindingFlags.Public | BindingFlags.Instance);
                if (f != null) return f.GetValue(obj);
                return t.GetProperty(name, BindingFlags.Public | BindingFlags.Instance)?.GetValue(obj);
            }
            catch
            {
                return null;
            }
        }

        private static double? Finite(object? o)
        {
            if (o == null) return null;
            try
            {
                var d = Convert.ToDouble(o);
                return double.IsNaN(d) || double.IsInfinity(d) ? null : d;
            }
            catch
            {
                return null;
            }
        }
    }
}
