using System.Linq;
using System;
using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>Which of three answers the save gives for a body's coverage: unknown, a true zero, or a plane.</summary>
    public class SavedCoverageTests
    {
        private static short[,] Grid(short fill)
        {
            var g = new short[SavedCoverage.Longitudes, SavedCoverage.Latitudes];
            g[3, 4] = fill;
            return g;
        }

        [Fact]
        public void ABodyWithNoNodeInAReadableScenarioIsAZeroGrid()
        {
            var reading = SavedCoverage.Resolve(true, true, false, null, _ => throw new InvalidOperationException(), out var plane);

            Assert.Equal(SavedReading.Zero, reading);
            Assert.NotNull(plane);
            Assert.Equal(SavedCoverage.Longitudes, plane!.GetLength(0));
            Assert.Equal(SavedCoverage.Latitudes, plane.GetLength(1));
            Assert.All(plane.Cast<short>(), cell => Assert.Equal(0, cell));
        }

        [Fact]
        public void AScenarioThatCannotBeReadIsUnknownAndNeverZero()
        {
            var reading = SavedCoverage.Resolve(false, true, false, null, _ => Grid(1), out var plane);

            Assert.Equal(SavedReading.Unknown, reading);
            Assert.Null(plane);
        }

        [Fact]
        public void ANodeThatIsPresentButCannotBeDecodedIsUnknownAndNeverZero()
        {
            Assert.Equal(SavedReading.Unknown, SavedCoverage.Resolve(true, true, true, "blob", _ => null, out var none));
            Assert.Null(none);
            Assert.Equal(SavedReading.Unknown, SavedCoverage.Resolve(true, true, true, "blob", _ => throw new FormatException(), out var thrown));
            Assert.Null(thrown);
            Assert.Equal(SavedReading.Unknown, SavedCoverage.Resolve(true, true, true, "", _ => Grid(1), out var empty));
            Assert.Null(empty);
            Assert.Equal(SavedReading.Unknown, SavedCoverage.Resolve(true, true, true, null, _ => Grid(1), out var absent));
            Assert.Null(absent);
        }

        [Fact]
        public void AMapInTheOldPackedFormatIsUnknownBecauseItIsNotConverted()
        {
            var reading = SavedCoverage.Resolve(true, false, true, "blob", _ => Grid(1), out var plane);

            Assert.Equal(SavedReading.Unknown, reading);
            Assert.Null(plane);
        }

        [Fact]
        public void ADecodedMapIsThePlane()
        {
            var reading = SavedCoverage.Resolve(true, true, true, "blob", blob => blob == "blob" ? Grid(7) : null, out var plane);

            Assert.Equal(SavedReading.Plane, reading);
            Assert.Equal((short)7, plane![3, 4]);
        }

        [Theory]
        [InlineData(true, true, false, true)]   // the editor, no controller, plane not read: wait
        [InlineData(true, true, true, false)]   // the editor, plane read: build from it
        [InlineData(true, false, false, false)] // a flight scene whose body SCANsat holds no data for: the tiers are genuinely none
        [InlineData(false, true, false, false)] // a controller exists: its own coverage tiers the grid
        [InlineData(false, false, false, false)]
        public void GridsWaitForTheSavedPlaneOnlyInTheEditorWhileItIsUnread(bool controllerMissing, bool editor, bool planeRead, bool waits)
        {
            Assert.Equal(waits, SavedCoverage.MustWaitForPlane(controllerMissing, editor, planeRead));
        }
    }
}
