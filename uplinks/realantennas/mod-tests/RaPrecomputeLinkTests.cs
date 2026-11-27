using System.Collections.Generic;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>The link glue around the ported physics: which pairs RealAntennas tries, and what it makes of them.</summary>
public class RaPrecomputeLinkTests
{
    private static RaLinkAntenna Antenna(string id, string band = "S", float gain = 30f, bool tracking = true) => new RaLinkAntenna
    {
        Id = id,
        Band = band,
        TxPower = 40f,
        Frequency = 2.25e9f,
        Gain = gain,
        Beamwidth = RaPrecompute.Beamwidth(gain),
        IsTracking = tracking,
        MicrowaveTemp = 290f,
        EncoderTechLevel = 3,
        CodingRate = 0.5f,
        RequiredEbN0 = 2.1f,
        MaxSymbolRate = 1.0e6f,
        MinSymbolRate = 1.0e3f,
        ModulationBits = 3,
    };

    private static RaLinkEnd End(double x, bool ground, params RaLinkAntenna[] antennas)
    {
        var end = new RaLinkEnd { Position = new RaD3(x, 0, 0), SurfaceNormal = new RaD3(1, 0, 0), IsGroundStation = ground };
        foreach (var a in antennas)
        {
            end.Antennas.Add((a, new RaD3(0, 0, 0)));
        }

        return end;
    }

    private static readonly List<RaOccluderFacts> NoBodies = new List<RaOccluderFacts>();

    [Fact]
    public void Two_tracking_dishes_in_view_link_both_ways_and_the_rate_falls_with_distance()
    {
        var near = RaPrecompute.Link(End(0, true, Antenna("g")), End(2e6, false, Antenna("v")), NoBodies);
        var far = RaPrecompute.Link(End(0, true, Antenna("g")), End(2e9, false, Antenna("v")), NoBodies);

        Assert.True(near.Connected);
        Assert.True(near.Forward.DataRate > 0f && near.Reverse.DataRate > 0f);
        Assert.True(far.Forward.DataRate < near.Forward.DataRate);
    }

    [Fact]
    public void A_body_between_the_ends_blocks_the_link()
    {
        var body = new List<RaOccluderFacts> { new RaOccluderFacts(new RaD3(1e6, 0, 0), 6e5f, 250f, false) };

        Assert.False(RaPrecompute.Link(End(0, false, Antenna("a")), End(2e6, false, Antenna("b")), body).Connected);
    }

    [Fact]
    public void Two_ground_stations_never_link_and_nor_do_antennas_on_different_bands()
    {
        Assert.False(RaPrecompute.Link(End(0, true, Antenna("a")), End(2e6, true, Antenna("b")), NoBodies).Connected);
        Assert.False(RaPrecompute.Link(End(0, false, Antenna("a", "S")), End(2e6, false, Antenna("b", "X")), NoBodies).Connected);
    }

    [Fact]
    public void A_dish_aimed_away_from_the_other_end_loses_the_link_where_a_tracking_one_keeps_it()
    {
        var aimedAway = End(0, false);
        aimedAway.Antennas.Add((Antenna("a", tracking: false), new RaD3(-1, 0, 0)));

        Assert.False(RaPrecompute.Link(aimedAway, End(2e6, false, Antenna("b")), NoBodies).Connected);
        Assert.True(RaPrecompute.Link(End(0, false, Antenna("a")), End(2e6, false, Antenna("b")), NoBodies).Connected);
    }

    [Fact]
    public void Of_several_pairings_the_one_carrying_the_most_data_is_taken()
    {
        var link = RaPrecompute.Link(End(0, true, Antenna("small", gain: 10f), Antenna("big", gain: 45f)), End(5e7, false, Antenna("v")), NoBodies);

        Assert.Equal("big", link.Forward.Tx!.Id);
        Assert.Equal("big", link.Reverse.Rx!.Id);
    }

    [Fact]
    public void The_metric_counts_the_rungs_stepped_down_from_the_best_rate()
    {
        var d = RaPrecompute.Link(End(0, true, Antenna("g")), End(4e7, false, Antenna("v")), NoBodies).Forward;

        Assert.Equal(1.0 - (double)((float)d.RateSteps / (float)(d.MaxSteps + 1)), d.Metric);
        Assert.InRange(d.Metric, 0.0, 1.0);
    }
}
