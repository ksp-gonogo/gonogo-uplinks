using System;
using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>One part of a craft as it counts toward the area the craft shows a star or a body: where it is, how it is turned, the area of each of its six faces and how much of the light on it it absorbs.</summary>
    internal sealed class CrossSectionPart
    {
        /// <summary>The part's position, in metres, in any frame shared by every part of the craft.</summary>
        public double X, Y, Z;

        /// <summary>The part's own x, y and z axes as unit vectors in that frame, three numbers each.</summary>
        public double[] Right = { 1, 0, 0 }, Up = { 0, 1, 0 }, Forward = { 0, 0, 1 };

        /// <summary>The area of the faces toward the part's +x, -x, +y, -y, +z and -z, in square metres.</summary>
        public double[] Faces = new double[6];

        /// <summary>The share of the light on the part that it absorbs, from 0 to 1.</summary>
        public double Absorptivity;
    }

    /// <summary>The absorbing area a craft shows, over every direction it could be seen from: the least and the mean with the parts that shade each other counted, and the most with none shaded. Square metres.</summary>
    internal sealed class CrossSectionRange
    {
        public double Least, Most, Mean;
    }

    /// <summary>
    /// Measures the absorbing area a craft shows from a fixed set of directions spread evenly over the
    /// sphere. The area from one direction is each part's faces toward it times the part's absorptivity,
    /// less the share of the part that parts nearer the viewer cover, each part taken as a disc of its
    /// area, which is how Kerbalism averages a craft's area toward a body over an orbit. The game works
    /// the shading out its own way for the craft as it flies, and never shows more than the unshaded
    /// sum, which is what the most is. No KSP access.
    /// </summary>
    internal static class KerbalismCrossSections
    {
        /* The directions are 9 degrees or so apart, so a peak between two of them is missed by under a hundredth. */
        private const int Directions = 512;

        /// <summary>The range for <paramref name="parts"/>, or null when no part shows any absorbing area.</summary>
        public static CrossSectionRange? Measure(IReadOnlyList<CrossSectionPart> parts)
        {
            var n = parts.Count;
            if (n == 0) return null;
            var areas = new double[n];
            var radii = new double[n];
            var depths = new double[n];
            var order = new int[n];
            var cover = new int[n];
            double least = double.PositiveInfinity, most = 0, sum = 0;
            var golden = Math.PI * (3 - Math.Sqrt(5));
            for (var i = 0; i < Directions; i++)
            {
                var dy = 1 - 2 * (i + 0.5) / Directions;
                var ring = Math.Sqrt(Math.Max(0, 1 - dy * dy));
                var dx = Math.Cos(golden * i) * ring;
                var dz = Math.Sin(golden * i) * ring;
                var shown = 0;
                double open = 0;
                for (var p = 0; p < n; p++)
                {
                    var part = parts[p];
                    var area = part.Absorptivity <= 0
                        ? 0
                        : Facing(Dot(part.Right, dx, dy, dz), part.Faces[0], part.Faces[1])
                            + Facing(Dot(part.Up, dx, dy, dz), part.Faces[2], part.Faces[3])
                            + Facing(Dot(part.Forward, dx, dy, dz), part.Faces[4], part.Faces[5]);
                    if (!(area > 0)) continue;
                    areas[p] = area;
                    radii[p] = Math.Sqrt(area / Math.PI);
                    depths[p] = part.X * dx + part.Y * dy + part.Z * dz;
                    open += area * part.Absorptivity;
                    /* Nearest the viewer first, so each part is shaded only by those already placed. */
                    var at = shown++;
                    while (at > 0 && depths[order[at - 1]] < depths[p])
                    {
                        order[at] = order[at - 1];
                        at--;
                    }
                    order[at] = p;
                }
                double shaded = 0;
                var covering = 0;
                for (var k = 0; k < shown; k++)
                {
                    var p = order[k];
                    var part = parts[p];
                    double lit = 1;
                    for (var c = 0; c < covering && lit > 0; c++)
                    {
                        var other = parts[cover[c]];
                        double ox = other.X - part.X, oy = other.Y - part.Y, oz = other.Z - part.Z;
                        var along = ox * dx + oy * dy + oz * dz;
                        if (along <= 0) continue;
                        double sx = ox - along * dx, sy = oy - along * dy, sz = oz - along * dz;
                        lit -= Overlap(radii[p], radii[cover[c]], sx * sx + sy * sy + sz * sz);
                    }
                    if (lit < 0) lit = 0;
                    shaded += areas[p] * lit * part.Absorptivity;
                    if (lit > 0.001) cover[covering++] = p;
                }
                if (shaded < least) least = shaded;
                if (open > most) most = open;
                sum += shaded;
            }
            if (!(most > 0) || double.IsNaN(sum) || double.IsInfinity(most)) return null;
            return new CrossSectionRange { Least = least, Most = most, Mean = sum / Directions };
        }

        private static double Dot(double[] axis, double x, double y, double z) => axis[0] * x + axis[1] * y + axis[2] * z;

        private static double Facing(double along, double positive, double negative) =>
            along > 0 ? along * positive : -along * negative;

        /* The share of a disc of radius r that a disc of radius by covers, their centres the root of sqrDistance apart. */
        private static double Overlap(double r, double by, double sqrDistance)
        {
            var reach = r + by;
            if (sqrDistance >= reach * reach) return 0;
            var d = Math.Sqrt(sqrDistance);
            if (by >= r + d) return 1;
            if (r >= by + d || d < 1e-5) return by >= r ? 1 : by * by / (r * r);
            double r2 = r * r, by2 = by * by;
            var a = Math.Acos(Clamp((sqrDistance + r2 - by2) / (2 * d * r)));
            var b = Math.Acos(Clamp((sqrDistance + by2 - r2) / (2 * d * by)));
            var lens = r2 * a + by2 * b
                - 0.5 * Math.Sqrt(Math.Max(0, (-d + reach) * (d + r - by) * (d - r + by) * (d + reach)));
            return Math.Min(1, Math.Max(0, lens / (Math.PI * r2)));
        }

        private static double Clamp(double v) => v < -1 ? -1 : v > 1 ? 1 : v;
    }
}
