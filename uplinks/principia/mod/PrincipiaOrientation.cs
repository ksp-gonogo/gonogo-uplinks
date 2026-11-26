using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// How Principia turns each body, read once a tick on the game's thread and
    /// answered on any thread from that reading. Principia's bodies turn uniformly
    /// about a fixed pole, so the reading now and the rotation period give the turn
    /// at any game time exactly.
    /// </summary>
    public sealed class PrincipiaOrientation
    {
        private readonly object _gate = new object();
        private Dictionary<int, Reading> _readings = new Dictionary<int, Reading>();

        private readonly struct Reading
        {
            public Reading(Rotation now, double nowUt, double periodSeconds)
            {
                Now = now;
                NowUt = nowUt;
                PeriodSeconds = periodSeconds;
            }

            public Rotation Now { get; }
            public double NowUt { get; }
            public double PeriodSeconds { get; }
        }

        /// <summary>
        /// Takes this tick's reading of every body the game lists whose city Principia
        /// holds. A body Principia does not hold, or whose rotation could not be read,
        /// has no reading and is not known. Call on the game's thread, inside an open frame.
        /// </summary>
        /// <param name="rotationOf">The body's rotation now in Principia's own frames, and its period in seconds.</param>
        /// <param name="nowUt">Principia's own time now, which the rotation holds at.</param>
        /// <param name="inverseRotDegrees">The game's world frame's turn about the pole, <c>Planetarium.InverseRotAngle</c>, in degrees.</param>
        /// <returns>How many bodies the reading has an orientation for.</returns>
        public int Capture(
            IReadOnlyList<int> bodyIndices,
            Func<int, (PrincipiaQuaternion Rotation, double PeriodSeconds)?> rotationOf,
            double nowUt,
            double inverseRotDegrees)
        {
            var readings = new Dictionary<int, Reading>();
            foreach (var index in bodyIndices)
            {
                if (rotationOf(index) is { } read)
                {
                    readings[index] = new Reading(InCoreAxes(read.Rotation, inverseRotDegrees), nowUt, read.PeriodSeconds);
                }
            }
            lock (_gate)
            {
                _readings = readings;
            }
            return readings.Count;
        }

        /// <summary>Drops every reading, so no body is known until the next capture.</summary>
        public void Clear()
        {
            lock (_gate)
            {
                _readings = new Dictionary<int, Reading>();
            }
        }

        /// <summary>
        /// How the body is turned at <paramref name="ut"/>, carrying a direction fixed
        /// to it into the axes of a frame centred on it, or null where this tick's
        /// reading has none for it.
        /// </summary>
        public Rotation? At(int bodyIndex, double ut)
        {
            Reading reading;
            lock (_gate)
            {
                if (!_readings.TryGetValue(bodyIndex, out reading))
                {
                    return null;
                }
            }
            if (double.IsNaN(ut) || double.IsInfinity(ut))
            {
                return null;
            }
            var turns = (ut - reading.NowUt) / reading.PeriodSeconds;
            var degrees = (turns - Math.Floor(turns)) * 360.0;
            return Multiply(reading.Now, AboutPole(degrees));
        }

        /// <summary>
        /// Principia's rotation from a body's own Unity-convention axes into the game's
        /// Unity world, turned into core's right-handed Z-up axes: mirrored by the same
        /// .xzy swap core applies to the game's world on both sides, then turned about
        /// the pole by the world frame's own offset, so it holds in the frame the
        /// bodies' orbital elements are measured in.
        /// </summary>
        internal static Rotation InCoreAxes(PrincipiaQuaternion unity, double inverseRotDegrees) =>
            Multiply(AboutPole(inverseRotDegrees), Mirrored(unity));

        /* A mirror conjugates a rotation by swapping two components of its vector part and negating that part. */
        internal static Rotation Mirrored(PrincipiaQuaternion q) => new Rotation(-q.X, -q.Z, -q.Y, q.W);

        /// <summary>A turn about +Z by <paramref name="degrees"/>, anticlockwise seen from +Z.</summary>
        internal static Rotation AboutPole(double degrees)
        {
            var half = degrees * Math.PI / 360.0;
            return new Rotation(0.0, 0.0, Math.Sin(half), Math.Cos(half));
        }

        /// <summary>The rotation that applies <paramref name="b"/> first, then <paramref name="a"/>.</summary>
        internal static Rotation Multiply(Rotation a, Rotation b) =>
            new Rotation(
                (a.W * b.X) + (a.X * b.W) + (a.Y * b.Z) - (a.Z * b.Y),
                (a.W * b.Y) - (a.X * b.Z) + (a.Y * b.W) + (a.Z * b.X),
                (a.W * b.Z) + (a.X * b.Y) - (a.Y * b.X) + (a.Z * b.W),
                (a.W * b.W) - (a.X * b.X) - (a.Y * b.Y) - (a.Z * b.Z));
    }
}
