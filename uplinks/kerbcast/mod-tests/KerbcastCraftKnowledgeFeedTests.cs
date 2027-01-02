using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>What the Uplink publishes on kerbcast.craftKnowledge.</summary>
public class KerbcastCraftKnowledgeFeedTests
{
    private const string Ksc = "ground:KSC";

    private static CraftKnowledgeFact Fact(uint pid, CraftKnowledgeState state, double? ut) =>
        new CraftKnowledgeFact(Ksc, pid, state, ut);

    private static List<object> Sent(params CraftKnowledgeFact[] facts)
    {
        var host = new HostChannel { Read = true };
        new KerbcastCraftKnowledgeFeed(host).Offer(facts, 1000.0);
        return host.Shown!;
    }

    [Fact]
    public void AnEntryNamesTheCentreTheCraftTheStateAndWhenItWasLastKnown()
    {
        var entries = Sent(new[] { Fact(7, CraftKnowledgeState.Modelled, 40.0) });

        var entry = Assert.IsType<Dictionary<string, object?>>(Assert.Single(entries));
        Assert.Equal(Ksc, entry["centre"]);
        Assert.Equal(7L, entry["craftId"]);
        Assert.Equal("modelled", entry["knowledge"]);
        Assert.Equal(40.0, entry["lastKnownUt"]);
    }

    [Theory]
    [InlineData(CraftKnowledgeState.Heard, "heard")]
    [InlineData(CraftKnowledgeState.Seen, "seen")]
    [InlineData(CraftKnowledgeState.Modelled, "modelled")]
    [InlineData(CraftKnowledgeState.Held, "held")]
    public void EachWayOfKnowingHasItsOwnWord(CraftKnowledgeState state, string word)
    {
        var entries = Sent(new[] { Fact(7, state, 1.0) });

        Assert.Equal(word, ((Dictionary<string, object?>)entries.Single())["knowledge"]);
    }

    [Fact]
    public void ACraftTheCentreKnowsNothingOfHasNoEntry()
    {
        var entries = Sent(new[] { Fact(7, CraftKnowledgeState.Unknown, null) });

        Assert.Empty(entries);
    }

    [Fact]
    public void AScreenOpenedWhileNothingChangesIsToldWhatIsKnown()
    {
        var host = new HostChannel();
        var feed = new KerbcastCraftKnowledgeFeed(host);
        var facts = new[] { Fact(7, CraftKnowledgeState.Held, 5.0) };
        feed.Offer(facts, 1000.0);

        host.Read = true;
        feed.Offer(facts, 1001.0);

        Assert.Single(host.Shown!);
    }

    [Fact]
    public void KnowingNothingAfterKnowingSomethingIsSentAsAnEmptyList()
    {
        var host = new HostChannel { Read = true };
        var feed = new KerbcastCraftKnowledgeFeed(host);
        feed.Offer(new[] { Fact(7, CraftKnowledgeState.Heard, 5.0) }, 1000.0);

        feed.Offer(new List<CraftKnowledgeFact>(), 1001.0);

        Assert.Empty(host.Shown!);
    }
}
