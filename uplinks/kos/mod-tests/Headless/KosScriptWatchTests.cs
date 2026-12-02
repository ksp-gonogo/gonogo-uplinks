// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Gonogo.KosUplink;
using Gonogo.KosUplink.Sim;
using Gonogo.KosUplink.Tests.Sim;
using kOS.Safe;
using kOS.Safe.Compilation;
using kOS.Safe.Encapsulation;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using Xunit;

namespace GonogoKosUplink.Tests.Headless
{
    /// <summary>
    /// The <c>kos.scripts</c> rows as read off real kOS.Safe CPUs running real
    /// scripts: each CPU is looked at after every physics tick, as the game's
    /// frame looks at it.
    /// </summary>
    [Collection(KosArchiveCollection.Name)]
    public class KosScriptWatchTests : IDisposable
    {
        private const double Tick = 0.02;

        private readonly string _archive = Path.Combine(Path.GetTempPath(), "kos-scripts-" + Guid.NewGuid().ToString("N"));

        public KosScriptWatchTests()
        {
            HeadlessKos.Start();
            Directory.CreateDirectory(_archive);
        }

        public void Dispose() => Directory.Delete(_archive, true);

        private void Script(string name, string text) => File.WriteAllText(Path.Combine(_archive, name), text);

        /// <summary>CPUs in one simulated session, watched the way the Uplink watches the game's.</summary>
        private sealed class Rig
        {
            public readonly KosScriptTracker Tracker = new KosScriptTracker();
            public readonly KosScriptReader Reader = new KosScriptReader("gonogo");
            public readonly KosLoggerWatch Watch = new KosLoggerWatch();
            public readonly List<string> Heard = new List<string>();
            public readonly KosSession Session;
            private readonly List<SimCpu> _cpus;
            public readonly HashSet<int> Groups = new HashSet<int>();
            public bool Node;
            public bool Target;
            public bool Powered = true;
            public int Ticks;

            public double Ut => Ticks * Tick;

            public Rig(string archive, params CpuSetup[] setups)
            {
                Session = new KosSession(setups, archive);
                _cpus = setups.Select(s => Session.Cpu(s.Tag)!).ToList();
                for (var i = 0; i < _cpus.Count; i++)
                {
                    Shared(i).SoundMaker = new Silent();
                    // The simulation's own logger stops a CPU at its first error, which the game's does not.
                    Shared(i).Logger = new Recording();
                    Hear(i);
                }
            }

            public CPU Cpu(int index) => (CPU)Field(_cpus[index], "cpu");

            public SafeSharedObjects Shared(int index) => (SafeSharedObjects)Field(_cpus[index], "shared");

            private static object Field(object o, string name) =>
                o.GetType().GetField(name, BindingFlags.NonPublic | BindingFlags.Instance)!.GetValue(o)!;

            private void Hear(int index)
            {
                var shared = Shared(index);
                var cpu = Cpu(index);
                Watch.Watch(shared, error =>
                {
                    Heard.Add(error.Message);
                    Reader.Failed(Tracker, index, cpu, error, Ut);
                });
            }

            public KosCpuScripts Row(int index = 0) => Tracker.Rows.Single(r => r.CoreId == index);

            public void Step(int ticks = 1)
            {
                for (var n = 0; n < ticks; n++, Ticks++)
                {
                    var state = new CraftState
                    {
                        T = Ut, Stage = 2, Status = "PRELAUNCH", Body = "Kerbin", BodyMu = 3.5316e12, BodyRadius = 6e5, Altitude = 75,
                        Position = new Vec(600075, 0, 0), Velocity = new Vec(0, 174.9, 0), Mass = 5,
                    };
                    foreach (var g in Groups)
                    {
                        state.ActionGroups.Add(g);
                    }
                    for (var g = 1; g <= 10; g++)
                    {
                        state.PlanGroups.Add(g);
                    }
                    if (Node)
                    {
                        state.Nodes.Add(new NodeState { Id = "n", At = 1000, BurnVector = new Vec(0, 50, 0), Prograde = 50 });
                    }
                    if (Target)
                    {
                        state.Target = new TargetState { Name = "Mun", Position = new Vec(1.2e7, 0, 0) };
                    }
                    Session.Step(state);
                    for (var i = 0; i < _cpus.Count; i++)
                    {
                        var sample = Powered ? Reader.Read(i, Cpu(i)) : new KosScriptSample { Powered = false };
                        Tracker.Observe(i, sample, Ut);
                    }
                }
            }

            public void For(double seconds) => Step((int)Math.Round(seconds / Tick));

            /// <summary>Starts a script the way <c>kos.run</c> starts one.</summary>
            public void KosRun(string path, int index = 0)
            {
                var cpu = Cpu(index);
                var shared = Shared(index);
                cpu.SetGlobal("$gonogorun", new StringValue(path));
                var options = new CompilerOptions
                {
                    LoadProgramsInSameAddressSpace = true, FuncManager = shared.FunctionManager, BindManager = shared.BindingMgr,
                    AllowClobberBuiltins = false, IsCalledFromRun = false,
                };
                shared.ScriptHandler.ClearContext("program");
                cpu.SwitchToProgramContext();
                var start = GlobalPath.FromVolumePath(VolumePath.FromString("/run"), "gonogo");
                cpu.YieldProgram(YieldFinishedCompile.RunScript(start, 1, "RUNPATH(gonogorun).", "program", options));
            }

            /// <summary>Types a line at the prompt.</summary>
            public void Type(string line, int index = 0)
            {
                var shared = Shared(index);
                var options = new CompilerOptions
                {
                    LoadProgramsInSameAddressSpace = false, FuncManager = shared.FunctionManager, BindManager = shared.BindingMgr,
                    AllowClobberBuiltins = false, IsCalledFromRun = false,
                };
                var parts = shared.ScriptHandler.Compile(new Prompt(line), 1, line, "interpreter", options);
                Cpu(index).GetInterpreterContext().AddParts(parts);
            }

            private sealed class Prompt : InternalPath
            {
                private readonly string _line;
                public Prompt(string line) => _line = line;
                public override string Line(int line) => _line;
                public override string ToString() => "[Terminal]";
            }
        }

        private static CpuSetup Plain(string tag = "flight") => new CpuSetup { Tag = tag, Capacity = 10000 };

        private Rig Booted(params CpuSetup[] setups)
        {
            var rig = new Rig(_archive, setups.Length == 0 ? new[] { Plain() } : setups);
            for (var i = 0; i < (setups.Length == 0 ? 1 : setups.Length); i++)
            {
                rig.Session.Cpu(setups.Length == 0 ? "flight" : setups[i].Tag)!.Boot();
            }
            rig.Step(3);
            return rig;
        }

        [Fact]
        public void A_cpu_at_its_prompt_is_idle_with_nothing_listed()
        {
            var row = Booted().Row();

            Assert.Equal("idle", row.Activity);
            Assert.Null(row.Script);
            Assert.Null(row.WaitingFor);
            Assert.Empty(row.Recent);
        }

        [Fact]
        public void A_busy_script_runs_then_ends()
        {
            Script("busy.ks", "set i to 0.\nuntil i > 3000 {\n  set i to i + 1.\n}\n");
            var rig = Booted();

            rig.KosRun("0:/busy.ks");
            rig.Step(10);

            Assert.Equal("running", rig.Row().Activity);
            Assert.Equal("0:/busy.ks", rig.Row().Script);

            rig.For(20);

            Assert.Equal("idle", rig.Row().Activity);
            Assert.Null(rig.Row().Script);
            var end = Assert.Single(rig.Row().Recent);
            Assert.Equal(("0:/busy.ks", "ended"), (end.Script, end.How));
            Assert.Null(end.Message);
            Assert.InRange(end.At, 0.2, 20);
        }

        [Theory]
        [InlineData("wait until ag1.", "actionGroups", new[] { 1 })]
        [InlineData("wait until ag1 or ag2.", "actionGroups", new[] { 1, 2 })]
        [InlineData("wait until ag10 and ag3.", "actionGroups", new[] { 3, 10 })]
        [InlineData("wait until hasnode.", "maneuverNode", null)]
        [InlineData("wait until hastarget.", "target", null)]
        [InlineData("wait until not ag1.", "condition", null)]
        [InlineData("wait until false.", "condition", null)]
        [InlineData("wait until ag1 and ship:altitude > 100000.", "condition", null)]
        [InlineData("wait until ag1 or hasnode.", "condition", null)]
        [InlineData("wait 100.", "time", null)]
        public void A_wait_says_what_it_is_for_once_it_has_stood(string wait, string kind, int[]? groups)
        {
            Script("wait.ks", "print 1.\n" + wait + "\n");
            var rig = Booted();
            if (wait == "wait until not ag1.")
            {
                rig.Groups.Add(1);
            }

            rig.KosRun("0:/wait.ks");
            rig.Step(8);
            Assert.Equal("running", rig.Row().Activity);
            Assert.Null(rig.Row().WaitingFor);

            rig.For(1);

            Assert.Equal("waiting", rig.Row().Activity);
            Assert.Equal(kind, rig.Row().WaitingFor!.Kind);
            Assert.Equal(groups, rig.Row().WaitingFor!.ActionGroups?.ToArray());
        }

        [Fact]
        public void A_wait_that_comes_goes_back_to_running_and_the_script_ends()
        {
            Script("two.ks", "wait until ag1.\nwait until ag2.\nwait 3.\n");
            var rig = Booted();
            rig.KosRun("0:/two.ks");
            rig.For(1.5);
            Assert.Equal(new[] { 1 }, rig.Row().WaitingFor!.ActionGroups!.ToArray());

            rig.Groups.Add(1);
            rig.For(1.5);
            Assert.Equal(new[] { 2 }, rig.Row().WaitingFor!.ActionGroups!.ToArray());

            rig.Groups.Add(2);
            rig.For(1.5);
            Assert.Equal("time", rig.Row().WaitingFor!.Kind);

            rig.For(4);
            Assert.Equal("idle", rig.Row().Activity);
            Assert.Equal("ended", Assert.Single(rig.Row().Recent).How);
        }

        [Fact]
        public void A_control_loop_of_short_waits_stays_running_and_changes_no_row()
        {
            Script("loop.ks", "set t to time:seconds.\nuntil false {\n  wait 0.1.\n  wait 0.\n  wait until true.\n}\n");
            var rig = Booted();
            rig.KosRun("0:/loop.ks");
            rig.For(1);

            var rows = new HashSet<IReadOnlyList<KosCpuScripts>>();
            for (var i = 0; i < 500; i++)
            {
                rig.Step();
                rows.Add(rig.Tracker.Rows);
            }

            Assert.Equal("running", rig.Row().Activity);
            Assert.Single(rows);
        }

        [Fact]
        public void A_loop_of_waits_under_a_second_stays_running()
        {
            Script("loop.ks", "until false {\n  wait 0.8.\n}\n");
            var rig = Booted();
            rig.KosRun("0:/loop.ks");
            rig.For(1);

            var activities = new HashSet<string?>();
            for (var i = 0; i < 500; i++)
            {
                rig.Step();
                activities.Add(rig.Row().Activity);
            }

            Assert.Equal(new string?[] { "running" }, activities);
        }

        [Fact]
        public void A_boot_file_is_listed_under_its_own_name_and_its_error_too()
        {
            var setup = Plain();
            setup.Boot = "boot/go.ks";
            setup.Files["boot/go.ks"] = "wait 2.\nset x to 0.\nprint 1/x.\n";
            var rig = new Rig(_archive, setup);

            rig.For(1.5);
            Assert.Equal("waiting", rig.Row().Activity);
            Assert.EndsWith(":/boot/go.ks", rig.Row().Script);

            rig.For(2);

            Assert.Equal("idle", rig.Row().Activity);
            var end = Assert.Single(rig.Row().Recent);
            Assert.Equal("error", end.How);
            Assert.EndsWith(":/boot/go.ks", end.Script);
            Assert.Equal(end.Script, end.ErrorFile);
            Assert.Equal(3, end.Line);
            Assert.Contains("Infinity", end.Message);
            Assert.Single(rig.Heard);
        }

        [Fact]
        public void A_boot_file_that_does_not_compile_is_listed_as_an_error()
        {
            var setup = Plain();
            setup.Boot = "boot/bad.ks";
            setup.Files["boot/bad.ks"] = "print (.\n";
            var rig = new Rig(_archive, setup);

            rig.For(2);

            Assert.Equal("idle", rig.Row().Activity);
            var end = Assert.Single(rig.Row().Recent);
            Assert.Equal("error", end.How);
            Assert.NotNull(end.Message);
        }

        [Fact]
        public void An_error_in_a_script_that_ends_between_two_looks_is_still_listed()
        {
            Script("now.ks", "print nosuchthing.\n");
            var rig = Booted();

            rig.KosRun("0:/now.ks");
            rig.For(1);

            var end = Assert.Single(rig.Row().Recent);
            Assert.Equal(("error", 1), (end.How, end.Line));
            Assert.Equal("0:/now.ks", end.ErrorFile);
        }

        [Fact]
        public void A_called_file_is_named_beside_the_one_started()
        {
            Script("calls.ks", "runpath(\"0:/called.ks\").\nwait 3.\n");
            Script("called.ks", "wait until ag1.\n");
            var rig = Booted();
            rig.KosRun("0:/calls.ks");
            rig.For(1.5);

            Assert.Equal("0:/calls.ks", rig.Row().Script);
            Assert.Equal("0:/called.ks", rig.Row().InScript);
            Assert.Equal("waiting", rig.Row().Activity);

            rig.Groups.Add(1);
            rig.For(1);

            Assert.Equal("0:/calls.ks", rig.Row().Script);
            Assert.Null(rig.Row().InScript);

            rig.For(3);
            Assert.Equal("0:/calls.ks", Assert.Single(rig.Row().Recent).Script);
        }

        [Fact]
        public void An_error_in_a_called_file_names_both()
        {
            Script("calls.ks", "runpath(\"0:/broken.ks\").\n");
            Script("broken.ks", "wait 1.\nprint nosuchthing.\n");
            var rig = Booted();
            rig.KosRun("0:/calls.ks");

            rig.For(2);

            var end = Assert.Single(rig.Row().Recent);
            Assert.Equal(("0:/calls.ks", "0:/broken.ks", 2), (end.Script, end.ErrorFile, end.Line));
        }

        [Fact]
        public void A_script_run_from_the_prompt_counts_and_a_typed_command_does_not()
        {
            Script("short.ks", "wait 1.\n");
            var rig = Booted();

            rig.Type("print nosuchthing.");
            rig.For(1);
            Assert.Empty(rig.Row().Recent);
            Assert.Equal("idle", rig.Row().Activity);
            Assert.Single(rig.Heard);

            rig.Type("runpath(\"0:/short.ks\").");
            rig.For(0.8);
            Assert.Equal("0:/short.ks", rig.Row().Script);
            rig.For(1);

            Assert.Equal("ended", Assert.Single(rig.Row().Recent).How);
        }

        [Fact]
        public void Ctrl_c_reads_as_ended()
        {
            Script("never.ks", "wait until false.\n");
            var rig = Booted();
            rig.KosRun("0:/never.ks");
            rig.For(1);

            rig.Cpu(0).BreakExecution(true);
            rig.Step(2);

            Assert.Equal("ended", Assert.Single(rig.Row().Recent).How);
        }

        [Fact]
        public void Power_lost_under_a_script_is_said()
        {
            Script("never.ks", "wait until false.\n");
            var rig = Booted();
            rig.KosRun("0:/never.ks");
            rig.For(1);

            rig.Powered = false;
            rig.Step();

            Assert.Equal("idle", rig.Row().Activity);
            Assert.Equal(("0:/never.ks", "poweredOff"), (rig.Row().Recent[0].Script, rig.Row().Recent[0].How));
        }

        [Fact]
        public void Two_cpus_are_followed_apart()
        {
            Script("a.ks", "wait until ag1.\n");
            Script("b.ks", "wait 1.\nprint nosuchthing.\n");
            var rig = Booted(Plain("flight"), Plain("science"));

            rig.KosRun("0:/a.ks", 0);
            rig.KosRun("0:/b.ks", 1);
            rig.For(2);

            Assert.Equal(("waiting", "0:/a.ks"), (rig.Row(0).Activity, rig.Row(0).Script));
            Assert.Empty(rig.Row(0).Recent);
            Assert.Equal("idle", rig.Row(1).Activity);
            Assert.Equal(("0:/b.ks", "error"), (rig.Row(1).Recent[0].Script, rig.Row(1).Recent[0].How));
        }

        [Fact]
        public void Five_ends_are_kept_newest_first()
        {
            /* Written before the CPUs start: a session reads the Archive folder as it stood when it first looked. */
            for (var i = 1; i <= 7; i++)
            {
                Script("n" + i + ".ks", "wait 0.2.\n");
            }
            var rig = Booted();
            for (var i = 1; i <= 7; i++)
            {
                rig.KosRun("0:/n" + i + ".ks");
                rig.For(0.6);
            }

            Assert.Equal(
                new[] { "0:/n7.ks", "0:/n6.ks", "0:/n5.ks", "0:/n4.ks", "0:/n3.ks" },
                rig.Row().Recent.Select(e => e.Script));
        }

        [Fact]
        public void Two_listeners_on_one_cpu_each_hear_an_error_once_and_kos_logs_it_once_in_order()
        {
            var rig = new Rig(_archive, Plain());
            var kos = new Recording();
            var shared = rig.Shared(0);
            shared.Logger = kos;
            var first = new KosLoggerWatch();
            var second = new KosLoggerWatch();
            var heard = new List<string>();

            for (var pass = 0; pass < 5; pass++)
            {
                first.Watch(shared, e => heard.Add("first " + e.Message));
                second.Watch(shared, e => heard.Add("second " + e.Message));
            }
            shared.Logger.Log("before");
            shared.Logger.Log(new InvalidOperationException("boom"));
            shared.Logger.Log("after");

            Assert.Equal(new[] { "second boom", "first boom" }, heard);
            Assert.Equal(new[] { "before", "boom", "after" }, kos.Calls);
        }

        [Fact]
        public void A_listener_that_throws_leaves_kos_logging()
        {
            var rig = new Rig(_archive, Plain());
            var kos = new Recording();
            var shared = rig.Shared(0);
            shared.Logger = kos;
            new KosLoggerWatch().Watch(shared, _ => throw new InvalidOperationException());

            shared.Logger.Log(new InvalidOperationException("boom"));

            Assert.Equal(new[] { "boom" }, kos.Calls);
        }

        [Fact]
        public void A_cpu_kos_will_not_describe_is_unknown_and_nothing_is_listed_as_ended()
        {
            Script("never.ks", "wait until false.\n");
            var rig = Booted();
            rig.KosRun("0:/never.ks");
            rig.For(1);

            rig.Tracker.Observe(0, rig.Reader.Read(0, new object()), rig.Ut);

            Assert.Null(rig.Row().Activity);
            Assert.Null(rig.Row().Script);
            Assert.Empty(rig.Row().Recent);

            rig.Step();
            Assert.Equal("0:/never.ks", rig.Row().Script);
        }

        /// <summary>
        /// The look is taken every frame, so a look that finds nothing new must
        /// build nothing and cost far less than a physics tick.
        /// </summary>
        [Theory]
        [InlineData("wait until ag1.")]
        [InlineData("set i to 0.\nuntil false {\n  set i to i + 1.\n}")]
        [InlineData("wait 100000.")]
        public void A_look_that_finds_nothing_new_is_cheap(string body)
        {
            Script("cost.ks", body + "\n");
            var rig = Booted();
            rig.KosRun("0:/cost.ks");
            rig.For(1);
            var cpu = rig.Cpu(0);
            const int looks = 20000;
            for (var i = 0; i < 1000; i++)
            {
                rig.Tracker.Observe(0, rig.Reader.Read(0, cpu), rig.Ut);
            }

            var seen = new HashSet<int> { 0 };
            var allocated = GC.GetAllocatedBytesForCurrentThread();
            var clock = System.Diagnostics.Stopwatch.StartNew();
            for (var i = 0; i < looks; i++)
            {
                rig.Tracker.Observe(0, rig.Reader.Read(0, cpu), rig.Ut);
                rig.Tracker.Retain(seen);
                rig.Reader.Retain(seen);
            }
            clock.Stop();
            var bytes = (GC.GetAllocatedBytesForCurrentThread() - allocated) / (double)looks;
            var micros = clock.Elapsed.TotalMilliseconds * 1000 / looks;

            Console.WriteLine($"kos.scripts look [{body.Split('\n')[0]}]: {micros:0.000} us, {bytes:0.0} bytes");
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "kos-scripts-cost.txt"), $"{body.Split('\n')[0]}: {micros:0.000} us, {bytes:0.0} bytes per CPU per look\n");
            Assert.True(micros < 20, micros + " us");
            Assert.True(bytes < 200, bytes + " bytes");
        }

        private sealed class Silent : kOS.Safe.Sound.ISoundMaker
        {
            public bool BeginFileSound(string soundName, float volume = 1f) => false;
            public kOS.Safe.Sound.IVoice GetVoice(int num) => null!;
            public void StopAllVoices() { }
            public string GetWaveName(int voiceNum) => "";
            public bool SetWave(int num, string waveName) => false;
        }

        private sealed class Recording : ILogger
        {
            public List<string> Calls { get; } = new List<string>();
            public void Log(string text) => Calls.Add(text);
            public void Log(Exception e) => Calls.Add(e.Message);
            public void SuperVerbose(string s) { }
            public void LogWarning(string s) { }
            public void LogWarningAndScreen(string s) { }
            public void LogException(Exception exception) { }
            public void LogError(string s) { }
        }
    }
}
