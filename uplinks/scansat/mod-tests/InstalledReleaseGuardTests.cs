using Gonogo.ScansatUplink;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>
    /// The release in the GameData this suite was built against, run through the Uplink's own
    /// version guard: a release the guard would refuse fails here rather than on a player's game.
    /// </summary>
    public class InstalledReleaseGuardTests
    {
        [Fact]
        public void The_SCANsat_in_GameData_passes_the_version_guard()
        {
            var release = InstalledRelease.Open("SCANsat/Plugins/SCANsat.dll");
            if (release == null) return;

            var result = VersionGuard.Probe(release[0]);

            Assert.True(
                result.IsAvailable,
                $"The Uplink would refuse SCANsat {release[0].GetName().Version}: {result.Reason}");
        }
    }
}
