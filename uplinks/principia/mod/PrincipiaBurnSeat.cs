using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// Where the body a burn's state is about sits about the game's main body, by Principia's
    /// own integration. A loaded craft is placed about the main body, so a burn about any other
    /// body goes in at this place added to its state, on the same axes.
    /// </summary>
    internal readonly struct PrincipiaBurnSeat
    {
        /* A burn's craft goes in up to a second before its state, so the body is carried back that far. */
        private const double CarriedBackSeconds = 1.0;

        private PrincipiaBurnSeat(StateVector? parentAboutMain, Sitrep.Contract.Vector3d parentAcceleration, PropagatedPath? stopped)
        {
            ParentAboutMain = parentAboutMain;
            ParentAcceleration = parentAcceleration;
            Stopped = stopped;
        }

        /// <summary>The body's place about the main body, or null when the burn is about the main body.</summary>
        public StateVector? ParentAboutMain { get; }

        /// <summary>That body's acceleration about the main body, in m/s².</summary>
        public Sitrep.Contract.Vector3d ParentAcceleration { get; }

        /// <summary>The answer to give in place of flying, when the place could not be established.</summary>
        public PropagatedPath? Stopped { get; }

        /// <param name="parent">The body the burn's state is about.</param>
        /// <param name="main">The body the game's frame is centred on, or null where none was recorded.</param>
        /// <param name="ut">The instant of the burn's state, in UT seconds.</param>
        /// <param name="bodyStates">Where a body is about another at the instants asked.</param>
        public static PrincipiaBurnSeat Of(
            int parent,
            int? main,
            double ut,
            Func<int, int, IReadOnlyList<double>, PropagatedPath> bodyStates)
        {
            if (main == null || main == parent)
            {
                return default;
            }
            var table = bodyStates(parent, main.Value, new[] { ut - CarriedBackSeconds, ut });
            if (table.StillWorking)
            {
                return Refusing(table);
            }
            if (!table.Solved)
            {
                return Refusing(PropagatedPath.Refused(table.Refusal ?? PrincipiaWords.Work(NoPlace)));
            }
            if (table.States.Count != 2)
            {
                return Refusing(PropagatedPath.Refused(PrincipiaWords.Work(NoPlace)));
            }
            var was = table.States[0];
            var s = table.States[1];
            var ax = (s.Vx - was.Vx) / CarriedBackSeconds;
            var ay = (s.Vy - was.Vy) / CarriedBackSeconds;
            var az = (s.Vz - was.Vz) / CarriedBackSeconds;
            if (!Finite(s.X, s.Y, s.Z) || !Finite(s.Vx, s.Vy, s.Vz) || !Finite(ax, ay, az))
            {
                return Refusing(PropagatedPath.Refused(PrincipiaWords.Work(NoPlace)));
            }
            return new PrincipiaBurnSeat(
                new StateVector(new Sitrep.Contract.Vector3d(s.X, s.Y, s.Z), new Sitrep.Contract.Vector3d(s.Vx, s.Vy, s.Vz)),
                new Sitrep.Contract.Vector3d(ax, ay, az),
                null);
        }

        private const string NoPlace = "Principia gave no place for the body this burn is about.";

        private static PrincipiaBurnSeat Refusing(PropagatedPath answer) => new PrincipiaBurnSeat(null, default, answer);

        private static bool Finite(double x, double y, double z) =>
            !double.IsNaN(x + y + z) && !double.IsInfinity(x + y + z);
    }
}
