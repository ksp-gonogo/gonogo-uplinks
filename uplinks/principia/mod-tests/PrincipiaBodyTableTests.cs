using System;
using System.Collections.Generic;
using System.Linq;
using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    public class PrincipiaBodyTableTests
    {
        private const int Kerbin = 1, Mun = 2;
        private const double Radius = 12_000_000.0, Rate = 4.52e-5;

        private static readonly StateVector MunNow = new StateVector(
            new Vector3d(Radius, 0.0, 0.0),
            new Vector3d(0.0, Radius * Rate, 0.0));

        /* The Mun on a circle the conic does not know, so a table that read the seed instead would be wrong. */
        private static Vector3d MunPlace(double ut) =>
            new Vector3d(Radius * Math.Cos(Rate * ut), Radius * Math.Sin(Rate * ut), 1_000.0);

        private static Vector3d MunRate(double ut) =>
            new Vector3d(-Radius * Rate * Math.Sin(Rate * ut), Radius * Rate * Math.Cos(Rate * ut), 0.0);

        private sealed class Worker
        {
            public List<(double From, double To, int Count, int Centre)> Asked { get; } = new();

            public PropagatedPath Ask(PropagationSeed seed, int centre, double toUt, int count)
            {
                Asked.Add((seed.Ut, toUt, count, centre));
                var path = new PropagatedPath { Solved = true, Kind = TrajectoryKind.Integrated, CentreBodyIndex = centre };
                for (var i = 0; i < count; i++)
                {
                    var ut = seed.Ut + ((toUt - seed.Ut) * i / (count - 1));
                    var dt = ut - seed.Ut;
                    var craft = seed.State.Position + (seed.State.Velocity * dt);
                    var velocity = seed.State.Velocity;
                    if (centre == Mun)
                    {
                        craft -= MunPlace(ut);
                        velocity -= MunRate(ut);
                    }
                    path.States.Add(new BodyState
                    {
                        Ut = ut,
                        X = craft.X,
                        Y = craft.Y,
                        Z = craft.Z,
                        Vx = velocity.X,
                        Vy = velocity.Y,
                        Vz = velocity.Z,
                    });
                }
                return path;
            }
        }

        private static List<double> Times(int count, double step) =>
            Enumerable.Range(0, count).Select(i => 1_000.0 + (i * step)).ToList();

        private static PropagatedPath Table(Worker worker, IReadOnlyList<double> uts, int most = 1024, double span = 30 * 86400.0) =>
            PrincipiaBodyTable.Build(Mun, Kerbin, uts, MunNow, worker.Ask, most, span);

        [Fact]
        public void TheBodyIsTheDifferenceBetweenTheCraftReadAboutEach()
        {
            var uts = Times(9, 100.0);
            var table = Table(new Worker(), uts);

            Assert.True(table.Solved);
            Assert.Equal(TrajectoryKind.Integrated, table.Kind);
            Assert.Equal(Kerbin, table.CentreBodyIndex);
            Assert.Equal(uts, table.States.Select(s => s.Ut));
            for (var i = 0; i < uts.Count; i++)
            {
                var want = MunPlace(uts[i]);
                Assert.Equal(want.X, table.States[i].X, 3);
                Assert.Equal(want.Y, table.States[i].Y, 3);
                Assert.Equal(want.Z, table.States[i].Z, 3);
            }
        }

        [Fact]
        public void MoreInstantsThanOnePathCarriesTakeSeveralAsksThatMeet()
        {
            var worker = new Worker();
            var uts = Times(2_500, 10.0);
            var table = Table(worker, uts);

            Assert.True(table.Solved);
            Assert.Equal(uts, table.States.Select(s => s.Ut));
            Assert.All(worker.Asked, a => Assert.True(a.Count <= 1024));
            var aboutKerbin = worker.Asked.Where(a => a.Centre == Kerbin).ToList();
            Assert.Equal(3, aboutKerbin.Count);
            for (var i = 1; i < aboutKerbin.Count; i++)
            {
                Assert.Equal(aboutKerbin[i - 1].To, aboutKerbin[i].From);
            }
        }

        [Fact]
        public void ASpanLongerThanOnePathReachesTakesSeveralAsks()
        {
            var worker = new Worker();
            var table = Table(worker, Times(100, 86_400.0));

            Assert.True(table.Solved);
            Assert.All(worker.Asked, a => Assert.True(a.To - a.From <= 30 * 86_400.0));
            Assert.True(worker.Asked.Count(a => a.Centre == Kerbin) >= 4);
        }

        [Fact]
        public void TwoInstantsFurtherApartThanAPathReachesAreRefused()
        {
            var table = Table(new Worker(), new List<double> { 0.0, 31 * 86_400.0 });
            Assert.False(table.Solved);
            Assert.False(table.StillWorking);
        }

        [Fact]
        public void APathStillBeingWorkedOutLeavesTheTableStillWorking()
        {
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, Times(9, 100.0), MunNow,
                (_, _, _, _) => PropagatedPath.Working("Catching up."), 1024, 1e9);
            Assert.False(table.Solved);
            Assert.True(table.StillWorking);
            Assert.Equal("Catching up.", table.Refusal);
            Assert.Empty(table.States);
        }

        [Fact]
        public void ARefusedPathRefusesTheWholeTableInItsWords()
        {
            var worker = new Worker();
            var asks = 0;
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, Times(2_500, 10.0), MunNow,
                (seed, centre, to, count) => ++asks > 2
                    ? PropagatedPath.Refused("Principia's build is not available to integrate this.")
                    : worker.Ask(seed, centre, to, count),
                1024, 1e9);

            Assert.False(table.Solved);
            Assert.False(table.StillWorking);
            Assert.Equal("Principia's build is not available to integrate this.", table.Refusal);
            Assert.Empty(table.States);
        }

        [Fact]
        public void AConicThatMovesInItsLastDigitsAsksTheSameQuestionAgain()
        {
            var seeds = new List<PropagationSeed>();
            PropagatedPath Record(PropagationSeed seed, int centre, double to, int count)
            {
                seeds.Add(seed);
                return PropagatedPath.Working("Catching up.");
            }
            var uts = Times(9, 100.0);
            PrincipiaBodyTable.Build(Mun, Kerbin, uts, MunNow, Record, 1024, 1e9);
            var moved = new StateVector(
                MunNow.Position + new Vector3d(1e-6, -1e-6, 1e-7),
                MunNow.Velocity + new Vector3d(1e-9, 1e-9, -1e-9));
            PrincipiaBodyTable.Build(Mun, Kerbin, uts, moved, Record, 1024, 1e9);

            Assert.Equal(seeds[0].State.Position.X, seeds[2].State.Position.X);
            Assert.Equal(seeds[0].State.Position.Y, seeds[2].State.Position.Y);
            Assert.Equal(seeds[0].State.Velocity.Y, seeds[2].State.Velocity.Y);
        }

        [Fact]
        public void APathThatEndsShortRefusesTheWholeTable()
        {
            var worker = new Worker();
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, Times(9, 100.0), MunNow,
                (seed, centre, to, count) => worker.Ask(seed, centre, to - 50.0, count),
                1024, 1e9);
            Assert.False(table.Solved);
            Assert.Empty(table.States);
        }

        /*
         * The private copy's plugin only moves forward from the instant it starts at. Asked
         * from before that, the native side places the craft at the plugin's own instant and
         * stamps each point with the plugin's time, so the path starts late. This worker
         * answers the same way for a plugin that starts at zero.
         */
        private static PropagatedPath FromAPluginStartingAtZero(Worker worker, PropagationSeed seed, int centre, double toUt, int count)
        {
            if (seed.Ut >= 0.0)
            {
                return worker.Ask(seed, centre, toUt, count);
            }
            return worker.Ask(new PropagationSeed(seed.State, seed.ParentBodyIndex, 0.0, seed.Mu), centre, toUt, count);
        }

        [Fact]
        public void AnInstantBeforeThePluginStartsRefusesTheWholeTableAsNotKnown()
        {
            var worker = new Worker();
            var uts = new List<double> { -1_000.0, -500.0, 0.0, 500.0, 1_000.0 };
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, uts, MunNow,
                (seed, centre, to, count) => FromAPluginStartingAtZero(worker, seed, centre, to, count),
                1024, 1e9);

            Assert.False(table.Solved);
            Assert.False(table.StillWorking);
            Assert.Empty(table.States);
            Assert.Contains("not known", table.Refusal);
            Assert.Equal(0.0, table.KnownFromUt);
        }

        [Fact]
        public void APathRefusedForStartingTooEarlyRefusesTheTableWithWhereItHoldsFrom()
        {
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, new List<double> { -1_000.0, 0.0, 1_000.0 }, MunNow,
                (seed, centre, to, count) => PropagatedPath.RefusedBefore("Too early.", 0.0),
                1024, 1e9);

            Assert.False(table.Solved);
            Assert.False(table.StillWorking);
            Assert.Equal(0.0, table.KnownFromUt);
        }

        [Fact]
        public void AnyOtherRefusalNamesNoInstantItHoldsFrom()
        {
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, Times(9, 100.0), MunNow,
                (seed, centre, to, count) => PropagatedPath.Refused("No."),
                1024, 1e9);

            Assert.Null(table.KnownFromUt);
        }

        [Fact]
        public void TheStandInStartsOnTheLatticeAtOrBeforeTheFirstInstant()
        {
            var worker = new Worker();
            var uts = new List<double> { 3_378.4467, 3_900.0, 4_400.0 };
            var table = Table(worker, uts);

            Assert.True(table.Solved);
            Assert.Equal(uts, table.States.Select(s => s.Ut));
            Assert.All(worker.Asked, a => Assert.Equal(3_000.0, a.From));
            /* Read between points 700 s apart: the cubic's error on this orbit is (Rate·700)⁴·Radius/384, about 3 cm. */
            for (var i = 0; i < uts.Count; i++)
            {
                Assert.InRange(table.States[i].X - MunPlace(uts[i]).X, -0.05, 0.05);
                Assert.InRange(table.States[i].Y - MunPlace(uts[i]).Y, -0.05, 0.05);
            }
        }

        [Fact]
        public void TheStandInNeverStartsBeforeTheFirstFrame()
        {
            Assert.Equal(37.0, PrincipiaBodyTable.StartOf(100.0, 37.0));
            Assert.Equal(600.0, PrincipiaBodyTable.StartOf(700.0, 37.0));
            Assert.Equal(-1_200.0, PrincipiaBodyTable.StartOf(-1_126.815, 0.0));
        }

        [Fact]
        public void ACopyThatStartsBetweenTheLatticeAndTheFirstInstantIsAskedFromItsStart()
        {
            var worker = new Worker();
            var uts = new List<double> { 100.0, 300.0, 500.0 };
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, uts, _ => MunNow,
                (seed, centre, to, count) => seed.Ut < 37.0
                    ? PropagatedPath.RefusedBefore("Too early.", 37.0)
                    : worker.Ask(seed, centre, to, count),
                1024, 1e9, null);

            Assert.True(table.Solved, table.Refusal);
            Assert.All(worker.Asked, a => Assert.Equal(37.0, a.From));
        }

        [Fact]
        public void TheSameInstantsFromThePluginsStartOnAreAnswered()
        {
            var worker = new Worker();
            var uts = new List<double> { 0.0, 500.0, 1_000.0 };
            var table = PrincipiaBodyTable.Build(
                Mun, Kerbin, uts, MunNow,
                (seed, centre, to, count) => FromAPluginStartingAtZero(worker, seed, centre, to, count),
                1024, 1e9);

            Assert.True(table.Solved);
            Assert.Equal(uts, table.States.Select(s => s.Ut));
        }
    }
}
