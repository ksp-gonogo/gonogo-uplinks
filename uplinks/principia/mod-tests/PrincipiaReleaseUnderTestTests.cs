using System;
using System.Linq;
using System.Text;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// The Principia release named in <c>GONOGO_RELEASE_UNDER_TEST</c>, which
    /// <c>uplink-tools deps bump</c> sets to the tag it moves to, is a build the Uplink reads and
    /// writes. Principia is recognised by its exact build name, so a release on neither list goes
    /// dark in game and fails here instead. Without the switch there is no release to check.
    /// </summary>
    public class PrincipiaReleaseUnderTestTests
    {
        private static string? ReleaseUnderTest =>
            Environment.GetEnvironmentVariable("GONOGO_RELEASE_UNDER_TEST")?.Normalize(NormalizationForm.FormC);

        /* A build name is its tag followed by git describe's "-<count>-g<sha>", so the tag is
         * matched as a prefix ending at a dash. */
        private static bool Names(string[] builds, string tag) =>
            builds.Any(build => build.Normalize(NormalizationForm.FormC).StartsWith(tag + "-", StringComparison.Ordinal));

        [Fact]
        public void Plan_and_analysis_read_the_release_under_test()
        {
            var tag = ReleaseUnderTest;
            if (string.IsNullOrEmpty(tag)) return;

            var read = PrincipiaSession.ComparedPluginVersions.Append(PrincipiaSession.AnalysedPluginVersion).ToArray();
            Assert.True(
                Names(read, tag),
                $"Principia {tag} is not a build plan and analysis read: it is on neither "
                + "PrincipiaSession.AnalysedPluginVersion nor ComparedPluginVersions, so they go dark against it.");
        }

        [Fact]
        public void Burns_write_to_the_release_under_test()
        {
            var tag = ReleaseUnderTest;
            if (string.IsNullOrEmpty(tag)) return;

            Assert.True(
                Names(PrincipiaWriteAuthority.WriteAnalysedPluginVersions, tag),
                $"Principia {tag} is not on PrincipiaWriteAuthority.WriteAnalysedPluginVersions, so writes to it are refused.");
        }
    }
}
