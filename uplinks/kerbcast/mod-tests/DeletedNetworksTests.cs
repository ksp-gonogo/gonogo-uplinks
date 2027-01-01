using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>Which networks count as deleted with their picture still playing.</summary>
public class DeletedNetworksTests
{
    private const uint Id = 7;
    private readonly TruthfulKerbcast _kc = new TruthfulKerbcast();
    private readonly DeletedNetworks _deleted = new DeletedNetworks();

    private bool Read(bool saved, int tenure = 1, bool network = true)
    {
        _kc.Command.AddFeed(new CommandFeed { FlightId = Id, SiteKey = "vessel:1", SiteKind = SiteKind.Vessel, Network = network, Saved = saved });
        _deleted.Read(_kc, tenure);
        return _deleted.Has(Id);
    }

    [Fact]
    public void A_saved_network_that_stops_being_saved_is_deleted_until_its_feed_ends()
    {
        Assert.False(Read(saved: true));
        Assert.True(Read(saved: false));
        Assert.True(Read(saved: false));

        _kc.Command.RemoveFeed(Id);
        _deleted.Read(_kc, 1);
        Assert.False(_deleted.Has(Id));
        Assert.False(Read(saved: false));
    }

    [Fact]
    public void A_network_that_was_never_saved_is_not_deleted() => Assert.False(Read(saved: false) || Read(saved: false));

    [Fact]
    public void A_network_saved_again_is_not_deleted()
    {
        Read(saved: true);
        Read(saved: false);
        Assert.False(Read(saved: true));
    }

    [Fact]
    public void A_new_lock_or_a_load_forgets_what_was_deleted()
    {
        Read(saved: true);
        Assert.False(Read(saved: false, tenure: 2));

        Read(saved: true, tenure: 2);
        _deleted.Forget();
        Assert.False(Read(saved: false, tenure: 2));
    }
}
