using System;
using System.Collections.Generic;
using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// With Principia elected, an analytic ask is answered by Principia's own provider,
    /// through the conic solver it holds, about the craft's own body or another.
    /// </summary>
    public class PrincipiaAnalyticAskTests
    {
        private const int Kerbin = 1, Mun = 2;

        /* The solver Principia's provider holds, answering every analytic ask with a path it can be told by. */
        private sealed class HeldConics : IPropagationProvider, IPropagationFromState, IPropagationFromStateAbout
        {
            public static readonly PropagatedPath OwnBody = new PropagatedPath { Solved = true, Kind = TrajectoryKind.Analytic, CentreBodyIndex = Kerbin };
            public static readonly PropagatedPath OtherBody = new PropagatedPath { Solved = true, Kind = TrajectoryKind.Analytic, CentreBodyIndex = Mun };

            public string ProviderId => "test.held-conics";

            public StateVector Solve(PropagationTarget target, PropagationFrame frame, double ut) => throw new NotSupportedException();

            public void SolveMany(PropagationTarget target, PropagationFrame frame, IReadOnlyList<double> uts, StateVector[] into) =>
                throw new NotSupportedException();

            public double? CharacteristicCycleSeconds(PropagationTarget target) => null;

            public RadiusExtremes? RadiusExtremesOf(PropagationTarget target) => null;

            public bool CanPropagate(PropagationTarget target, PropagationFrame frame, double fromUt, double toUt) => true;

            public ClosestApproach? SolveClosestApproach(
                PropagationTarget subject, PropagationTarget other, PropagationFrame frame, double fromUt, double toUt) => null;

            public PropagatedPath PropagateFromState(PropagationSeed seed, double toUt, int maxPoints, PropagationCertification certification) =>
                OwnBody;

            PropagatedPath IPropagationFromStateAbout.PropagateFromState(
                PropagationSeed seed, int centreBodyIndex, double toUt, int maxPoints, PropagationCertification certification) =>
                centreBodyIndex == seed.ParentBodyIndex ? OwnBody : OtherBody;
        }

        private static PrincipiaPropagationProvider Elected() =>
            new PrincipiaPropagationProvider(
                new HeldConics(), () => null, _ => Array.Empty<PrincipiaPerturber>(), _ => null);

        private static readonly PropagationSeed Seed = new PropagationSeed(
            new StateVector(new Vector3d(700_000, 0, 0), new Vector3d(0, 2_200, 0)), Kerbin, 0.0, 3.5316e12);

        [Fact]
        public void AnAnalyticAskAboutTheCraftsOwnBodyIsAnsweredByPrincipiasProvider()
        {
            var path = ((IPropagationFromStateAbout)Elected()).PropagateFromState(
                Seed, Kerbin, 600.0, 8, PropagationCertification.Unbounded);
            Assert.Same(HeldConics.OwnBody, path);
        }

        [Fact]
        public void AnAnalyticAskAboutAnotherBodyIsAnsweredByPrincipiasProvider()
        {
            var path = ((IPropagationFromStateAbout)Elected()).PropagateFromState(
                Seed, Mun, 600.0, 8, PropagationCertification.Unbounded);
            Assert.Same(HeldConics.OtherBody, path);
        }
    }
}
