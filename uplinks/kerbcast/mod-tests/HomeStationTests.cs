using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>Home is the station the elected claimant names, with every station offered to it under the id the roster gives it.</summary>
public class HomeStationTests
{
    private readonly Sites _sites = new Sites();
    private readonly Nearest _claimant = new Nearest();

    [Fact]
    public void HomeIsTheClaimantsAnswerWhateverTheStationsAreCalled()
    {
        _sites.Named["Crater Rim"] = "ground:Crater Rim";
        _sites.Named["Gael Space Center"] = "ground:Gael Space Center";

        var home = HomeStation.Find(_sites, _claimant, new[]
        {
            new GroundNode("Crater Rim", 1, 45.0, 10.0),
            new GroundNode("Gael Space Center", 1, 8.0, -168.0),
        });

        Assert.Equal("ground:Gael Space Center", home);
    }

    [Fact]
    public void TwoStationsOfOneNameAreToldApartByWhereTheyStand()
    {
        _sites.Near[(45.0, 10.0)] = "ground:Twin";
        _sites.Near[(8.0, -168.0)] = "ground:Twin#2";

        var home = HomeStation.Find(_sites, _claimant, new[]
        {
            new GroundNode("Twin", 1, 45.0, 10.0),
            new GroundNode("Twin", 1, 8.0, -168.0),
        });

        Assert.Equal("ground:Twin#2", home);
    }

    [Fact]
    public void AStationThatIsNotActiveIsNotOffered()
    {
        Assert.Null(HomeStation.Find(_sites, _claimant, new[] { new GroundNode("Off", 1, 8.0, -168.0) }));
    }

    [Fact]
    public void ThereIsNoHomeWithNobodyToAsk()
    {
        Assert.Null(HomeStation.Find(_sites, null, new[] { new GroundNode("KSC", 1, 8.0, -168.0) }));
        Assert.Null(HomeStation.Find(null, _claimant, Array.Empty<GroundNode>()));
    }

    /* The station by the space centre, which stands at 8, -168 here. */
    private sealed class Nearest : IHomeCommandProvider
    {
        public string ProviderId => "nearest";

        public HomeCommand Identify(IReadOnlyList<ICommandCentre> activeCentres)
        {
            var at = activeCentres.FirstOrDefault(c => c.Kind == CommandCentreKind.GroundStation && c.BodyIndex == 1 && c.Latitude == 8.0 && c.Longitude == -168.0);
            return at == null ? HomeCommand.NotIdentified : HomeCommand.Identified(at.Id);
        }
    }

    private sealed class Sites : ILensSites
    {
        public readonly Dictionary<string, string> Named = new();
        public readonly Dictionary<(double, double), string> Near = new();

        public string ProviderId => "sites";

        public string? GroundStationNamed(string nodeName) => Named.TryGetValue(nodeName, out var id) ? id : null;

        public string? GroundStationNear(int bodyIndex, double latitude, double longitude) => Near.TryGetValue((latitude, longitude), out var id) ? id : null;

        public void Bind(string scope, string site, string commandingCentre)
        {
        }

        public void Unbind(string scope, string site)
        {
        }

        public double? KnowledgeUt(string scope) => null;
    }
}
