using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    public class KosLoadoutSendTests
    {
        [Fact]
        public void A_changed_list_is_sent_and_an_unchanged_one_is_not_while_nobody_has_newly_subscribed()
        {
            var send = new KosLoadoutSend();
            Assert.True(send.Due("a", wanted: false, seconds: 1));
            Assert.False(send.Due("a", wanted: false, seconds: 1));
            Assert.True(send.Due("b", wanted: false, seconds: 1));
        }

        [Fact]
        public void A_screen_that_subscribes_after_the_last_change_is_sent_the_list_at_once()
        {
            var send = new KosLoadoutSend();
            Assert.True(send.Due("a", wanted: false, seconds: 1));
            Assert.False(send.Due("a", wanted: false, seconds: 1));

            Assert.True(send.Due("a", wanted: true, seconds: 1));
            Assert.False(send.Due("a", wanted: true, seconds: 1));
        }

        [Fact]
        public void While_any_screen_is_subscribed_the_list_is_sent_again_every_few_seconds_for_one_that_joins_beside_it()
        {
            var send = new KosLoadoutSend();
            Assert.True(send.Due("a", wanted: true, seconds: 1));
            var sent = 0;
            for (var i = 0; i < 10; i++)
            {
                if (send.Due("a", wanted: true, seconds: 1))
                {
                    sent++;
                }
            }
            Assert.Equal(2, sent);
            for (var i = 0; i < 10; i++)
            {
                Assert.False(send.Due("a", wanted: false, seconds: 1));
            }
        }
    }
}
