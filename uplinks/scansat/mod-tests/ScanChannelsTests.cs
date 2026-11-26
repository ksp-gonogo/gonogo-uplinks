using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>
    /// The sub-topic strings a client actually subscribes to are the load-
    /// bearing contract here: an earlier pass published <c>.AltimetryLoRes</c>
    /// (the enum name) while the client subscribes to <c>.1</c> (the numeric
    /// bit), so nothing ever reached it. These lock the numeric convention.
    /// </summary>
    public class ScanChannelsTests
    {
        [Fact]
        public void BodyTypeSubTopicUsesNumericBitNotName()
        {
            Assert.Equal("Kerbin.1", ScanChannels.BodyTypeSubTopic("Kerbin", 1));
            Assert.Equal("Mun.256", ScanChannels.BodyTypeSubTopic("Mun", 256));
        }

        [Fact]
        public void FullConcreteTopicMatchesClientKey()
        {
            // packages/components/src/Scanning/index.tsx subscribes to
            // `scansat.coverage.${bodyName}.${scanType}`: e.g. Kerbin.1.
            Assert.Equal(
                "scansat.coverage.Kerbin.1",
                ScanChannels.CoveragePrefix + ScanChannels.BodyTypeSubTopic("Kerbin", 1));
            Assert.Equal(
                "scansat.mask.Kerbin.256",
                ScanChannels.MaskPrefix + ScanChannels.BodyTypeSubTopic("Kerbin", 256));
        }

        [Theory]
        [InlineData(ScanChannels.CoveragePrefix, true)]
        [InlineData(ScanChannels.MaskPrefix, true)]
        [InlineData(ScanChannels.HeightPrefix, true)]
        [InlineData(ScanChannels.BiomePrefix, true)]
        [InlineData(ScanChannels.SavedPrefix, false)]
        [InlineData(ScanChannels.AnomaliesPrefix, false)]
        public void DownlinkedMapsAreKeptAtHomeSoPlanningLeavesThemToTheLiveGame(string prefix, bool kept)
        {
            var template = ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, prefix);

            Assert.Equal(kept, ScanChannels.IsDownlinkedMap(prefix));
            Assert.Equal(kept, template.KeptAtHome);
            Assert.False(template.HeldAtHome);
        }

        [Fact]
        public void EveryNamespaceRidesTheDelayClockExceptTheSavesOwnPlanes()
        {
            foreach (var prefix in new[] { ScanChannels.CoveragePrefix, ScanChannels.MaskPrefix, ScanChannels.HeightPrefix, ScanChannels.BiomePrefix, ScanChannels.AnomaliesPrefix })
                Assert.Equal(Sitrep.Contract.DelayRole.Delayed, ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, prefix).Delay);
            Assert.Equal(Sitrep.Contract.DelayRole.TrueNow, ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, ScanChannels.SavedPrefix).Delay);
        }

        [Fact]
        public void TheGridsPlanningReadsAreDeliveredNowWhileTheFlightGridsStayDelayedAndKeptAtHome()
        {
            foreach (var prefix in new[] { ScanChannels.SavedHeightPrefix, ScanChannels.SavedBiomePrefix })
            {
                var template = ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, prefix);
                Assert.Equal(Sitrep.Contract.DelayRole.TrueNow, template.Delay);
                Assert.False(template.KeptAtHome);
                Assert.False(template.HeldAtHome);
            }
            Assert.Equal("scansat.savedheight.Mun", ScanChannels.SavedHeightPrefix + ScanChannels.BodySubTopic("Mun"));
            Assert.Equal("scansat.savedbiome.Mun", ScanChannels.SavedBiomePrefix + ScanChannels.BodySubTopic("Mun"));
            // Neither is a prefix of another namespace, so a subscription to one cannot be read as another.
            var all = new[] { ScanChannels.CoveragePrefix, ScanChannels.MaskPrefix, ScanChannels.SavedPrefix, ScanChannels.HeightPrefix, ScanChannels.BiomePrefix, ScanChannels.AnomaliesPrefix, ScanChannels.SavedHeightPrefix, ScanChannels.SavedBiomePrefix };
            foreach (var a in all)
                foreach (var b in all)
                    if (a != b) Assert.False(b.StartsWith(a), a + " must not be a prefix of " + b);
            Assert.Equal(Sitrep.Contract.DelayRole.Delayed, ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, ScanChannels.HeightPrefix).Delay);
            Assert.True(ScanChannels.NamespaceTemplate(Sitrep.Contract.SampleKind.Discrete, ScanChannels.HeightPrefix).KeptAtHome);
        }

        [Fact]
        public void SubscribingToEitherPlanningGridWatchesItsBody()
        {
            Assert.True(ScanChannels.BodyWatched("Kerbin", t => t == ScanChannels.SavedHeightPrefix + "Kerbin"));
            Assert.True(ScanChannels.BodyWatched("Kerbin", t => t == ScanChannels.SavedBiomePrefix + "Kerbin"));
            Assert.False(ScanChannels.BodyWatched("Mun", t => t == ScanChannels.SavedBiomePrefix + "Kerbin"));
        }

        [Fact]
        public void HeightBiomeSubTopicIsBodyOnly()
        {
            Assert.Equal("scansat.height.Mun", ScanChannels.HeightPrefix + ScanChannels.BodySubTopic("Mun"));
            Assert.Equal("scansat.biome.Mun", ScanChannels.BiomePrefix + ScanChannels.BodySubTopic("Mun"));
        }

        [Fact]
        public void ClientScanTypesMatchTheClientSCANTYPEMap()
        {
            // client/src/schema.ts SCAN_TYPE:
            // AltimetryLoRes 1, AltimetryHiRes 2, Biome 8, Anomaly 16,
            // ResourceLoRes 128, ResourceHiRes 256.
            Assert.Equal(new short[] { 1, 2, 8, 16, 128, 256 }, ScanChannels.ClientScanTypes);
        }

        /// <summary>
        /// A body is captured when any of its grids is watched, whichever
        /// vessel is active, and only then: coverage is captured on demand.
        /// </summary>
        [Theory]
        [InlineData("scansat.coverage.Mun.8")]
        [InlineData("scansat.mask.Mun.1")]
        [InlineData("scansat.saved.Mun.1")]
        [InlineData("scansat.height.Mun")]
        [InlineData("scansat.biome.Mun")]
        [InlineData("scansat.anomalies.Mun")]
        public void ABodyIsWatchedWhenAnyOfItsGridsIsSubscribed(string subscribed)
        {
            bool isAnyTopicSubscribed(string prefix) => subscribed.StartsWith(prefix, System.StringComparison.Ordinal);

            Assert.True(ScanChannels.BodyWatched("Mun", isAnyTopicSubscribed));
            Assert.False(ScanChannels.BodyWatched("Kerbin", isAnyTopicSubscribed));
        }

        /// <summary>
        /// The predicate the engine answers IsAnyTopicSubscribed with: a prefix
        /// test over every topic any session holds, whoever subscribed it.
        /// </summary>
        private static System.Func<string, bool> Engine(params string[] subscribed) =>
            prefix => System.Array.Exists(subscribed, topic => topic.StartsWith(prefix, System.StringComparison.Ordinal));

        [Fact]
        public void APlainSubscriptionToOneBodysCoverage_IsWhatMakesThatBodyCaptured()
        {
            var bodies = new[] { "Sun", "Kerbin", "Mun", "Minmus" };

            Assert.Empty(ScanChannels.WatchedBodies(bodies, Engine()));
            Assert.Equal(new[] { "Minmus" }, ScanChannels.WatchedBodies(bodies, Engine("scansat.coverage.Minmus.1")));
            Assert.Equal(
                new[] { "Kerbin", "Mun" },
                ScanChannels.WatchedBodies(bodies, Engine("scansat.mask.Mun.256", "scansat.height.Kerbin", "vessel.orbit")));
        }
    }
}
