using System;
using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// Where things are at one instant, as the plan knows them: the answers a
    /// planned link needs to place both ends, every body, and each dish's aim.
    /// Each answer is null where the plan does not know it.
    /// </summary>
    public interface IRaPlanFrames
    {
        RaD3? NodeAt(string nodeId, double ut);

        RaD3 BodyAt(int bodyIndex, double ut);

        /// <summary>A node's velocity relative to the body it moves about.</summary>
        RaD3? NodeVelocityAt(string nodeId, double ut);

        /// <summary>
        /// A point fixed on a body, from its latitude and longitude in degrees and
        /// its height above the body's radius in metres, in the frame
        /// <see cref="BodyAt"/> answers in. Null where the plan does not know the
        /// body's orientation.
        /// </summary>
        RaD3? SurfacePointAt(int bodyIndex, double latitude, double longitude, double altitude, double ut);

        /// <summary>The direction of a body's north pole, the way its latitude counts up. Null where the plan does not know the body's orientation.</summary>
        RaD3? NorthPoleAt(int bodyIndex, double ut);
    }

    /// <summary>
    /// A planned antenna's aim at one instant, as RealAntennas' targets compute
    /// it: the direction <c>RealAntenna.ToTarget</c> gives, from the antenna to
    /// what it points at. Zero for an antenna that does not point (an omni, or
    /// a dish with no target, which RealAntennas turns to its peer itself).
    /// Pure and KSP-free.
    /// </summary>
    public static class RaAim
    {
        /// <summary>The aim, or null where the plan cannot place it.</summary>
        public static RaD3? ToTarget(RaPlannedAntenna antenna, string? selfNodeId, int? selfBodyIndex, RaD3 self, double ut, IRaPlanFrames frames)
        {
            if (!antenna.Steerable || antenna.Aim == RaAimKind.Untargeted)
            {
                return new RaD3(0, 0, 0);
            }

            switch (antenna.Aim)
            {
                case RaAimKind.Vessel:
                    return antenna.AimNodeId == null ? null : frames.NodeAt(antenna.AimNodeId, ut) is { } node ? node - self : (RaD3?)null;
                case RaAimKind.BodyCentre:
                    return antenna.AimBodyIndex == null ? null : frames.BodyAt(antenna.AimBodyIndex.Value, ut) - self;
                case RaAimKind.SurfacePoint:
                    return antenna.AimBodyIndex == null || antenna.AimLatitude == null || antenna.AimLongitude == null || antenna.AimAltitude == null
                        ? null
                        : frames.SurfacePointAt(antenna.AimBodyIndex.Value, antenna.AimLatitude.Value, antenna.AimLongitude.Value, antenna.AimAltitude.Value, ut) is { } point
                            ? point - self
                            : (RaD3?)null;
                case RaAimKind.AzimuthElevation:
                    return AzimuthElevation(antenna, selfBodyIndex, self, ut, frames);
                case RaAimKind.OrbitRelative:
                    return OrbitRelative(antenna, selfNodeId, selfBodyIndex, self, ut, frames);
                default:
                    return null;
            }
        }

        /*
         * AntennaTargetAzEl.GetPosition: from the local up, turned a right angle
         * toward the north pole, then about the up by the azimuth, then toward
         * the up by the elevation; the target sits a million times that unit
         * vector out (AntennaTargetAzEl.cs:55-66).
         */
        private static RaD3? AzimuthElevation(RaPlannedAntenna antenna, int? selfBodyIndex, RaD3 self, double ut, IRaPlanFrames frames)
        {
            if (selfBodyIndex == null || antenna.AimAzimuth == null || antenna.AimElevation == null
                || !(frames.NorthPoleAt(selfBodyIndex.Value, ut) is { } north))
            {
                return null;
            }

            var aimed = RaUnity.AzimuthElevation(Ksp(Unit(north)), Ksp(Unit(self - frames.BodyAt(selfBodyIndex.Value, ut))), (float)antenna.AimAzimuth.Value, (float)antenna.AimElevation.Value);
            return Ksp(aimed) * 1000000.0;
        }

        /*
         * AntennaTargetOrbitRelative.GetPosition: the orbital velocity turned
         * about (velocity × up) by the forward angle, then toward that axis by
         * the elevation (AntennaTargetOrbitRelative.cs:55-66).
         */
        private static RaD3? OrbitRelative(RaPlannedAntenna antenna, string? selfNodeId, int? selfBodyIndex, RaD3 self, double ut, IRaPlanFrames frames)
        {
            if (selfNodeId == null || selfBodyIndex == null || antenna.AimForward == null || antenna.AimElevation == null
                || !(frames.NodeVelocityAt(selfNodeId, ut) is { } velocity))
            {
                return null;
            }

            var aimed = RaUnity.OrbitRelative(Ksp(Unit(velocity)), Ksp(Unit(self - frames.BodyAt(selfBodyIndex.Value, ut))), (float)antenna.AimForward.Value, (float)antenna.AimElevation.Value);
            return Ksp(aimed) * 1000000.0;
        }

        /*
         * The plan's frame is KSP's world with Y and Z swapped (KspHost's .xzy), a
         * mirror, so the targets' cross products and turns run in KSP's own axes
         * and come back the same way. The swap is its own inverse.
         */
        private static RaD3 Ksp(RaD3 v) => new RaD3(v.X, v.Z, v.Y);

        private static double Dot(RaD3 a, RaD3 b) => (a.X * b.X) + (a.Y * b.Y) + (a.Z * b.Z);

        private static double Length(RaD3 a) => Math.Sqrt(Dot(a, a));

        private static RaD3 Unit(RaD3 a) => a * (1.0 / Length(a));

    }
}

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The two RealAntennas aims that turn with Unity's <c>Vector3.RotateTowards</c>
    /// and <c>Quaternion.AngleAxis</c>, in KSP's own axes and single precision.
    /// Both are native in Unity 2019.4, with no source; these follow their
    /// algorithms, and the managed <c>Quaternion * Vector3</c> as KSP's Mono runs
    /// it, in double and rounded at each local. Held to Unity's own answers,
    /// recorded in KSP, by RaUnityGoldenTests: some differ in the last bits.
    /// </summary>
    public static class RaUnity
    {
        private const float Epsilon = 0.00001f;

        /// <summary><c>AntennaTargetAzEl.GetPosition</c>, from the north pole's and the local up's directions.</summary>
        public static RaD3 AzimuthElevation(RaD3 north, RaD3 up, float azimuth, float elevation)
        {
            var u = F(up);
            var v = RotateTowards(u, F(north), (float)Math.PI / 2f);
            v = Rotate(AngleAxis(azimuth, u), v);
            return D(RotateTowards(v, u, elevation * (float)Math.PI / 180f));
        }

        /// <summary><c>AntennaTargetOrbitRelative.GetPosition</c>, from the normalized orbital velocity and the local up.</summary>
        public static RaD3 OrbitRelative(RaD3 velocity, RaD3 up, float forward, float elevation)
        {
            var vel = F(velocity);
            var axis = Cross(vel, F(up));
            var v = Rotate(AngleAxis(forward, axis), vel);
            return D(RotateTowards(v, axis, elevation * (float)Math.PI / 180f));
        }

        private readonly struct V
        {
            public V(float x, float y, float z)
            {
                X = x;
                Y = y;
                Z = z;
            }

            public float X { get; }
            public float Y { get; }
            public float Z { get; }
        }

        private static V F(RaD3 d) => new V((float)d.X, (float)d.Y, (float)d.Z);

        private static RaD3 D(V v) => new RaD3(v.X, v.Y, v.Z);

        private static float Mag(V v) => (float)Math.Sqrt((v.X * v.X) + (v.Y * v.Y) + (v.Z * v.Z));

        private static V Div(V v, float d) => new V(v.X / d, v.Y / d, v.Z / d);

        private static V Cross(V l, V r) => new V((l.Y * r.Z) - (l.Z * r.Y), (l.Z * r.X) - (l.X * r.Z), (l.X * r.Y) - (l.Y * r.X));

        /* Unity's native RotateTowards with no change of magnitude allowed, which is how RealAntennas calls it. */
        private static V RotateTowards(V from, V to, float maxRadians)
        {
            var fromMag = Mag(from);
            var toMag = Mag(to);
            if (!(fromMag > Epsilon) || !(toMag > Epsilon))
            {
                return from;
            }

            var a = Div(from, fromMag);
            var b = Div(to, toMag);
            var dot = (a.X * b.X) + (a.Y * b.Y) + (a.Z * b.Z);
            if (dot > 1f - Epsilon || dot < -1f + Epsilon)
            {
                return from;
            }

            var angle = (float)Math.Acos(dot);
            var cross = Cross(a, b);
            var crossMag = Mag(cross);
            var axis = crossMag > Epsilon ? Div(cross, crossMag) : new V(0f, 0f, 0f);
            var turned = AxisAngle(axis, Math.Min(maxRadians, angle), a);
            return new V(turned.X * fromMag, turned.Y * fromMag, turned.Z * fromMag);
        }

        /* Unity's native Matrix3x3f.SetAxisAngle (GetRotMatrixNormVec), applied to a point. */
        private static V AxisAngle(V n, float radians, V v)
        {
            var s = (float)Math.Sin(radians);
            var c = (float)Math.Cos(radians);
            float xx = n.X * n.X, yy = n.Y * n.Y, zz = n.Z * n.Z, xy = n.X * n.Y, yz = n.Y * n.Z, zx = n.Z * n.X;
            float xs = n.X * s, ys = n.Y * s, zs = n.Z * s, oc = 1f - c;
            float m00 = (oc * xx) + c, m10 = (oc * xy) - zs, m20 = (oc * zx) + ys;
            float m01 = (oc * xy) + zs, m11 = (oc * yy) + c, m21 = (oc * yz) - xs;
            float m02 = (oc * zx) - ys, m12 = (oc * yz) + xs, m22 = (oc * zz) + c;
            return new V((m00 * v.X) + (m10 * v.Y) + (m20 * v.Z), (m01 * v.X) + (m11 * v.Y) + (m21 * v.Z), (m02 * v.X) + (m12 * v.Y) + (m22 * v.Z));
        }

        private readonly struct Q
        {
            public Q(float x, float y, float z, float w)
            {
                X = x;
                Y = y;
                Z = z;
                W = w;
            }

            public float X { get; }
            public float Y { get; }
            public float Z { get; }
            public float W { get; }
        }

        /* Unity's native AxisAngleToQuaternionSafe, from degrees. */
        private static Q AngleAxis(float degrees, V axis)
        {
            var mag = Mag(axis);
            if (!(mag > 0.000001f))
            {
                return new Q(0f, 0f, 0f, 1f);
            }

            var half = degrees * ((float)Math.PI / 180f) * 0.5f;
            var s = (float)Math.Sin(half) / mag;
            return new Q(s * axis.X, s * axis.Y, s * axis.Z, (float)Math.Cos(half));
        }

        /* Quaternion * Vector3 as KSP's Mono runs it: each local rounded to float, each expression evaluated in double. */
        private static V Rotate(Q r, V p)
        {
            float n1 = (float)(r.X * 2.0), n2 = (float)(r.Y * 2.0), n3 = (float)(r.Z * 2.0);
            float n4 = (float)((double)r.X * n1), n5 = (float)((double)r.Y * n2), n6 = (float)((double)r.Z * n3);
            float n7 = (float)((double)r.X * n2), n8 = (float)((double)r.X * n3), n9 = (float)((double)r.Y * n3);
            float n10 = (float)((double)r.W * n1), n11 = (float)((double)r.W * n2), n12 = (float)((double)r.W * n3);
            double x = p.X, y = p.Y, z = p.Z;
            return new V(
                (float)(((1.0 - ((double)n5 + n6)) * x) + (((double)n7 - n12) * y) + (((double)n8 + n11) * z)),
                (float)((((double)n7 + n12) * x) + ((1.0 - ((double)n4 + n6)) * y) + (((double)n9 - n10) * z)),
                (float)((((double)n8 - n11) * x) + (((double)n9 + n10) * y) + ((1.0 - ((double)n4 + n5)) * z)));
        }
    }
}
