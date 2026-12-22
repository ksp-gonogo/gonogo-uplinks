using System;
using System.Linq;
using FerramAerospaceResearch.FARGUI.FARFlightGUI;
using Sitrep.Contract;
using Sitrep.Contract.TestSupport;
using Xunit;
using RealChuteFAR = FerramAerospaceResearch.RealChuteFAR;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    /// <summary>
    /// FAR as the source of a craft's drag, lift and parachutes, which core asks the
    /// elected aerodynamics for while the game's own drag is switched off.
    /// </summary>
    public class FarAirForcesTests
    {
        private static IMeasuredAirForces Far() => Assert.IsAssignableFrom<IMeasuredAirForces>(new FarAerodynamics());

        private static FakeVessel Craft(VesselFlightInfo? info, params object[] modules)
        {
            var vessel = new FakeVessel();
            if (info.HasValue)
            {
                vessel.vesselModules.Add(new FlightGUI { InfoParameters = info.Value });
            }
            foreach (var module in modules)
            {
                var part = new FakePart();
                part.Modules.Add(new object());
                part.Modules.Add(module);
                vessel.parts!.Add(part);
            }
            return vessel;
        }

        [Fact]
        public void TheCraftsDragIsTheOneFarWorkedOut()
        {
            Assert.Equal(12.7, Far().DragForceKn(Craft(new VesselFlightInfo { dragForce = 12.7, refArea = 21.0 })));
        }

        [Fact]
        public void ADragFarHasNotWorkedOutIsUnknownAndNeverZero()
        {
            Assert.Null(Far().DragForceKn(null));
            Assert.Null(Far().DragForceKn(Craft(null)));
            Assert.Null(Far().DragForceKn(Craft(new VesselFlightInfo { dragForce = double.NaN, refArea = 21.0 })));
        }

        [Theory]
        [InlineData(70.0, 0.0, 70.0)]
        [InlineData(-70.0, 0.0, 70.0)]
        [InlineData(3.0, -4.0, 5.0)]
        [InlineData(0.0, 0.0, 0.0)]
        public void TheCraftsLiftIsTheSizeOfTheForceAcrossItsPath(double lift, double side, double expected)
        {
            var kn = Far().LiftForceKn(Craft(new VesselFlightInfo { liftForce = lift, sideForce = side }));

            Assert.NotNull(kn);
            Assert.Equal(expected, kn!.Value, 9);
        }

        [Fact]
        public void ALiftFarHasNotWorkedOutIsUnknownAndNeverZero()
        {
            Assert.Null(Far().LiftForceKn(null));
            Assert.Null(Far().LiftForceKn(Craft(null)));
            Assert.Null(Far().LiftForceKn(Craft(new VesselFlightInfo { liftForce = double.NaN })));
            Assert.Null(Far().LiftForceKn(Craft(new VesselFlightInfo { liftForce = 70.0, sideForce = double.NaN })));
        }

        [Fact]
        public void APushAlongThePathIsNoDragAndNeverANegativeOne()
        {
            Assert.Equal(0.0, Far().DragForceKn(Craft(new VesselFlightInfo { dragForce = -0.02 })));
        }

        [Fact]
        public void NoDragInStillAirIsAMeasurement()
        {
            Assert.Equal(0.0, Far().DragForceKn(Craft(new VesselFlightInfo { dragForce = 0.0 })));
        }

        [Fact]
        public void NoForceAtAllInMovingAirIsACraftFarHasNotShapedYet()
        {
            var craft = Craft(new VesselFlightInfo { dynPres = 4.2, refArea = 1.0 });

            Assert.Null(Far().DragForceKn(craft));
            Assert.Null(Far().LiftForceKn(craft));
        }

        [Fact]
        public void ACraftThatMakesNoLiftInMovingAirStillHasItsLiftAndDragRead()
        {
            var craft = Craft(new VesselFlightInfo { dynPres = 4.2, refArea = 21.0, dragForce = 12.7 });

            Assert.Equal(12.7, Far().DragForceKn(craft));
            Assert.Equal(0.0, Far().LiftForceKn(craft));
        }

        [Fact]
        public void TheProviderKeepsTheContractsPromises()
        {
            MeasuredAirForcesConformance.AssertMeasuredAirForcesContract(
                Far(), Craft(new VesselFlightInfo { dragForce = 12.7 }, new RealChuteFAR { deploymentSpeed = 0f, currentArea = float.NaN }));
        }

        [Fact]
        public void AnOpenCanopyGivesItsAreasTimesAndStage()
        {
            var canopy = Assert.Single(Far().Canopies(Craft(null, new RealChuteFAR
            {
                DeploymentState = RealChuteFAR.DeploymentStates.DEPLOYED,
                staged = true,
                time = 4.5f,
                currentArea = 280f,
            }))!);

            Assert.Equal(CraftCanopyStage.Open, canopy.Stage);
            Assert.Equal(1.0, canopy.DragCoefficient);
            Assert.Equal(0.785, canopy.PartOpenArea!.Value, 3);
            Assert.Equal(490.625, canopy.FullyOpenArea!.Value, 3);
            Assert.Equal(280.0, canopy.AreaNow);
            Assert.Equal(4.5, canopy.SecondsIntoStage);
            Assert.Equal(700.0, canopy.FullyOpensBelow);
            Assert.Equal(0.04, canopy.OpensAtPressure!.Value, 5);
        }

        [Fact]
        public void TheOpeningTimesAreTheReciprocalsOfTheSpeedsFarKeeps()
        {
            var canopy = Assert.Single(Far().Canopies(Craft(null, new RealChuteFAR()))!);

            Assert.Equal(2.0, canopy.PartOpenSeconds!.Value, 3);
            Assert.Equal(6.0, canopy.FullyOpenSeconds!.Value, 3);
        }

        [Theory]
        [InlineData(RealChuteFAR.DeploymentStates.STOWED, CraftCanopyStage.Stowed)]
        [InlineData(RealChuteFAR.DeploymentStates.PREDEPLOYED, CraftCanopyStage.PartOpen)]
        [InlineData(RealChuteFAR.DeploymentStates.DEPLOYED, CraftCanopyStage.Open)]
        [InlineData(RealChuteFAR.DeploymentStates.CUT, CraftCanopyStage.Cut)]
        [InlineData(RealChuteFAR.DeploymentStates.NONE, null)]
        public void EachStateIsReadFromTheEnumAndNeverFromTheTranslatedName(RealChuteFAR.DeploymentStates state, CraftCanopyStage? stage)
        {
            var canopy = Assert.Single(Far().Canopies(Craft(null, new RealChuteFAR { DeploymentState = state, depState = "Verstaut" }))!);

            Assert.Equal(stage, canopy.Stage);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void APackedCanopyIsArmedOnceStaged(bool staged)
        {
            var canopy = Assert.Single(Far().Canopies(Craft(null, new RealChuteFAR { staged = staged }))!);

            Assert.Equal(staged, canopy.Armed);
        }

        [Fact]
        public void ACraftWithNoParachuteHasAnEmptyListAndOneThatCannotBeWalkedHasNone()
        {
            Assert.Empty(Far().Canopies(Craft(null, new object()))!);
            Assert.Null(Far().Canopies(null));
            Assert.Null(Far().Canopies(new FakeVessel { parts = null }));
        }

        [Fact]
        public void EveryParachuteIsListed()
        {
            Assert.Equal(3, Far().Canopies(Craft(null, new RealChuteFAR(), new RealChuteFAR(), new RealChuteFAR()))!.Count());
        }
    }
}
