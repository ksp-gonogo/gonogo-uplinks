using System;
using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>What the editor's reads of the save's coverage keep, and what they ask again.</summary>
    public class SavedPlaneCacheTests
    {
        private static short[,] Plane(short cell)
        {
            var plane = new short[SavedCoverage.Longitudes, SavedCoverage.Latitudes];
            plane[1, 1] = cell;
            return plane;
        }

        private static readonly object Visit = new object();
        private static readonly object Save = new object();

        [Fact]
        public void AReadThatCouldNotSayIsNotKeptAndIsAskedAgainOnceTheIntervalHasPassed()
        {
            var clock = 100.0;
            var reads = 0;
            short[,]? answer = null; // the scenario is not readable yet
            var cache = new SavedPlaneCache(_ => { reads++; return answer; }, () => clock, 1.0);

            Assert.Null(cache.Get("Kerbin", Visit, Save));
            Assert.Equal(1, reads);

            answer = Plane(7); // the scenario is readable now
            clock += 0.5;
            Assert.Null(cache.Get("Kerbin", Visit, Save)); // too soon: not asked, and no empty plane in its place
            Assert.Equal(1, reads);

            clock += 0.6;
            var plane = cache.Get("Kerbin", Visit, Save);
            Assert.NotNull(plane);
            Assert.Equal(7, plane![1, 1]);
            Assert.Equal(2, reads);
        }

        [Fact]
        public void APlaneTheSaveGaveIsKeptForTheSceneAndNotReadAgain()
        {
            var reads = 0;
            var cache = new SavedPlaneCache(_ => { reads++; return Plane(3); }, () => 0, 1.0);

            var first = cache.Get("Kerbin", Visit, Save);
            var second = cache.Get("Kerbin", Visit, Save);

            Assert.Same(first, second);
            Assert.Equal(1, reads);
        }

        [Fact]
        public void ATrueZeroPlaneIsAnAnswerAndIsKept()
        {
            var reads = 0;
            var cache = new SavedPlaneCache(_ => { reads++; return new short[SavedCoverage.Longitudes, SavedCoverage.Latitudes]; }, () => 0, 1.0);

            Assert.NotNull(cache.Get("Mun", Visit, Save));
            Assert.NotNull(cache.Get("Mun", Visit, Save));
            Assert.Equal(1, reads);
        }

        [Fact]
        public void TheNextVisitAsksAgainThoughNothingWasAskedInBetween()
        {
            var reads = 0;
            var cache = new SavedPlaneCache(_ => { reads++; return Plane((short)reads); }, () => 0, 1.0);
            var firstVisit = new object();
            var secondVisit = new object();

            Assert.Equal(1, cache.Get("Kerbin", firstVisit, Save)![1, 1]);
            // A flight in between asks nothing (SCANsat's own controller answers there), then the editor is entered again.
            Assert.Equal(2, cache.Get("Kerbin", secondVisit, Save)![1, 1]);
            Assert.Equal(2, reads);
        }

        [Fact]
        public void AnotherSaveAsksAgainInTheSameVisit()
        {
            var reads = 0;
            var cache = new SavedPlaneCache(_ => { reads++; return Plane(1); }, () => 0, 1.0);

            cache.Get("Kerbin", Visit, Save);
            cache.Get("Kerbin", Visit, new object());

            Assert.Equal(2, reads);
        }

        [Fact]
        public void ATimelineResetAsksAgainOnceAndOnlyOnce()
        {
            var reads = 0;
            var cache = new SavedPlaneCache(_ => { reads++; return Plane(1); }, () => 0, 1.0);

            cache.Get("Kerbin", Visit, Save);
            cache.RequestForget();
            cache.Get("Kerbin", Visit, Save);
            cache.Get("Kerbin", Visit, Save);

            Assert.Equal(2, reads);
        }

        [Fact]
        public void EachBodyIsAskedForOnItsOwn()
        {
            var asked = new System.Collections.Generic.List<string>();
            var cache = new SavedPlaneCache(body => { asked.Add(body); return body == "Mun" ? null : Plane(1); }, () => 0, 1.0);

            Assert.NotNull(cache.Get("Kerbin", Visit, Save));
            Assert.Null(cache.Get("Mun", Visit, Save));
            Assert.NotNull(cache.Get("Kerbin", Visit, Save));

            Assert.Equal(new[] { "Kerbin", "Mun" }, asked);
        }

        [Fact]
        public void ABodyTheSaveCouldNotSayIsNamedOncePerVisitNotOnEveryRetry()
        {
            var clock = 0.0;
            var told = new System.Collections.Generic.List<string>();
            var cache = new SavedPlaneCache(_ => null, () => clock, 1.0, told.Add);

            cache.Get("Kerbin", Visit, Save);
            clock += 2;
            cache.Get("Kerbin", Visit, Save);
            clock += 2;
            cache.Get("Kerbin", Visit, Save);
            Assert.Equal(new[] { "Kerbin" }, told);

            cache.Get("Kerbin", new object(), Save);
            Assert.Equal(new[] { "Kerbin", "Kerbin" }, told);
        }
    }
}
