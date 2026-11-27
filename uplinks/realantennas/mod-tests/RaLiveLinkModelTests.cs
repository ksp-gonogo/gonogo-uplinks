using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.RealAntennasUplink;
using Sitrep.Contract;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

public class RaLiveLinkModelTests
{
    private const double KerbinRadius = 600_000.0;

    private sealed class Frames : IContactFrames
    {
        public Dictionary<string, Sitrep.Contract.Vector3d> Nodes = new();
        public Rotation? Turn = new Rotation(0, 0, 0, 1);

        public Sitrep.Contract.Vector3d? NodeAt(string nodeId, double ut) => Nodes.TryGetValue(nodeId, out var v) ? v : (Sitrep.Contract.Vector3d?)null;

        public Sitrep.Contract.Vector3d BodyAt(int bodyIndex, double ut) => new Sitrep.Contract.Vector3d(0, 0, 0);

        public Rotation? BodyOrientationAt(int bodyIndex, double ut) => Turn;

        public Sitrep.Contract.Vector3d? NodeVelocityAt(string nodeId, double ut) => null;
    }

    private sealed class PositionsOnly : IContactPositions
    {
        public Sitrep.Contract.Vector3d? NodeAt(string nodeId, double ut) => null;

        public Sitrep.Contract.Vector3d BodyAt(int bodyIndex, double ut) => new Sitrep.Contract.Vector3d(0, 0, 0);
    }

    private static RaPlannedAntenna Omni(string id, int tech = 3) => new RaPlannedAntenna
    {
        Id = id,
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
        TechLevel = tech,
        Aim = RaAimKind.Untargeted,
    };

    private static RaLiveLinkModel Craft(RaPlannedAntenna from, RaPlannedAntenna to, int minRelay = 0, IReadOnlyList<RaOccluder>? occluders = null) =>
        new RaLiveLinkModel(
            new[] { from },
            new[] { to },
            new RaLinkSide { NodeId = "vessel:a", BodyIndex = 1 },
            new RaLinkSide { NodeId = "vessel:b", BodyIndex = 1 },
            minRelay,
            occluders ?? new RaOccluder[0],
            _ => KerbinRadius);

    private static Sitrep.Contract.Vector3d At(double x) => new Sitrep.Contract.Vector3d(x, 0, 0);

    [Fact]
    public void A_close_pair_is_linked_with_positive_headroom_and_a_far_pair_is_not()
    {
        var model = Craft(Omni("0"), Omni("0"));
        var frames = new Frames();

        var near = model.MarginAt(0, At(7e5), At(8e5), frames);
        var far = model.MarginAt(0, At(7e5), At(1e10), frames);

        Assert.True(near > 0.0);
        Assert.True(far < 0.0);
        Assert.True(model.KnownAt(0, At(7e5), At(8e5), frames));
    }

    [Fact]
    public void The_margin_sign_is_forced_to_agree_with_whether_RealAntennas_links_the_pair()
    {
        var tx = new RaLinkAntenna { Id = "t" };
        var closes = new RaLinkOutcome(true, new RaDirection(tx, tx, 1f, 1f, 0, 0, 1, 1f, -100f, -120f, 1f), new RaDirection(tx, tx, 1f, 1f, 0, 0, 1, 1f, -100f, -120f, 1f));
        var barely = new RaLinkOutcome(true, new RaDirection(tx, tx, 1f, 1f, 0, 0, 1, 1f, -100f, -90f, 1f), new RaDirection(tx, tx, 1f, 1f, 0, 0, 1, 1f, -100f, -120f, 1f));
        var misses = new RaLinkOutcome(false, new RaDirection(tx, tx, 0f, 1f, 0, 0, 0, 0f, -100f, -120f, 1f), new RaDirection(tx, tx, 0f, 1f, 0, 0, 0, 0f, -100f, -120f, 1f));

        Assert.Equal(20.0, RaLiveLinkModel.Margin(closes), 3);
        Assert.Equal(RaLiveLinkModel.SmallestMargin, RaLiveLinkModel.Margin(barely));
        Assert.Equal(-RaLiveLinkModel.SmallestMargin, RaLiveLinkModel.Margin(misses));
    }

    [Fact]
    public void The_relay_gate_stops_two_low_level_craft_pairing()
    {
        var gated = Craft(Omni("0", 3), Omni("0", 3), minRelay: 5);
        var open = Craft(Omni("0", 3), Omni("0", 6), minRelay: 5);

        Assert.True(gated.MarginAt(0, At(7e5), At(8e5), new Frames()) < 0.0);
        Assert.True(open.MarginAt(0, At(7e5), At(8e5), new Frames()) > 0.0);
    }

    [Fact]
    public void An_aim_the_plan_cannot_place_is_not_known()
    {
        var unplaced = Omni("0");
        unplaced.Steerable = true;
        unplaced.Aim = RaAimKind.Unplaced;
        var lost = Omni("0");
        lost.Steerable = true;
        lost.Aim = RaAimKind.Vessel;
        lost.AimNodeId = "vessel:nobody";

        Assert.False(Craft(unplaced, Omni("0")).KnownAt(0, At(7e5), At(8e5), new Frames()));
        Assert.False(Craft(lost, Omni("0")).KnownAt(0, At(7e5), At(8e5), new Frames()));
    }

    [Fact]
    public void An_azimuth_aim_needs_the_providers_orientation()
    {
        var dish = Omni("0");
        dish.Steerable = true;
        dish.Aim = RaAimKind.AzimuthElevation;
        dish.AimAzimuth = 40;
        dish.AimElevation = 10;
        dish.BeamwidthDegrees = 20;
        var model = Craft(dish, Omni("0"));

        Assert.False(model.KnownAt(0, At(7e5), At(8e5), new PositionsOnly()));
        Assert.False(model.KnownAt(0, At(7e5), At(8e5), new Frames { Turn = null }));
        Assert.True(model.KnownAt(0, At(7e5), At(8e5), new Frames()));
    }

    [Fact]
    public void A_figure_that_was_not_read_is_not_known_and_not_zero()
    {
        var silent = Omni("0");
        silent.TxPowerDbm = null;

        Assert.False(Craft(silent, Omni("0")).KnownAt(0, At(7e5), At(8e5), new Frames()));
    }

    [Fact]
    public void An_encoder_tech_level_that_was_not_read_makes_the_link_not_known()
    {
        var unread = Omni("0");
        unread.EncoderTechLevel = null;

        Assert.True(Craft(Omni("0"), Omni("0")).KnownAt(0, At(7e5), At(8e5), new Frames()));
        Assert.False(Craft(unread, Omni("0")).KnownAt(0, At(7e5), At(8e5), new Frames()));
        Assert.False(Craft(Omni("0"), unread).KnownAt(0, At(7e5), At(8e5), new Frames()));
    }

    [Fact]
    public void The_frames_place_a_surface_point_and_the_pole_through_the_providers_turn()
    {
        var frames = new RaPlanFrames(new Frames(), _ => KerbinRadius);

        var point = frames.SurfacePointAt(1, 0, 0, 1000, 0)!.Value;
        var pole = frames.NorthPoleAt(1, 0)!.Value;

        Assert.Equal(KerbinRadius + 1000, point.X, 6);
        Assert.Equal(0.0, point.Y, 6);
        Assert.Equal(1.0, pole.Z, 9);
        var quarter = Math.Sqrt(0.5);
        var turned = new RaPlanFrames(new Frames { Turn = new Rotation(0, 0, quarter, quarter) }, _ => KerbinRadius).SurfacePointAt(1, 0, 0, 0, 0)!.Value;
        Assert.Equal(0.0, turned.X, 6);
        Assert.Equal(KerbinRadius, turned.Y, 6);
        Assert.Null(new RaPlanFrames(new PositionsOnly(), _ => KerbinRadius).SurfacePointAt(1, 0, 0, 0, 0));
    }

    [Fact]
    public void The_dishes_of_the_pairing_are_named()
    {
        var a = Omni("0");
        a.Steerable = true;
        a.DishId = "a#dish";
        a.BeamwidthDegrees = 180;
        var b = Omni("0");
        b.Steerable = true;
        b.DishId = "b#dish";
        b.BeamwidthDegrees = 180;

        var pair = Craft(a, b).DishesAt(0, At(7e5), At(8e5), new Frames());

        Assert.Equal("a#dish", pair.FromDish);
        Assert.Equal("b#dish", pair.ToDish);
    }


    private const string RaEarlierLayoutName = "realantennas.contactLink.v1";

    /* What an earlier build wrote for a pair's link: the antennas on each side, the relay level, whether each end is a station, and the bodies. */
    private static Dictionary<string, object?> EarlierContactLink(
        RaPlannedAntenna[] from, RaPlannedAntenna[] to, int minRelay, bool fromIsHome, bool toIsHome, RaOccluder[] occluders) =>
        new Dictionary<string, object?>
        {
            ["from"] = RaPlannedAntennaData.Of(from),
            ["to"] = RaPlannedAntennaData.Of(to),
            ["minRelayTechLevel"] = (double)minRelay,
            ["fromIsHome"] = fromIsHome,
            ["toIsHome"] = toIsHome,
            ["occluders"] = occluders
                .Select(o => (object?)new Dictionary<string, object?>
                {
                    ["bodyIndex"] = (double)o.BodyIndex,
                    ["radiusMeters"] = o.RadiusMeters,
                    ["temperatureKelvin"] = o.TemperatureKelvin,
                    ["isStar"] = o.IsStar,
                })
                .ToList(),
        };

    private static void AssertSame(object? expected, object? actual, string path)
    {
        if (expected == null)
        {
            return;
        }

        if (expected is Dictionary<string, object?> e)
        {
            var a = Assert.IsType<Dictionary<string, object?>>(actual);
            foreach (var key in e.Keys)
            {
                Assert.True(a.ContainsKey(key), path + "." + key + " was lost");
                AssertSame(e[key], a[key], path + "." + key);
            }

            return;
        }

        if (expected is List<object?> l)
        {
            var a = Assert.IsType<List<object?>>(actual);
            Assert.Equal(l.Count, a.Count);
            for (var i = 0; i < l.Count; i++)
            {
                AssertSame(l[i], a[i], path + "[" + i + "]");
            }

            return;
        }

        Assert.True(Equals(expected, actual), path + ": " + actual + ", expected " + expected);
    }

    [Fact]
    public void A_model_written_in_this_layout_reads_back_as_itself()
    {
        var dish = Omni("0");
        dish.Steerable = true;
        dish.Aim = RaAimKind.AzimuthElevation;
        dish.AimAzimuth = 40;
        dish.AimElevation = 10;
        dish.BeamwidthDegrees = 20;
        var model = new RaLiveLinkModel(
            new[] { dish },
            new[] { Omni("0") },
            new RaLinkSide { NodeId = "vessel:a", BodyIndex = 1 },
            new RaLinkSide { IsHome = true, BodyIndex = 1 },
            4,
            new[] { new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 120, IsStar = false } },
            _ => KerbinRadius);

        var written = model.Describe();
        var read = RaLiveLinkModel.From(RaLiveLinkModel.Model, written, _ => KerbinRadius);

        Assert.NotNull(read);
        AssertSame(written, read!.Describe(), "model");
    }

    [Fact]
    public void An_earlier_layout_is_read_with_nothing_it_had_lost()
    {
        var steerable = Omni("0");
        steerable.Steerable = true;
        steerable.BeamwidthRadians = 0.3;
        steerable.Aim = RaAimKind.BodyCentre;
        steerable.AimBodyIndex = 1;
        var unplaced = Omni("1");
        unplaced.Steerable = true;
        unplaced.BeamwidthRadians = 0.1;
        unplaced.Aim = RaAimKind.Unplaced;
        var data = EarlierContactLink(
            new[] { steerable, unplaced },
            new[] { Omni("0") },
            3,
            false,
            true,
            new[]
            {
                new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 120, IsStar = false },
                new RaOccluder { BodyIndex = 0, RadiusMeters = 2.6e8, TemperatureKelvin = 5e6, IsStar = true },
            });

        var read = RaLiveLinkModel.From(RaEarlierLayoutName, data, _ => KerbinRadius);

        Assert.NotNull(read);
        var now = read!.Describe();
        foreach (var key in new[] { "from", "to", "minRelayTechLevel", "occluders" })
        {
            AssertSame(data[key], now[key], key);
        }

        Assert.Equal(false, ((Dictionary<string, object?>)now["fromSide"]!)["isHome"]);
        Assert.Equal(true, ((Dictionary<string, object?>)now["toSide"]!)["isHome"]);
        var antennas = (List<object?>)now["from"]!;
        Assert.Equal(0.3 * (180.0 / Math.PI), (double)((Dictionary<string, object?>)antennas[0]!)["beamwidthDegrees"]!, 9);
        Assert.Equal(nameof(RaAimKind.Unplaced), ((Dictionary<string, object?>)antennas[1]!)["aim"]);
        Assert.Equal(RaLiveLinkModel.Model, read.ModelId);
    }

    [Fact]
    public void A_restored_earlier_layout_is_not_known_until_heard_again()
    {
        var earlier = EarlierContactLink(new[] { Omni("0") }, new[] { Omni("0") }, 0, false, false, new[] { new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 120, IsStar = false } });
        var read = RaLiveLinkModel.From(RaEarlierLayoutName, earlier, _ => KerbinRadius)!;
        var fresh = Craft(Omni("0"), Omni("0"), occluders: new[] { new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 120, IsStar = false } });

        Assert.False(read.KnownAt(0, At(7e5), At(8e5), new Frames()));
        Assert.True(fresh.KnownAt(0, At(7e5), At(8e5), new Frames()));
    }

    [Fact]
    public void A_layout_this_build_did_not_write_is_refused()
    {
        Assert.Null(RaLiveLinkModel.From("realantennas.contactLink.v9", new Dictionary<string, object?>(), _ => null));
        Assert.Null(RaLiveLinkModel.From(RaLiveLinkModel.Model, new Dictionary<string, object?>(), _ => null));
    }

    [Fact]
    public void An_airless_bodys_temperature_follows_its_distance_to_the_Sun_at_each_instant()
    {
        var thermal = new RaBodyThermal
        {
            Albedo = 0.1,
            SolarLuminosity = Math.Pow(1.36e10, 2.0) * 4.0 * Math.PI * 1360.0,
            StefanBoltzmann = 5.670373e-8,
        };
        var occluders = new[]
        {
            new RaOccluder { BodyIndex = 0, RadiusMeters = 2.6e8, TemperatureKelvin = 5800, IsStar = true, Thermal = new RaBodyThermal { IsSun = true, HasAtmosphere = true, AtmosphereTemperature = 5800 } },
            new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 0, Thermal = thermal },
        };

        var near = RaLinkInputs.Occluders(occluders, new MovingSun(1.0e10), 0)!;
        var far = RaLinkInputs.Occluders(occluders, new MovingSun(4.0e10), 0)!;

        Assert.Equal(near[1].Temp / 2.0f, far[1].Temp, 1);
        Assert.Equal(5800f, near[0].Temp);
    }

    [Fact]
    public void An_airless_body_with_no_Sun_to_measure_from_is_not_known()
    {
        var occluders = new[] { new RaOccluder { BodyIndex = 2, RadiusMeters = 2e5, TemperatureKelvin = 120, Thermal = new RaBodyThermal { SolarLuminosity = 1e26, StefanBoltzmann = 5.67e-8, Albedo = 0.1 } } };

        Assert.Null(RaLinkInputs.Occluders(occluders, new MovingSun(1e10), 0));
    }

    [Fact]
    public void A_bodys_thermal_figures_survive_the_layout()
    {
        var occluder = new RaOccluder
        {
            BodyIndex = 2,
            RadiusMeters = 2e5,
            TemperatureKelvin = 120,
            Thermal = new RaBodyThermal { Albedo = 0.3, CoreTemperatureOffset = 4, SolarLuminosity = 3.16e24, StefanBoltzmann = 5.67e-8 },
        };
        var model = new RaLiveLinkModel(
            new[] { Omni("0") }, new[] { Omni("0") }, new RaLinkSide { NodeId = "vessel:a", BodyIndex = 1 }, new RaLinkSide { NodeId = "vessel:b", BodyIndex = 1 }, 0, new[] { occluder }, _ => KerbinRadius);

        var written = model.Describe();
        var read = RaLiveLinkModel.From(RaLiveLinkModel.Model, written, _ => KerbinRadius)!;

        AssertSame(written, read.Describe(), "model");
        var thermal = (Dictionary<string, object?>)((Dictionary<string, object?>)((List<object?>)read.Describe()["occluders"]!)[0]!)["thermal"]!;
        Assert.Equal(0.3, thermal["albedo"]);
    }

    private sealed class MovingSun : IRaPlanFrames
    {
        private readonly double _distance;

        public MovingSun(double distance) => _distance = distance;

        public RaD3? NodeAt(string nodeId, double ut) => null;

        public RaD3 BodyAt(int bodyIndex, double ut) => bodyIndex == 0 ? new RaD3(0, 0, 0) : new RaD3(_distance, 0, 0);

        public RaD3? NodeVelocityAt(string nodeId, double ut) => null;

        public RaD3? SurfacePointAt(int bodyIndex, double latitude, double longitude, double altitude, double ut) => null;

        public RaD3? NorthPoleAt(int bodyIndex, double ut) => null;
    }
}
