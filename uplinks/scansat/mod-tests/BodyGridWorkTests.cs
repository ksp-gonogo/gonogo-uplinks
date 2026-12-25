using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>
    /// A body's height and biome grids are read a few milliseconds a frame. The clock here moves only when a cell is
    /// read, so the reading one frame does is counted rather than timed.
    /// </summary>
    public class BodyGridWorkTests
    {
        private const double MsPerRead = 0.016;

        private double _ms;
        private readonly List<string> _reads = new List<string>();

        private BodyGridWork Work() => new BodyGridWork(() => _ms);

        private BodyGridSweep Sweep(
            string body,
            int width = 8,
            int height = 4,
            double msPerRead = MsPerRead,
            Func<double, double, double?>? metres = null,
            Func<bool>? stillValid = null)
        {
            void Read(string kind)
            {
                _ms += msPerRead;
                _reads.Add(body + kind);
            }
            return new BodyGridSweep(
                width,
                height,
                (lon, lat) =>
                {
                    Read(":height");
                    return metres == null ? lon * 10 + lat : metres(lon, lat);
                },
                (lon, lat) =>
                {
                    Read(":biome");
                    return (int)(lon + 180) % 7;
                },
                stillValid ?? (() => true));
        }

        private int ReadsIn(Action act)
        {
            var before = _reads.Count;
            act();
            return _reads.Count - before;
        }

        [Fact]
        public void OneFrameReadsForNoLongerThanItsBudgetHoweverManyBodiesWait()
        {
            var work = Work();
            work.Start("Kerbin", Sweep("Kerbin", ScanGrids.Width, ScanGrids.Height));
            work.Start("Mun", Sweep("Mun", ScanGrids.Width, ScanGrids.Height));

            var most = 0.0;
            var frames = 0;
            while (!(work.TryTake("Mun", out _)))
            {
                var from = _ms;
                work.RunFrame(_ => true);
                most = Math.Max(most, _ms - from);
                Assert.True(++frames < 10_000, "the grids never finished");
            }

            Assert.InRange(most, MsPerRead, BodyGridWork.FrameBudgetMs + MsPerRead);
        }

        [Fact]
        public void ACaptureReadsNothing()
        {
            var work = Work();

            Assert.Equal(0, ReadsIn(() => work.Start("Mun", Sweep("Mun"))));
            Assert.Equal(0, ReadsIn(() => Assert.False(work.TryTake("Mun", out _))));
            while (ReadsIn(() => work.RunFrame(_ => true)) > 0) { }
            Assert.Equal(0, ReadsIn(() => Assert.True(work.TryTake("Mun", out _))));
        }

        [Fact]
        public void SpreadGridsAreTheGridsReadInOneGo()
        {
            var work = Work();
            work.Start("Mun", Sweep("Mun", 36, 18, msPerRead: 2));
            var frames = 0;
            BodyGridSweep? grids;
            while (!work.TryTake("Mun", out grids))
            {
                work.RunFrame(_ => true);
                Assert.True(++frames < 10_000, "the grids never finished");
            }

            var whole = ScanGrids.BuildHeights(36, 18, (lon, lat) => lon * 10 + lat)!.Value;
            Assert.True(frames > 1);
            Assert.Equal(whole.Metres, grids!.Heights!.Value.Metres);
            Assert.Equal(whole.MinMetres, grids.Heights!.Value.MinMetres);
            Assert.Equal(whole.MaxMetres, grids.Heights!.Value.MaxMetres);
            Assert.Equal(ScanGrids.BuildBiomeIndices(36, 18, (lon, _) => (int)(lon + 180) % 7), grids.BiomeIndices);
            Assert.False(work.Has("Mun"));
        }

        [Fact]
        public void AReadLongerThanTheBudgetStillMovesTheGridOn()
        {
            var work = Work();
            work.Start("Mun", Sweep("Mun", 2, 1, msPerRead: 50));

            for (var frame = 0; frame < 4; frame++)
            {
                Assert.Equal(1, ReadsIn(() => work.RunFrame(_ => true)));
            }
            Assert.True(work.TryTake("Mun", out _));
        }

        [Fact]
        public void ABodyNobodyWatchesWaitsAndKeepsItsPlace()
        {
            var work = Work();
            work.Start("Mun", Sweep("Mun", 2, 2, msPerRead: 50));
            work.Start("Minmus", Sweep("Minmus", 2, 2, msPerRead: 50));
            work.RunFrame(_ => true);

            Assert.Equal(0, ReadsIn(() => work.RunFrame(_ => false)));
            work.RunFrame(name => name == "Minmus");
            Assert.Equal("Minmus:height", _reads.Last());

            for (var frame = 0; frame < 7; frame++)
            {
                work.RunFrame(_ => true);
            }
            Assert.True(work.TryTake("Mun", out _));
        }

        [Fact]
        public void AnUnreadableCellDropsTheGridsSoTheBodyIsStartedAgain()
        {
            var work = Work();
            work.Start("Jool", Sweep("Jool", metres: (_, _) => null));

            Assert.Equal(1, ReadsIn(() => work.RunFrame(_ => true)));
            Assert.False(work.Has("Jool"));
        }

        [Fact]
        public void GridsWhoseSourceChangedPartWayAreDropped()
        {
            var valid = true;
            var work = Work();
            work.Start("Mun", Sweep("Mun", msPerRead: 50, stillValid: () => valid));
            work.RunFrame(_ => true);
            Assert.True(work.Has("Mun"));

            valid = false;
            Assert.Equal(0, ReadsIn(() => work.RunFrame(_ => true)));
            Assert.False(work.Has("Mun"));
        }

        [Fact]
        public void AThrowingReadIsPassedOnAndTheBodyIsStartedAgain()
        {
            var work = Work();
            work.Start("Mun", Sweep("Mun", metres: (_, _) => throw new InvalidOperationException("not ready")));

            Assert.Throws<InvalidOperationException>(() => work.RunFrame(_ => true));
            Assert.False(work.Has("Mun"));
        }

        [Fact]
        public void AForgetDropsFinishedAndUnfinishedGrids()
        {
            var work = Work();
            work.Start("Mun", Sweep("Mun", 1, 1));
            work.RunFrame(_ => true);
            work.Start("Minmus", Sweep("Minmus", msPerRead: 50));
            work.RunFrame(_ => true);

            work.RequestForget();

            Assert.False(work.TryTake("Mun", out _));
            Assert.False(work.Has("Minmus"));
            Assert.Equal(0, ReadsIn(() => work.RunFrame(_ => true)));
        }

        [Fact]
        public void SwitchingBetweenTwoPartReadBodiesGivesEachItsOwnWholeGrids()
        {
            var work = Work();
            work.Start("Kerbin", Sweep("Kerbin", 36, 18, metres: (lon, lat) => lon + lat, msPerRead: 1));
            work.Start("Mun", Sweep("Mun", 36, 18, metres: (lon, lat) => lon - lat, msPerRead: 1));

            var taken = new Dictionary<string, BodyGridSweep>();
            for (var frame = 0; taken.Count < 2; frame++)
            {
                Assert.True(frame < 10_000, "the grids never finished");
                var watched = frame / 3 % 2 == 0 ? "Kerbin" : "Mun";
                var from = _reads.Count;
                work.RunFrame(name => name == watched);
                Assert.All(_reads.Skip(from), read => Assert.StartsWith(watched, read));
                if (work.TryTake(watched, out var grids))
                {
                    taken.Add(watched, grids!);
                }
            }

            Assert.Equal(ScanGrids.BuildHeights(36, 18, (lon, lat) => lon + lat)!.Value.Metres, taken["Kerbin"].Heights!.Value.Metres);
            Assert.Equal(ScanGrids.BuildHeights(36, 18, (lon, lat) => lon - lat)!.Value.Metres, taken["Mun"].Heights!.Value.Metres);
            Assert.Equal(2 * 2 * 36 * 18, _reads.Count);
        }

        [Fact]
        public void ALoadInTheMiddleOfAReadLeavesNothingOfTheOldSaveInTheNextGrids()
        {
            var save = 1.0;
            BodyGridSweep Mun() => Sweep("Mun", 4, 4, msPerRead: 2, metres: (_, _) => save);
            var work = Work();
            work.Start("Mun", Mun());
            work.RunFrame(_ => true);

            save = 2.0;
            work.RunFrame(_ => true);
            work.RequestForget();

            Assert.False(work.Has("Mun"));
            work.Start("Mun", Mun());
            BodyGridSweep? grids;
            while (!work.TryTake("Mun", out grids))
            {
                work.RunFrame(_ => true);
            }
            Assert.All(grids!.Heights!.Value.Metres, metres => Assert.Equal(2, metres));
        }

        [Fact]
        public void EachFinishedGridIsReportedOnceWithItsCellsReadingTimeAndFrames()
        {
            var reports = new List<string>();
            var work = new BodyGridWork(() => _ms, (body, grid, cells, ms, frames) => reports.Add($"{body} {grid} {cells} {ms} {frames}"));
            work.Start("Mun", Sweep("Mun", 4, 2, msPerRead: 2));

            // Three reads fill a frame, and a frame nobody watches in is not counted.
            work.RunFrame(_ => true);
            work.RunFrame(_ => false);
            for (var frame = 0; frame < 10; frame++)
            {
                work.RunFrame(_ => true);
            }

            Assert.Equal(new[] { "Mun terrain 8 16 3", "Mun biome 8 16 4" }, reports);
        }
    }
}
