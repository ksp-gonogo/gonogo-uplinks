using System;
using System.Collections.Generic;
using System.Linq;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>One flow condition the editor simulator is asked about.</summary>
    internal readonly struct SamplePoint
    {
        public SamplePoint(double alpha, double beta, double mach, double pitch, int density)
        {
            Alpha = alpha;
            Beta = beta;
            Mach = mach;
            Pitch = pitch;
            Density = density;
        }

        /// <summary>Angle of attack in degrees.</summary>
        public double Alpha { get; }

        /// <summary>Sideslip in degrees.</summary>
        public double Beta { get; }

        public double Mach { get; }

        /// <summary>The pitch command, -1 to 1.</summary>
        public double Pitch { get; }

        /// <summary>Index into the table's density axis.</summary>
        public int Density { get; }
    }

    /// <summary>
    /// The axes every table is sampled on, and the order its three blocks are
    /// filled in. The sizes are 42 x 11 x 19 for the base, and 2 x 42 x 19 for each
    /// increment block.
    /// </summary>
    internal sealed class AeroTableGrid
    {
        public const int Components = 6;

        /*
         * The knots past the ones FAR's own curves and the first sweeps suggested
         * (105, 135 and 165 degrees; 0.2, 0.45 and 0.7 in Mach; 40 degrees of
         * sideslip) sit in the intervals where recorded hold-out points missed
         * most: sideslip 20 to 60, angle of attack 90 to 150, Mach 0.1 to 0.95.
         */

        /// <summary>Half the angle-of-attack axis, mirrored about zero, with zero and 180 added.</summary>
        private static readonly double[] HalfAlpha = { 2, 4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 90, 105, 120, 135, 150, 165 };

        /// <summary>FAR's own Mach knots below the critical Mach number, then the ones it uses above it.</summary>
        private static readonly double[] FixedMach = { 0.1, 0.2, 0.3, 0.45, 0.6, 0.7, 0.8, 0.95, 1, 1.05, 1.2, 1.4, 2, 3, 5, 10, 20, 35 };

        private const double FallbackMach = 0.9;

        /// <summary>The Mach number the critical Mach number must differ from a fixed knot by to earn a place of its own.</summary>
        private const double KnotTolerance = 0.005;

        public double[] Alpha { get; }
        public double[] Beta { get; } = { -60, -40, -20, -8, -3, 0, 3, 8, 20, 40, 60 };
        public double[] Mach { get; }
        public double[] Command { get; } = { -1, 1 };
        public double[] Density { get; }

        public AeroTableGrid(double criticalMach, IReadOnlyList<double> densities)
        {
            if (densities.Count != 3)
            {
                throw new ArgumentException("three densities are sampled", nameof(densities));
            }

            Alpha = HalfAlpha.Select(v => -v).Reverse().Concat(new[] { 0d }).Concat(HalfAlpha).Concat(new[] { 180d }).ToArray();
            var useCritical = !double.IsNaN(criticalMach)
                && !double.IsInfinity(criticalMach)
                && criticalMach > FixedMach[0]
                && criticalMach < 1
                && FixedMach.All(k => Math.Abs(k - criticalMach) > KnotTolerance);
            Mach = FixedMach.Concat(new[] { useCritical ? criticalMach : FallbackMach }).OrderBy(v => v).ToArray();
            Density = densities.ToArray();
        }

        public int BaseCount => Alpha.Length * Beta.Length * Mach.Length;
        public int PitchCount => Command.Length * Alpha.Length * Mach.Length;
        public int DensityCount => (Density.Length - 1) * Alpha.Length * Mach.Length;
        public int PointCount => BaseCount + PitchCount + DensityCount;

        /// <summary>Every point, base block first, then pitch, then density, each in the order its block is indexed.</summary>
        public List<SamplePoint> Points()
        {
            var points = new List<SamplePoint>(PointCount);
            foreach (var a in Alpha)
            {
                foreach (var b in Beta)
                {
                    foreach (var m in Mach)
                    {
                        points.Add(new SamplePoint(a, b, m, 0, 0));
                    }
                }
            }

            foreach (var c in Command)
            {
                foreach (var a in Alpha)
                {
                    foreach (var m in Mach)
                    {
                        points.Add(new SamplePoint(a, 0, m, c, 0));
                    }
                }
            }

            for (var d = 1; d < Density.Length; d++)
            {
                foreach (var a in Alpha)
                {
                    foreach (var m in Mach)
                    {
                        points.Add(new SamplePoint(a, 0, m, 0, d));
                    }
                }
            }

            return points;
        }

        /// <summary>Points away from the grid, drawn from a seeded sequence so the same craft gives the same measurement.</summary>
        public List<SamplePoint> HoldOutPoints(int count, uint seed)
        {
            var state = seed == 0 ? 2463534242u : seed;
            double Next()
            {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                return state / (double)uint.MaxValue;
            }

            var g = this;
            var logLow = Math.Log(g.Mach.First());
            var logHigh = Math.Log(g.Mach.Last());
            var points = new List<SamplePoint>(count);
            for (var i = 0; i < count; i++)
            {
                var alpha = -180 + (360 * Next());
                var beta = g.Beta[0] + ((g.Beta[g.Beta.Length - 1] - g.Beta[0]) * Next());
                var mach = Math.Exp(logLow + ((logHigh - logLow) * Next()));
                var pitch = -1 + (2 * Next());
                var density = Math.Min(g.Density.Length - 1, (int)(Next() * g.Density.Length));
                points.Add(new SamplePoint(alpha, beta, mach, pitch, density));
            }

            return points;
        }
    }
}
