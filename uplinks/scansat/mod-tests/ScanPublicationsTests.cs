using System.Collections.Generic;
using System.Linq;
using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>
    /// Exercises the COURIER-SIDE half of the F1 capture-on-main /
    /// handle-on-Courier split (<see cref="ScanPublications.Compute"/>). The
    /// load-bearing fact this test embodies: it lives in the headless test
    /// project (net10.0, no SCANsat/KSP DLLs referenced), yet drives the entire
    /// Courier-side path from a hand-built <see cref="ScanCapture"/> payload.
    /// That is only possible because every KSP/SCANsat/stock read now happens
    /// on the main thread in <c>ScansatUplink.CaptureOnMain</c>: the Courier
    /// path (<see cref="ScanPublications.Compute"/>) is provably KSP-free by
    /// construction (it wouldn't compile here otherwise), driven exclusively by
    /// the captured data.
    /// </summary>
    public class ScanPublicationsTests
    {
        // SCANsat's own native coverage grid is ALWAYS 360x180, independent
        // of whatever ScanGrids.Width/Height the height/biome grid uses
        // (Task 4 decoupled the mask payload's declared dims from
        // ScanGrids.Width/Height for exactly this reason) - these fixtures
        // represent realistic coverage arrays, not the height/biome grid
        // size, so they use their own named constants rather than
        // ScanGrids.Width/Height.
        private const int NativeCoverageWidth = 360;
        private const int NativeCoverageHeight = 180;

        private static ScanCapture BuildCapture(short[,] coverage, bool includeHeightBiome)
        {
            return new ScanCapture
            {
                Ut = 5.0,
                BodyName = "Kerbin",
                Coverage = coverage,
                CoveragePercents = new Dictionary<short, double?>
                {
                    [1] = 12.5,
                    [2] = 0.0,
                    [8] = 3.0,
                    [16] = 0.0,
                    [128] = 0.0,
                    [256] = 0.0,
                },
                IncludeHeightBiome = includeHeightBiome,
                HeightGrid = ScanGrids.BuildHeights(ScanGrids.Width, ScanGrids.Height, (_, _) => 0.0),
                BiomeEntries = new List<object?>(),
                BiomeIndices = ScanGrids.BuildBiomeIndices(ScanGrids.Width, ScanGrids.Height, (_, _) => -1),
            };
        }

        [Fact]
        public void FirstVisitEmitsHeightBiomeOnceAndAKeyframeForEveryClientType()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1 | 8; // AltimetryLoRes(1) + Biome(8) set in one cell.

            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var publications = ScanPublications.Compute(
                BuildCapture(coverage, includeHeightBiome: true), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            // Height + biome once, on the body sub-topic.
            Assert.Single(publications, p => p.Kind == ScanChannelKind.Height && p.SubTopic == "Kerbin");
            Assert.Single(publications, p => p.Kind == ScanChannelKind.Biome && p.SubTopic == "Kerbin");

            // The same two grids again on the topics that are delivered now, for Planning.
            var height = publications.Single(p => p.Kind == ScanChannelKind.Height);
            var savedHeight = publications.Single(p => p.Kind == ScanChannelKind.SavedHeight && p.SubTopic == "Kerbin");
            Assert.Same(height.Payload, savedHeight.Payload);
            var biome = publications.Single(p => p.Kind == ScanChannelKind.Biome);
            var savedBiome = publications.Single(p => p.Kind == ScanChannelKind.SavedBiome && p.SubTopic == "Kerbin");
            Assert.Same(biome.Payload, savedBiome.Payload);
            Assert.Equal("scansat.savedheight.Kerbin", ScanPublishState.FullTopicFor(ScanChannelKind.SavedHeight, "Kerbin"));
            Assert.Equal("scansat.savedbiome.Kerbin", ScanPublishState.FullTopicFor(ScanChannelKind.SavedBiome, "Kerbin"));

            // First keyframe: every client SCANtype's coverage + mask emits.
            var coverageTypes = publications
                .Where(p => p.Kind == ScanChannelKind.Coverage)
                .Select(p => p.SubTopic)
                .OrderBy(s => s)
                .ToArray();
            Assert.Equal(
                new[] { "Kerbin.1", "Kerbin.128", "Kerbin.16", "Kerbin.2", "Kerbin.256", "Kerbin.8" },
                coverageTypes);
            Assert.Equal(6, publications.Count(p => p.Kind == ScanChannelKind.Mask));

            // coverage.<body>.<type> carries the SCALAR percentage.
            var loRes = publications.Single(p => p.Kind == ScanChannelKind.Coverage && p.SubTopic == "Kerbin.1");
            Assert.Equal(12.5, loRes.Payload);
            Assert.Equal(5.0, loRes.Ut);
        }

        [Fact]
        public void ACoverageReadFromTheSaveIsPublishedAsTheSavedMaskAloneAndOnlyOnceUntilItChanges()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;
            var capture = BuildCapture(coverage, includeHeightBiome: false);
            capture.FromSave = true;
            capture.CoveragePercents = new Dictionary<short, double?>();
            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var first = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            Assert.Equal(6, first.Count(p => p.Kind == ScanChannelKind.SavedMask));
            Assert.DoesNotContain(first, p => p.Kind == ScanChannelKind.Mask || p.Kind == ScanChannelKind.Coverage);
            Assert.Contains(first, p => p.SubTopic == "Kerbin.1");
            Assert.Equal("scansat.saved.Kerbin.1", ScanPublishState.FullTopicFor(ScanChannelKind.SavedMask, "Kerbin.1"));

            capture.Coverage![0, 0] = 1 | 8;
            var changed = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);
            Assert.Equal(6, changed.Count(p => p.Kind == ScanChannelKind.SavedMask));

            var same = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);
            Assert.Empty(same);
        }

        [Fact]
        public void UnchangedCoverageOnARevisitEmitsNothing()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;

            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            // First visit primes the gates.
            ScanPublications.Compute(
                BuildCapture(coverage, includeHeightBiome: true), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            // Revisit: same coverage, height/biome already captured, nothing new.
            var second = ScanPublications.Compute(
                BuildCapture(coverage, includeHeightBiome: false), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            Assert.Empty(second);
        }

        /// <summary>
        /// The capture after the first, with the grid unchanged: either the grid
        /// again, which the Courier's own hash gate stops, or no grid at all,
        /// which is how the main thread hands over a grid it has already seen.
        /// </summary>
        private static ScanCapture RevisitCapture(short[,] coverage, bool gridHandedOver)
        {
            var capture = BuildCapture(coverage, includeHeightBiome: false);
            if (!gridHandedOver)
            {
                capture.Coverage = null;
            }
            return capture;
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void APercentageThatMovesWhileTheGridStandsStillIsRepublished(bool gridHandedOver)
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;
            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();
            ScanPublications.Compute(
                BuildCapture(coverage, includeHeightBiome: true), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            // SCANsat refreshed its cached percentage for the lo-res altimetry type a tick after the grid moved.
            var revisit = RevisitCapture(coverage, gridHandedOver);
            revisit.CoveragePercents![1] = 14.0;
            var publications = ScanPublications.Compute(revisit, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            var pub = Assert.Single(publications);
            Assert.Equal(ScanChannelKind.Coverage, pub.Kind);
            Assert.Equal("Kerbin.1", pub.SubTopic);
            Assert.Equal(14.0, pub.Payload);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void NeitherThePercentageNorTheGridMovingPublishesNothing(bool gridHandedOver)
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;
            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();
            ScanPublications.Compute(
                BuildCapture(coverage, includeHeightBiome: true), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            var publications = ScanPublications.Compute(
                RevisitCapture(coverage, gridHandedOver), lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            Assert.Empty(publications);
        }

        [Fact]
        public void NoCoverageStillEmitsHeightBiomeOnFirstVisit()
        {
            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var capture = BuildCapture(coverage: new short[NativeCoverageWidth, NativeCoverageHeight], includeHeightBiome: true);
            capture.Coverage = null;         // body never scanned yet
            capture.CoveragePercents = null;

            var publications = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            // The grids, each on its flight topic and on the one Planning reads, and nothing else.
            Assert.Equal(4, publications.Count);
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.Height);
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.Biome);
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.SavedHeight);
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.SavedBiome);
            Assert.DoesNotContain(publications, p => p.Kind == ScanChannelKind.Coverage || p.Kind == ScanChannelKind.Mask);
        }

        [Fact]
        public void FirstVisitPublishesAnomaliesWhenCaptureIncludesThem()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;

            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var capture = BuildCapture(coverage, includeHeightBiome: false);
            capture.Anomalies = ScanAnomalies.Build(new List<ScanAnomalies.AnomalyInput>
            {
                new ScanAnomalies.AnomalyInput("KSC Monolith", 285.3, -0.05, known: true, detail: true),
            });

            var publications = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            var anomalyPub = Assert.Single(publications, p => p.Kind == ScanChannelKind.Anomalies);
            Assert.Equal("Kerbin", anomalyPub.SubTopic);
            Assert.Same(capture.Anomalies, anomalyPub.Payload);
            Assert.Equal(5.0, anomalyPub.Ut);
        }

        [Fact]
        public void NullAnomaliesOnCapture_EmitsNoAnomalyPublication()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;

            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var capture = BuildCapture(coverage, includeHeightBiome: false);
            capture.Anomalies = null;

            var publications = ScanPublications.Compute(capture, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            Assert.DoesNotContain(publications, p => p.Kind == ScanChannelKind.Anomalies);
        }

        [Fact]
        public void UnchangedCoverageOnARevisit_DoesNotRepublishAnomalies()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;

            var lastHashByBody = new Dictionary<string, ulong>();
            var lastPackedByBodyType = new Dictionary<string, byte[]>();
            var lastPercentByBodyType = new Dictionary<string, double?>();

            var anomalies = ScanAnomalies.Build(new List<ScanAnomalies.AnomalyInput>
            {
                new ScanAnomalies.AnomalyInput("KSC Monolith", 285.3, -0.05, known: true, detail: true),
            });

            var first = BuildCapture(coverage, includeHeightBiome: true);
            first.Anomalies = anomalies;
            ScanPublications.Compute(first, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            // Revisit: same coverage grid → bodyChanged is false, so nothing
            // republishes, anomalies included, even though Anomalies is set.
            var second = BuildCapture(coverage, includeHeightBiome: false);
            second.Anomalies = anomalies;
            var publications = ScanPublications.Compute(second, lastHashByBody, lastPackedByBodyType, lastPercentByBodyType);

            Assert.Empty(publications);
        }

        [Fact]
        public void MaskPayloadWidthHeightReflectTheActualCoverageArraySizeNotScanGridsConstants()
        {
            // 10x5 coverage - deliberately NOT ScanGrids.Width/Height, to prove
            // the mask payload's declared dims come from the coverage array
            // itself (SCANsat's own native grid size), independent of whatever
            // ScanGrids.Width/Height the height/biome grid happens to use.
            var coverage = new short[10, 5];
            coverage[0, 0] = 1;

            var capture = new ScanCapture
            {
                Ut = 1.0,
                BodyName = "Kerbin",
                Coverage = coverage,
                CoveragePercents = new Dictionary<short, double?> { [1] = 5.0, [2] = 0.0, [8] = 0.0, [16] = 0.0, [128] = 0.0, [256] = 0.0 },
                IncludeHeightBiome = false,
            };

            var publications = ScanPublications.Compute(capture, new Dictionary<string, ulong>(), new Dictionary<string, byte[]>(), new Dictionary<string, double?>());

            var maskPub = Assert.Single(publications, p => p.Kind == ScanChannelKind.Mask && p.SubTopic == "Kerbin.1");
            var payload = Assert.IsType<Dictionary<string, object?>>(maskPub.Payload);
            Assert.Equal(10, payload["width"]);
            Assert.Equal(5, payload["height"]);
        }

        [Fact]
        public void ATypeWhoseCoveragePercentWasNotReadPublishesNullNotZero()
        {
            // SCANUtil.GetCoverage threw for AltimetryLoRes(1) and the capture
            // carried null for it. 0.0 on this channel says the body is
            // untouched, which is the reading an operator plans a mapping
            // campaign around: they fly a survey that may already be done.
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1 | 8;
            var capture = BuildCapture(coverage, includeHeightBiome: false);
            capture.CoveragePercents![1] = null;

            var publications = ScanPublications.Compute(
                capture, new Dictionary<string, ulong>(), new Dictionary<string, byte[]>(), new Dictionary<string, double?>());

            var pub = Assert.Single(publications, p => p.Kind == ScanChannelKind.Coverage && p.SubTopic == "Kerbin.1");
            Assert.Null(pub.Payload);
            // The mask beside it still goes: the plane changed, so the BITS were
            // readable, it is only the scalar that was not.
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.Mask && p.SubTopic == "Kerbin.1");
        }

        [Fact]
        public void ATypeMissingFromTheCaptureEntirelyPublishesNullNotZero()
        {
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            coverage[0, 0] = 1;
            var capture = BuildCapture(coverage, includeHeightBiome: false);
            capture.CoveragePercents!.Remove(1);

            var publications = ScanPublications.Compute(
                capture, new Dictionary<string, ulong>(), new Dictionary<string, byte[]>(), new Dictionary<string, double?>());

            var pub = Assert.Single(publications, p => p.Kind == ScanChannelKind.Coverage && p.SubTopic == "Kerbin.1");
            Assert.Null(pub.Payload);
        }

        [Fact]
        public void ABodyWithNoReadableHeightGridPublishesNoHeightKeyframe()
        {
            // The PQS controller was unreachable, so ScanGrids.BuildHeights
            // abandoned the grid. A payload built from a default HeightGrid
            // would be a quarter-million cells of sea level, drawn as terrain.
            var coverage = new short[NativeCoverageWidth, NativeCoverageHeight];
            var capture = BuildCapture(coverage, includeHeightBiome: true);
            capture.HeightGrid = null;

            var publications = ScanPublications.Compute(
                capture, new Dictionary<string, ulong>(), new Dictionary<string, byte[]>(), new Dictionary<string, double?>());

            Assert.DoesNotContain(publications, p => p.Kind == ScanChannelKind.Height);
            // Biome still publishes: a byte-per-cell index grid CAN spell an
            // unread cell, as 0xFF, so it is not blocked by the height failure.
            Assert.Contains(publications, p => p.Kind == ScanChannelKind.Biome);
        }
    }
}
