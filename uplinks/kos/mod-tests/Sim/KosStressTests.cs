using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using Gonogo.KosUplink.Sim;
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
        static int Passes = 16;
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
         * Shows the compiling wave above can see a race at all. If it fails, a pass of
         * that wave says nothing about the lock. The plain wave reaches nothing that
         * sessions share, so it has no such test: it shows only that sessions keep apart.
         */
        [PacksCompiledFilesFact]
        public void A_compiling_wave_stepped_without_the_shared_lock_is_seen_to_go_wrong()
        {
            const bool compiled = true;
            var alone = Wave(1, compiled);
            Assert.Null(alone.Wrong);
            string? seen = null;
            var round = 0;
            KosShared.Unguarded = KosShared.Shared.All;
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
                KosShared.Unguarded = KosShared.Shared.None;
            }
            output.WriteLine($"round {round}: {seen}");
            Assert.True(seen != null, $"{round} rounds without the lock all answered as one thread does, so this wave cannot see a race");
        }

        /*
         * Wall time of whole waves by thread count, written one line a wave to the
         * file named by KOS_BENCH_OUT as "workload threads milliseconds". Thread
         * counts are interleaved within each repeat so a busy machine bears on all alike.
         */
        [PacksCompiledFilesFact]
        public void Throughput_of_a_wave_by_thread_count()
        {
            var path = Environment.GetEnvironmentVariable("KOS_BENCH_OUT");
            if (path == null)
            {
                return;
            }
            var repeats = int.Parse(Environment.GetEnvironmentVariable("KOS_BENCH_REPEATS") ?? "5", CultureInfo.InvariantCulture);
            var only = Environment.GetEnvironmentVariable("KOS_BENCH_ONLY")?.Split(',');
            var workloads = new (string Name, Func<int, Result> Run)[]
            {
                ("mixed", t => Wave(t, compiled: false)),
                ("mixed+ksm", t => Wave(t, compiled: true)),
                ("compile", t => Wave(t, Work.Compile)),
                ("pack", t => Wave(t, Work.Pack)),
                ("unpack", t => Wave(t, Work.Unpack)),
                ("json", t => Wave(t, Work.Json)),
                ("files", t => Wave(t, Work.Files)),
            }.Where(w => only == null || only.Contains(w.Name)).ToArray();
            Passes = int.Parse(Environment.GetEnvironmentVariable("KOS_BENCH_PASSES") ?? "16", CultureInfo.InvariantCulture);
            foreach (var (name, run) in workloads)
            {
                run(1);
                for (var repeat = 0; repeat < repeats; repeat++)
                {
                    foreach (var threads in new[] { 1, 2, 3, 8 })
                    {
                        var wave = run(threads);
                        File.AppendAllText(path, $"{name} {threads} {wave.Millis}{(wave.Wrong == null ? "" : " WRONG " + wave.Wrong.Replace('\n', ' '))}\n");
                    }
                }
            }
        }

        /* Shows the pack wave can see a race at all, which shows that what it passes without is the lock's doing. */
        [PacksCompiledFilesFact]
        public void A_wave_that_packs_compiled_files_stepped_without_the_pack_lock_is_seen_to_go_wrong()
        {
            var alone = Wave(1, Work.Pack);
            Assert.Null(alone.Wrong);
            string? seen = null;
            var round = 0;
            KosShared.Unguarded = KosShared.Shared.Pack;
            try
            {
                while (seen == null && round < 100)
                {
                    round++;
                    var wave = Wave(8, Work.Pack);
                    seen = wave.Wrong ?? Differs(alone, wave);
                }
            }
            finally
            {
                KosShared.Unguarded = KosShared.Shared.None;
            }
            output.WriteLine($"round {round}: {seen}");
            Assert.True(seen != null, $"{round} rounds without the pack lock all answered as one thread does, so this wave cannot see a race");
        }

        /* These reach nothing the lock holds, so they show sessions keep apart. */
        [PacksCompiledFilesTheory]
        [InlineData(Work.Compile)]
        [InlineData(Work.Unpack)]
        [InlineData(Work.Json)]
        [InlineData(Work.Files)]
        public void A_wave_of_one_kind_of_work_answers_alike_on_any_number_of_threads(Work work)
        {
            var alone = Wave(1, work);
            Assert.Null(alone.Wrong);
            for (var round = 1; round <= 5; round++)
            {
                foreach (var threads in ThreadCounts)
                {
                    var wave = Wave(threads, work);
                    var wrong = wave.Wrong ?? Differs(alone, wave);
                    Assert.True(wrong == null, $"{work} round {round} on {threads} threads: {wrong}");
                }
            }
            Passes = 16;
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
            public long Millis;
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
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Sim", "Stress", name)).Replace("__SID__", sid.ToString(CultureInfo.InvariantCulture)).Replace("__PASSES__", Passes.ToString(CultureInfo.InvariantCulture));

        static string Open(int sid, bool compiled, string archive)
        {
            var pass = compiled
                ? "compile \"lib.ks\" to \"lib\" + i + \".ksm\". runpath(\"lib\" + i + \".ksm\", i). deletepath(\"lib\" + i + \".ksm\")."
                : "";
            return OpenFiles(archive, "boot/a.ks", new Dictionary<string, object?>
            {
                ["boot/a.ks"] = Fixture("boot.ks", sid).Replace("__COMPILED__", pass),
                ["extra.ks"] = Fixture("extra.ks", sid),
                ["lib.ks"] = Fixture("lib.ks", sid),
            });
        }

        static string OpenFiles(string archive, string boot, Dictionary<string, object?> files) =>
            MiniJson.Write(new Dictionary<string, object?>
            {
                ["op"] = "open",
                ["archive"] = archive,
                ["cpus"] = new List<object?> { new Dictionary<string, object?> { ["tag"] = "flight", ["boot"] = boot, ["capacity"] = 1_000_000, ["files"] = files } },
            });

        /* What one loop pass of a category wave does, and what the script prints once the loop is over. */
        public enum Work { Compile, Pack, Unpack, Json, Files }

        static string OpenWork(int sid, Work work, string archive)
        {
            var setup = "";
            var end = "";
            string body;
            switch (work)
            {
                case Work.Compile:
                    body = "runpath(\"extra.ks\", i).";
                    break;
                case Work.Pack:
                    body = "compile \"lib.ks\" to \"lib\" + i + \".ksm\". deletepath(\"lib\" + i + \".ksm\").";
                    break;
                case Work.Unpack:
                    setup = "compile \"lib.ks\" to \"pre.ksm\".";
                    body = "runpath(\"pre.ksm\", i).";
                    break;
                case Work.Json:
                    body = "set wrote to lexicon(\"sid\", sid, \"i\", i, \"name\", \"session \" + sid, \"values\", list(sid, i, sid * i + 0.5)). "
                        + "writejson(wrote, \"state.json\"). set got to readjson(\"state.json\"). "
                        + "if got[\"sid\"] <> sid or got[\"i\"] <> i or got[\"name\"] <> \"session \" + sid or got[\"values\"]:length <> 3 or got[\"values\"][2] <> sid * i + 0.5 { print \"BAD json \" + i. }";
                    break;
                default:
                    body = "log \"s\" + sid + \" i\" + i to \"flight.log\". log \"s\" + sid + \" i\" + i to \"0:/shared.log\". "
                        + "if not exists(\"flight.log\") { print \"BAD exists \" + i. } "
                        + "copypath(\"flight.log\", \"copy.log\"). movepath(\"copy.log\", \"moved.log\"). deletepath(\"moved.log\"). "
                        + "createdir(\"d\" + i). deletepath(\"d\" + i).";
                    end = "print \"shared \" + open(\"0:/shared.log\"):readall:string:replace(char(10), \"|\").";
                    break;
            }
            return OpenFiles(archive, "boot/a.ks", new Dictionary<string, object?>
            {
                ["boot/a.ks"] = Fixture("category.ks", sid).Replace("__SETUP__", setup).Replace("__BODY__", body).Replace("__END__", end),
                ["extra.ks"] = Fixture("extra.ks", sid),
                ["lib.ks"] = Fixture("lib.ks", sid),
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
        static Result Wave(int threads, bool compiled) =>
            Wave(threads, (sid, archive) => Open(sid, compiled, archive), (result, archive) => Unfinished(result, compiled, Path.Combine(archive, "shared.log")));

        static Result Wave(int threads, Work work) =>
            Wave(threads, (sid, archive) => OpenWork(sid, work, archive), (result, archive) => Finished(result, work));

        static Result Wave(int threads, Func<int, string, string> open, Func<Result, string, string?> check)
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
                    var opened = Read(KosSimEntry.Handle(open(n + 1, archive))!);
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
                result.Millis = clock.ElapsedMilliseconds;
                result.Wrong = check(result, archive);
                return result;
            }
            finally
            {
                host.Dispose();
                KosSimEntry.Handle("{\"op\":\"closeAll\"}");
                Directory.Delete(archive, recursive: true);
            }
        }

        /* A category wave's script prints a line a pass and "done", and a Files one the lines it logged to the Archive. */
        static string? Finished(Result result, Work work)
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
                if (!said.Contains("done") || said.Count(s => s.StartsWith("pass ", StringComparison.Ordinal)) != Passes)
                {
                    return $"session {n} did not finish: {string.Join(" | ", said)}";
                }
                if (work == Work.Unpack && said.Count(s => s.StartsWith("lib ", StringComparison.Ordinal) && s.Contains($"alpha-{n + 1};")) != Passes)
                {
                    return $"session {n} did not run its compiled file {Passes} times: {string.Join(" | ", said)}";
                }
                if (work == Work.Files && !said.Contains("shared " + string.Concat(Enumerable.Range(0, Passes).Select(i => $"s{n + 1} i{i}|"))))
                {
                    return $"session {n}'s Archive does not hold its own {Passes} lines: {said.FirstOrDefault(s => s.StartsWith("shared ", StringComparison.Ordinal))}";
                }
            }
            return null;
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
                /* Every session logs to one name in the Archive, and each has to find its own lines there and no other's. */
                var logged = "shared " + string.Concat(Enumerable.Range(0, Passes).Select(i => $"s{n + 1} i{i}|"));
                if (!said.Contains(logged))
                {
                    return $"session {n}'s Archive does not hold its own {Passes} lines: {said.FirstOrDefault(s => s.StartsWith("shared ", StringComparison.Ordinal))}";
                }
            }
            return File.Exists(shared) ? "the run wrote shared.log into the Archive folder" : null;
        }
    }

    [CollectionDefinition(Name, DisableParallelization = true)]
    public sealed class KosStressCollection
    {
        /* Alone, since it closes every session and can turn the shared lock off. */
        public const string Name = "kOS stress";
    }
}
