using Gonogo.MechJebUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoMechJebUplink.Tests
{
    public class MechJebNodeGuardTests
    {
        [Theory]
        [InlineData(0)]
        [InlineData(null)]
        public void Refuse_NoNode_IsNotFound(int? nodeCount)
        {
            var refusal = MechJebNodeGuard.Refuse(nodeCount);

            Assert.NotNull(refusal);
            Assert.Equal(CommandErrorCode.NotFound, refusal!.ErrorCode);
        }

        [Fact]
        public void Refuse_WithANode_Passes()
        {
            Assert.Null(MechJebNodeGuard.Refuse(1));
        }
    }
}
