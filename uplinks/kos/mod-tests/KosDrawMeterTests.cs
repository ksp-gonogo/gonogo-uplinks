using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>The draw published for a processor from what kOS reports it charged, held steady enough to predict from.</summary>
    public class KosDrawMeterTests
    {
        private static double Feed(KosDrawMeter meter, double from, double seconds, double reading, bool running = true)
        {
            var held = 0.0;
            for (var ut = from; ut <= from + seconds + 1e-9; ut += 0.5)
            {
                held = meter.Read(ut, reading, running);
            }
            return held;
        }

        [Fact]
        public void TheFirstReadingIsTheDraw()
        {
            Assert.Equal(0.009, new KosDrawMeter().Read(100, 0.009, true));
        }

        [Fact]
        public void ReadingsWithinAFifthOfTheDrawLeaveItAlone()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);

            Assert.Equal(0.010, Feed(meter, 100.5, 300, 0.0115));
        }

        [Fact]
        public void AMeanFurtherOffMovesTheDrawToItOnceTheFirstShortWindowCloses()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);

            Assert.Equal(0.010, Feed(meter, 100.5, KosDrawMeter.FirstWindowSeconds - 1.5, 0.02));
            Assert.Equal(0.02, meter.Read(100 + KosDrawMeter.FirstWindowSeconds, 0.02, true), 12);
        }

        [Fact]
        public void AShortBurstInsideALongWindowDoesNotMoveTheDraw()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);
            Feed(meter, 100.5, KosDrawMeter.FirstWindowSeconds, 0.010);
            var from = 100.5 + KosDrawMeter.FirstWindowSeconds + 0.5;

            Feed(meter, from, 2, 0.03);

            Assert.Equal(0.010, Feed(meter, from + 2.5, KosDrawMeter.WindowSeconds, 0.010));
        }

        [Fact]
        public void TheDrawMovesOnlyWhenALongWindowClosesOnceTheFirstHas()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);
            Feed(meter, 100.5, KosDrawMeter.FirstWindowSeconds, 0.010);
            var from = 100.5 + KosDrawMeter.FirstWindowSeconds + 0.5;

            Assert.Equal(0.010, Feed(meter, from, KosDrawMeter.WindowSeconds - 2, 0.02));
            // The window opened on the last reading of the first, so its mean sits a little under.
            Assert.InRange(Feed(meter, from + KosDrawMeter.WindowSeconds - 1.5, 3, 0.02), 0.0195, 0.02);
        }

        [Fact]
        public void AProgramStartingOrEndingTakesTheNextReadingAtOnce()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.0002, false);

            Assert.Equal(0.03, meter.Read(100.5, 0.03, true));
            Assert.Equal(0.0002, meter.Read(101, 0.0002, false));
        }

        [Fact]
        public void AGameTimeBeforeTheWindowBeganStartsOver()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);

            Assert.Equal(0.02, meter.Read(40, 0.02, true));
        }

        [Fact]
        public void AReadingThatIsNoNumberLeavesTheDrawAsItWas()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);

            Assert.Equal(0.010, meter.Read(100.5, double.NaN, true));
            Assert.Equal(0.010, meter.Read(101, -1, true));
        }

        [Fact]
        public void AfterAResetTheNextReadingIsTheDraw()
        {
            var meter = new KosDrawMeter();
            meter.Read(100, 0.010, true);
            meter.Reset();

            Assert.Equal(0.02, meter.Read(100.5, 0.02, true));
        }
    }
}
