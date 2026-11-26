using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests
{
    public class RaStationIdsTests
    {
        private static RaStationIds.Home Home(string? nodeName, double? latitude = null, double? longitude = null) =>
            new RaStationIds.Home(nodeName, latitude, longitude);

        [Fact]
        public void AStationIsNamedByItsNodeName()
        {
            Assert.Equal(new[] { "DSS14", "DSS43" }, RaStationIds.Mint(new[] { Home("DSS14"), Home("DSS43") }));
        }

        [Fact]
        public void AStationWithNoNodeNameIsUnknown()
        {
            Assert.Equal(new[] { "unknown", "unknown#2" }, RaStationIds.Mint(new[] { Home(null), Home(null) }));
        }

        [Fact]
        public void SharedNamesAreToldApartByPositionHoweverTheSceneListsThem()
        {
            var south = Home("Relay", -10, 0);
            var north = Home("Relay", 10, 0);

            Assert.Equal(new[] { "Relay#2", "Relay" }, RaStationIds.Mint(new[] { north, south }));
            Assert.Equal(new[] { "Relay", "Relay#2" }, RaStationIds.Mint(new[] { south, north }));
        }

        [Fact]
        public void ASuffixNeverTakesAnIdAnotherStationHasByName()
        {
            Assert.Equal(
                new[] { "Relay", "Relay#3", "Relay#2" },
                RaStationIds.Mint(new[] { Home("Relay", 0, 0), Home("Relay", 1, 0), Home("Relay#2") }));
        }
    }
}
