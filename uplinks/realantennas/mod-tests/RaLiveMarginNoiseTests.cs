using System;
using System.Collections.Generic;
using Gonogo.RealAntennasUplink;
using Xunit;
using Xunit.Abstractions;

namespace GonogoRealAntennasUplink.Tests
{
    /// <summary>
    /// The live link margin's noise against the link computation that is held to
    /// RealAntennas' own job results: a DSN S band station (125 K) and a craft
    /// with a 3000 K receiver, in low Kerbin orbit and at the Mun.
    /// </summary>
    public class RaLiveMarginNoiseTests
    {
        private const double KerbinRadius = 600_000;

        private readonly ITestOutputHelper _output;

        public RaLiveMarginNoiseTests(ITestOutputHelper output) => _output = output;

        private static readonly List<RaOccluderFacts> Bodies = new List<RaOccluderFacts>
        {
            new RaOccluderFacts(new RaD3(-13.6e9, 0, 0), 261_600_000f, 5_000_000f, true),
            new RaOccluderFacts(new RaD3(0, 0, 0), (float)KerbinRadius, 288f, false),
            new RaOccluderFacts(new RaD3(0, 12_000_000, 0), 200_000f, 270f, false),
        };

        private static RaLinkAntenna Antenna(float gain, float microwaveTemp) => new RaLinkAntenna
        {
            Band = "S",
            TxPower = 40f,
            Frequency = 2.25e9f,
            Gain = gain,
            Beamwidth = RaPrecompute.Beamwidth(gain),
            IsTracking = true,
            MicrowaveTemp = microwaveTemp,
            CodingRate = 0.5f,
            RequiredEbN0 = 1f,
            MaxSymbolRate = 1e6f,
            MinSymbolRate = 1f,
            ModulationBits = 1,
        };

        [Theory]
        // craft altitude above Kerbin, craft gain, station elevation noise figures follow from the geometry
        [InlineData("LKO", KerbinRadius + 100_000)]
        [InlineData("Mun", 11_800_000)]
        public void LiveNoise_MatchesTheLinkComputation_InBothDirections(string name, double craftHeight)
        {
            var station = new RaLinkEnd { Position = new RaD3(0, KerbinRadius + 100, 0), SurfaceNormal = new RaD3(0, 1, 0), IsGroundStation = true };
            var craft = new RaLinkEnd { Position = new RaD3(0, craftHeight, 0) };
            var dish = Antenna(40f, 125f);
            var probe = Antenna(1.5f, 3000f);

            Check(name + " downlink", craft, probe, station, dish);
            Check(name + " uplink", station, dish, craft, probe);
        }

        private void Check(string name, RaLinkEnd from, RaLinkAntenna tx, RaLinkEnd to, RaLinkAntenna rx)
        {
            var toTx = (from.Position - to.Position).AsFloat3();
            var job = RaPrecompute.Direction(from, tx, default, to, rx, default, Bodies);
            var noise = RaPrecompute.ReceiverNoiseTemperature(to, rx, toTx, from.Position, Bodies);

            var margin = RaLinkBudget.MarginAtSlowestRateDb(
                job.RxPower, noise, tx.MaxSymbolRate, tx.MinSymbolRate, rx.MaxSymbolRate, rx.MinSymbolRate, rx.RequiredEbN0)!.Value;
            var antennaOnly = RaLinkBudget.MarginAtSlowestRateDb(
                job.RxPower, rx.MicrowaveTemp, tx.MaxSymbolRate, tx.MinSymbolRate, rx.MaxSymbolRate, rx.MinSymbolRate, rx.RequiredEbN0)!.Value;

            _output.WriteLine(FormattableString.Invariant(
                $"{name}: antenna only {rx.MicrowaveTemp + 2.725:F1} K, with sky {noise + 2.725:F1} K, margin {antennaOnly:F2} dB to {margin:F2} dB"));
            Assert.Equal(job.HeadroomDb!.Value, margin, 2);
            Assert.True(antennaOnly > margin);
        }
    }
}
