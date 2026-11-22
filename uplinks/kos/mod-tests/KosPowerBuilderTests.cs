using System.Collections.Generic;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>The wire shape of kos.editor.power and kos.vessel.power, and the draw each processor is rated at.</summary>
    public class KosPowerBuilderTests
    {
        [Fact]
        public void TheRatedDrawIsTheDisksCostPlusTheRatedInstructionsEveryPhysicsStep()
        {
            var draw = KosPowerBuilder.RatedDraw(5_000, 0.000_004, 0.000_004, 0.02);

            Assert.Equal(5_000 * 0.000_004 + 200 * 0.000_004 / 0.02, draw!.Value, 12);
        }

        [Fact]
        public void AMissingFigureOrAStepThatIsNotPositiveGivesNoDraw()
        {
            Assert.Null(KosPowerBuilder.RatedDraw(null, 0.1, 0.1, 0.02));
            Assert.Null(KosPowerBuilder.RatedDraw(1, null, 0.1, 0.02));
            Assert.Null(KosPowerBuilder.RatedDraw(1, 0.1, null, 0.02));
            Assert.Null(KosPowerBuilder.RatedDraw(1, 0.1, 0.1, 0));
        }

        [Fact]
        public void EachProcessorIsARowUnderProcessorsKeyedAsTheGeneratedShape()
        {
            var payload = KosPowerBuilder.Build(new[]
            {
                KosPowerBuilder.Row("101", 0.06, true),
                KosPowerBuilder.Row("202", 0.04, false),
            });

            var rows = Assert.IsType<List<object?>>(payload["processors"]);
            Assert.Equal(2, rows.Count);
            var first = Assert.IsType<Dictionary<string, object?>>(rows[0]);
            Assert.Equal("101", first["partId"]);
            Assert.Equal(0.06, first["rate"]);
            Assert.Equal(true, first["on"]);
            Assert.Equal(false, Assert.IsType<Dictionary<string, object?>>(rows[1])["on"]);
        }

        [Fact]
        public void ACraftWithNoProcessorsCarriesAnEmptyList()
        {
            Assert.Empty(Assert.IsType<List<object?>>(KosPowerBuilder.Build(new List<Dictionary<string, object?>>())["processors"]));
        }
    }
}
