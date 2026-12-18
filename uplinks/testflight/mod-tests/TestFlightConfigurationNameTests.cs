using GonogoTestFlightUplink;
using Xunit;

namespace GonogoTestFlightUplink.Tests;

public class TestFlightConfigurationNameTests
{
    [Theory]
    [InlineData("RigEngine", "liquidEngine2:RigEngine", "RigEngine")]
    [InlineData("", "liquidEngine2:RigEngine", "RigEngine")]
    [InlineData(null, "RD-180", "RD-180")]
    [InlineData("", "liquidEngine2:", null)]
    [InlineData(null, null, null)]
    public void NamesTheConfigByItsAlias_NeverByTheQuery(string? alias, string? configuration, string? expected) =>
        Assert.Equal(expected, TestFlightConfigurationName.From(alias, configuration, "liquidEngine2"));

    [Theory]
    [InlineData("liquidEngine2", "kspPartName = liquidEngine2:liquidEngine2")]
    [InlineData("", "kspPartName = liquidEngine2:liquidEngine2")]
    [InlineData(null, "kspPartName = liquidEngine2:liquidEngine2")]
    public void NamesNothing_WhenTheNameIsOnlyThePartsOwn(string? alias, string? configuration) =>
        Assert.Null(TestFlightConfigurationName.From(alias, configuration, "liquidEngine2"));
}
