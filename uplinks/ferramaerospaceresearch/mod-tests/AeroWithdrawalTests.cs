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
            Assert.False(w.Take(inEditor: true));
            Assert.True(w.Take(inEditor: false));
        }

        [Fact]
        public void A_second_source_noticing_the_same_exit_owes_nothing()
        {
            var w = new AeroWithdrawal();
            w.Published();
            Assert.True(w.Take(inEditor: false));
            Assert.False(w.Take(inEditor: false));
        }

        [Fact]
        public void Nothing_published_owes_nothing()
        {
            Assert.False(new AeroWithdrawal().Take(inEditor: false));
        }

        [Fact]
        public void A_publish_after_a_withdrawal_owes_another()
        {
            var w = new AeroWithdrawal();
            w.Published();
            w.Take(inEditor: false);
            w.Published();
            Assert.True(w.Take(inEditor: false));
        }
    }
}
