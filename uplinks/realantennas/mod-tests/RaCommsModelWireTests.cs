using System.Collections.Generic;
using System.Linq;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>The input of RealAntennas' link model as <c>realantennas.commsModel</c> carries it.</summary>
public class RaCommsModelWireTests
{
    private static RaPlannedAntenna Antenna(string id, double gain = 30.0) => new RaPlannedAntenna
    {
        Id = id,
        Steerable = true,
        Band = "S",
        GainDbi = gain,
        TechLevel = 3,
        Aim = RaAimKind.SurfacePoint,
        AimBodyIndex = 1,
        AimLatitude = -0.1,
        AimLongitude = -74.5,
        AimAltitude = 70.0,
    };

    private static RaModelNode Node(string id, bool ground, params RaPlannedAntenna[] antennas) => new RaModelNode
    {
        Id = id,
        BodyIndex = 1,
        IsGroundStation = ground,
        Antennas = antennas,
    };

    private static RaOccluder Body(int index, bool star = false) => new RaOccluder
    {
        BodyIndex = index,
        RadiusMeters = 600000.0,
        TemperatureKelvin = 280.0,
        IsStar = star,
        Thermal = new RaBodyThermal { HasAtmosphere = true, AtmosphereTemperature = 280.0, SolarLuminosity = 3.1e26, StefanBoltzmann = 5.67e-8 },
    };

    [Fact]
    public void ThePayloadCarriesTheRelayMinimumTheNodesAndTheBodies()
    {
        var payload = RaCommsModelWire.Payload(new[] { Node("vessel:a", false, Antenna("1/0")) }, new[] { Body(1) }, 2);

        Assert.Equal(2.0, payload["minRelayTechLevel"]);
        Assert.Single((List<object?>)payload["nodes"]!);
        Assert.Single((List<object?>)payload["occluders"]!);
    }

    [Fact]
    public void AnAbsentRelayMinimumIsNullNotZero()
    {
        var payload = RaCommsModelWire.Payload(new RaModelNode[0], new RaOccluder[0], null);

        Assert.Null(payload["minRelayTechLevel"]);
    }

    [Fact]
    public void ANodeIsWrittenWithItsAntennasInTheKeysASaveKeepsThem()
    {
        var node = RaCommsModelWire.Node(Node("ground:KSC", true, Antenna("0")));

        Assert.Equal("ground:KSC", node["id"]);
        Assert.Equal(true, node["isGroundStation"]);
        Assert.Equal(1.0, node["bodyIndex"]);
        var antenna = (Dictionary<string, object?>)((List<object?>)node["antennas"]!)[0]!;
        Assert.Equal("SurfacePoint", antenna["aim"]);
        Assert.Equal(-74.5, antenna["aimLongitude"]);
        Assert.Equal(3.0, antenna["techLevel"]);
        Assert.Null(antenna["aimAzimuth"]);
    }

    [Fact]
    public void NodesAreWrittenInIdOrderWhateverOrderTheyAreGivenIn()
    {
        var payload = RaCommsModelWire.Payload(
            new[] { Node("vessel:b", false), Node("ground:KSC", true), Node("vessel:a", false) },
            new RaOccluder[0],
            null);

        var ids = ((List<object?>)payload["nodes"]!).Select(n => ((Dictionary<string, object?>)n!)["id"]).ToArray();
        Assert.Equal(new object[] { "ground:KSC", "vessel:a", "vessel:b" }, ids);
    }

    [Fact]
    public void ABodyKeepsItsThermalFiguresAndASunHasNone()
    {
        var withAir = RaCommsModelWire.Body(Body(1));
        var thermal = (Dictionary<string, object?>)withAir["thermal"]!;
        Assert.Equal(true, thermal["hasAtmosphere"]);
        Assert.Equal(3.1e26, thermal["solarLuminosity"]);

        var bare = RaCommsModelWire.Body(new RaOccluder { BodyIndex = 0, IsStar = true, RadiusMeters = 2.6e8, TemperatureKelvin = 5e6 });
        Assert.Null(bare["thermal"]);
        Assert.Equal(true, bare["isStar"]);
    }

    [Fact]
    public void TheSameNetworkIsTheSamePayloadAndAChangedGainIsNot()
    {
        Dictionary<string, object?> Make(double gain) =>
            RaCommsModelWire.Payload(new[] { Node("vessel:a", false, Antenna("1/0", gain)) }, new[] { Body(1) }, 2);

        Assert.True(RaPayloadSame.Equal(Make(30.0), Make(30.0)));
        Assert.False(RaPayloadSame.Equal(Make(30.0), Make(31.0)));
    }

    [Fact]
    public void ADifferentNumberOfNodesIsNotTheSamePayload()
    {
        var one = RaCommsModelWire.Payload(new[] { Node("vessel:a", false) }, new RaOccluder[0], null);
        var two = RaCommsModelWire.Payload(new[] { Node("vessel:a", false), Node("vessel:b", false) }, new RaOccluder[0], null);

        Assert.False(RaPayloadSame.Equal(one, two));
    }
}
