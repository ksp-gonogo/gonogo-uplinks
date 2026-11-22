using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using kOS.Safe;
using kOS.Safe.Utilities;
using kOS.Safe.Callback;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Encapsulation;
using kOS.Safe.Execution;
using kOS.Safe.Module;
using kOS.Safe.Persistence;
using kOS.Safe.Screen;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>The objects one simulated CPU's kOS reaches, with the CPU itself so bindings can find the craft.</summary>
    public sealed class SimShared : SafeSharedObjects
    {
        public SimCpu Owner = null!;
    }

    /// <summary>
    /// One of the craft's kOS CPUs, run by the player's own kOS.Safe against the
    /// predicted craft. Its drive holds the files the CPU carries at launch, and
    /// the Archive is the player's own Ships/Script folder.
    /// </summary>
    public sealed class SimCpu
    {
        static readonly FieldInfo? YieldsField = typeof(CPU).GetField("yields", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly FieldInfo? ThreadEvent = typeof(YiedFinishedThreadedDetector).GetField("childThreadEvent", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly Regex CompileError = new(@"(\S+) line:(\d+) col:\d+ ([^\n]*)");

        public readonly KosSession Session;
        public readonly string Tag;
        public readonly HashSet<string> Locked = new(StringComparer.OrdinalIgnoreCase);
        public double Throttle;
        public Steering? Steering;
        public int Stages;
        public bool Parachutes;
        public readonly List<int> ActionGroups = new();
        internal readonly SimMessageQueue Messages = new();
        public string? Error { get; private set; }

        readonly SimShared shared;
        readonly CPU cpu;
        readonly SimClock clock = new();
        readonly SimProcessor processor;
        bool booted;
        bool running;
        /* Ticks the program has run since it started, to say once when it runs holding nothing. */
        int ranTicks;
        string? waitingFor;
        /* The file the CPU's program was started from, named on its end. */
        string program = "";
        double lastT;

        public SimCpu(KosSession session, CpuSetup setup, string? archiveDir)
        {
            Session = session;
            Tag = setup.Tag;
            shared = new SimShared { Owner = this };
            shared.Logger = new SimLogger(this);
            shared.UpdateHandler = clock;
            shared.GameEventDispatchManager = new NoGameEvents();
            var term = new SimTerminal(this);
            shared.Screen = term;
            shared.Interpreter = term;
            shared.ScriptHandler = new KSScript();
            shared.BindingMgr = new SimBindingManager(shared);
            shared.FunctionManager = new SimFunctionManager(shared);

            var volumes = new VolumeManager();
            var local = new Harddisk(setup.Capacity);
            if (archiveDir != null)
            {
                volumes.Add(new Archive(archiveDir));
            }
            volumes.Add(local);
            volumes.SwitchTo(local);
            foreach (var file in setup.Files)
            {
                if (local.SaveFile(VolumePath.FromString(file.Key), new FileContent(file.Value), verifyFreeSpace: true) == null)
                {
                    Fail($"{file.Key} does not fit on the {setup.Capacity}-byte drive of {Tag}");
                }
            }
            shared.VolumeMgr = volumes;
            processor = new SimProcessor(this, setup.Boot == null ? null : VolumePath.FromString(setup.Boot));
            shared.Processor = processor;
            cpu = new CPU(shared);
            shared.Cpu = cpu;
        }

        /// <summary>The file and line of the instruction running now, for an event raised from inside a binding.</summary>
        public (string file, int line) Where()
        {
            try
            {
                var op = cpu.GetCurrentOpcode();
                return op == null ? ("", 0) : (op.SourcePath?.ToString() ?? "", op.SourceLine);
            }
            catch (Exception)
            {
                return ("", 0);
            }
        }

        public void Event(string kind, string text)
        {
            var (file, line) = Where();
            /* kOS releases a program's locks as its context is taken away, when no instruction of it is running any more. */
            if (file == "")
            {
                file = program;
            }
            Session.Add(new SimEvent { T = Session.State.T, Kind = kind, Text = text, Cpu = Tag, File = file, Line = line });
        }

        /// <summary>Stops this CPU's script with `message`, at the file and line running now or the ones a compile error names.</summary>
        public void Fail(string message)
        {
            if (Error != null)
            {
                return;
            }
            var (file, line) = Where();
            var at = CompileError.Match(message);
            if (at.Success)
            {
                file = at.Groups[1].Value;
                line = int.Parse(at.Groups[2].Value);
                message = at.Groups[3].Value;
            }
            Error = message;
            Session.Add(new SimEvent { T = Session.State.T, Kind = "error", Text = message, Cpu = Tag, File = file, Line = line, Gap = message.EndsWith(FlightBindings.NotPredicted, StringComparison.Ordinal) });
        }

        /// <summary>True while a program runs on this CPU, rather than its terminal waiting for one.</summary>
        public bool Running => running;

        /// <summary>True once the CPU has been started, from its boot file or a program run on it.</summary>
        public bool Booted => booted;

        /// <summary>True when the CPU has a boot file to run from the pad.</summary>
        public bool HasBoot => processor.BootFilePath != null;

        /// <summary>Starts the CPU: its boot file runs, as it does when the craft leaves the editor.</summary>
        public void Boot()
        {
            if (booted || Error != null)
            {
                return;
            }
            booted = true;
            lastT = Session.State.T;
            program = processor.BootFilePath?.ToString() ?? "";
            ranTicks = 0;
            /*
             * CPU.Boot prints any pending kOS nag messages to the screen, and
             * reading them takes them from the queue the player's own kOS
             * shares. With no screen attached it reads none.
             */
            var screen = shared.Screen;
            shared.Screen = null;
            try
            {
                cpu.Boot();
            }
            finally
            {
                shared.Screen = screen;
            }
            WaitForCompile();
        }

        /// <summary>Runs `file` with `args` as if typed in the CPU's terminal. Answers false while another program is running.</summary>
        public bool Run(string file, IList<object> args)
        {
            if (Error != null)
            {
                return false;
            }
            Boot();
            if (running)
            {
                return false;
            }
            var call = new System.Text.StringBuilder($"runpath(\"{file.Replace("\"", "")}\"");
            foreach (var arg in args)
            {
                call.Append(", ");
                call.Append(arg is string s ? $"\"{s.Replace("\"", "")}\"" : Convert.ToString(arg, System.Globalization.CultureInfo.InvariantCulture));
            }
            call.Append(").");
            var command = call.ToString();
            var options = new CompilerOptions
            {
                LoadProgramsInSameAddressSpace = false,
                FuncManager = shared.FunctionManager,
                BindManager = shared.BindingMgr,
                AllowClobberBuiltins = SafeHouse.Config.AllowClobberBuiltIns,
                IsCalledFromRun = false,
            };
            try
            {
                var parts = shared.ScriptHandler.Compile(new TypedPath(command), 1, command, "interpreter", options);
                if (parts == null)
                {
                    return false;
                }
                cpu.GetInterpreterContext().AddParts(parts);
            }
            catch (Exception e)
            {
                Fail(e.Message);
                return false;
            }
            program = file;
            ranTicks = 0;
            Session.Add(new SimEvent { T = Session.State.T, Kind = "start", Text = file, Cpu = Tag, File = file });
            return true;
        }

        /// <summary>Advances the CPU one physics tick: its triggers, locks and program run one tick's instructions.</summary>
        public void Tick()
        {
            Stages = 0;
            Parachutes = false;
            ActionGroups.Clear();
            if (Error != null || !booted)
            {
                return;
            }
            var dt = Math.Max(0, Session.State.T - lastT);
            lastT = Session.State.T;
            clock.Advance(dt);
            WaitForCompile();
            var context = cpu.GetCurrentContext();
            var inProgram = context != null && context != cpu.GetInterpreterContext();
            if (inProgram && !running)
            {
                running = true;
            }
            if (inProgram && ++ranTicks == 3 && Locked.Count == 0)
            {
                Session.Add(new SimEvent { T = Session.State.T, Kind = "idle", Text = "holds nothing", Cpu = Tag, File = program });
            }
            else if (!inProgram && running)
            {
                running = false;
                if (Error == null)
                {
                    Session.Add(new SimEvent { T = Session.State.T, Kind = "end", Text = "program ended", Cpu = Tag, File = program });
                }
            }
        }

        /*
         * kOS compiles the boot file and a RUNPATH target on a worker thread, so
         * in the game a compile spans however many ticks it takes. Here it takes
         * the rest of the tick it started in, which keeps two runs of one script
         * identical.
         */
        void WaitForCompile()
        {
            if (YieldsField?.GetValue(cpu) is not IList yields)
            {
                return;
            }
            foreach (var y in yields)
            {
                var detector = y.GetType().GetField("detector")?.GetValue(y) as YieldFinishedDetector;
                if (detector is YiedFinishedThreadedDetector threaded && ThreadEvent?.GetValue(threaded) is ManualResetEvent done)
                {
                    done.WaitOne();
                }
            }
        }

        /// <summary>Says once when the script starts waiting on something the plan can supply, a target or a manoeuvre node, and forgets it once it has it.</summary>
        public void Waits(string what, bool waiting)
        {
            if (waiting && waitingFor != what)
            {
                waitingFor = what;
                Event("waits", what);
            }
            else if (!waiting && waitingFor == what)
            {
                waitingFor = null;
            }
        }

        /// <summary>Releases or takes a lock, as kOS does when a script locks or unlocks a control or its program ends.</summary>
        public void FlyByWire(string control, bool enabled)
        {
            var name = control.ToUpperInvariant();
            var was = Locked.Contains(name);
            if (enabled)
            {
                Locked.Add(name);
            }
            else
            {
                Locked.Remove(name);
            }
            if (was != enabled)
            {
                Event(enabled ? "lock" : "unlock", name.ToLowerInvariant());
            }
            if (enabled)
            {
                return;
            }
            if (name == "STEERING")
            {
                Steering = null;
            }
            if (name == "THROTTLE")
            {
                Throttle = 0;
            }
        }

        /// <summary>The path a typed command runs from, which kOS prints in an error raised by the command itself.</summary>
        sealed class TypedPath : InternalPath
        {
            readonly string command;
            public TypedPath(string command) { this.command = command; }
            public override string Line(int line) => command;
            public override string ToString() => "[Terminal]";
        }
    }

    /// <summary>The CPU's clock: one physics tick at a time, at the predicted run's own pace.</summary>
    sealed class SimClock : UpdateHandler
    {
        public void Advance(double dt) => UpdateFixedObservers(dt);
    }

    sealed class SimLogger : ILogger
    {
        readonly SimCpu cpu;
        public SimLogger(SimCpu cpu) { this.cpu = cpu; }
        public void Log(string text) { }
        public void Log(Exception e) => cpu.Fail(e.Message);
        public void SuperVerbose(string s) { }
        public void LogWarning(string s) { }
        public void LogWarningAndScreen(string s) => cpu.Event("note", s);
        public void LogException(Exception exception) => cpu.Fail(exception.Message);
        public void LogError(string s) { }
    }

    sealed class SimProcessor : IProcessor
    {
        readonly SimCpu cpu;
        public SimProcessor(SimCpu cpu, VolumePath? boot) { this.cpu = cpu; BootFilePath = boot!; }
        public VolumePath BootFilePath { get; }
        public string Tag => cpu.Tag;
        public int KOSCoreId => 1;
        public bool HasBooted => cpu.Booted;
        public void SetMode(ProcessorModes newProcessorMode) { }
        public bool CheckCanBoot() => true;
    }

    sealed class NoGameEvents : IGameEventDispatchManager
    {
        public void SetDispatcherFor(ProgramContext context) { }
        public void RemoveDispatcherFor(ProgramContext context) { }
        public void Clear() { }
    }

    /// <summary>The CPU's screen and terminal. Nothing is drawn; each PRINT becomes an event.</summary>
    sealed class SimTerminal : ScreenBuffer, IInterpreter, IScreenBuffer
    {
        readonly SimCpu cpu;
        public SimTerminal(SimCpu cpu) { this.cpu = cpu; SetSize(36, 50); }
        void IScreenBuffer.Print(string text) { Record(text); Print(text); }
        void IScreenBuffer.Print(string text, bool addNewLine) { Record(text); Print(text, addNewLine); }
        void Record(string text) => cpu.Event("print", text);
        public void Type(char ch) { }
        public bool SpecialKey(char key) => false;
        public string GetCommandHistoryAbsolute(int absoluteIndex) => "";
        public void SetInputLock(bool isLocked) { }
        public bool IsAtStartOfCommand() => true;
        public bool IsWaitingForCommand() => true;
        public void Reset() { }
    }
}
