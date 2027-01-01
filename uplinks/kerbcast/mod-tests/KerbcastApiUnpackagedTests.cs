using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>The members of a newer Kerbcast.API, found by name on stand-ins for its types.</summary>
public class KerbcastApiUnpackagedTests
{
    private sealed class NewerShownTime
    {
        public string? SiteKey { get; set; }
        public double SiteUntilUt { get; set; } = double.NaN;
    }

    private sealed class NewerFeed
    {
        public uint ChosenPersistentId { get; set; }
    }

    private sealed class HalfShownTime
    {
        public string? SiteKey { get; set; }
    }

    [Fact]
    public void A_kerbcast_with_the_members_has_them_set_and_read()
    {
        var members = new KerbcastApiUnpackaged(typeof(NewerShownTime), typeof(NewerFeed));
        var shown = new NewerShownTime();

        members.SetSite!(shown, "vessel:2", 1234.5);

        Assert.Equal("vessel:2", shown.SiteKey);
        Assert.Equal(1234.5, shown.SiteUntilUt);
        Assert.Equal(42u, members.ChosenCraft!(new NewerFeed { ChosenPersistentId = 42 }));
    }

    [Fact]
    public void A_kerbcast_without_them_offers_neither()
    {
        var members = new KerbcastApiUnpackaged(typeof(HalfShownTime), typeof(HalfShownTime));

        Assert.Null(members.SetSite);
        Assert.Null(members.ChosenCraft);
    }

    [Fact]
    public void The_package_this_is_built_against_has_neither_so_this_class_is_still_needed()
    {
        Assert.Null(typeof(ShownTime).GetProperty("SiteKey"));
        Assert.Null(KerbcastApiUnpackaged.Loaded.SetSite);
    }
}
