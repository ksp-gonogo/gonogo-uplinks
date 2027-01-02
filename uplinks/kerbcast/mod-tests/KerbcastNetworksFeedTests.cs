using System;
using System.Collections.Generic;
using Gonogo.KerbcastUplink;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>What the Uplink publishes on kerbcast.networks.</summary>
public class KerbcastNetworksFeedTests
{
    private static readonly Guid Craft = Guid.Parse("11111111-1111-1111-1111-111111111111");

    private static Dictionary<string, object?> Value(string? state = "ok") => KerbcastNetworksFeed.Value(
        new[] { new NetworkCraftFact(101, Craft) },
        new[] { new NetworkFact { FlightId = 7, Members = new[] { new NetworkMemberFact { SiteKey = "KSC", State = state, OnAir = true } } } },
        Array.Empty<AwaitingCameraFact>());

    private static Dictionary<string, object?> First(object? list) => (Dictionary<string, object?>)((List<object?>)list!)[0]!;

    [Fact]
    public void ItCarriesTheCraftAndEachMember()
    {
        var value = Value();

        Assert.Equal("vessel:" + Craft, First(value["craft"])["vesselId"]);
        Assert.Equal(101L, First(value["craft"])["craftId"]);
        var network = First(value["networks"]);
        Assert.Equal(7L, network["cameraId"]);
        var member = First(network["members"]);
        Assert.Equal("KSC", member["siteKey"]);
        Assert.Null(member["craftId"]);
        Assert.Equal(true, member["onAir"]);
        Assert.Null(network["awaitedCraftId"]);
    }

    [Fact]
    public void ItNamesTheCraftANetworkIsStillWaitingToSee()
    {
        var value = KerbcastNetworksFeed.Value(
            Array.Empty<NetworkCraftFact>(),
            new[] { new NetworkFact { FlightId = 7, AwaitedCraftId = 303 } },
            Array.Empty<AwaitingCameraFact>());

        Assert.Equal(303L, First(value["networks"])["awaitedCraftId"]);
        Assert.Equal(0.0, First(value["networks"])["behindSeconds"]);
    }

    [Fact]
    public void ACameraOfARelaysOwnThatWaitsForItsTargetIsListedApartFromTheNetworks()
    {
        var value = KerbcastNetworksFeed.Value(
            Array.Empty<NetworkCraftFact>(),
            Array.Empty<NetworkFact>(),
            new[] { new AwaitingCameraFact(8, 303, 12.5) });

        Assert.Empty((List<object?>)value["networks"]!);
        var camera = First(value["awaitingCameras"]);
        Assert.Equal(8L, camera["cameraId"]);
        Assert.Equal(303L, camera["awaitedCraftId"]);
        Assert.Equal(12.5, camera["behindSeconds"]);
        Assert.Empty((List<object?>)KerbcastNetworksFeed.Empty()["awaitingCameras"]!);
    }
}
