using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// A <c>kos.run</c> is routed to the craft its CPU is aboard, which has to
    /// be known without any client holding a <c>kos.processors</c> subscription.
    /// </summary>
    public class KosCoreVesselRoutingTests
    {
        private static IEnumerable<KeyValuePair<string, string?>> Seen(string core, string? vessel) =>
            new[] { new KeyValuePair<string, string?>(core, vessel) };

        private static System.Func<string, string?> RunResolver(KosExtension ext) =>
            ext.Manifest.Namespaces.Single(n => n.Prefix == KosChannels.RunPrefix).Template.VesselIdForKey!;

        [Fact]
        public void TheMainThreadUpdateFillsTheMapWithNoProcessorsSubscription()
        {
            var ext = new KosExtension();
            var resolve = RunResolver(ext);
            Assert.Null(resolve("7"));

            ext.ObserveCoreVessels = () => Seen("7", "vessel-a");
            ext.PollRuns();

            Assert.Equal("vessel-a", resolve("7"));
        }

        [Fact]
        public void ACpuThatLeavesBetweenFramesLeavesTheMap()
        {
            var ext = new KosExtension();
            var resolve = RunResolver(ext);
            ext.ObserveCoreVessels = () => Seen("7", "vessel-a");
            ext.PollRuns();

            ext.ObserveCoreVessels = () => new List<KeyValuePair<string, string?>>();
            ext.PollRuns();

            Assert.Null(resolve("7"));
        }
    }
}
