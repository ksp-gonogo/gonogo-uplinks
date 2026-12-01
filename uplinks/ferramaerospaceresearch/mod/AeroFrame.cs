using System;
using System.Collections.Generic;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// FAR's editor simulator reports coefficients along its own wind axes,
    /// referenced to a wing area and a chord and span it works out itself. This
    /// turns one of its answers back into force and moment over dynamic pressure
    /// along the craft's axes, which is what the tables hold.
    /// </summary>
    internal static class AeroFrame
    {
        /// <summary>The areas and lengths FAR divides its forces and moments by.</summary>
        public readonly struct Reference
        {
            public Reference(double area, double meanChord, double halfSpan)
            {
                Area = area;
                MeanChord = meanChord;
                HalfSpan = halfSpan;
            }

            /// <summary>Square metres.</summary>
            public double Area { get; }

            /// <summary>Metres.</summary>
            public double MeanChord { get; }

            /// <summary>Metres, half the span.</summary>
            public double HalfSpan { get; }
        }

        /// <summary>One wing as the reference sums see it.</summary>
        public readonly struct Wing
        {
            public Wing(double area, double meanChord, double halfSpan)
            {
                Area = area;
                MeanChord = meanChord;
                HalfSpan = halfSpan;
            }

            public double Area { get; }
            public double MeanChord { get; }
            public double HalfSpan { get; }
        }

        /// <summary>
        /// The reference FAR uses: the wings' area with their area-weighted chord
        /// and half-span, or with no wing area the body's largest cross-section,
        /// its length and a half-span of one.
        /// </summary>
        public static Reference ReferenceOf(IEnumerable<Wing> counted, double maxCrossSection, double bodyLength)
        {
            double area = 0, chord = 0, half = 0;
            foreach (var w in counted)
            {
                area += w.Area;
                chord += w.MeanChord * w.Area;
                half += w.HalfSpan * w.Area;
            }

            if (Math.Abs(area) < 1e-9)
            {
                return new Reference(maxCrossSection, bodyLength, 1);
            }

            return new Reference(area, chord / area, half / area);
        }

        /// <summary>
        /// FAR's flow for an angle of attack and sideslip, as the craft's velocity
        /// through the air in its own axes, and the lift and sideways directions
        /// its coefficients are along. All are unit vectors in the world axes the
        /// simulator uses, given as forward, right and up.
        /// </summary>
        public static (double[] Velocity, double[] LiftDown, double[] Sideways) WindAxes(
            double alphaDeg, double betaDeg, double[] forward, double[] right, double[] up)
        {
            var sinA = Math.Sin(alphaDeg * Math.PI / 180);
            var cosA = Math.Cos(alphaDeg * Math.PI / 180);
            var sinB = Math.Sin(betaDeg * Math.PI / 180);
            var cosB = Math.Cos(betaDeg * Math.PI / 180);

            var velocity = Normalize(Add(Scale(forward, cosA * cosB), Scale(right, sinB), Scale(up, -sinA * cosB)));
            var liftDown = Normalize(Add(Scale(forward, -sinA), Scale(up, -cosA)));
            var sideways = Normalize(Cross(velocity, liftDown));
            return (velocity, liftDown, sideways);
        }

        /// <summary>
        /// Force and moment over dynamic pressure in the world axes, from FAR's
        /// six coefficients: force is <c>-Cd V - Cl L + Cy S</c> times the area,
        /// and the moment FAR reports is the negative of the true one, along S,
        /// L and V for pitch, yaw and roll.
        /// </summary>
        public static double[] ToWorld(double cl, double cd, double cm, double cy, double cn, double cRoll, Reference r,
            double[] velocity, double[] liftDown, double[] sideways)
        {
            var force = Add(
                Scale(velocity, -cd * r.Area),
                Scale(liftDown, -cl * r.Area),
                Scale(sideways, cy * r.Area));
            var moment = Add(
                Scale(sideways, -cm * r.Area * r.MeanChord),
                Scale(liftDown, -cn * r.Area * r.HalfSpan),
                Scale(velocity, -cRoll * r.Area * r.HalfSpan));
            return new[] { force[0], force[1], force[2], moment[0], moment[1], moment[2] };
        }

        /// <summary>Turns a vector in the world axes into the craft's axes, given the craft's three axes as seen in the world (the rows of the rotation to the craft).</summary>
        public static double[] ToCraft(double[] world, double[][] craftAxesInWorld)
        {
            return new[]
            {
                Dot(world, craftAxesInWorld[0]),
                Dot(world, craftAxesInWorld[1]),
                Dot(world, craftAxesInWorld[2]),
            };
        }

        /// <summary>Applies <see cref="ToCraft"/> to the force and to the moment of a six-component entry.</summary>
        public static double[] EntryToCraft(double[] entry, double[][] craftAxesInWorld)
        {
            var force = ToCraft(new[] { entry[0], entry[1], entry[2] }, craftAxesInWorld);
            var moment = ToCraft(new[] { entry[3], entry[4], entry[5] }, craftAxesInWorld);
            return new[] { force[0], force[1], force[2], moment[0], moment[1], moment[2] };
        }

        public static double Dot(double[] a, double[] b) => (a[0] * b[0]) + (a[1] * b[1]) + (a[2] * b[2]);

        private static double[] Cross(double[] a, double[] b) => new[]
        {
            (a[1] * b[2]) - (a[2] * b[1]),
            (a[2] * b[0]) - (a[0] * b[2]),
            (a[0] * b[1]) - (a[1] * b[0]),
        };

        private static double[] Scale(double[] a, double s) => new[] { a[0] * s, a[1] * s, a[2] * s };

        private static double[] Add(params double[][] vectors)
        {
            var sum = new double[3];
            foreach (var v in vectors)
            {
                sum[0] += v[0];
                sum[1] += v[1];
                sum[2] += v[2];
            }

            return sum;
        }

        private static double[] Normalize(double[] a)
        {
            var length = Math.Sqrt(Dot(a, a));
            return length > 0 ? Scale(a, 1 / length) : a;
        }
    }
}
