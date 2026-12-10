using System;
using Gonogo.ScansatUplink;
using Xunit;
using Good = GonogoScansatUplink.Tests.Fakes.Good;

namespace GonogoScansatUplink.Tests
{
    public class VersionGuardTests
    {
        [Fact]
        public void Probe_NullAssembly_FailsSoft()
        {
            var result = VersionGuard.Probe(null);

            Assert.False(result.IsAvailable);
            Assert.Contains("not loaded", result.Reason);
        }

        [Theory]
        [InlineData(21, 1)]
        [InlineData(22, 1)]
        public void ProbeVersion_KnownGoodMajor_IsAccepted(int major, int minor)
        {
            var result = VersionGuard.ProbeVersion(new Version(major, minor, 0, 0));

            Assert.True(result.IsAvailable, result.Reason);
        }

        [Fact]
        public void ProbeVersion_UnknownFutureMajor_IsRefused()
        {
            var result = VersionGuard.ProbeVersion(new Version(VersionGuard.MaxKnownGoodMajor + 1, 0, 0, 0));

            Assert.False(result.IsAvailable);
            Assert.Contains("outside known-good range", result.Reason);
        }

        [Fact]
        public void ProbeVersion_OlderThanKnownGood_IsRefused()
        {
            var result = VersionGuard.ProbeVersion(new Version(VersionGuard.MinKnownGoodMajor - 1, 0, 0, 0));

            Assert.False(result.IsAvailable);
        }

        [Fact]
        public void ProbeTypes_AllMembersPresent_ExpectedEnumValues_Succeeds()
        {
            var types = new[]
            {
                typeof(Good.SCANUtil), typeof(Good.SCANcontroller), typeof(Good.SCANdata), typeof(Good.SCANtype),
            };

            var result = VersionGuard.ProbeTypes(types);

            Assert.True(result.IsAvailable);
            Assert.Null(result.Reason);
        }

        [Fact]
        public void ProbeTypes_OverloadedMembers_LikeScanSat21_Succeeds()
        {
            // Regression: SCANsat 21.1's isCovered/getData each have two
            // overloads. The pre-fix RequireMethod called Type.GetMethod(name),
            // which throws AmbiguousMatchException on an overloaded method, the
            // throw bubbled up and flipped the whole uplink Unavailable against
            // the real 21.1 assembly. The guard must treat overloaded members as
            // present, not as a probe failure.
            var types = new[]
            {
                typeof(GonogoScansatUplink.Tests.Fakes.Overloaded.SCANUtil),
                typeof(GonogoScansatUplink.Tests.Fakes.Overloaded.SCANcontroller),
                typeof(GonogoScansatUplink.Tests.Fakes.Overloaded.SCANdata),
                typeof(GonogoScansatUplink.Tests.Fakes.Overloaded.SCANtype),
            };

            var result = VersionGuard.ProbeTypes(types);

            Assert.True(result.IsAvailable, result.Reason);
            Assert.Null(result.Reason);
        }

        [Fact]
        public void ProbeTypes_MissingMember_FailsSoft_DoesNotThrow()
        {
            var types = new[]
            {
                typeof(GonogoScansatUplink.Tests.Fakes.MissingMember.SCANUtil),
                typeof(GonogoScansatUplink.Tests.Fakes.MissingMember.SCANcontroller),
                typeof(GonogoScansatUplink.Tests.Fakes.MissingMember.SCANdata),
                typeof(GonogoScansatUplink.Tests.Fakes.MissingMember.SCANtype),
            };

            var result = VersionGuard.ProbeTypes(types);

            Assert.False(result.IsAvailable);
            Assert.Contains("isCovered", result.Reason);
        }

        [Fact]
        public void ProbeTypes_RenumberedEnumValue_FailsSoft()
        {
            var types = new[]
            {
                typeof(GonogoScansatUplink.Tests.Fakes.RenumberedEnum.SCANUtil),
                typeof(GonogoScansatUplink.Tests.Fakes.RenumberedEnum.SCANcontroller),
                typeof(GonogoScansatUplink.Tests.Fakes.RenumberedEnum.SCANdata),
                typeof(GonogoScansatUplink.Tests.Fakes.RenumberedEnum.SCANtype),
            };

            var result = VersionGuard.ProbeTypes(types);

            Assert.False(result.IsAvailable);
            Assert.Contains("renumbered", result.Reason);
        }

        [Fact]
        public void ProbeTypes_MissingType_FailsSoft()
        {
            var types = new[] { typeof(Good.SCANUtil) }; // controller/data/type missing

            var result = VersionGuard.ProbeTypes(types);

            Assert.False(result.IsAvailable);
        }
    }
}
