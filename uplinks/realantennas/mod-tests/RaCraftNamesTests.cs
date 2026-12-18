using Gonogo.RealAntennasUplink;
using RealAntennas.Targeting;
using Xunit;

public class RaCraftNamesTests
{
    [Theory]
    [InlineData("#autoLOC_501232", "Kerbal X")]
    [InlineData("#autoLOC_missing", "#autoLOC_missing")]
    [InlineData("Sputnik", "Sputnik")]
    public void A_craft_target_is_labelled_as_the_player_reads_it(string stored, string shown)
    {
        RaCraftNames.Localize = tag => tag == "#autoLOC_501232" ? "Kerbal X" : tag;
        try
        {
            Assert.Equal(shown, RaCraftNames.Label(new AntennaTargetVessel { vesselName = stored }));
        }
        finally
        {
            RaCraftNames.Localize = null;
        }
    }
}
