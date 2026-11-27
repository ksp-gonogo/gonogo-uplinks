using System.Collections.Generic;
using System.Text.Json;
using Gonogo.RealAntennasUplink;
using GonogoRealAntennasUplink.Tests.Fakes;
using RealAntennas;
using Sitrep.Contract;
using Sitrep.Contract.TestSupport;
using Xunit;

namespace GonogoRealAntennasUplink.Tests
{
    /// <summary>
    /// The idle draw RealAntennas charges an antenna for being on, as
    /// <c>realantennas.antennas</c> and <c>realantennas.editor.power</c> carry it.
    /// </summary>
    public class RaEditorPowerTests
    {
        private static readonly RaReflection Ra = RaReflection.ForAssembly(typeof(RealAntenna).Assembly);

        private static ModuleRealAntenna Module(float basePowerWatts, string condition = "Enabled")
        {
            var antenna = new RealAntenna();
            antenna.TechLevelInfo = new TechLevelInfo { BasePower = basePowerWatts };
            return new ModuleRealAntenna { RAAntenna = antenna, Condition = condition };
        }

        private static JsonElement Write(object? value) => WirePayload.Of(value, "realantennas.editor.power");

        [Fact]
        public void AnAntennaIdleDrawIsItsTechLevelBasePowerInUnitsOfChargeASecond()
        {
            var antenna = Module(11.7f).RAAntenna;

            Assert.Equal(0.0117, Ra.IdlePowerDrawEcPerSecond(antenna)!.Value, 6);
        }

        [Fact]
        public void AnAntennaWhoseIdleDrawCannotBeReadReadsNullNotZero()
        {
            Assert.Null(Ra.IdlePowerDrawEcPerSecond(new object()));
        }

        [Fact]
        public void TheEditorCraftsAntennasAreOneRowEachWithTheirIdleDrawAndCondition()
        {
            var el = Write(RaEditorPower.Build(Ra, new[]
            {
                new KeyValuePair<string, object?>("101", Module(11.7f)),
                new KeyValuePair<string, object?>("101", new object()),
                new KeyValuePair<string, object?>("202", Module(40f, "Disabled")),
            }));

            var rows = el.GetProperty("antennas");
            Assert.Equal(2, rows.GetArrayLength());
            Assert.Equal("101", rows[0].GetProperty("partId").GetString());
            Assert.Equal(0.0117, rows[0].GetProperty("idlePowerDrawEc").GetDouble(), 6);
            Assert.Equal("Enabled", rows[0].GetProperty("condition").GetString());
            Assert.Equal("202", rows[1].GetProperty("partId").GetString());
            Assert.Equal(0.04, rows[1].GetProperty("idlePowerDrawEc").GetDouble(), 6);
            Assert.Equal("Disabled", rows[1].GetProperty("condition").GetString());
        }

        [Fact]
        public void ACraftWithNoAntennaIsAnEmptyListNotAWithdrawal()
        {
            var el = Write(RaEditorPower.Build(Ra, new[] { new KeyValuePair<string, object?>("1", new object()) }));

            Assert.Equal(JsonValueKind.Array, el.GetProperty("antennas").ValueKind);
            Assert.Equal(0, el.GetProperty("antennas").GetArrayLength());
        }

        [Fact]
        public void LeavingTheEditorWithdrawsTheRowsWithANullList()
        {
            Assert.Equal(JsonValueKind.Null, Write(RaEditorPower.Withdrawn()).GetProperty("antennas").ValueKind);
        }

        [Fact]
        public void TheFlightAntennaChannelCarriesTheIdleDrawBesideTheTransmitDraw()
        {
            var el = WirePayload.Of(
                RaWire.Antennas(new[]
                {
                    new RealAntennasAntennaState { AntennaId = "4021/0", PowerDrawEc = 0.5, IdlePowerDrawEc = 0.0117, Meta = new PayloadMeta() },
                    new RealAntennasAntennaState { AntennaId = "4021/1", Meta = new PayloadMeta() },
                }),
                "realantennas.antennas");

            Assert.Equal(0.0117, el[0].GetProperty("idlePowerDrawEc").GetDouble(), 6);
            Assert.Equal(JsonValueKind.Null, el[1].GetProperty("idlePowerDrawEc").ValueKind);
        }
    }
}
