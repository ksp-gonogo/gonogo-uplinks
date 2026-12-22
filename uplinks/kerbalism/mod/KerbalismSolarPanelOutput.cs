using System;
using System.Collections.Generic;
using System.Reflection;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// What Kerbalism's <c>SolarPanelFixer</c> modules on one part say their panels produce. Kerbalism
    /// takes the charging off the stock panel (it zeroes the panel's own resource output and credits
    /// the craft's charge itself), so the stock <c>flowRate</c> is not the rate the craft is charged
    /// at: the fixer's public <c>currentOutput</c> is, and its <c>nominalRate</c> is the rate at full
    /// exposure. KSP-free, so it reads any objects carrying those members.
    /// </summary>
    public static class KerbalismSolarPanelOutput
    {
        /// <summary>The Kerbalism part module's class name.</summary>
        public const string ModuleName = "SolarPanelFixer";

        /// <summary>
        /// The summed output of every fixer among <paramref name="modules"/>, or null when there is no
        /// fixer or one cannot be read, so a figure that is not known is never reported as a zero.
        /// Fixers that charge another resource than the first one found are left out of the sum.
        /// </summary>
        public static FixerOutput? Sum(IEnumerable<object?> modules)
        {
            string? resource = null;
            double rate = 0;
            double nominal = 0;
            var any = false;
            foreach (var module in modules)
            {
                if (module == null || module.GetType().Name != ModuleName) continue;

                var current = Finite(Member(module, "currentOutput"));
                var rated = Finite(Member(module, "nominalRate"));
                if (current == null || rated == null) return null;

                var name = Member(module, "resourceName") as string;
                if (string.IsNullOrEmpty(name)) name = "ElectricCharge";
                resource ??= name;
                if (name != resource) continue;

                any = true;
                rate += current.Value;
                nominal += rated.Value;
            }

            return any ? new FixerOutput(resource!, rate, nominal) : null;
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

    /// <summary>The panels' summed rate now and at full exposure, in units a second of <see cref="Resource"/>.</summary>
    public sealed class FixerOutput
    {
        public FixerOutput(string resource, double rate, double nominal)
        {
            Resource = resource;
            Rate = rate;
            Nominal = nominal;
        }

        public string Resource { get; }
        public double Rate { get; }
        public double Nominal { get; }
    }
}
