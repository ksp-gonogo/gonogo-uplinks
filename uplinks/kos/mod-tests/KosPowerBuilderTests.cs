using System.Collections.Generic;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>The wire shape of kos.editor.power and kos.vessel.power, and the least and most a processor draws.</summary>
    public class KosPowerBuilderTests
    {
        [Fact]
        public void TheLeastDrawIsTheDisksCostPlusOneInstructionEveryPhysicsStep()
        {
            var draw = KosPowerBuilder.LeastDraw(5_000, 0.000_004, 0.000_004, 0.02);

            Assert.Equal(5_000 * 0.000_004 + 0.000_004 / 0.02, draw!.Value, 12);
        }

        [Fact]
        public void TheMostDrawIsTheDisksCostPlusEveryInstructionKosAllowsAPhysicsStep()
        {
            var draw = KosPowerBuilder.MostDraw(60_000, 0.000_004, 0.000_004, 150, 0.02);

            Assert.Equal(60_000 * 0.000_004 + 150 * 0.000_004 / 0.02, draw!.Value, 12);
        }

        [Fact]
        public void TheDiskBilledIsTheSmallerOfTheProcessorsAndTheArchiveAtTheLeastAndTheLargerAtTheMost()
        {
            Assert.Equal(5_000 * 0.000_001 + 0.000_004 / 0.02, KosPowerBuilder.LeastDraw(5_000, 0.000_001, 0.000_004, 0.02)!.Value, 12);
            Assert.Equal(50_000 * 0.000_001 + 0.000_004 / 0.02, KosPowerBuilder.LeastDraw(255_000, 0.000_001, 0.000_004, 0.02)!.Value, 12);
            Assert.Equal(50_000 * 0.000_001 + 150 * 0.000_004 / 0.02, KosPowerBuilder.MostDraw(5_000, 0.000_001, 0.000_004, 150, 0.02)!.Value, 12);
            Assert.Equal(255_000 * 0.000_001 + 150 * 0.000_004 / 0.02, KosPowerBuilder.MostDraw(255_000, 0.000_001, 0.000_004, 150, 0.02)!.Value, 12);
        }

        [Fact]
        public void TheInstructionsCostLessASecondOverALongerPhysicsStep()
        {
            Assert.Equal(150 * 0.000_004 / 0.08, KosPowerBuilder.MostDraw(5_000, 0, 0.000_004, 150, 0.08)!.Value, 12);
        }

        [Fact]
        public void AMissingFigureOrAStepThatIsNotPositiveGivesNoDraw()
        {
            Assert.Null(KosPowerBuilder.LeastDraw(null, 0.1, 0.1, 0.02));
            Assert.Null(KosPowerBuilder.LeastDraw(1, null, 0.1, 0.02));
            Assert.Null(KosPowerBuilder.LeastDraw(1, 0.1, null, 0.02));
            Assert.Null(KosPowerBuilder.LeastDraw(1, 0.1, 0.1, 0));
            Assert.Null(KosPowerBuilder.MostDraw(null, 0.1, 0.1, 150, 0.02));
            Assert.Null(KosPowerBuilder.MostDraw(1, 0.1, 0.1, 150, 0));
        }

        [Fact]
        public void AMeasuredDrawOutsideWhatTheProcessorCanDrawIsBroughtInside()
        {
            Assert.Equal(0.01, KosPowerBuilder.Within(0.01, 0.0002, 0.03));
            Assert.Equal(0.0002, KosPowerBuilder.Within(0, 0.0002, 0.03));
            Assert.Equal(0.03, KosPowerBuilder.Within(0.2, 0.0002, 0.03));
        }

        [Fact]
        public void EachProcessorIsARowUnderProcessorsKeyedAsTheGeneratedShape()
        {
            var payload = KosPowerBuilder.Build(new[]
            {
                KosPowerBuilder.Row("101", 0.009, 0.0002, 0.03, true, true),
                KosPowerBuilder.Row("202", 0.03, 0.0002, 0.03, false, false),
            });

            var rows = Assert.IsType<List<object?>>(payload["processors"]);
            Assert.Equal(2, rows.Count);
            var first = Assert.IsType<Dictionary<string, object?>>(rows[0]);
            Assert.Equal("101", first["partId"]);
            Assert.Equal(0.009, first["rate"]);
            Assert.Equal(0.0002, first["least"]);
            Assert.Equal(0.03, first["most"]);
            Assert.Equal(true, first["running"]);
            Assert.Equal(true, first["on"]);
            var second = Assert.IsType<Dictionary<string, object?>>(rows[1]);
            Assert.Equal(false, second["running"]);
            Assert.Equal(false, second["on"]);
        }

        [Fact]
        public void ACraftWithNoProcessorsCarriesAnEmptyList()
        {
            Assert.Empty(Assert.IsType<List<object?>>(KosPowerBuilder.Build(new List<Dictionary<string, object?>>())["processors"]));
        }
    }
}
