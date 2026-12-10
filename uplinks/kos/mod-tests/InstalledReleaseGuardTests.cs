using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// The release in the GameData this suite was built against, run through the Uplink's own
    /// version guard: a release the guard would refuse fails here rather than on a player's game.
    /// </summary>
    public class InstalledReleaseGuardTests
    {
        [Fact]
        public void The_kOS_in_GameData_passes_the_version_guard()
        {
            var release = InstalledRelease.Open("kOS/Plugins/kOS.dll", "kOS/Plugins/kOS.Safe.dll");
            if (release == null) return;

            var result = KosVersionGuard.Probe(release[0], release[1]);

            Assert.True(
                result.IsAvailable,
                $"The Uplink would refuse kOS {release[0].GetName().Version}: {result.Reason}");
        }
    }
}
