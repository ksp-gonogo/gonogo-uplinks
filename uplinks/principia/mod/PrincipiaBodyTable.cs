using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// Where a body is about another at each instant asked, by Principia's own integration.
    /// A massless craft is flown once and read about both bodies, and the difference between
    /// the two readings is the body's place.
    /// </summary>
    internal static class PrincipiaBodyTable
    {
        /* Half as far out again as the body, so the stand-in craft stays clear of it and of the centre. */
        private const double StandInRadiusRatio = 1.5;

        private const double SameInstant = 1e-6;
        private const string BeforeItsStart = "Principia holds nothing from before its own start, so where this body was then is not known.";
        private const double StandInMetres = 1_000.0;
        private const double StandInMetresPerSecond = 1.0;

        /// <param name="bodyIndex">The body to place.</param>
        /// <param name="centreBodyIndex">The body the states are relative to.</param>
        /// <param name="uts">The instants, in UT seconds, in rising order.</param>
        /// <param name="bodyAtFirst">Roughly where the body is at the first instant, which only places the stand-in craft.</param>
        /// <param name="ask">One integrated path from a seed, read about a body, to a time, with a number of points.</param>
        /// <param name="mostPoints">The most points one path carries.</param>
        /// <param name="longestSpan">The furthest one path reaches, in seconds.</param>
        public static PropagatedPath Build(
            int bodyIndex,
            int centreBodyIndex,
            IReadOnlyList<double> uts,
            StateVector bodyAtFirst,
            Func<PropagationSeed, int, double, int, PropagatedPath> ask,
            int mostPoints,
            double longestSpan) =>
            Build(bodyIndex, centreBodyIndex, uts, _ => bodyAtFirst, ask, mostPoints, longestSpan, null);

        /// <param name="bodyIndex">The body to place.</param>
        /// <param name="centreBodyIndex">The body the states are relative to.</param>
        /// <param name="uts">The instants, in UT seconds, in rising order.</param>
        /// <param name="bodyAt">Roughly where the body is at an instant, which only places the stand-in craft.</param>
        /// <param name="ask">One integrated path from a seed, read about a body, to a time, with a number of points.</param>
        /// <param name="mostPoints">The most points one path carries.</param>
        /// <param name="longestSpan">The furthest one path reaches, in seconds.</param>
        /// <param name="firstUt">The earliest instant Principia can start a path from, or null where it is not known.</param>
        public static PropagatedPath Build(
            int bodyIndex,
            int centreBodyIndex,
            IReadOnlyList<double> uts,
            Func<double, StateVector> bodyAt,
            Func<PropagationSeed, int, double, int, PropagatedPath> ask,
            int mostPoints,
            double longestSpan,
            double? firstUt)
        {
            if (uts == null || uts.Count == 0)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("No instants were asked for."));
            }
            for (var i = 1; i < uts.Count; i++)
            {
                if (!(uts[i] > uts[i - 1]))
                {
                    return PropagatedPath.Refused(PrincipiaWords.Work("The instants have to rise."));
                }
            }

            var startUt = StartOf(uts[0], firstUt);
            var seed = StandIn(bodyAt(startUt), centreBodyIndex, startUt);
            if (!(seed.Mu > 0.0))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("That body has no motion about the one asked about."));
            }
            var restarted = false;

            var last = uts.Count - 1;
            var reachTo = last == 0 ? uts[0] + 1.0 : uts[last];
            var table = new PropagatedPath
            {
                Solved = true,
                Kind = TrajectoryKind.Integrated,
                CentreBodyIndex = centreBodyIndex,
                ReachedUt = uts[last],
            };
            table.States.Capacity = uts.Count;

            var start = 0;
            while (true)
            {
                var end = start;
                while (end < last && end - start + 1 < mostPoints && uts[end + 1] - seed.Ut <= longestSpan)
                {
                    end++;
                }
                if (end == start && last > 0)
                {
                    return PropagatedPath.Refused("Two of the instants are further apart than Principia's path can reach.");
                }

                /*
                 * The path ends on the lattice too, with its points no further apart than the
                 * instants asked, so the question put to the copy stays the same while those
                 * instants move in their last digits between asks. Every instant the path
                 * reaches is read from it.
                 */
                var toUt = Math.Min(EndOf(last == 0 ? reachTo : uts[end]), seed.Ut + longestSpan);
                while (end < last && uts[end + 1] <= toUt)
                {
                    end++;
                }
                var spacing = end > start ? (uts[end] - uts[start]) / (end - start) : StartStepSeconds;
                var count = (int)Math.Min(mostPoints, Math.Max(2.0, Math.Ceiling((toUt - seed.Ut) / spacing) + 1.0));
                var aboutCentre = ask(seed, centreBodyIndex, toUt, count);
                var aboutBody = ask(seed, bodyIndex, toUt, count);
                var stopped = Unanswered(aboutCentre, seed.Ut, toUt) ?? Unanswered(aboutBody, seed.Ut, toUt);
                /*
                 * The copy's own start can fall between the fixed instant and the first one
                 * asked. The path then starts from where it holds, which is as fixed.
                 */
                if (stopped != null && start == 0 && !restarted
                    && stopped.KnownFromUt is double heldFrom && heldFrom > seed.Ut && heldFrom <= uts[0] + SameInstant)
                {
                    restarted = true;
                    seed = StandIn(bodyAt(heldFrom), centreBodyIndex, heldFrom);
                    continue;
                }
                if (stopped != null)
                {
                    return stopped;
                }

                for (var i = start == 0 ? start : start + 1; i <= end; i++)
                {
                    var craft = At(aboutCentre.States, uts[i]);
                    var fromBody = At(aboutBody.States, uts[i]);
                    table.States.Add(new BodyState
                    {
                        Ut = uts[i],
                        X = craft.Position.X - fromBody.Position.X,
                        Y = craft.Position.Y - fromBody.Position.Y,
                        Z = craft.Position.Z - fromBody.Position.Z,
                        Vx = craft.Velocity.X - fromBody.Velocity.X,
                        Vy = craft.Velocity.Y - fromBody.Velocity.Y,
                        Vz = craft.Velocity.Z - fromBody.Velocity.Z,
                    });
                }

                if (end >= last)
                {
                    return table;
                }
                seed = new PropagationSeed(At(aboutCentre.States, toUt), centreBodyIndex, toUt, seed.Mu);
                start = end;
            }
        }

        /// <summary>Seconds between the instants a stand-in craft may start at.</summary>
        internal const double StartStepSeconds = 600.0;

        /*
         * The stand-in starts on a fixed lattice at or before the first instant asked. A
         * grid from a body whose elements are refitted moves in its last digits on every
         * ask, and the private copy holds an answer under its seed's instant, so a seed at
         * the first instant itself would be a new question each time. The body's place is
         * the difference of two readings of one craft, so the craft cancels, and starting
         * up to one lattice step earlier only widens the spacing of the points the asked
         * instants are read between.
         */
        internal static double StartOf(double firstAsked, double? firstUt)
        {
            var start = Math.Floor(firstAsked / StartStepSeconds) * StartStepSeconds;
            return firstUt is double first && start < first && first <= firstAsked ? first : start;
        }

        /// <summary>The first lattice instant at or after the last instant a path has to reach.</summary>
        internal static double EndOf(double lastAsked) =>
            Math.Ceiling(lastAsked / StartStepSeconds) * StartStepSeconds;

        /*
         * Rounded because the conic it starts from is read off the live game and moves in its
         * last digits between asks. The private copy keeps an answer under the exact seed, so
         * a seed that differed each time would be a new question on every retry and never be
         * answered. Where the craft starts makes no difference to the body's place.
         */
        private static PropagationSeed StandIn(StateVector body, int centre, double ut)
        {
            var position = Rounded(body.Position * StandInRadiusRatio, StandInMetres);
            var velocity = Rounded(body.Velocity * (1.0 / Math.Sqrt(StandInRadiusRatio)), StandInMetresPerSecond);
            var speed = velocity.Magnitude();
            return new PropagationSeed(new StateVector(position, velocity), centre, ut, position.Magnitude() * speed * speed);
        }

        private static Sitrep.Contract.Vector3d Rounded(Sitrep.Contract.Vector3d v, double step) =>
            new Sitrep.Contract.Vector3d(
                Math.Round(v.X / step) * step,
                Math.Round(v.Y / step) * step,
                Math.Round(v.Z / step) * step);

        /*
         * A path that is refused, still working, late to start or short of the end stops
         * the whole table: there is no partial answer. A late start is how the private copy
         * answers an instant from before its plugin begins, since the plugin only moves
         * forward: the craft goes in at the plugin's own instant and every point carries
         * that time, so reading the path back to the instant asked would invent a place.
         */
        private static PropagatedPath? Unanswered(PropagatedPath path, double fromUt, double toUt)
        {
            if (path.StillWorking)
            {
                return PropagatedPath.Working(path.Refusal ?? "Principia is still working out where the bodies are.");
            }
            if (!path.Solved && path.KnownFromUt is double heldFrom)
            {
                return PropagatedPath.RefusedBefore(BeforeItsStart, heldFrom);
            }
            if (!path.Solved)
            {
                return PropagatedPath.Refused(path.Refusal ?? "Principia gave no path for this body.");
            }
            if (path.States.Count > 0 && path.States[0].Ut > fromUt + SameInstant)
            {
                return PropagatedPath.RefusedBefore(BeforeItsStart, path.States[0].Ut);
            }
            if (path.States.Count < 2 || path.States[path.States.Count - 1].Ut < toUt - SameInstant)
            {
                return PropagatedPath.Refused("Principia's path ended before the last time asked for.");
            }
            return null;
        }

        /* Cubic Hermite between the two points either side of the instant. */
        private static StateVector At(List<BodyState> states, double ut)
        {
            var low = 0;
            var high = states.Count - 1;
            while (high - low > 1)
            {
                var middle = (low + high) / 2;
                if (states[middle].Ut <= ut)
                {
                    low = middle;
                }
                else
                {
                    high = middle;
                }
            }
            var a = states[low];
            var b = states[high];
            if (Math.Abs(ut - a.Ut) < SameInstant)
            {
                return Of(a);
            }
            if (Math.Abs(ut - b.Ut) < SameInstant)
            {
                return Of(b);
            }

            var h = b.Ut - a.Ut;
            var u = (ut - a.Ut) / h;
            var h00 = (2 * u * u * u) - (3 * u * u) + 1;
            var h10 = (u * u * u) - (2 * u * u) + u;
            var h01 = (-2 * u * u * u) + (3 * u * u);
            var h11 = (u * u * u) - (u * u);
            var d00 = ((6 * u * u) - (6 * u)) / h;
            var d10 = (3 * u * u) - (4 * u) + 1;
            var d01 = ((-6 * u * u) + (6 * u)) / h;
            var d11 = (3 * u * u) - (2 * u);
            double Place(double p0, double v0, double p1, double v1) =>
                (h00 * p0) + (h10 * h * v0) + (h01 * p1) + (h11 * h * v1);
            double Rate(double p0, double v0, double p1, double v1) =>
                (d00 * p0) + (d10 * v0) + (d01 * p1) + (d11 * v1);
            return new StateVector(
                new Sitrep.Contract.Vector3d(Place(a.X, a.Vx, b.X, b.Vx), Place(a.Y, a.Vy, b.Y, b.Vy), Place(a.Z, a.Vz, b.Z, b.Vz)),
                new Sitrep.Contract.Vector3d(Rate(a.X, a.Vx, b.X, b.Vx), Rate(a.Y, a.Vy, b.Y, b.Vy), Rate(a.Z, a.Vz, b.Z, b.Vz)));
        }

        private static StateVector Of(BodyState s) =>
            new StateVector(new Sitrep.Contract.Vector3d(s.X, s.Y, s.Z), new Sitrep.Contract.Vector3d(s.Vx, s.Vy, s.Vz));
    }
}
