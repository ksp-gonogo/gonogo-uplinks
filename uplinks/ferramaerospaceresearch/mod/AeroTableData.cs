using System;
using System.Collections.Generic;
using System.Linq;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// One configuration's sampled coefficients and the axes they sit on, in the
    /// layout the <c>aero.editorTables</c> contract describes: force over dynamic
    /// pressure then moment over dynamic pressure, six floats to an entry.
    /// </summary>
    internal sealed class AeroTableData
    {
        public AeroTableData(AeroTableGrid grid, float[] baseBlock, float[] pitchBlock, float[] densityBlock)
        {
            Grid = grid;
            Base = baseBlock;
            Pitch = pitchBlock;
            DensityIncrement = densityBlock;
        }

        public AeroTableGrid Grid { get; }
        public float[] Base { get; }
        public float[] Pitch { get; }
        public float[] DensityIncrement { get; }

        /// <summary>
        /// Builds the three blocks from a value per point of
        /// <see cref="AeroTableGrid.Points"/>, in that order. A pitch or density
        /// entry is stored as the difference from the base entry at zero sideslip.
        /// </summary>
        public static AeroTableData Assemble(AeroTableGrid grid, IReadOnlyList<double[]> values)
        {
            if (values.Count != grid.PointCount)
            {
                throw new ArgumentException("one value per grid point is needed", nameof(values));
            }

            var c = AeroTableGrid.Components;
            var baseBlock = new float[grid.BaseCount * c];
            var pitchBlock = new float[grid.PitchCount * c];
            var densityBlock = new float[grid.DensityCount * c];
            for (var i = 0; i < grid.BaseCount; i++)
            {
                Copy(values[i], baseBlock, i * c, null, 0);
            }

            var nB = grid.Beta.Length;
            var nM = grid.Mach.Length;
            var zero = Array.IndexOf(grid.Beta, 0d);
            if (zero < 0)
            {
                throw new InvalidOperationException("the sideslip axis must hold zero");
            }

            int Reference(int a, int m) => ((a * nB) + zero) * nM + m;
            var nA = grid.Alpha.Length;
            for (var i = 0; i < grid.PitchCount; i++)
            {
                var within = i % (nA * nM);
                Copy(values[grid.BaseCount + i], pitchBlock, i * c, baseBlock, Reference(within / nM, within % nM) * c);
            }

            for (var i = 0; i < grid.DensityCount; i++)
            {
                var within = i % (nA * nM);
                Copy(values[grid.BaseCount + grid.PitchCount + i], densityBlock, i * c, baseBlock, Reference(within / nM, within % nM) * c);
            }

            return new AeroTableData(grid, baseBlock, pitchBlock, densityBlock);
        }

        private static void Copy(double[] value, float[] into, int at, float[]? minus, int minusAt)
        {
            for (var k = 0; k < AeroTableGrid.Components; k++)
            {
                var v = value[k] - (minus == null ? 0 : minus[minusAt + k]);
                into[at + k] = (float)v;
            }
        }

        /// <summary>The coefficients at any flow, by the interpolation the contract describes.</summary>
        public double[] Evaluate(double alpha, double beta, double mach, double command, double density)
        {
            var g = Grid;
            var c = AeroTableGrid.Components;
            var result = new double[c];

            var (a0, a1, af) = Periodic(g.Alpha, alpha);
            var (b0, b1, bf) = Clamped(g.Beta, beta);
            var (m0, m1, mf) = Clamped(g.Mach, mach);
            var nB = g.Beta.Length;
            var nM = g.Mach.Length;

            for (var k = 0; k < c; k++)
            {
                double B(int a, int b, int m) => Base[(((a * nB) + b) * nM + m) * c + k];
                double Edge(int a, int m0i, int m1i) => Lerp(Lerp(B(a, b0, m0i), B(a, b0, m1i), mf), Lerp(B(a, b1, m0i), B(a, b1, m1i), mf), bf);
                result[k] = Lerp(Edge(a0, m0, m1), Edge(a1, m0, m1), af);
            }

            if (command != 0 && g.Command.Length == 2)
            {
                var side = command > 0 ? 1 : 0;
                var weight = Math.Min(1, Math.Abs(command) / Math.Abs(g.Command[side]));
                for (var k = 0; k < c; k++)
                {
                    double P(int a, int m) => Pitch[((side * g.Alpha.Length + a) * nM + m) * c + k];
                    result[k] += weight * Lerp(Lerp(P(a0, m0), P(a0, m1), mf), Lerp(P(a1, m0), P(a1, m1), mf), af);
                }
            }

            var knots = g.Density;
            if (density < knots[0] && density > 0)
            {
                var lnRho = Math.Log(density);
                var span = knots.Length - 1;
                for (var k = 0; k < c; k++)
                {
                    double D(int d, int a, int m) => d < 0 ? 0 : DensityIncrement[((d * g.Alpha.Length + a) * nM + m) * c + k];
                    double At(int d) => Lerp(Lerp(D(d, a0, m0), D(d, a0, m1), mf), Lerp(D(d, a1, m0), D(d, a1, m1), mf), af);
                    var added = 0.0;
                    var placed = false;
                    for (var d = 0; d < span && !placed; d++)
                    {
                        var upper = Math.Log(knots[d]);
                        var lower = Math.Log(knots[d + 1]);
                        if (lnRho >= lower)
                        {
                            var t = (upper - lnRho) / (upper - lower);
                            added = Lerp(d == 0 ? 0 : At(d - 1), At(d), t);
                            placed = true;
                        }
                    }

                    result[k] += placed ? added : At(span - 1);
                }
            }

            return result;
        }

        private static double Lerp(double a, double b, double t) => a + ((b - a) * t);

        private static (int, int, double) Clamped(double[] axis, double v)
        {
            if (v <= axis[0])
            {
                return (0, 0, 0);
            }

            var last = axis.Length - 1;
            if (v >= axis[last])
            {
                return (last, last, 0);
            }

            var i = 0;
            while (axis[i + 1] < v)
            {
                i++;
            }

            return (i, i + 1, (v - axis[i]) / (axis[i + 1] - axis[i]));
        }

        /// <summary>The axis taken as repeating every 360 degrees, so the node after the last is the first plus 360.</summary>
        private static (int, int, double) Periodic(double[] axis, double degrees)
        {
            var first = axis[0];
            var v = degrees - (360 * Math.Floor((degrees - first) / 360));
            var last = axis.Length - 1;
            if (v >= axis[last])
            {
                var span = axis[0] + 360 - axis[last];
                return (last, 0, (v - axis[last]) / span);
            }

            var i = 0;
            while (axis[i + 1] < v)
            {
                i++;
            }

            return (i, i + 1, (v - axis[i]) / (axis[i + 1] - axis[i]));
        }

        /// <summary>The worst difference over <paramref name="points"/> between the table and <paramref name="truth"/>, as a fraction of the largest value of each component over those points.</summary>
        public double HoldOutError(IReadOnlyList<(SamplePoint Point, double[] Truth)> points)
        {
            var c = AeroTableGrid.Components;
            var scale = new double[c];
            var worst = new double[c];
            foreach (var (p, truth) in points)
            {
                var interpolated = Evaluate(p.Alpha, p.Beta, p.Mach, p.Pitch, Grid.Density[p.Density]);
                for (var k = 0; k < c; k++)
                {
                    scale[k] = Math.Max(scale[k], Math.Abs(truth[k]));
                    worst[k] = Math.Max(worst[k], Math.Abs(truth[k] - interpolated[k]));
                }
            }

            var error = 0.0;
            for (var k = 0; k < c; k++)
            {
                if (scale[k] > 0)
                {
                    error = Math.Max(error, worst[k] / scale[k]);
                }
            }

            return error;
        }
    }
}
