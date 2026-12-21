using System;
using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>One part of a craft as it counts toward the area the craft shows a star or a body: where it is, how it is turned, the area of each of its six faces, the box the game shades by and how much of the light on it it absorbs.</summary>
    internal sealed class CrossSectionPart
    {
        /// <summary>The part's position, in metres, in any frame shared by every part of the craft.</summary>
        public double X, Y, Z;

        /// <summary>The part's own x, y and z axes as unit vectors in that frame, three numbers each.</summary>
        public double[] Right = { 1, 0, 0 }, Up = { 0, 1, 0 }, Forward = { 0, 0, 1 };

        /// <summary>The area of the faces toward the part's +x, -x, +y, -y, +z and -z, in square metres.</summary>
        public double[] Faces = new double[6];

        /// <summary>The centre and the size of the box the game takes the part to fill, along the part's own axes, in metres. A part with no size shades nothing and is never shaded.</summary>
        public double[] BoundsCentre = new double[3], BoundsSize = new double[3];

        /// <summary>The share of the light on the part that it absorbs, from 0 to 1.</summary>
        public double Absorptivity;
    }

    /// <summary>The absorbing area a craft shows, over every direction it could be seen from: the least with the parts shaded as the game shades them in flight, the mean as Kerbalism averages a craft over an orbit, and the most with none shaded. Square metres.</summary>
    internal sealed class CrossSectionRange
    {
        public double Least, Most, Mean;
    }

    /// <summary>
    /// Measures the absorbing area a craft shows from a fixed set of directions spread evenly over the
    /// sphere. The area from one direction is each part's faces toward it times the part's absorptivity,
    /// less the share of the part that parts nearer the viewer cover. The mean takes each part as a disc
    /// of its area, which is how Kerbalism averages a craft's area toward a body over an orbit. The least
    /// is the smallest of those and of <see cref="Seen"/>, which shades as the game does for the craft
    /// in flight, at each direction and at eight turns about it, searched on downward from the lowest
    /// of them. The most is the sum with nothing shaded, which neither way of shading goes above. The
    /// least is the smallest found and is not proven to be the smallest there is. No KSP access.
    /// </summary>
    internal static class KerbalismCrossSections
    {
        /* The directions are 9 degrees or so apart, so a peak between two of them is missed by under a hundredth. */
        private const int Directions = 512;

        /* The game's shading repeats every quarter turn about the line of sight, so these cover it 11.25 degrees apart. */
        private const int Rolls = 8;

        /* How many of the lowest samples are searched on from, and the step of that search in radians, from 4 degrees down to a hundredth. */
        private const int Starts = 96;
        private const double SearchFrom = 0.07, SearchTo = 0.00017;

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
            var scratch = new Scratch(n);
            var starts = new Start[Starts];
            var kept = 0;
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
                for (var r = 0; r < Rolls; r++)
                {
                    var roll = r * Math.PI / 2 / Rolls;
                    var seen = Seen(parts, dx, dy, dz, roll, scratch);
                    if (seen < least) least = seen;
                    /* The lowest few are kept, lowest first, to search on from. */
                    if (kept == Starts && seen >= starts[kept - 1].Seen) continue;
                    var at = kept < Starts ? kept++ : kept - 1;
                    while (at > 0 && starts[at - 1].Seen > seen)
                    {
                        starts[at] = starts[at - 1];
                        at--;
                    }
                    starts[at] = new Start { X = dx, Y = dy, Z = dz, Roll = roll, Seen = seen };
                }
            }
            for (var k = 0; k < kept; k++)
            {
                var lower = Lower(parts, starts[k], scratch);
                if (lower < least) least = lower;
            }
            if (!(most > 0) || double.IsNaN(sum) || double.IsInfinity(most)) return null;
            return new CrossSectionRange { Least = least, Most = most, Mean = sum / Directions };
        }

        private struct Start
        {
            public double X, Y, Z, Roll, Seen;
        }

        /*
         * The least the craft shows near one sampled direction and turn. The game's shading jumps as one
         * rectangle's edge passes another's and as two parts change places in the order, so the area is
         * not smooth: each of the three ways to move is tried both ways at a step that halves whenever
         * none of them shows less.
         */
        private static double Lower(IReadOnlyList<CrossSectionPart> parts, Start from, Scratch scratch)
        {
            double x = from.X, y = from.Y, z = from.Z, roll = from.Roll, best = from.Seen;
            for (var step = SearchFrom; step > SearchTo;)
            {
                var moved = false;
                for (var way = 0; way < 6; way++)
                {
                    var by = (way & 1) == 0 ? step : -step;
                    double tx = x, ty = y, tz = z, troll = roll;
                    if (way < 2) troll += by;
                    else
                    {
                        /* Lean the direction toward one of two axes across it. */
                        double ax, ay, az;
                        if (Math.Abs(x) < 0.9) { ax = 0; ay = z; az = -y; }
                        else { ax = y; ay = -x; az = 0; }
                        var length = Math.Sqrt(ax * ax + ay * ay + az * az);
                        ax /= length; ay /= length; az /= length;
                        if (way >= 4)
                        {
                            double cx = y * az - z * ay, cy = z * ax - x * az, cz = x * ay - y * ax;
                            ax = cx; ay = cy; az = cz;
                        }
                        double cos = Math.Cos(by), sin = Math.Sin(by);
                        tx = x * cos + ax * sin;
                        ty = y * cos + ay * sin;
                        tz = z * cos + az * sin;
                    }
                    var seen = Seen(parts, tx, ty, tz, troll, scratch);
                    if (!(seen < best)) continue;
                    best = seen;
                    x = tx; y = ty; z = tz; roll = troll;
                    moved = true;
                }
                if (!moved) step /= 2;
            }
            return best;
        }

        /// <summary>
        /// The absorbing area <paramref name="parts"/> show a viewer in the direction (dx, dy, dz), a unit
        /// vector, shaded as the game shades a craft in flight. Each part's box is flattened onto the plane
        /// across the line of sight and taken as the upright rectangle around it, the plane's own axes
        /// turned <paramref name="roll"/> radians about the line of sight. From the part nearest the viewer
        /// back, a part loses the share of its rectangle that each nearer part's rectangle covers, and a
        /// part left with a thousandth or less shows nothing and covers nothing.
        /// </summary>
        internal static double Seen(IReadOnlyList<CrossSectionPart> parts, double dx, double dy, double dz, double roll) =>
            Seen(parts, dx, dy, dz, roll, new Scratch(parts.Count));

        private sealed class Scratch
        {
            public readonly double[] Area, Front, MinU, MaxU, MinV, MaxV;
            public readonly int[] Order, Cover;

            public Scratch(int n)
            {
                Area = new double[n];
                Front = new double[n];
                MinU = new double[n];
                MaxU = new double[n];
                MinV = new double[n];
                MaxV = new double[n];
                Order = new int[n];
                Cover = new int[n];
            }
        }

        private static double Seen(IReadOnlyList<CrossSectionPart> parts, double dx, double dy, double dz, double roll, Scratch s)
        {
            /* Two axes across the line of sight: the first is the line of sight crossed with x, or with z where it runs along x. */
            double ax, ay, az;
            if (Math.Abs(dx) < 0.9) { ax = 0; ay = dz; az = -dy; }
            else { ax = dy; ay = -dx; az = 0; }
            var length = Math.Sqrt(ax * ax + ay * ay + az * az);
            ax /= length; ay /= length; az /= length;
            double bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
            double cos = Math.Cos(roll), sin = Math.Sin(roll);
            double ux = ax * cos + bx * sin, uy = ay * cos + by * sin, uz = az * cos + bz * sin;
            double vx = bx * cos - ax * sin, vy = by * cos - ay * sin, vz = bz * cos - az * sin;
            var n = parts.Count;
            for (var p = 0; p < n; p++)
            {
                var part = parts[p];
                s.Area[p] = part.Absorptivity <= 0
                    ? 0
                    : (Facing(Dot(part.Right, dx, dy, dz), part.Faces[0], part.Faces[1])
                        + Facing(Dot(part.Up, dx, dy, dz), part.Faces[2], part.Faces[3])
                        + Facing(Dot(part.Forward, dx, dy, dz), part.Faces[4], part.Faces[5])) * part.Absorptivity;
                double front = double.NegativeInfinity;
                double minU = double.PositiveInfinity, maxU = double.NegativeInfinity;
                double minV = double.PositiveInfinity, maxV = double.NegativeInfinity;
                for (var corner = 0; corner < 8; corner++)
                {
                    var lx = part.BoundsCentre[0] + ((corner & 1) == 0 ? -0.5 : 0.5) * part.BoundsSize[0];
                    var ly = part.BoundsCentre[1] + ((corner & 2) == 0 ? -0.5 : 0.5) * part.BoundsSize[1];
                    var lz = part.BoundsCentre[2] + ((corner & 4) == 0 ? -0.5 : 0.5) * part.BoundsSize[2];
                    var x = part.X + part.Right[0] * lx + part.Up[0] * ly + part.Forward[0] * lz;
                    var y = part.Y + part.Right[1] * lx + part.Up[1] * ly + part.Forward[1] * lz;
                    var z = part.Z + part.Right[2] * lx + part.Up[2] * ly + part.Forward[2] * lz;
                    var along = x * dx + y * dy + z * dz;
                    var u = x * ux + y * uy + z * uz;
                    var v = x * vx + y * vy + z * vz;
                    if (along > front) front = along;
                    if (u < minU) minU = u;
                    if (u > maxU) maxU = u;
                    if (v < minV) minV = v;
                    if (v > maxV) maxV = v;
                }
                s.Front[p] = front;
                s.MinU[p] = minU;
                s.MaxU[p] = maxU;
                s.MinV[p] = minV;
                s.MaxV[p] = maxV;
                var at = p;
                while (at > 0 && s.Front[s.Order[at - 1]] < front)
                {
                    s.Order[at] = s.Order[at - 1];
                    at--;
                }
                s.Order[at] = p;
            }
            double total = 0;
            var covering = 0;
            for (var k = 0; k < n; k++)
            {
                var p = s.Order[k];
                var whole = (s.MaxU[p] - s.MinU[p]) * (s.MaxV[p] - s.MinV[p]);
                double lit = 1;
                for (var c = 0; c < covering && whole > 0; c++)
                {
                    var near = s.Cover[c];
                    var wide = Math.Min(s.MaxU[near], s.MaxU[p]) - Math.Max(s.MinU[near], s.MinU[p]);
                    var high = Math.Min(s.MaxV[near], s.MaxV[p]) - Math.Max(s.MinV[near], s.MinV[p]);
                    if (wide <= 0 || high <= 0) continue;
                    lit -= wide * high / whole;
                    if (lit <= 0.001)
                    {
                        lit = 0;
                        break;
                    }
                }
                total += s.Area[p] * lit;
                if (lit > 0) s.Cover[covering++] = p;
            }
            return total;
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
