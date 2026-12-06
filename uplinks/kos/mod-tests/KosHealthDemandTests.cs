using System.Collections.Generic;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests;

/// <summary>
/// <c>system.uplinks</c> can be the first or only thing a client asks for, and
/// the <c>kos.processors</c> capture runs only while that Topic is subscribed,
/// so the health line has to follow the per-frame look at the CPUs.
/// </summary>
public class KosHealthDemandTests
{
    private static KosExtension Observing(List<KeyValuePair<string, string?>> cpus) =>
        new KosExtension(new MainThreadDispatcher(), _ => { }) { ObserveCoreVessels = () => cpus };

    private static KeyValuePair<string, string?> Cpu(string coreId) => new(coreId, "vessel-a");

    [Fact]
    public void CountsTheCpus_WhenNobodyHasSubscribedTheProcessorList()
    {
        var extension = Observing(new List<KeyValuePair<string, string?>> { Cpu("1") });

        extension.PollRuns();

        Assert.Equal("1 CPU", extension.Health().Detail);
    }

    [Fact]
    public void FollowsTheCpusAsTheyComeAndGo()
    {
        var cpus = new List<KeyValuePair<string, string?>> { Cpu("1"), Cpu("2") };
        var extension = Observing(cpus);
        extension.PollRuns();
        Assert.Equal("2 CPUs", extension.Health().Detail);

        cpus.Clear();
        extension.PollRuns();

        Assert.Equal("idle, no kOS CPU on the active vessel", extension.Health().Detail);
    }
}
