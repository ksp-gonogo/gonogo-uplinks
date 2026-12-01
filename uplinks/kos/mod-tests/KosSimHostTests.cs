using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using Gonogo.KosUplink;
using Xunit;

namespace Gonogo.KosUplink.Tests
{
    public class KosSimHostTests
    {
        static List<KeyValuePair<string, string>> Await(BlockingCollection<KeyValuePair<string, string>> answers, int count)
        {
            var got = new List<KeyValuePair<string, string>>();
            while (got.Count < count && answers.TryTake(out var a, TimeSpan.FromSeconds(10)))
            {
                got.Add(a);
            }
            return got;
        }

        [Fact]
        public void Requests_are_answered_in_order_off_the_calling_thread()
        {
            var caller = Thread.CurrentThread.ManagedThreadId;
            var threads = new ConcurrentBag<int>();
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) => { threads.Add(Thread.CurrentThread.ManagedThreadId); answer(id, "echo " + body); },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "1");
            host.Submit("b", "2");

            var got = Await(answers, 2);
            Assert.Equal(new[] { "a", "b" }, got.ConvertAll(a => a.Key));
            Assert.Equal("echo 2", got[1].Value);
            Assert.DoesNotContain(caller, threads);
        }

        [Fact]
        public void A_request_keeps_which_command_it_came_by()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) => answer(id, sessionOnly ? "session" : "any"),
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "1");
            host.Submit("b", "2", sessionOnly: true);

            Assert.Equal(new[] { "any", "session" }, Await(answers, 2).ConvertAll(a => a.Value));
        }

        [Fact]
        public void A_simulation_that_cannot_load_answers_each_request_with_why()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => throw new InvalidOperationException("the kOS simulation is \"missing\""),
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "{}");

            var got = Assert.Single(Await(answers, 1));
            Assert.Equal("{\"error\":\"the kOS simulation is \\\"missing\\\"\"}", got.Value);
        }

        [Fact]
        public void A_request_the_simulation_leaves_unanswered_gets_no_answer_and_the_next_one_does()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) => { if (body != "old") { answer(id, "echo " + body); } },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "old");
            host.Submit("b", "new");

            var got = Assert.Single(Await(answers, 1));
            Assert.Equal("b", got.Key);
            Assert.False(answers.TryTake(out _, TimeSpan.FromMilliseconds(300)));
        }

        [Theory]
        [InlineData("{\"op\":\"open\"}")]
        [InlineData(" { \"op\" : \"open\" } ")]
        [InlineData("{\"cpus\":[{\"tag\":\"a } b\"}],\"op\":\"open\"}")]
        public void A_request_whose_op_is_open_asks_to_open(string body) => Assert.True(KosSimHost.AsksToOpen(body));

        [Theory]
        [InlineData("{\"op\":\"review\",\"session\":1,\"states\":[{\"start\":{\"cpu\":\"open\",\"file\":\"boot/a.ks\"}}]}")]
        [InlineData("{\"op\":\"review\",\"session\":1,\"states\":[{\"start\":{\"cpu\":\"a\",\"file\":\"open\"}}]}")]
        [InlineData("{\"op\":\"check\",\"text\":\"x\",\"path\":\"open\"}")]
        [InlineData("{\"states\":[{\"op\":\"open\"}],\"op\":\"review\"}")]
        [InlineData("{\"text\":\"\\\"op\\\":\\\"open\\\"\",\"op\":\"check\"}")]
        [InlineData("\"open\"")]
        [InlineData("{\"op\":\"open")]
        [InlineData("{\"tag\":")]
        [InlineData("")]
        public void A_request_that_only_names_something_open_does_not_ask_to_open(string body) => Assert.False(KosSimHost.AsksToOpen(body));

        [Fact]
        public void A_stopped_host_takes_no_more_requests()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            var host = new KosSimHost(() => (id, body, sessionOnly, answer) => answer(id, body), (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));
            host.Dispose();

            host.Submit("a", "1");

            Assert.False(answers.TryTake(out _, TimeSpan.FromMilliseconds(300)));
        }
    }
}
