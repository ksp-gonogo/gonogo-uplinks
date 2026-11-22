// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    public class KosTraceTests
    {
        [Theory]
        [InlineData("0:/lib/staging.ks", "lib/staging.ks")]
        [InlineData("Archive:/launch.ks", "launch.ks")]
        [InlineData("archive:launch.ks", "launch.ks")]
        [InlineData("1:/launch.ks", null)]
        [InlineData("flight:/launch.ks", null)]
        [InlineData("0:/", null)]
        [InlineData("launch.ks", null)]
        public void ArchivePathOf_NamesOnlyArchiveScripts(string kosPath, string? expected)
        {
            Assert.Equal(expected, KosTrace.ArchivePathOf(kosPath));
        }
    }
}
