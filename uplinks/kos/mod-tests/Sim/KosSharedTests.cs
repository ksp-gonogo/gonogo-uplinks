using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>The simulation's one lock around what kOS.Safe keeps for every CPU at once.</summary>
    [Collection(GonogoKosUplink.Tests.Headless.KosArchiveCollection.Name)]
    public class KosSharedTests
    {
        public KosSharedTests() => HeadlessKos.Start();

        const string Lib = "function twice { parameter x. return x * 2. }\nprint \"lib \" + twice(21).\n";

        static KosSession Open(string boot, string? archive = null) => new(new[]
        {
            new CpuSetup
            {
                Tag = "flight",
                Boot = "boot/a.ks",
                Capacity = 100_000,
                Files = new Dictionary<string, string> { ["boot/a.ks"] = boot, ["lib.ks"] = Lib },
            },
        }, archive);

        static List<string> Step(KosSession session, int tick) =>
            session.Review(new[] { new CraftState { T = tick * 0.02, Stage = 2, Status = "FLYING" } }, new CraftCommand(), 0.01, 0.5)
                .Events.Select(e => $"{e.Kind}:{e.Text}").ToList();

        static int StepUntil(KosSession session, int tick, string said)
        {
            for (var end = tick + 200; tick < end;)
            {
                if (Step(session, tick++).Contains(said))
                {
                    return tick;
                }
            }
            throw new InvalidOperationException($"no {said} in 200 ticks");
        }

        [PacksCompiledFilesTheory]
        /* A compile to a file packs on the tick after the one it compiled in, so this one is held with the compile already over. */
        [InlineData("print \"before\". compile \"lib.ks\" to \"lib.ksm\".")]
        [InlineData("compile \"lib.ks\" to \"lib.ksm\". print \"before\". wait 0. runpath(\"lib.ksm\").")]
        [InlineData("compile \"lib.ks\" to \"lib.ksm\". print \"before\". wait 0. runoncepath(\"lib.ksm\").")]
        public void A_tick_that_packs_or_runs_a_compiled_file_waits_for_the_lock(string script) =>
            A_tick_that_reaches_what_every_CPU_shares_waits_for_the_lock(script);

        [Theory]
        [InlineData("print \"before\". wait 0. runpath(\"lib.ks\").")]
        [InlineData("print \"before\". wait 0. writejson(list(1, 2), \"a.json\").")]
        [InlineData("writejson(list(1, 2), \"a.json\"). print \"before\". wait 0. print readjson(\"a.json\"):length.")]
        [InlineData("print \"before\". wait 0. print random().")]
        [InlineData("print \"before\". wait 0. randomseed(\"k\", 4).")]
        [InlineData("print \"before\". wait 0. log \"x\" to \"a.txt\".")]
        public void A_tick_that_reaches_what_every_CPU_shares_waits_for_the_lock(string script)
        {
            var session = Open(script + "\nprint \"after\".\nwait 1.\n");
            var tick = StepUntil(session, 0, "print:before");
            var done = new ManualResetEventSlim();
            Exception? failed = null;
            var other = new Thread(() =>
            {
                try
                {
                    StepUntil(session, tick, "print:after");
                }
                catch (Exception e)
                {
                    failed = e;
                }
                done.Set();
            }) { IsBackground = true };

            lock (KosShared.Gate)
            {
                other.Start();
                Assert.False(done.Wait(300));
            }

            Assert.True(done.Wait(TimeSpan.FromSeconds(10)));
            Assert.Null(failed);
        }

        [Fact]
        public void A_tick_that_reaches_none_of_it_runs_while_another_thread_holds_the_lock()
        {
            var session = Open("print \"before\". wait 0. print sqrt(16) + 1. print \"after\".\nwait 1.\n");
            var tick = StepUntil(session, 0, "print:before");
            var done = new ManualResetEventSlim();

            lock (KosShared.Gate)
            {
                new Thread(() => { StepUntil(session, tick, "print:after"); done.Set(); }) { IsBackground = true }.Start();
                Assert.True(done.Wait(TimeSpan.FromSeconds(10)));
            }
        }

        [PacksCompiledFilesFact]
        public void Sessions_on_several_threads_compile_and_run_their_own_files_without_mixing_them()
        {
            var archive = Directory.CreateTempSubdirectory("kos-shared").FullName;
            try
            {
                var failures = new List<string>();
                var threads = Enumerable.Range(0, 4).Select(n => new Thread(() =>
                {
                    try
                    {
                        for (var i = 0; i < 25; i++)
                        {
                            var session = Open(
                                $"compile \"lib.ks\" to \"lib.ksm\". runpath(\"lib.ksm\"). writejson(list({n}), \"a.json\"). " +
                                $"log \"{n}\" to \"0:/shared.txt\". print \"n\" + readjson(\"a.json\")[0] + open(\"0:/shared.txt\"):name.\nwait 1.\n", archive);
                            var said = new List<string>();
                            for (var t = 0; t < 60; t++)
                            {
                                said.AddRange(Step(session, t));
                            }
                            if (!said.Contains("print:lib 42") || !said.Any(s => s.StartsWith($"print:n{n}", StringComparison.Ordinal)))
                            {
                                throw new InvalidOperationException(string.Join(" | ", said));
                            }
                        }
                    }
                    catch (Exception e)
                    {
                        lock (failures)
                        {
                            failures.Add(e.Message);
                        }
                    }
                })).ToList();

                threads.ForEach(t => t.Start());
                threads.ForEach(t => t.Join());

                Assert.Empty(failures);
            }
            finally
            {
                Directory.Delete(archive, recursive: true);
            }
        }
    }

    /// <summary>Whether kOS can pack a compiled file here, which takes the zip library kOS ships beside its own assemblies.</summary>
    static class CompiledFiles
    {
        public const string Missing = "kOS's ICSharpCode.SharpZipLib.dll is not in GameData/kOS/Plugins, so no file can be compiled to a .ksm";

        public static bool Pack()
        {
            try
            {
                return System.Reflection.Assembly.Load("ICSharpCode.SharpZipLib") != null;
            }
            catch (Exception)
            {
                return false;
            }
        }
    }

    sealed class PacksCompiledFilesFactAttribute : FactAttribute
    {
        public PacksCompiledFilesFactAttribute()
        {
            if (!CompiledFiles.Pack())
            {
                Skip = CompiledFiles.Missing;
            }
        }
    }

    sealed class PacksCompiledFilesTheoryAttribute : TheoryAttribute
    {
        public PacksCompiledFilesTheoryAttribute()
        {
            if (!CompiledFiles.Pack())
            {
                Skip = CompiledFiles.Missing;
            }
        }
    }
}
