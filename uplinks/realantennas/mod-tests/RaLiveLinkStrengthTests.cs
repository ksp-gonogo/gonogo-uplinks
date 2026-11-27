using System;
using System.Collections.Generic;
using Gonogo.RealAntennasUplink;
using Sitrep.Contract;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

public class RaLiveLinkStrengthTests
{
    private sealed class Frames : IContactFrames
    {
        public Sitrep.Contract.Vector3d? NodeAt(string nodeId, double ut) => null;

        public Sitrep.Contract.Vector3d BodyAt(int bodyIndex, double ut) => new Sitrep.Contract.Vector3d(0, 0, 0);

        public Rotation? BodyOrientationAt(int bodyIndex, double ut) => new Rotation(0, 0, 0, 1);

        public Sitrep.Contract.Vector3d? NodeVelocityAt(string nodeId, double ut) => null;
    }

    private static RaPlannedAntenna Omni() => new RaPlannedAntenna
    {
        Id = "0",
        Steerable = false,
        Band = "S",
        TxPowerDbm = 30,
        GainDbi = 3,
        FrequencyHz = 2.2e9,
        SymbolRateHz = 1e5,
        MinSymbolRateHz = 1e3,
        ModulationBits = 2,
        CodingRate = 0.5,
        RequiredEbN0Db = 5,
        EncoderRequiredEbN0Db = 5,
        EncoderTechLevel = 1,
        NoiseTemperatureKelvin = 290,
        TechLevel = 3,
        Aim = RaAimKind.Untargeted,
        BeamwidthDegrees = 120,
    };

    private static RaLiveLinkStrength Strength(RaPlannedAntenna from) => new RaLiveLinkStrength(
        new[] { from },
        new[] { Omni() },
        new RaLinkSide { NodeId = "vessel:a", BodyIndex = 1 },
        new RaLinkSide { NodeId = "vessel:b", BodyIndex = 1 },
        0,
        new RaOccluder[0],
        _ => 600_000.0);

    private static ContactHopGeometry Geometry(double separation) =>
        new ContactHopGeometry(new Sitrep.Contract.Vector3d(7e5, 0, 0), new Sitrep.Contract.Vector3d(7e5 + separation, 0, 0), new Frames());

    [Fact]
    public void A_linked_hop_has_a_strength_between_nothing_and_full_and_the_hops_facts()
    {
        var facts = Strength(Omni()).FactsAt(0, 1e5, Geometry(1e5));

        Assert.InRange(facts.HopStrength, 0.0, 1.0);
        Assert.True(facts.HopStrength > 0.0);
        var bag = Assert.IsType<Dictionary<string, object?>>(Assert.IsType<Dictionary<string, object?>>(facts.Extensions)["realantennas"]);
        Assert.Equal("S", bag["band"]);
        Assert.True((double)bag["reverseBitsPerSec"]! > 0.0);
    }

    [Fact]
    public void A_hop_too_far_to_close_has_strength_nothing_and_no_facts()
    {
        var facts = Strength(Omni()).FactsAt(0, 1e10, Geometry(1e10));

        Assert.Equal(0.0, facts.HopStrength);
        Assert.Null(facts.Extensions);
    }

    [Fact]
    public void A_separation_alone_gives_no_strength_rather_than_a_made_up_one()
    {
        Assert.True(double.IsNaN(Strength(Omni()).FactsAt(0, 1e5).HopStrength));
    }

    [Fact]
    public void An_aim_the_plan_cannot_place_gives_no_strength()
    {
        var unplaced = Omni();
        unplaced.Steerable = true;
        unplaced.Aim = RaAimKind.Unplaced;

        Assert.True(double.IsNaN(Strength(unplaced).FactsAt(0, 1e5, Geometry(1e5)).HopStrength));
    }

    [Fact]
    public void A_strength_written_in_this_layout_reads_back_as_itself()
    {
        var written = Strength(Omni()).Describe();

        var read = RaLiveLinkStrength.From(RaLiveLinkStrength.Model, written, _ => 600_000.0);

        Assert.NotNull(read);
        Assert.Equal(Strength(Omni()).FactsAt(0, 1e5, Geometry(1e5)).HopStrength, read!.FactsAt(0, 1e5, Geometry(1e5)).HopStrength);
        Assert.Equal(false, read.Describe()["bodiesNotCaptured"]);
    }

    [Fact]
    public void An_earlier_layout_keeps_its_antennas_and_has_no_strength_until_heard_again()
    {
        var earlier = new Dictionary<string, object?> { ["from"] = RaPlannedAntennaData.Of(new[] { Omni() }), ["to"] = RaPlannedAntennaData.Of(new[] { Omni() }) };

        var read = RaLiveLinkStrength.From("realantennas.linkStrength.v1", earlier, _ => 600_000.0);

        Assert.NotNull(read);
        Assert.True(double.IsNaN(read!.FactsAt(0, 1e5, Geometry(1e5)).HopStrength));
        var now = read.Describe();
        var antennas = Assert.IsType<List<object?>>(now["from"]);
        Assert.Single(antennas);
        Assert.Equal(true, now["bodiesNotCaptured"]);
        Assert.Equal(180.0 * 0 + 120.0, Assert.IsType<double>(((Dictionary<string, object?>)antennas[0]!)["beamwidthDegrees"]));
    }

    [Fact]
    public void A_layout_this_build_did_not_write_is_refused()
    {
        Assert.Null(RaLiveLinkStrength.From("realantennas.linkStrength.v9", new Dictionary<string, object?>(), _ => null));
    }
}
