using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using Gonogo.KosUplink.Sim;
using kOS.Safe;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using kOS.Safe.Utilities;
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

        [Theory]
        [InlineData("print sqrt(16) + 1.")]
        [InlineData("writejson(list(1, 2), \"a.json\"). print readjson(\"a.json\"):length.")]
        [InlineData("log \"x\" to \"a.txt\". print exists(\"a.txt\"). copypath(\"a.txt\", \"b.txt\"). deletepath(\"b.txt\").")]
        public void A_tick_that_reaches_none_of_it_runs_while_another_thread_holds_the_lock(string work)
        {
            var session = Open("print \"before\". wait 0. " + work + " print \"after\".\nwait 1.\n");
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

    /// <summary>
    /// Shows that kOS's instruction ids, handed out from one counter every compile and
    /// every unpacked .ksm draws on, repeat within one program when threads draw together.
    /// </summary>
    [Collection(KosStressCollection.Name)]
    public class KosInstructionIdTests
    {
        public KosInstructionIdTests() => HeadlessKos.Start();

        const string Source = "set total to 0. until total >= 3 { set total to total + 1. print \"n\" + total + sqrt(total). if total = 2 { log total to \"a.log\". } }";

        sealed class Named : InternalPath
        {
            readonly string name;
            public Named(string name) => this.name = name;
            public override string Line(int line) => Source;
            public override string ToString() => name;
        }

        static List<CodePart> Compile()
        {
            var shared = new SimShared { ScriptHandler = new SimScript() };
            var functions = new SimFunctionManager(shared);
            functions.Load();
            var options = new CompilerOptions
            {
                LoadProgramsInSameAddressSpace = false,
                FuncManager = functions,
                BindManager = new SimBindingManager(shared),
                IsCalledFromRun = true,
            };
            return shared.ScriptHandler.Compile(new Named("a.ks"), 1, Source, "program", options);
        }

        static List<CodePart> Unpack(byte[] bytes)
        {
            lock (KosShared.Hold(KosShared.Shared.Run))
            {
                return CompiledObject.UnPack(new Named("a.ksm"), "0", bytes);
            }
        }

        static string? Repeated(IEnumerable<CodePart> parts)
        {
            var seen = new HashSet<int>();
            foreach (var part in parts)
            {
                foreach (var code in part.MergeSections())
                {
                    if (!seen.Add(code.Id))
                    {
                        return $"instruction id {code.Id} given twice";
                    }
                }
            }
            return null;
        }

        static string? Hammer(KosShared.Shared lockKind, Func<List<CodePart>> make)
        {
            string? seen = null;
            KosShared.Unguarded = lockKind;
            try
            {
                for (var round = 0; round < 200 && seen == null; round++)
                {
                    var found = new string?[8];
                    var threads = Enumerable.Range(0, 8).Select(n => new Thread(() =>
                    {
                        try
                        {
                            for (var i = 0; i < 20 && found[n] == null; i++)
                            {
                                found[n] = Repeated(make());
                            }
                        }
                        catch (Exception e)
                        {
                            found[n] = e.Message;
                        }
                    })).ToList();
                    threads.ForEach(t => t.Start());
                    threads.ForEach(t => t.Join());
                    seen = found.FirstOrDefault(f => f != null);
                }
            }
            finally
            {
                KosShared.Unguarded = KosShared.Shared.None;
            }
            return seen;
        }

        [Fact]
        public void Compiles_on_several_threads_give_each_program_its_own_instruction_ids() =>
            Assert.Null(Hammer(KosShared.Shared.None, () => Compile()));

        [Fact]
        public void Compiles_on_several_threads_without_the_lock_are_seen_to_repeat_an_instruction_id() =>
            Assert.NotNull(Hammer(KosShared.Shared.Compile, () => Compile()));

        [PacksCompiledFilesFact]
        public void Unpacks_on_several_threads_give_each_program_its_own_instruction_ids()
        {
            var bytes = new FileContent(Compile()).Bytes;
            Assert.Null(Hammer(KosShared.Shared.None, () => Unpack(bytes)));
        }

        [PacksCompiledFilesFact]
        public void Unpacks_on_several_threads_without_the_lock_are_seen_to_repeat_an_instruction_id()
        {
            var bytes = new FileContent(Compile()).Bytes;
            Assert.NotNull(Hammer(KosShared.Shared.Run, () => Unpack(bytes)));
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
