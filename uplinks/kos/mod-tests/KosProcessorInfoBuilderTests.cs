using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// The <c>kos.processors</c> wire mapping. The wire shape is asserted
    /// directly on the Builder's Dictionary output rather than round-tripped
    /// through <c>JsonWriter</c>, since JsonWriter has no hardcoded case for
    /// the raw POCO.
    /// </summary>
    public class KosProcessorInfoBuilderTests
    {
        [Fact]
        public void MapsEveryValueOntoItsContractKey()
        {
            var entry = KosProcessorInfoBuilder.Build(
                coreId: 7, tag: "mainframe", hasBooted: true,
                bootFilePath: "0:/boot/startup.ks", processorMode: "READY",
                partName: "Probe Core");

            Assert.Equal(7, entry["coreId"]);
            Assert.Equal("mainframe", entry["tag"]);
            Assert.Equal(true, entry["hasBooted"]);
            Assert.Equal("0:/boot/startup.ks", entry["bootFilePath"]);
            Assert.Equal("READY", entry["processorMode"]);
            Assert.Equal("Probe Core", entry["partName"]);
        }

        [Fact]
        public void NullTagBootFilePathAndPartName_TravelAsJsonNull_NotEmptyString()
        {
            var entry = KosProcessorInfoBuilder.Build(
                coreId: 1, tag: null, hasBooted: false, bootFilePath: null,
                processorMode: "OFF", partName: null);

            Assert.Null(entry["tag"]);
            Assert.Null(entry["bootFilePath"]);
            Assert.Null(entry["partName"]);
        }

        [Fact]
        public void LaunchOutcomesTravelAsLists_EmptyWhenNoneAreGiven()
        {
            var none = KosProcessorInfoBuilder.Build(1, "a", true, null, "READY", null);
            Assert.Equal(new string[0], none["noRoomAtLaunch"]);
            Assert.Equal(new string[0], none["missingAtLaunch"]);
            Assert.Equal(new string[0], none["failedAtLaunch"]);

            var some = KosProcessorInfoBuilder.Build(1, "a", true, null, "READY", null, new[] { "big.ks" }, new[] { "gone.ks" }, new[] { "bad.ks" });
            Assert.Equal(new[] { "big.ks" }, some["noRoomAtLaunch"]);
            Assert.Equal(new[] { "gone.ks" }, some["missingAtLaunch"]);
            Assert.Equal(new[] { "bad.ks" }, some["failedAtLaunch"]);
        }

        [Fact]
        public void EmitsExactlyTheContractsFieldSet()
        {
            var entry = KosProcessorInfoBuilder.Build(1, "a", true, null, "READY", "Probe Core");

            var expected = new[] { "coreId", "tag", "hasBooted", "bootFilePath", "processorMode", "partName", "noRoomAtLaunch", "missingAtLaunch", "failedAtLaunch" };
            Assert.Equal(expected.Length, entry.Count);
            foreach (var key in expected)
            {
                Assert.True(entry.ContainsKey(key), $"missing wire key: {key}");
            }
        }
    }
}
