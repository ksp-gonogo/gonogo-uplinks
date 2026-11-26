using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// The node commands written into a Principia flight plan, through the real
    /// arm and burn writes against the plugin double. The double's plan holds two
    /// burns lit at 2000 and 3000, each reaching half its Δv 20 s after lighting,
    /// and its clock reads 1000.
    /// </summary>
    public class PrincipiaManeuverAuthorTests
    {
        private const string Guid = "vessel-1";

        private static readonly BurnEngine Terrier = new BurnEngine(60.0, 345.0);

        private static (FakePrincipiaPlugin Plugin, PrincipiaManeuverAuthor Author) Wire(
            string orbiting = "Kerbin", BurnEngine? engine = null, bool lit = true)
        {
            var plugin = new FakePrincipiaPlugin();
            plugin.Add(Guid, hasFlightPlan: true, manoeuvres: 2);
            Assert.True(
                PrincipiaSession.TryBind(plugin, new FakePluginHandle(plugin), out var session, out var reason),
                reason);
            var source = new FakeSettingsSource
            {
                Session = session, ActiveVesselGuid = Guid, Engine = lit ? engine ?? Terrier : null,
            };
            var commands = new PlanCommands(() => source, PlanWriteTests.ViewingKerbin);
            commands.BindToCallingThread();
            return (plugin, new PrincipiaManeuverAuthor(commands, () => Guid, () => orbiting));
        }

        [Fact]
        public void ANodeIsWrittenAsABurnWhoseHalfDeltaVInstantIsTheNodesTimeInTheFrenetTrihedron()
        {
            var (plugin, author) = Wire();

            var added = author.AddBurn(2500, prograde: 10, normal: 2, radialOut: 3);

            Assert.True(added.Success, added.Detail);
            Assert.Equal("principia:1", added.Payload);
            var burns = plugin.Known(Guid).Burns;
            Assert.Equal(3, burns.Count);
            Assert.Equal(2480, burns[1].burn.initial_time, 9);
            Assert.Equal(10, burns[1].burn.intensity.xyz.x);
            Assert.Equal(-3, burns[1].burn.intensity.xyz.y);
            Assert.Equal(2, burns[1].burn.intensity.xyz.z);
            Assert.True(burns[1].burn.is_inertially_fixed);
        }

        [Fact]
        public void AWrittenBurnIsFlownOnTheCraftsLitEnginesNotThePreset()
        {
            var (plugin, author) = Wire();

            author.AddBurn(2500, prograde: 10, normal: 0, radialOut: 0);
            author.UpdateBurn("principia:0", 2200, prograde: 5, normal: 0, radialOut: 0);

            foreach (var index in new[] { 0, 1 })
            {
                var burn = plugin.Known(Guid).Burns[index].burn;
                Assert.Equal(60.0, burn.thrust_in_kilonewtons);
                Assert.Equal(345.0, burn.specific_impulse_in_seconds_g0);
            }
        }

        [Fact]
        public void ANodeIsRefusedWhenNoEngineIsLitAndNothingIsWritten()
        {
            var (plugin, author) = Wire(lit: false);

            var added = author.AddBurn(2500, prograde: 10, normal: 0, radialOut: 0);

            Assert.False(added.Success);
            Assert.Contains("engines is lit", added.Detail);
            Assert.Equal(2, plugin.Known(Guid).Burns.Count);
        }

        [Fact]
        public void ANodeUpdateMovesTheBurnItNamesAndARemovalTakesItOut()
        {
            var (plugin, author) = Wire();

            var updated = author.UpdateBurn("principia:0", 2200, prograde: 5, normal: 0, radialOut: 0);
            var removed = author.RemoveBurn("principia:1");

            Assert.True(updated.Success, updated.Detail);
            Assert.True(removed.Success, removed.Detail);
            var burns = plugin.Known(Guid).Burns;
            Assert.Single(burns);
            Assert.Equal(2180, burns[0].burn.initial_time, 9);
            Assert.Equal(5, burns[0].burn.intensity.xyz.x);
        }

        [Fact]
        public void ABurnInAFrameNotCentredOnTheBodyTheCraftOrbitsIsRefusedAndTakenOutAgain()
        {
            var (plugin, author) = Wire(orbiting: "Mun");

            var added = author.AddBurn(2500, prograde: 10, normal: 0, radialOut: 0);

            Assert.False(added.Success);
            Assert.Contains("centred on Mun", added.Detail);
            Assert.Equal(2, plugin.Known(Guid).Burns.Count);
        }

        [Fact]
        public void AnUpdateToABurnInAFrameNotCentredOnTheBodyTheCraftOrbitsIsRefusedAndLeavesItAsItWas()
        {
            var (plugin, author) = Wire(orbiting: "Mun");
            var original = plugin.Known(Guid).Burns[0].burn.Copy();

            var updated = author.UpdateBurn("principia:0", 2200, prograde: 5, normal: 1, radialOut: 1);

            Assert.False(updated.Success);
            Assert.Contains("centred on Mun", updated.Detail);
            AssertSameBurn(original, plugin.Known(Guid).Burns[0].burn);
        }

        [Fact]
        public void AnUpdateWhoseIgnitionCannotSettleLeavesTheBurnExactlyAsItWas()
        {
            var (plugin, author) = Wire();
            var original = plugin.Known(Guid).Burns[0].burn.Copy();
            var replaces = 0;
            plugin.AfterReplace = written =>
            {
                // The arm's own layout probe is the first replace; the node's write is the second.
                if (++replaces == 2) written.time_to_half_delta_v = 2000;
            };

            var updated = author.UpdateBurn("principia:0", 2200, prograde: 5, normal: 1, radialOut: 1);

            Assert.False(updated.Success);
            Assert.True(replaces >= 3, "the node's write was never made, so nothing was put back");
            AssertSameBurn(original, plugin.Known(Guid).Burns[0].burn);
        }

        private static void AssertSameBurn(FakeBurn expected, FakeBurn actual)
        {
            Assert.Equal(expected.initial_time, actual.initial_time);
            Assert.Equal(expected.intensity.xyz.x, actual.intensity.xyz.x);
            Assert.Equal(expected.intensity.xyz.y, actual.intensity.xyz.y);
            Assert.Equal(expected.intensity.xyz.z, actual.intensity.xyz.z);
            Assert.Equal(expected.thrust_in_kilonewtons, actual.thrust_in_kilonewtons);
            Assert.Equal(expected.specific_impulse_in_seconds_g0, actual.specific_impulse_in_seconds_g0);
            Assert.Equal(expected.is_inertially_fixed, actual.is_inertially_fixed);
        }

        [Fact]
        public void ABurnThatWouldHaveToLightBeforeNowIsRefusedAndTakenOutAgain()
        {
            var (plugin, author) = Wire();

            var added = author.AddBurn(1010, prograde: 10, normal: 0, radialOut: 0);

            Assert.False(added.Success);
            Assert.Equal(2, plugin.Known(Guid).Burns.Count);
            Assert.Equal(2000, plugin.Known(Guid).Burns[0].burn.initial_time);
        }

        [Fact]
        public void AnIdThatIsNotOneOfPrincipiasBurnsIsNotFound()
        {
            var (_, author) = Wire();

            var result = author.RemoveBurn("8b0e-stock-node");

            Assert.False(result.Success);
            Assert.Equal(CommandErrorCode.NotFound, result.ErrorCode);
        }
    }
}
