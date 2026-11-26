using System;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    /// <summary>
    /// An experiment's running state is Kerbalism's private <c>expState</c>, which
    /// <c>Member</c> cannot see (it reads public members only); the public <c>State</c>
    /// property returns it. Read with nothing, every experiment has no known state, so
    /// its charge draw, and through it the charge every other device shares, is not
    /// known. Read as source, because the reader takes live part modules.
    /// </summary>
    public class ExperimentStateIsReadTests
    {
        [Fact]
        public void the_state_is_read_through_kerbalism_s_public_property()
        {
            var source = UplinkSource.Read("KerbalismReflection.cs");
            Assert.Contains("State = MemberEnumName(pm, \"State\"),", source);
            Assert.DoesNotContain("Member(pm, \"expState\")", source);
        }
    }
}
