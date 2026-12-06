using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroWithdrawalTests
    {
        [Fact]
        public void Leaving_the_editor_after_a_publish_owes_one_withdrawal()
        {
            var w = new AeroWithdrawal();
            w.Published();
            Assert.False(w.Take(inScene: true));
            Assert.True(w.Take(inScene: false));
        }

        [Fact]
        public void A_second_source_noticing_the_same_exit_owes_nothing()
        {
            var w = new AeroWithdrawal();
            w.Published();
            Assert.True(w.Take(inScene: false));
            Assert.False(w.Take(inScene: false));
        }

        [Fact]
        public void Nothing_published_owes_nothing()
        {
            Assert.False(new AeroWithdrawal().Take(inScene: false));
        }

        [Fact]
        public void A_publish_after_a_withdrawal_owes_another()
        {
            var w = new AeroWithdrawal();
            w.Published();
            w.Take(inScene: false);
            w.Published();
            Assert.True(w.Take(inScene: false));
        }
    }
}
