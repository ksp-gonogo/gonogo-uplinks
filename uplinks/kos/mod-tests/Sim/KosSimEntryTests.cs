using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Gonogo.KosUplink.Sim;
using kOS.Safe;
using kOS.Safe.Utilities;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class KosSimEntryTests
    {
        public KosSimEntryTests() => HeadlessKos.Start();

        [Fact]
        public void A_session_opens_reviews_and_closes_through_JSON()
        {
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait 1.\\n\"}}]}")!)!;
            var session = (double)opened["session"]!;

            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"PRELAUNCH\"}}"));
            var review = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                $"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0,\"willStage\":true}}}}")!)!;

            Assert.Equal(2.0, review["held"]);
            var command = (Dictionary<string, object?>)review["command"]!;
            Assert.Equal(true, command["holdsThrottle"]);
            Assert.Contains(review["events"] as List<object?> ?? new(), e => ((Dictionary<string, object?>)e!)["kind"] as string == "lock");

            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
            Assert.Contains("no session", KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[]}}"));
        }
    

        [Fact]
        public void A_packed_review_answers_as_the_same_ticks_sent_whole()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait 1.\\n\"}}]}";
            string Review(Func<double, string> states)
            {
                var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!;
                Assert.Equal(true, opened["packs"]);
                var session = (double)opened["session"]!;
                var answer = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},{states(session)},\"held\":{{\"throttle\":0}}}}")!;
                KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
                return answer;
            }

            var whole = Review(_ => "\"states\":[" + string.Join(",", Enumerable.Range(0, 11).Select(i =>
                $"{{\"t\":{(i * 0.02).ToString(System.Globalization.CultureInfo.InvariantCulture)},\"stage\":2,\"status\":\"FLYING\",\"altitude\":{100 + 50 * i}}}")) + "]");
            var packed = Review(_ =>
                "\"ticks\":[[0,0.02,11]],\"at\":[0,10],\"states\":[{\"t\":0,\"stage\":2,\"status\":\"FLYING\",\"altitude\":100},{\"t\":0.2,\"altitude\":600}]");

            Assert.Equal(whole, packed);
        }

        [Fact]
        public void After_the_editor_is_left_a_request_for_one_of_its_sessions_is_left_unanswered()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            var old = (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!;

            KosSimEntry.Handle("{\"op\":\"closeAll\"}");

            Assert.Null(KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{old},\"states\":[]}}"));
            Assert.Null(KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{old}}}"));
            var fresh = (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!;
            Assert.Contains("\"held\"", KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{fresh},\"states\":[]}}"));
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{fresh}}}");
        }

        [Fact]
        public void Thirty_three_runs_in_flight_at_once_all_keep_their_session()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            var clock = 1_000L;
            KosSimEntry.Clock = () => clock;
            try
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                var ids = Enumerable.Range(0, 33)
                    .Select(_ => (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!)
                    .ToList();
                foreach (var id in ids)
                {
                    Assert.DoesNotContain("no session", KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{id},\"states\":[]}}"));
                }
            }
            finally
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                KosSimEntry.Clock = KosSimEntry.Real;
            }
        }

        [Fact]
        public void A_full_house_drops_the_abandoned_session_and_never_one_in_use()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            string Review(double id) => KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{id},\"states\":[]}}")!;
            double Open() => (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!;
            var clock = 1_000L;
            KosSimEntry.Clock = () => clock;
            try
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                var abandoned = Open();
                var live = Enumerable.Range(1, KosSimEntry.MaxSessions - 1).Select(_ => Open()).ToList();
                clock += KosSimEntry.IdleMilliseconds + 1;
                live.ForEach(id => Review(id));

                var fresh = Open();

                Assert.Contains("no session", Review(abandoned));
                Assert.All(live, id => Assert.DoesNotContain("no session", Review(id)));
                Assert.DoesNotContain("no session", Review(fresh));
            }
            finally
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                KosSimEntry.Clock = KosSimEntry.Real;
            }
        }

        [Fact]
        public void A_full_house_of_sessions_in_use_lets_the_open_through_without_dropping_any()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            var clock = 1_000L;
            KosSimEntry.Clock = () => clock;
            try
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                var ids = Enumerable.Range(0, KosSimEntry.MaxSessions + 1)
                    .Select(_ => (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!)
                    .ToList();
                Assert.All(ids, id => Assert.DoesNotContain("no session", KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{id},\"states\":[]}}")));
            }
            finally
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                KosSimEntry.Clock = KosSimEntry.Real;
            }
        }

        [Fact]
        public void A_craft_target_arrives_with_its_kind_and_orbit()
        {
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"print target:shipname + \\\" \\\" + target:orbit:periapsis.\\nwait 1.\\n\"}}]}")!)!;
            var session = (double)opened["session"]!;
            var target = "{\"name\":\"Station\",\"kind\":\"vessel\",\"position\":[1,0,0],\"velocity\":[0,0,0],\"orbit\":{\"body\":\"Kerbin\",\"sma\":700000,\"ecc\":0,\"inc\":0,\"lan\":0,\"argPe\":0,\"apoapsis\":100000,\"periapsis\":90000,\"period\":1958}}";
            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"ORBITING\",\"target\":{target}}}"));
            var review = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0}}}}");
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");

            Assert.Contains("Station 90000", review);
        }

        [Fact]
        public void The_plan_s_action_groups_arrive_with_those_on_so_a_wait_for_one_waits_for_its_step_and_runs_on_when_it_fires()
        {
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"wait until ag2.\\nprint \\\"go\\\".\\nwait 1.\\n\"}}]}")!)!;
            var session = (double)opened["session"]!;
            /* One tick a review, since a review stops at the first tick something happens. */
            string Review(IEnumerable<int> ticks, string on) => string.Concat(ticks.Select(i => KosSimEntry.Handle(
                $"{{\"op\":\"review\",\"session\":{session},\"states\":[" +
                $"{{\"t\":{(i * 0.02).ToString(System.Globalization.CultureInfo.InvariantCulture)},\"stage\":2,\"status\":\"PRELAUNCH\",\"planGroups\":[2],\"actionGroups\":[{on}]}}" +
                "],\"held\":{\"throttle\":0}}")));

            var waiting = Review(Enumerable.Range(0, 10), "");
            var fired = Review(Enumerable.Range(10, 10), "2");
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");

            Assert.Contains("\"kind\":\"waits\",\"text\":\"AG2\"", waiting);
            Assert.DoesNotContain("\"go\"", waiting);
            Assert.Contains("\"text\":\"go\"", fired);
        }

        [Fact]
        public void The_simulation_writes_nothing_to_kOS_log_and_other_lines_still_reach_it()
        {
            var log = new Recorder();
            SafeHouse.Logger = log;

            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nprint 1/0.\\n\"}},{\"tag\":\"spare\",\"files\":{}}]}")!)!;
            var session = (double)opened["session"]!;
            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"PRELAUNCH\"}}"));
            var review = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0,\"willStage\":true}}}}");
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
            Assert.Contains("\"error\"", review);
            Assert.Empty(log.On(Thread.CurrentThread.ManagedThreadId));

            SafeHouse.Logger.Log("from the player's CPU");
            Assert.Equal(new[] { "from the player's CPU" }, log.On(Thread.CurrentThread.ManagedThreadId));
        }

        /* Lines by thread, since other test classes drive kOS on their own threads meanwhile. */
        sealed class Recorder : ILogger
        {
            readonly List<(int Thread, string Text)> lines = new();
            public string[] On(int thread)
            {
                lock (lines)
                {
                    return lines.Where(l => l.Thread == thread).Select(l => l.Text).ToArray();
                }
            }
            void Add(string text)
            {
                lock (lines)
                {
                    lines.Add((Thread.CurrentThread.ManagedThreadId, text));
                }
            }
            public void Log(string text) => Add(text);
            public void Log(Exception e) => Add(e.Message);
            public void SuperVerbose(string s) => Add(s);
            public void LogWarning(string s) => Add(s);
            public void LogWarningAndScreen(string s) => Add(s);
            public void LogException(Exception exception) => Add(exception.Message);
            public void LogError(string s) => Add(s);
        }
    }
}
