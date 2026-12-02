using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using Gonogo.KosUplink.Sim;
using kOS.Safe.Utilities;
using Xunit;
using Xunit.Abstractions;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>
    /// A wave of predicted runs stepped through the plugin's own host on several
    /// threads, each of which has to answer exactly as it does on one thread.
    /// </summary>
    [Collection(KosStressCollection.Name)]
    public class KosStressTests
    {
        /* As many sessions as a prediction wave has in flight, and more than the most threads tried. */
        const int Sessions = 24;
        const int Rounds = 20;
        /* The passes boot.ks makes of its loop. */
        const int Passes = 16;
        static readonly int[] ThreadCounts = { 1, 3, 8, 16 };

        readonly ITestOutputHelper output;

        public KosStressTests(ITestOutputHelper output)
        {
            this.output = output;
            HeadlessKos.Start();
        }

        [Fact]
        public void A_wave_that_logs_writes_JSON_and_draws_at_random_answers_alike_on_any_number_of_threads() => Alike(compiled: false);

        [PacksCompiledFilesFact]
        public void A_wave_that_also_compiles_and_runs_compiled_files_answers_alike_on_any_number_of_threads() => Alike(compiled: true);

        /*
         * These two show the waves above can see a race at all. If one fails, a pass of
         * theirs says nothing about the lock.
         */
        [Fact]
        public void A_wave_stepped_without_the_shared_lock_is_seen_to_go_wrong() => SeenUnguarded(compiled: false);

        [PacksCompiledFilesFact]
        public void A_compiling_wave_stepped_without_the_shared_lock_is_seen_to_go_wrong() => SeenUnguarded(compiled: true);

        void SeenUnguarded(bool compiled)
        {
            var alone = Wave(1, compiled);
            Assert.Null(alone.Wrong);
            string? seen = null;
            var round = 0;
            KosShared.Unguarded = true;
            try
            {
                while (seen == null && round < 100)
                {
                    round++;
                    var wave = Wave(8, compiled);
                    seen = wave.Wrong ?? Differs(alone, wave);
                }
            }
            finally
            {
                KosShared.Unguarded = false;
                /* Two threads adding to the table of random generators at once can leave it broken for good. */
                typeof(KOSMath).GetField("randomizers", BindingFlags.NonPublic | BindingFlags.Static)!.SetValue(null, null);
            }
            output.WriteLine($"round {round}: {seen}");
            Assert.True(seen != null, $"{round} rounds without the lock all answered as one thread does, so these waves cannot see a race");
        }

        void Alike(bool compiled)
        {
            var alone = Wave(1, compiled);
            Assert.Null(alone.Wrong);
            for (var round = 1; round <= Rounds; round++)
            {
                foreach (var threads in ThreadCounts)
                {
                    var wave = Wave(threads, compiled);
                    var wrong = wave.Wrong ?? Differs(alone, wave);
                    Assert.True(wrong == null, $"round {round} on {threads} threads: {wrong}");
                }
            }
        }

        sealed class Result
        {
            public readonly List<string>[] Answers = Enumerable.Range(0, Sessions).Select(_ => new List<string>()).ToArray();
            public string? Wrong;
        }

        static string? Differs(Result alone, Result wave)
        {
            for (var n = 0; n < Sessions; n++)
            {
                var one = alone.Answers[n];
                var many = wave.Answers[n];
                for (var i = 0; i < Math.Max(one.Count, many.Count); i++)
                {
                    if (i >= one.Count || i >= many.Count || one[i] != many[i])
                    {
                        return $"session {n} answer {i} was {(i < many.Count ? many[i] : "missing")}, on one thread {(i < one.Count ? one[i] : "missing")}";
                    }
                }
            }
            return null;
        }

        /* Past anything the script needs, so only one that has stopped getting on reaches it. */
        const int MostTicks = 2000;
        const int TicksAReview = 100;
        static readonly TimeSpan Hung = TimeSpan.FromSeconds(60);

        static string Fixture(string name, int sid) =>
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Sim", "Stress", name)).Replace("__SID__", sid.ToString(CultureInfo.InvariantCulture));

        static string Open(int sid, bool compiled, string archive)
        {
            var pass = compiled
                ? "compile \"lib.ks\" to \"lib\" + i + \".ksm\". runpath(\"lib\" + i + \".ksm\", i). deletepath(\"lib\" + i + \".ksm\")."
                : "";
            var files = new Dictionary<string, object?>
            {
                ["boot/a.ks"] = Fixture("boot.ks", sid).Replace("__COMPILED__", pass),
                ["extra.ks"] = Fixture("extra.ks", sid),
                ["lib.ks"] = Fixture("lib.ks", sid),
            };
            return MiniJson.Write(new Dictionary<string, object?>
            {
                ["op"] = "open",
                ["archive"] = archive,
                ["cpus"] = new List<object?> { new Dictionary<string, object?> { ["tag"] = "flight", ["boot"] = "boot/a.ks", ["capacity"] = 1_000_000, ["files"] = files } },
            });
        }

        /* Each session climbs at its own rate, so no two of them hold the same controls. */
        static string Review(double session, int sid, int from, object? held)
        {
            var states = Enumerable.Range(from, Math.Min(TicksAReview, MostTicks - from)).Select(t =>
                string.Format(CultureInfo.InvariantCulture, "{{\"t\":{0},\"altitude\":{1},\"stage\":2,\"status\":\"FLYING\"}}", t * 0.02, t * (sid + 1) * 0.25));
            return $"{{\"op\":\"review\",\"session\":{session},\"states\":[{string.Join(",", states)}],\"held\":{MiniJson.Write(held)}}}";
        }

        static Dictionary<string, object?> Read(string json) => (Dictionary<string, object?>)MiniJson.Parse(json)!;

        /*
         * Opens every session, then keeps each with one review in flight, as a
         * prediction does, until its script says it is done.
         */
        static Result Wave(int threads, bool compiled)
        {
            var result = new Result();
            var archive = Directory.CreateTempSubdirectory("kos-stress").FullName;
            var answers = new BlockingCollection<KeyValuePair<string, string>>();
            var host = new KosSimHost(() => KosSimEntry.Answer, (id, body) => answers.Add(new KeyValuePair<string, string>(id, body)), threads);
            try
            {
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                var session = new double[Sessions];
                var at = new int[Sessions];
                var held = new object?[Sessions];
                for (var n = 0; n < Sessions; n++)
                {
                    var opened = Read(KosSimEntry.Handle(Open(n + 1, compiled, archive))!);
                    session[n] = (double)opened["session"]!;
                }
                for (var n = 0; n < Sessions; n++)
                {
                    host.Submit(n.ToString(CultureInfo.InvariantCulture), Review(session[n], n + 1, 0, null), sessionOnly: true);
                }
                var clock = Stopwatch.StartNew();
                for (var flying = Sessions; flying > 0;)
                {
                    var left = Hung - clock.Elapsed;
                    if (left <= TimeSpan.Zero || !answers.TryTake(out var answer, left))
                    {
                        result.Wrong = $"hung: {flying} sessions unanswered after {Hung.TotalSeconds} s";
                        return result;
                    }
                    var n = int.Parse(answer.Key, CultureInfo.InvariantCulture);
                    var body = Read(answer.Value);
                    if (body.TryGetValue("error", out var error))
                    {
                        result.Wrong = $"session {n} was refused: {error}";
                        return result;
                    }
                    body.Remove("work");
                    body.Remove("waited");
                    result.Answers[n].Add(MiniJson.Write(body));
                    at[n] += (int)(double)body["stepped"]!;
                    held[n] = body["command"] ?? held[n];
                    var done = ((List<object?>)body["events"]!).Cast<Dictionary<string, object?>>().Any(e => (string)e["text"]! == "done");
                    if (!done && at[n] < MostTicks)
                    {
                        host.Submit(answer.Key, Review(session[n], n + 1, at[n], held[n]), sessionOnly: true);
                    }
                    else
                    {
                        flying--;
                    }
                }
                result.Wrong = Unfinished(result, compiled, Path.Combine(archive, "shared.log"));
                return result;
            }
            finally
            {
                host.Dispose();
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                Directory.Delete(archive, recursive: true);
            }
        }

        /* A script that stopped early answers alike on every thread count, so its end is checked for itself. */
        static string? Unfinished(Result result, bool compiled, string shared)
        {
            for (var n = 0; n < Sessions; n++)
            {
                var events = result.Answers[n].SelectMany(a => (List<object?>)Read(a)["events"]!).Cast<Dictionary<string, object?>>().ToList();
                var bad = events.FirstOrDefault(e => (string)e["kind"]! == "error" || ((string)e["text"]!).StartsWith("BAD", StringComparison.Ordinal));
                if (bad != null)
                {
                    return $"session {n}: {bad["text"]} at {bad["file"]}:{bad["line"]}";
                }
                var said = events.Where(e => (string)e["kind"]! == "print").Select(e => (string)e["text"]!).ToList();
                if (!said.Contains("done") || said.Count(s => s.StartsWith("pass ", StringComparison.Ordinal)) != Passes
                    || (compiled && said.Count(s => s.StartsWith("lib ", StringComparison.Ordinal) && s.Contains($"alpha-{n + 1};")) != Passes))
                {
                    return $"session {n} did not finish: {string.Join(" | ", said)}";
                }
            }
            var lines = File.ReadAllLines(shared).Where(l => l.Length > 0).OrderBy(l => l, StringComparer.Ordinal).ToList();
            var expected = Enumerable.Range(1, Sessions).SelectMany(s => Enumerable.Range(0, Passes).Select(i => $"s{s} i{i}"))
                .OrderBy(l => l, StringComparer.Ordinal).ToList();
            return lines.SequenceEqual(expected) ? null : $"the Archive's shared.log holds {lines.Count} lines, not the {expected.Count} logged";
        }
    }

    [CollectionDefinition(Name, DisableParallelization = true)]
    public sealed class KosStressCollection
    {
        /* Alone, since it closes every session and can turn the shared lock off. */
        public const string Name = "kOS stress";
    }
}
