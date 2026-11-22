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
                $"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0}}}}")!)!;

            Assert.Equal(2.0, review["held"]);
            var command = (Dictionary<string, object?>)review["command"]!;
            Assert.Equal(true, command["holdsThrottle"]);
            Assert.Contains(review["events"] as List<object?> ?? new(), e => ((Dictionary<string, object?>)e!)["kind"] as string == "lock");

            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
            Assert.Contains("no session", KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[]}}"));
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
        public void The_simulation_writes_nothing_to_kOS_log_and_other_lines_still_reach_it()
        {
            var log = new Recorder();
            SafeHouse.Logger = log;

            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nprint 1/0.\\n\"}},{\"tag\":\"spare\",\"files\":{}}]}")!)!;
            var session = (double)opened["session"]!;
            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"PRELAUNCH\"}}"));
            var review = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0}}}}");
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
