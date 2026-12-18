using GonogoTestFlightUplink;
using Xunit;

namespace GonogoTestFlightUplink.Tests;

public class TestFlightConfigurationNameTests
{
    [Theory]
    [InlineData("RigEngine", "liquidEngine2:RigEngine", "RigEngine")]
    [InlineData("liquidEngineMainsail-v2", "kspPartName = liquidEngineMainsail-v2:liquidEngineMainsail-v2", "liquidEngineMainsail-v2")]
    [InlineData("", "liquidEngine2:RigEngine", "RigEngine")]
    [InlineData(null, "kspPartName = liquidEngine2:liquidEngine2", "liquidEngine2")]
    [InlineData(null, "RD-180", "RD-180")]
    [InlineData("", "liquidEngine2:", null)]
    [InlineData(null, null, null)]
    public void NamesTheConfigByItsAlias_NeverByTheQuery(string? alias, string? configuration, string? expected) =>
        Assert.Equal(expected, TestFlightConfigurationName.From(alias, configuration));
}
