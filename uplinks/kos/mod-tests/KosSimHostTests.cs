using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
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
        public void Every_answer_says_how_long_its_command_sat_in_the_queue()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) => { Thread.Sleep(40); answer(id, body); },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "{\"held\":1}");
            host.Submit("b", "{}");

            var got = Await(answers, 2);
            Assert.StartsWith("{\"held\":1,\"waited\":", got[0].Value);
            Assert.StartsWith("{\"waited\":", got[1].Value);
            /* The second sat through the first one's work. */
            var waited = double.Parse(got[1].Value.Substring(10, got[1].Value.Length - 11), System.Globalization.CultureInfo.InvariantCulture);
            Assert.InRange(waited, 30, 5000);
        }

        [Fact]
        public void A_command_that_asks_is_told_when_a_thread_takes_it_ahead_of_its_answers_and_one_that_does_not_is_told_nothing()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) => { Thread.Sleep(40); answer(id == "b" ? "b-1" : id, "{}"); },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("a", "{\"op\":\"review\"}");
            host.Submit("b", "{\"op\":\"batch\",\"taken\":true,\"requests\":[]}");
            host.Submit("c", "{\"op\":\"open\"}", taken: true);

            var got = Await(answers, 5);
            Assert.Equal(new[] { "a", "b", "b-1", "c", "c" }, got.ConvertAll(a => a.Key));
            Assert.StartsWith("{\"taken\":true,\"waited\":", got[1].Value);
            Assert.StartsWith("{\"waited\":", got[2].Value);
            Assert.StartsWith("{\"taken\":true,\"waited\":", got[3].Value);
            /* The mark is sent as the command is taken, which is after the one before it was worked on and before its own work. */
            var waited = double.Parse(got[1].Value.Substring(23, got[1].Value.Length - 24), System.Globalization.CultureInfo.InvariantCulture);
            Assert.InRange(waited, 30, 5000);
        }

        [Theory]
        [InlineData("{\"taken\":true}")]
        [InlineData("{\"op\":\"batch\", \"taken\": true, \"requests\":[]}")]
        [InlineData("{\"op\":\"review\",\"states\":[{\"taken\":false}],\"taken\":true}")]
        public void A_command_whose_own_taken_is_true_asks_to_be_told_when_it_is_taken(string body) => Assert.True(KosSimHost.AsksWhenTaken(body));

        [Theory]
        [InlineData("{\"op\":\"review\"}")]
        [InlineData("{\"taken\":false}")]
        [InlineData("{\"taken\":\"true\"}")]
        [InlineData("{\"key\":\"taken\"}")]
        [InlineData("{\"op\":\"review\",\"states\":[{\"taken\":true}]}")]
        [InlineData("{\"op\":\"batch\",\"requests\":[{\"requestId\":\"a\",\"body\":{\"taken\":true}}]}")]
        [InlineData("not json")]
        public void A_command_that_only_holds_something_taken_does_not_ask(string body) => Assert.False(KosSimHost.AsksWhenTaken(body));

        [Fact]
        public void An_answer_that_is_not_an_object_is_sent_as_it_is()
        {
            Assert.Equal("echo 2", KosSimHost.Waited("echo 2", 3));
            Assert.Equal("{\"error\":\"x\",\"waited\":1.5}", KosSimHost.Waited("{\"error\":\"x\"}", 1.5));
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
            Assert.StartsWith("{\"error\":\"the kOS simulation is \\\"missing\\\"\",\"waited\":", got.Value);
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

        [Theory]
        [InlineData("{\"op\":\"close\",\"key\":\"p-1\",\"session\":4}")]
        [InlineData("{\"session\":4,\"op\":\"close\"}")]
        [InlineData("{\"op\":\"closeAll\"}")]
        [InlineData("{\"op\":\"batch\",\"requests\":[{\"requestId\":\"a\",\"body\":{\"op\":\"review\",\"session\":3,\"states\":[{\"t\":0}]}},{\"requestId\":\"b\",\"body\":{\"op\":\"close\",\"session\":4}}]}")]
        [InlineData("{\"requests\":[{\"body\":{\"session\":4,\"op\":\"close\"},\"requestId\":\"b\"}],\"op\":\"batch\"}")]
        public void A_command_that_closes_a_simulation_is_known_as_one(string body) => Assert.True(KosSimHost.Closes(body));

        [Theory]
        [InlineData("{\"op\":\"review\",\"session\":1,\"states\":[{\"start\":{\"cpu\":\"close\",\"file\":\"close\"}}]}")]
        [InlineData("{\"op\":\"open\",\"key\":\"close\"}")]
        [InlineData("{\"op\":\"batch\",\"requests\":[]}")]
        [InlineData("{\"op\":\"batch\",\"requests\":[{\"requestId\":\"close\",\"body\":{\"op\":\"review\",\"session\":3,\"states\":[{\"op\":\"close\"}]}}]}")]
        [InlineData("{\"op\":\"review\",\"requests\":[{\"requestId\":\"b\",\"body\":{\"op\":\"close\",\"session\":4}}]}")]
        [InlineData("{\"op\":\"batch\",\"requests\":[{\"requestId\":\"b\",\"body\":{\"op\":\"close")]
        [InlineData("\"close\"")]
        [InlineData("")]
        public void A_command_that_only_names_a_close_is_not_one(string body) => Assert.False(KosSimHost.Closes(body));

        [Fact]
        public void A_close_is_taken_ahead_of_everything_queued_before_it_and_closes_keep_their_order()
        {
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var busy = new ManualResetEventSlim();
            using var go = new ManualResetEventSlim();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) =>
                {
                    if (id == "first")
                    {
                        busy.Set();
                        go.Wait(TimeSpan.FromSeconds(10));
                    }
                    answer(id, "{}");
                },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            host.Submit("first", "{\"op\":\"review\",\"session\":1,\"states\":[]}", sessionOnly: true);
            Assert.True(busy.Wait(TimeSpan.FromSeconds(10)));
            host.Submit("r1", "{\"op\":\"review\",\"session\":4,\"states\":[]}", sessionOnly: true);
            host.Submit("open", "{\"op\":\"open\",\"key\":\"q-1\"}");
            host.Submit("r2", "{\"op\":\"batch\",\"requests\":[{\"requestId\":\"x\",\"body\":{\"op\":\"review\",\"session\":4,\"states\":[]}}]}", sessionOnly: true);
            host.Submit("c1", "{\"op\":\"close\",\"session\":4}", sessionOnly: true);
            host.Submit("c2", "{\"op\":\"batch\",\"requests\":[{\"requestId\":\"y\",\"body\":{\"op\":\"close\",\"session\":5}}]}", sessionOnly: true);
            go.Set();

            Assert.Equal(new[] { "first", "c1", "c2", "r1", "open", "r2" }, Await(answers, 6).ConvertAll(a => a.Key));
        }

        [Fact]
        public void A_host_given_two_threads_works_on_two_commands_at_once()
        {
            using var both = new CountdownEvent(2);
            var together = new ConcurrentBag<bool>();
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) =>
                {
                    both.Signal();
                    together.Add(both.Wait(TimeSpan.FromSeconds(10)));
                    answer(id, body);
                },
                (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)),
                threads: 2);

            host.Submit("a", "1");
            host.Submit("b", "2");

            var got = Await(answers, 2);
            Assert.Equal(new[] { "a", "b" }, got.ConvertAll(a => a.Key).OrderBy(id => id));
            Assert.Equal(new[] { true, true }, together);
        }

        [Fact]
        public void A_host_given_two_threads_sends_one_answer_at_a_time()
        {
            var sending = 0;
            var overlapped = false;
            var answers = new BlockingCollection<string>();
            using var host = new KosSimHost(
                () => (id, body, sessionOnly, answer) =>
                {
                    for (var i = 0; i < 20; i++)
                    {
                        answer(id, body);
                    }
                },
                (id, body) =>
                {
                    if (Interlocked.Increment(ref sending) > 1)
                    {
                        overlapped = true;
                    }
                    Thread.Sleep(1);
                    Interlocked.Decrement(ref sending);
                    answers.Add(id);
                },
                threads: 2);

            host.Submit("a", "1");
            host.Submit("b", "2");

            for (var i = 0; i < 40; i++)
            {
                Assert.True(answers.TryTake(out _, TimeSpan.FromSeconds(10)));
            }
            Assert.False(overlapped);
        }

        [Theory]
        [InlineData(1, 1)]
        [InlineData(4, 1)]
        [InlineData(6, 2)]
        [InlineData(8, 2)]
        [InlineData(32, 2)]
        public void A_machine_gets_one_thread_fewer_than_half_its_processors_up_to_two(int processors, int threads) =>
            Assert.Equal(threads, KosSimHost.ThreadsFor(processors));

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
