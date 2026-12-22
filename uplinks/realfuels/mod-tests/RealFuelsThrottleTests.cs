using System;
using Xunit;

namespace GonogoRealFuelsUplink.Tests
{
    public class RealFuelsThrottleTests
    {
        private static RealFuelsThrottleRaw Raw() => new RealFuelsThrottleRaw
        {
            ResponseRate = 0.7,
            IgniteLevelMultiplier = 1.5,
            StartupMultiplier = 2,
            StartedMultiplier = 3,
            Clamp = 0.005,
            PressureFedStartupMultiplier = 5,
            PressureFed = true,
        };

        [Fact]
        public void EveryFigureIsCarriedUnderItsOwnName()
        {
            var response = RealFuelsThrottle.Build(Raw())!;

            Assert.Equal(0.7, response.ResponseRate);
            Assert.Equal(1.5, response.IgniteLevelMultiplier);
            Assert.Equal(2, response.StartupMultiplier);
            Assert.Equal(3, response.StartedMultiplier);
            Assert.Equal(0.005, response.Clamp);
            Assert.Equal(5, response.PressureFedStartupMultiplier);
            Assert.True(response.PressureFed);
            Assert.False(response.Instant);
        }

        [Fact]
        public void ARateOfAMillionOrMoreOpensAtOnce()
        {
            var raw = Raw();
            raw.ResponseRate = 1E6;

            Assert.True(RealFuelsThrottle.Build(raw)!.Instant);
        }

        [Theory]
        [InlineData(0.0)]
        [InlineData(-1.0)]
        [InlineData(double.NaN)]
        [InlineData(null)]
        public void ARateNotWorkedOutYetIsUnknownRatherThanInstant(double? rate)
        {
            var raw = Raw();
            raw.ResponseRate = rate;

            Assert.Null(RealFuelsThrottle.Build(raw));
        }

        [Fact]
        public void AMissingFigureLeavesTheWholeResponseUnknown()
        {
            Action<RealFuelsThrottleRaw>[] drops =
            {
                r => r.IgniteLevelMultiplier = null,
                r => r.StartupMultiplier = null,
                r => r.StartedMultiplier = null,
                r => r.Clamp = null,
                r => r.PressureFedStartupMultiplier = null,
                r => r.PressureFed = null,
            };
            foreach (var drop in drops)
            {
                var raw = Raw();
                drop(raw);
                Assert.Null(RealFuelsThrottle.Build(raw));
            }

            Assert.Null(RealFuelsThrottle.Build(null));
        }
    }
}
