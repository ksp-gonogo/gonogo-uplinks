using System.Collections.Generic;
using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>Shape-tests the pure scanner-row builder behind <c>scansat.editor.scanners</c> and <c>scansat.vessel.scanners</c>.</summary>
    public class ScanScannersTests
    {
        [Fact]
        public void RowEmitsTheExactWireKeys()
        {
            var row = ScanScanners.Row("42", "SAR Altimetry Sensor", 10, 4, 250000, 1000000, 500000, false, 1.5, true);

            Assert.Equal("42", row["partId"]);
            Assert.Equal("SAR Altimetry Sensor", row["partTitle"]);
            Assert.Equal(10, row["types"]);
            Assert.Equal(4d, row["fov"]);
            Assert.Equal(250000d, row["minAlt"]);
            Assert.Equal(1000000d, row["maxAlt"]);
            Assert.Equal(500000d, row["bestAlt"]);
            Assert.Equal(false, row["requireLight"]);
            Assert.Equal(1.5, row["rate"]);
            Assert.Equal(true, row["scanning"]);
        }

        [Fact]
        public void LitIsNullByDefaultAndCarriesTheCraftLightWhenGiven()
        {
            Assert.Null(ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, false, 1, false)["lit"]);
            Assert.Equal(true, ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, true, 1, true, true)["lit"]);
            Assert.Equal(false, ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, true, 1, true, false)["lit"]);
        }

        [Fact]
        public void LabelsCarryTheGamesOwnWordsForTheScannersActionsAndEvents()
        {
            var row = ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, false, 1, false, null,
                "Start Scan: RADAR", "Stop Scan: RADAR", "Toggle Scan: RADAR", "Start Scan: RADAR", "Stop Scan: RADAR");

            Assert.Equal("Start Scan: RADAR", row["startAction"]);
            Assert.Equal("Stop Scan: RADAR", row["stopAction"]);
            Assert.Equal("Toggle Scan: RADAR", row["toggleAction"]);
            Assert.Equal("Start Scan: RADAR", row["startEvent"]);
            Assert.Equal("Stop Scan: RADAR", row["stopEvent"]);
            Assert.Null(ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, false, 1, false)["startAction"]);
        }

        [Fact]
        public void RateStaysNullWhenThePartDeclaresNoCharge()
        {
            var row = ScanScanners.Row("1", "Scanner", 1, 3, 5000, 250000, 70000, false, null, false);

            Assert.Null(row["rate"]);
        }

        [Fact]
        public void BuildWrapsTheRowsInScanners()
        {
            var rows = new List<Dictionary<string, object?>> { ScanScanners.Row("1", "A", 1, 1, 1, 2, 1, false, 1, false) };

            var payload = ScanScanners.Build(rows, false, 600000);

            Assert.Single((List<Dictionary<string, object?>>)payload["scanners"]!);
            Assert.Equal(false, payload["daylightCheck"]);
            Assert.Equal(600000d, payload["homeRadius"]);
        }

        [Fact]
        public void ChargeRateReadsTheElectricChargeInputAndNothingElse()
        {
            var inputs = new List<KeyValuePair<string, double>>
            {
                new KeyValuePair<string, double>("LiquidFuel", 9),
                new KeyValuePair<string, double>("ElectricCharge", 1),
            };

            Assert.Equal(1d, ScanScanners.ChargeRate(inputs));
            Assert.Null(ScanScanners.ChargeRate(new List<KeyValuePair<string, double>>()));
        }

        [Theory]
        [InlineData(false, true, true)]
        [InlineData(true, true, true)]
        [InlineData(true, false, true)]
        [InlineData(false, false, false)]
        public void Leaving_the_scene_withdraws_the_topic_once(bool wasLive, bool hasPayload, bool published) =>
            Assert.Equal(published, ScanScanners.ShouldPublish(wasLive, hasPayload));
    }
}
