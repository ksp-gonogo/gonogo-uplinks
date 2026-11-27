using System.Collections.Generic;
using System.Linq;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

public class RaPlanWireTests
{
    private static RaPlannedAntenna Antenna() => new RaPlannedAntenna
    {
        Id = "12/0",
        Steerable = true,
        Band = "S",
        FrequencyHz = 2.2e9,
        TxPowerDbm = 40,
        GainDbi = 30,
        BeamwidthDegrees = 5.5,
        SymbolRateHz = 1e6,
        MinSymbolRateHz = 1e3,
        ModulationBits = 4,
        TechLevel = 5,
        EncoderName = "Turbo",
        EncoderTechLevel = 4,
        CodingRate = 0.5,
        EncoderRequiredEbN0Db = 1.5,
        RequiredEbN0Db = 9.9,
        NoiseTemperatureKelvin = 290,
        PowerDrawEc = 2.5,
    };

    [Fact]
    public void A_row_carries_every_figure_the_link_computation_reads()
    {
        var row = RaPlanWire.Row(Antenna(), "12");

        Assert.Equal("12/0", row["antennaId"]);
        Assert.Equal("12", row["partId"]);
        Assert.Equal(2.2e9, row["frequency"]);
        Assert.Equal(1e6, row["symbolRate"]);
        Assert.Equal(1e3, row["minSymbolRate"]);
        Assert.Equal(4, row["modulationBits"]);
        Assert.Equal("Turbo", row["encoderName"]);
        Assert.Equal(1.5, row["encoderRequiredEbN0"]);
        Assert.Equal(290.0, row["microwaveTemperature"]);
        Assert.Equal(5.5, row["beamwidth"]);
    }

    [Fact]
    public void A_figure_that_was_not_read_is_null_and_never_zero()
    {
        var silent = new RaPlannedAntenna { Id = "0" };

        var row = RaPlanWire.Row(silent, null);

        foreach (var key in new[] { "partId", "band", "frequency", "txPowerDbm", "gain", "beamwidth", "symbolRate", "minSymbolRate", "modulationBits", "encoderName", "codingRate", "encoderRequiredEbN0", "microwaveTemperature" })
        {
            Assert.Null(row[key]);
        }
    }

    [Fact]
    public void An_encoder_without_its_own_energy_figure_falls_back_to_the_antennas()
    {
        var a = Antenna();
        a.EncoderRequiredEbN0Db = null;

        Assert.Equal(9.9, RaPlanWire.Row(a, null)["encoderRequiredEbN0"]);
    }

    [Fact]
    public void A_craft_and_its_withdrawal_and_the_stations_have_the_shapes_their_Topics_declare()
    {
        var craft = RaPlanWire.Antennas(new[] { new KeyValuePair<string?, RaPlannedAntenna>("12", Antenna()) });
        var rows = Assert.IsType<List<object?>>(craft["antennas"]);
        Assert.Single(rows);
        Assert.Null(RaPlanWire.Withdrawn()["antennas"]);

        var stations = RaPlanWire.Stations(new[] { RaPlanWire.Station("ground:KSC", "KSC", "Kerbin", new[] { Antenna() }) });
        var station = Assert.IsType<Dictionary<string, object?>>(Assert.Single(Assert.IsType<List<object?>>(stations["stations"])));
        Assert.Equal("ground:KSC", station["id"]);
        Assert.Equal("Kerbin", station["bodyName"]);
        Assert.Equal(1, Assert.IsType<List<object?>>(station["antennas"]).Count);
        Assert.Null(((Dictionary<string, object?>)Assert.IsType<List<object?>>(station["antennas"])[0]!)["partId"]);
    }

    [Fact]
    public void A_rows_keys_are_exactly_the_contracts_properties_in_camel_case()
    {
        var declared = typeof(RealAntennasPlanAntenna).GetProperties()
            .Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name.Substring(1))
            .OrderBy(n => n)
            .ToArray();

        var written = RaPlanWire.Row(Antenna(), "12").Keys.OrderBy(n => n).ToArray();

        Assert.Equal(declared, written);
    }

    [Fact]
    public void A_stations_keys_are_exactly_the_contracts_properties_in_camel_case()
    {
        var declared = typeof(RealAntennasStationFigures).GetProperties()
            .Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name.Substring(1))
            .OrderBy(n => n)
            .ToArray();

        var written = RaPlanWire.Station("ground:KSC", "KSC", "Kerbin", new RaPlannedAntenna[0]).Keys.OrderBy(n => n).ToArray();

        Assert.Equal(declared, written);
    }
}
