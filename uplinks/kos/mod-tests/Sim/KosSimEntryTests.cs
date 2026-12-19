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
        public void A_review_sent_a_rate_compares_each_tick_against_the_held_command_moved_on_at_it()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock steering to heading(90, 90 - ship:altitude / 100).\\nwait 100.\\n\"}}]}";
            string Ticks(int from, int count) => string.Join(",", Enumerable.Range(from, count).Select(i => $"{{\"t\":{i * 0.02},\"altitude\":{i},\"stage\":2,\"status\":\"FLYING\"}}"));
            double Held(string rate)
            {
                var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!;
                Assert.Equal(true, opened["rates"]);
                var session = (double)opened["session"]!;
                Dictionary<string, object?> Review(int from, int count, string more) => (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                    $"{{\"op\":\"review\",\"session\":{session},\"states\":[{Ticks(from, count)}]{more}}}")!)!;
                /* The first ten ticks are stepped past the program's start and its lock, each of which stops a review. */
                for (var at = 0; at < 10;)
                {
                    at += (int)(double)Review(at, 10 - at, "")["held"]! + 1;
                }
                const string held = "{\"throttle\":0,\"holdsSteering\":true,\"steering\":{\"kind\":\"heading\",\"frame\":\"orbit\",\"heading\":90,\"pitch\":89.91}}";
                var review = Review(10, 300, $",\"held\":{held}{rate}");
                KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
                return (double)review["held"]!;
            }

            /* The craft climbs 50 m a second, so the script's pitch falls half a degree a second. */
            Assert.InRange(Held(""), 40, 60);
            Assert.Equal(300, Held(",\"rate\":{\"from\":0.18,\"throttle\":0,\"heading\":0,\"pitch\":-0.5}"));
        }

        [Fact]
        public void A_session_says_the_power_of_two_it_takes_numbers_rounded_to()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"wait 1.\\n\"}}]}";
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!;
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{(double)opened["session"]!}}}");
            Assert.Equal((double)SimPacking.RoundingBits, opened["rounding"]);
            Assert.Equal(22.0, opened["rounding"]);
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
                return Untimed(answer);
            }

            var whole = Review(_ => "\"states\":[" + string.Join(",", Enumerable.Range(0, 11).Select(i =>
                $"{{\"t\":{(i * 0.02).ToString(System.Globalization.CultureInfo.InvariantCulture)},\"stage\":2,\"status\":\"FLYING\",\"altitude\":{100 + 50 * i}}}")) + "]");
            var packed = Review(_ =>
                "\"ticks\":[[0,0.02,11]],\"at\":[0,10],\"states\":[{\"t\":0,\"stage\":2,\"status\":\"FLYING\",\"altitude\":100},{\"t\":0.2,\"altitude\":600}]");

            Assert.Equal(whole, packed);
        }

        [Fact]
        public void Simulations_stepped_on_several_threads_answer_as_one_stepped_alone()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock steering to heading(90, 90 - ship:altitude / 100).\\nlock throttle to 1 - ship:altitude / 1000.\\nwait 100.\\n\"}}]}";
            string Fly()
            {
                var session = (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!;
                var answers = new List<string>();
                for (var at = 0; at < 300;)
                {
                    var states = string.Join(",", Enumerable.Range(at, 300 - at).Select(i => $"{{\"t\":{(i * 0.02).ToString(System.Globalization.CultureInfo.InvariantCulture)},\"altitude\":{i},\"stage\":2,\"status\":\"FLYING\"}}"));
                    var answer = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}]}}")!;
                    answers.Add(Untimed(answer));
                    at += (int)(double)((Dictionary<string, object?>)MiniJson.Parse(answer)!)["held"]! + 1;
                }
                KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
                return string.Join("\n", answers);
            }
            var alone = Fly();
            Assert.Contains("\"held\"", alone);

            var flown = new System.Collections.Concurrent.ConcurrentBag<string>();
            var threads = Enumerable.Range(0, 4).Select(_ => new Thread(() =>
            {
                for (var i = 0; i < 5; i++)
                {
                    flown.Add(Fly());
                }
            })).ToList();
            threads.ForEach(t => t.Start());
            threads.ForEach(t => t.Join());

            Assert.Equal(20, flown.Count);
            Assert.All(flown, f => Assert.Equal(alone, f));
        }

        /* An answer without the time its review took, which no two reviews share. */
        static string Untimed(string answer)
        {
            var read = (Dictionary<string, object?>)MiniJson.Parse(answer)!;
            read.Remove("work");
            return MiniJson.Write(read);
        }

        [Fact]
        public void A_review_says_how_many_ticks_it_stepped_and_how_long_that_took()
        {
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait 1.\\n\"}}]}")!)!;
            var session = (double)opened["session"]!;
            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"PRELAUNCH\"}}"));

            var review = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                $"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0,\"willStage\":true}}}}")!)!;
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");

            Assert.Equal(2.0, review["held"]);
            Assert.Equal(3.0, review["stepped"]);
            Assert.InRange((double)review["work"]!, 0, 60_000);
        }

        [Fact]
        public void A_tick_past_the_one_a_review_stops_at_is_never_read()
        {
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait 1.\\n\"}}]}")!)!;
            var session = (double)opened["session"]!;
            var states = string.Join(",", new[] { 0, 1, 2 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"PRELAUNCH\"}}"));

            /* The fourth tick is not JSON, which reading it would answer as an error. */
            var review = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                $"{{\"op\":\"review\",\"session\":{session},\"states\":[{states},{{oops}}],\"held\":{{\"throttle\":0,\"willStage\":true}}}}")!)!;
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");

            Assert.False(review.ContainsKey("error"));
            Assert.Equal(2.0, review["held"]);
        }

        [Fact]
        public void After_a_review_stopped_early_a_whole_first_key_answers_as_one_built_on_the_last_key_sent()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait until ship:status = \\\"ORBITING\\\".\\nlock throttle to 0.\\nwait 1.\\n\"}}]}";
            string Second(string review)
            {
                var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!;
                Assert.Equal(true, opened["wholes"]);
                var session = (double)opened["session"]!;
                var first = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                    $"{{\"op\":\"review\",\"session\":{session},\"ticks\":[[0,0.02,11]],\"at\":[0,10],\"states\":[{{\"t\":0,\"stage\":2,\"status\":\"FLYING\",\"altitude\":100}},{{\"t\":0.2,\"status\":\"ORBITING\",\"altitude\":600}}],\"held\":{{\"throttle\":0}}}}")!)!;
                Assert.InRange((double)first["held"]!, 0, 9);
                var answer = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"ticks\":[[0.06,0.02,11]],\"at\":[0,10],{review},\"held\":{{\"throttle\":1,\"holdsThrottle\":true}}}}")!;
                KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
                return Untimed(answer);
            }

            /* Built on the last key the first review sent, the craft is in orbit from the first tick, and the script closes the throttle. */
            var built = Second("\"states\":[{\"t\":0.06,\"altitude\":250},{\"t\":0.26,\"altitude\":750}]");
            var whole = Second("\"whole\":true,\"states\":[{\"t\":0.06,\"stage\":2,\"status\":\"ORBITING\",\"altitude\":250},{\"t\":0.26,\"altitude\":750}]");
            var flying = Second("\"whole\":true,\"states\":[{\"t\":0.06,\"stage\":2,\"status\":\"FLYING\",\"altitude\":250},{\"t\":0.26,\"altitude\":750}]");

            Assert.Equal(built, whole);
            Assert.NotEqual(built, flying);
        }

        [Fact]
        public void The_requests_of_a_batch_are_each_answered_under_their_own_id_as_they_are_alone()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{\"boot/a.ks\":\"lock throttle to 1.\\nwait 1.\\n\"}}]}";
            double Open()
            {
                var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!;
                Assert.Equal(true, opened["batches"]);
                return (double)opened["session"]!;
            }
            string Review(double session, int ticks) => $"{{\"op\":\"review\",\"session\":{session},\"states\":["
                + string.Join(",", Enumerable.Range(0, ticks).Select(i => $"{{\"t\":{(i * 0.02).ToString(System.Globalization.CultureInfo.InvariantCulture)},\"stage\":2,\"status\":\"PRELAUNCH\"}}"))
                + "],\"held\":{\"throttle\":0}}";

            var alone = new[] { 5, 9 }.Select(ticks =>
            {
                var session = Open();
                return Untimed(KosSimEntry.Handle(Review(session, ticks))!);
            }).ToList();
            var first = Open();
            var second = Open();
            var answers = new List<KeyValuePair<string, string>>();
            KosSimEntry.Answer("outer", "{\"op\":\"batch\",\"requests\":["
                + $"{{\"requestId\":\"a\",\"body\":{Review(first, 5)}}},"
                + $"{{\"requestId\":\"b\",\"body\":{Review(second, 9)}}},"
                + $"{{\"requestId\":\"c\",\"body\":{{\"op\":\"review\",\"session\":987654,\"states\":[]}}}}]}}",
                false, (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));
            KosSimEntry.Handle("{\"op\":\"closeAll\"}");

            Assert.Equal(new[] { "a", "b", "c" }, answers.Select(a => a.Key));
            Assert.Equal(alone[0], Untimed(answers[0].Value));
            Assert.Equal(alone[1], Untimed(answers[1].Value));
            Assert.Contains("no session", answers[2].Value);
        }

        [Fact]
        public void An_open_inside_a_batch_is_refused_and_the_requests_beside_it_are_answered()
        {
            var answers = new List<KeyValuePair<string, string>>();
            KosSimEntry.Answer("outer", "{\"op\":\"batch\",\"requests\":["
                + "{\"requestId\":\"a\",\"body\":{\"op\":\"open\",\"cpus\":[]}},"
                + "{\"requestId\":\"b\",\"body\":7},"
                + "{\"requestId\":\"c\",\"body\":{\"op\":\"check\",\"text\":\"print 1.\"}}]}",
                false, (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)));

            Assert.Equal(new[] { "a", "b", "c" }, answers.Select(a => a.Key));
            Assert.Equal("{\"error\":\"an open is asked on its own\"}", answers[0].Value);
            Assert.Equal("{\"error\":\"a request is an object\"}", answers[1].Value);
            Assert.Contains("\"diagnostics\"", answers[2].Value);
        }

        [Fact]
        public void Only_a_review_and_a_close_are_taken_where_a_simulation_already_open_is_stepped()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            var session = (double)((Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(open)!)!)["session"]!;
            var review = $"{{\"op\":\"review\",\"session\":{session},\"states\":[{{\"t\":0,\"stage\":2,\"status\":\"PRELAUNCH\"}}],\"held\":{{\"throttle\":0}}}}";
            var answers = new List<KeyValuePair<string, string>>();
            void Add(string id, string body) => answers.Add(new KeyValuePair<string, string>(id, body));

            KosSimEntry.Answer("alone", review, true, Add);
            KosSimEntry.Answer("outer", "{\"op\":\"batch\",\"requests\":["
                + $"{{\"requestId\":\"a\",\"body\":{review}}},"
                + "{\"requestId\":\"b\",\"body\":{\"op\":\"check\",\"text\":\"print 1.\"}},"
                + "{\"requestId\":\"c\",\"body\":{\"op\":\"closeAll\"}},"
                + $"{{\"requestId\":\"d\",\"body\":{{\"op\":\"close\",\"session\":{session}}}}}]}}", true, Add);
            KosSimEntry.Answer("opens", open, true, Add);
            KosSimEntry.Answer("checks", "{\"op\":\"check\",\"text\":\"print 1.\"}", true, Add);
            var open2 = KosSimEntry.Open;
            KosSimEntry.Handle("{\"op\":\"closeAll\"}");

            Assert.Equal(new[] { "alone", "a", "b", "c", "d", "opens", "checks" }, answers.Select(x => x.Key));
            Assert.Contains("\"running\"", answers[0].Value);
            Assert.Contains("\"running\"", answers[1].Value);
            Assert.Equal("{\"error\":\"check is asked over kos.sim\"}", answers[2].Value);
            Assert.Equal("{\"error\":\"closeAll is asked over kos.sim\"}", answers[3].Value);
            Assert.Equal("{}", answers[4].Value);
            Assert.Equal("{\"error\":\"open is asked over kos.sim\"}", answers[5].Value);
            Assert.Equal("{\"error\":\"check is asked over kos.sim\"}", answers[6].Value);
            Assert.Equal(0, open2);
        }

        [Fact]
        public void One_request_alone_is_answered_under_the_id_of_its_command_and_one_left_unanswered_stays_so()
        {
            const string open = "{\"op\":\"open\",\"cpus\":[{\"tag\":\"flight\",\"files\":{}}]}";
            var answers = new List<KeyValuePair<string, string>>();
            void Add(string id, string body) => answers.Add(new KeyValuePair<string, string>(id, body));

            KosSimEntry.Answer("one", open, false, Add);
            var old = (double)((Dictionary<string, object?>)MiniJson.Parse(answers[0].Value)!)["session"]!;
            KosSimEntry.Answer("", "{\"op\":\"closeAll\"}", false, Add);
            KosSimEntry.Answer("two", $"{{\"op\":\"batch\",\"requests\":[{{\"requestId\":\"late\",\"body\":{{\"op\":\"review\",\"session\":{old},\"states\":[]}}}}]}}", false, Add);
            KosSimEntry.Answer("three", "not json", false, Add);

            Assert.Equal(new[] { "one", "three" }, answers.Where(a => a.Key != "").Select(a => a.Key));
            Assert.Contains("\"error\"", answers.Last().Value);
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
        public void The_craft_s_orbit_dv_and_parts_arrive_with_each_engine_and_resource()
        {
            var script = "print ship:wetmass + \\\" \\\" + body:atm:height + \\\" \\\" + ship:orbit:eccentricity + \\\" \\\" + ship:orbit:period.\\n" +
                "print stage:deltav:vacuum + \\\" \\\" + ship:deltav:asl.\\n" +
                "print ship:rootpart:children[0]:name + \\\" \\\" + ship:engines[0]:visp + \\\" \\\" + ship:engines[0]:ignition + \\\" \\\" + ship:parts[1]:resources[0]:capacity.\\n" +
                "print ship:parts[1]:mass + \\\" \\\" + ship:parts[1]:resources[0]:amount + \\\" \\\" + ship:engines[0]:thrust + \\\" \\\" + ship:engines[0]:massflow + \\\" \\\" + ship:engines[0]:isp.\\n" +
                "wait 1.\\n";
            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                $"{{\"op\":\"open\",\"cpus\":[{{\"tag\":\"flight\",\"boot\":\"boot/a.ks\",\"files\":{{\"boot/a.ks\":\"{script}\"}}}}]}}")!)!;
            var session = (double)opened["session"]!;
            var figures = "\"wetMass\":4.5,\"atmosphereDepth\":70000," +
                "\"orbit\":{\"sma\":700000,\"ecc\":0.01,\"inc\":0,\"lan\":0,\"argPe\":0,\"trueAnomaly\":10,\"meanAnomaly\":9,\"period\":1958}," +
                "\"stageDeltaV\":[2,900,850,800,30,0,100,90,80,5]," +
                "\"parts\":[{\"id\":\"1\",\"name\":\"probe\",\"title\":\"Probe\",\"stage\":-1,\"decoupledIn\":-1,\"dryMass\":0.1,\"wetMass\":0.1,\"capacity\":{}}," +
                "{\"id\":\"2\",\"name\":\"tank\",\"title\":\"Tank\",\"parentId\":\"1\",\"stage\":-1,\"decoupledIn\":-1,\"dryMass\":0.25,\"wetMass\":2.25,\"capacity\":{\"LiquidFuel\":200}}," +
                "{\"id\":\"3\",\"name\":\"engine\",\"title\":\"Engine\",\"parentId\":\"2\",\"stage\":2,\"decoupledIn\":-1,\"dryMass\":1.5,\"wetMass\":1.5,\"capacity\":{}," +
                "\"engine\":\"active\",\"ispVacuum\":320,\"ispSeaLevel\":280}]," +
                "\"partFigures\":[0.1,2,180,1.5,100,100,100,0.04,300]";
            var states = string.Join(",", new[] { 0, 1, 2, 3, 4 }.Select(i => $"{{\"t\":{i * 0.02},\"stage\":2,\"status\":\"FLYING\",\"body\":\"Kerbin\",{figures}}}"));
            var review = KosSimEntry.Handle($"{{\"op\":\"review\",\"session\":{session},\"states\":[{states}],\"held\":{{\"throttle\":0}}}}");
            KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");

            Assert.DoesNotContain("\"kind\":\"error\"", review);
            Assert.Contains("4.5 70000 0.01 1958", review);
            Assert.Contains("900 880", review);
            Assert.Contains("tank 320 True 200", review);
            Assert.Contains("2 180 100 0.04 300", review);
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
