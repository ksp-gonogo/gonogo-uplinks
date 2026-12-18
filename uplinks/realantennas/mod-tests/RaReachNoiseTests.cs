using System;
using Gonogo.RealAntennasUplink;
using Xunit;
using Xunit.Abstractions;

namespace GonogoRealAntennasUplink.Tests
{
    /// <summary>
    /// A planned reach to a ground station counts the air and planet noise the link
    /// computation counts for a station with the craft straight above it.
    /// </summary>
    public class RaReachNoiseTests
    {
        private readonly ITestOutputHelper _output;

        public RaReachNoiseTests(ITestOutputHelper output) => _output = output;

        private static readonly RaOccluderFacts Kerbin = new RaOccluderFacts(new RaD3(0, 0, 0), 600_000f, 288f, false);

        private static RaPlannedAntenna Antenna(double gain, double noise, double frequency, double txPower) => new RaPlannedAntenna
        {
            GainDbi = gain,
            TxPowerDbm = txPower,
            FrequencyHz = frequency,
            SymbolRateHz = 1e6,
            MinSymbolRateHz = 1.0,
            NoiseTemperatureKelvin = noise,
            RequiredEbN0Db = 1.0,
        };

        [Theory]
        [InlineData("S band dish station", 40.0, 125.0, 2.25e9)]
        [InlineData("X band dish station", 51.0, 12.8, 8.45e9)]
        [InlineData("L band omni station", 1.5, 290.0, 1.62e9)]
        public void TheDownlinkReachIsWhereAStationLookingUpStopsHearing(string name, double gain, double noise, double frequency)
        {
            var station = Antenna(gain, noise, frequency, 60.0);
            /* A craft that hears far better than the station does, so the downlink sets the pair's reach. */
            var craft = Antenna(30.0, 1.0, frequency, 30.0);

            var before = RaReach.BudgetReach(new[] { craft }, new[] { station }).MaxRangeMeters!.Value;
            var after = RaReach.BudgetReach(new[] { craft }, new[] { station }, toPlanet: Kerbin).MaxRangeMeters!.Value;
            _output.WriteLine(FormattableString.Invariant($"{name} down: {before:E4} m to {after:E4} m ({after / before - 1:P1})"));

            var ground = new RaLinkEnd { Position = new RaD3(0, 600_100, 0), SurfaceNormal = new RaD3(0, 1, 0), IsGroundStation = true };
            var space = new RaLinkEnd { Position = new RaD3(0, 600_100 + after, 0) };
            var job = RaPrecompute.Direction(space, Link(craft), default, ground, Link(station), default, new[] { Kerbin });

            Assert.True(after < before);
            Assert.InRange(job.HeadroomDb!.Value, -0.05, 0.05);
        }

        [Theory]
        [InlineData(125.0, 40.0, 2.25e9)]
        [InlineData(12.8, 51.0, 8.45e9)]
        public void APairKeepsTheShorterDirection(double stationNoise, double stationGain, double frequency)
        {
            var station = Antenna(stationGain, stationNoise, frequency, 60.0);
            var craft = Antenna(1.5, 3000.0, frequency, 30.0);

            var before = RaReach.BudgetReach(new[] { craft }, new[] { station }).MaxRangeMeters!.Value;
            var after = RaReach.BudgetReach(new[] { craft }, new[] { station }, toPlanet: Kerbin).MaxRangeMeters!.Value;
            var down = RaLinkBudget.MaxRangeMeters(30.0, 1.5, stationGain, frequency, stationNoise, 1.0, 1.0)!.Value;
            var up = RaLinkBudget.MaxRangeMeters(60.0, stationGain, 1.5, frequency, 3000.0, 1.0, 1.0)!.Value;
            _output.WriteLine(FormattableString.Invariant($"{stationNoise} K station, 3000 K craft: down {down:E4} m, up {up:E4} m, pair {before:E4} m to {after:E4} m"));

            Assert.True(after <= before);
        }

        private static RaLinkAntenna Link(RaPlannedAntenna a) => new RaLinkAntenna
        {
            TxPower = (float)a.TxPowerDbm!.Value,
            Frequency = (float)a.FrequencyHz!.Value,
            Gain = (float)a.GainDbi!.Value,
            Beamwidth = RaPrecompute.Beamwidth((float)a.GainDbi.Value),
            IsTracking = true,
            MicrowaveTemp = (float)a.NoiseTemperatureKelvin!.Value,
            CodingRate = 0.5f,
            RequiredEbN0 = 1f,
            MaxSymbolRate = 1e6f,
            MinSymbolRate = 1f,
            ModulationBits = 1,
        };
    }
}
