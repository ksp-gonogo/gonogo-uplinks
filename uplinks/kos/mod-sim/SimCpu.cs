using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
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
    /// the Archive is the run's own view of the player's Ships/Script folder.
    /// </summary>
    public sealed partial class SimCpu
    {
        static readonly FieldInfo? YieldsField = typeof(CPU).GetField("yields", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly FieldInfo? ThreadEvent = typeof(YiedFinishedThreadedDetector).GetField("childThreadEvent", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly Regex CompileError = new(@"(\S+) line:(\d+) col:\d+ ([^\r\n]*)");
        /* The first line of a syntax error, which names a line and no file. */
        static readonly Regex SyntaxError = new(@"^(Syntax: [^\r\n]* at line (\d+))\r?(\n|$)");
        static readonly FieldInfo? CompilingPath = typeof(YieldFinishedCompile).GetField("path", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly FieldInfo? CompileMode = typeof(YieldFinishedCompile).GetField("compileMode", BindingFlags.NonPublic | BindingFlags.Instance);
        static readonly Regex GroupRead = new(@"^push \$ag([1-9]|10)$", RegexOptions.IgnoreCase);
        /* The furthest a WAIT UNTIL's branch back to its wait can sit past the instruction reading an action group. */
        const int ConditionReach = 64;

        public readonly KosSession Session;
        public readonly string Tag;
        public readonly HashSet<string> Locked = new(StringComparer.OrdinalIgnoreCase);
        public double Throttle;
        public Steering? Steering;
        /// <summary>How many times this CPU's scripts have locked the steering.</summary>
        public int SteeringLocks;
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
        /* Set when the program stopped at a wait for an action group no step of the plan fires, or at one that never ends with nothing left to act. */
        bool parked;
        /* Ticks the program has run since it started, to say once when it runs holding nothing. */
        int ranTicks;
        int idleTicks;
        int standTicks;
        /* The wait the program last said it stands at, with the craft's stage then. */
        (int Top, int Stage) stood = (-1, -1);
        /* Seconds a script sits in one timed wait before it is said to sleep, so a loop of short waits says nothing. */
        const double AsleepAfter = 1;

        /* The timed wait the program is in, since when, and whether it has been said. */
        (object? Timer, double Since, bool Said) sleep;
        /* True once the program the CPU was last booted or given has run some of its own code, or has ended. */
        bool underWay;
        /* The program last looked through for a stage, how long it was then, and what was found. */
        (List<Opcode>? Program, int Length, bool Stages) looked;
        string? waitingFor;
        /* The first and last instruction of the WAIT UNTIL the script waits in, or -1 when it reads what it waits on some other way. */
        int waitTop = -1;
        int waitEnd = -1;
        /* The file the CPU's program was started from, named on its end. */
        string program = "";
        /* The file kOS last compiled for this CPU to run. */
        string compiling = "";
        double lastT;

        /// <summary>The objects this CPU's kOS reaches, for reading its bindings.</summary>
        internal SimShared Shared => shared;

        public SimCpu(KosSession session, CpuSetup setup, Volume? archive)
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
            shared.ScriptHandler = new SimScript();
            shared.BindingMgr = new SimBindingManager(shared);
            shared.FunctionManager = new SimFunctionManager(shared);

            var volumes = new VolumeManager();
            var local = new Harddisk(setup.Capacity);
            if (archive != null)
            {
                volumes.Add(archive);
            }
            volumes.Add(local);
            volumes.SwitchTo(local);
            var launched = setup.Files.Select(f => (Path: f.Key, Content: new FileContent(f.Value)))
                .Concat(setup.Compiled.Select(f => (Path: f.Key, Content: new FileContent(f.Value))));
            foreach (var file in launched)
            {
                if (local.SaveFile(VolumePath.FromString(file.Path), file.Content, verifyFreeSpace: true) == null)
                {
                    Fail($"{file.Path} does not fit on the {setup.Capacity}-byte drive of {Tag}");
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

        /// <summary>Stops this CPU's script with `message`, at the file and line running now or the ones a compile error is about.</summary>
        public void Fail(string message)
        {
            if (Error != null)
            {
                return;
            }
            var (file, line) = Where();
            var unrun = false;
            var at = CompileError.Match(message);
            var syntax = SyntaxError.Match(message);
            if (at.Success)
            {
                file = at.Groups[1].Value;
                line = int.Parse(at.Groups[2].Value);
                message = at.Groups[3].Value;
                unrun = SameFile(file, program);
            }
            else if (syntax.Success && compiling != "")
            {
                file = compiling;
                line = int.Parse(syntax.Groups[2].Value);
                message = syntax.Groups[1].Value;
                unrun = SameFile(file, program);
            }
            Error = message;
            Session.Add(new SimEvent { T = Session.State.T, Kind = "error", Text = message, Cpu = Tag, File = file, Line = line, Unrun = unrun, Gap = message.EndsWith(FlightBindings.NotPredicted, StringComparison.Ordinal) });
        }

        /* Whether two paths name one file, with or without the drive and the extension kOS fills in. */
        static bool SameFile(string a, string b) => string.Equals(BareName(a), BareName(b), StringComparison.OrdinalIgnoreCase);

        static string BareName(string path)
        {
            var name = path.Substring(path.IndexOf(':') + 1).TrimStart('/');
            return name.EndsWith(".ks", StringComparison.OrdinalIgnoreCase) ? name.Substring(0, name.Length - 3) : name;
        }

        /// <summary>True while a program runs on this CPU, rather than its terminal waiting for one.</summary>
        public bool Running => running && !parked;

        /// <summary>True once the program stopped for good, at a wait for an action group no step of the plan fires or at WAIT UNTIL FALSE with no trigger set: it holds no control from then on.</summary>
        public bool Parked => parked;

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
            underWay = false;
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
            underWay = false;
            Session.Add(new SimEvent { T = Session.State.T, Kind = "start", Text = file, Cpu = Tag, File = file });
            return true;
        }

        /// <summary>Advances the CPU one physics tick: its triggers, locks and program run one tick's instructions.</summary>
        public void Tick()
        {
            Stages = 0;
            Parachutes = false;
            ActionGroups.Clear();
            if (Error != null || !booted || parked)
            {
                WillStage = false;
                return;
            }
            var dt = Math.Max(0, Session.State.T - lastT);
            lastT = Session.State.T;
            if (WritesCompiled())
            {
                lock (KosShared.Hold(KosShared.Shared.Pack))
                {
                    clock.Advance(dt);
                }
            }
            else
            {
                clock.Advance(dt);
            }
            WaitForCompile();
            var context = cpu.GetCurrentContext();
            var inProgram = context != null && context != cpu.GetInterpreterContext();
            if (inProgram && OutOfItsWait())
            {
                Resumes();
            }
            if (inProgram && !running)
            {
                running = true;
            }
            LookForSleep(inProgram);
            /* Looked at on two ticks running: a trigger set in the last one is in the list by the next. */
            idleTicks = inProgram && CanNeverAct() ? idleTicks + 1 : 0;
            if (idleTicks == 2 && Locked.Count > 0)
            {
                Session.Add(new SimEvent { T = Session.State.T, Kind = "keeps", Text = string.Join(" ", Locked).ToLowerInvariant(), Cpu = Tag, File = program });
            }
            else if (idleTicks == 2)
            {
                parked = true;
                WillStage = false;
                Session.Add(new SimEvent { T = Session.State.T, Kind = "parked", Text = "waits for nothing", Cpu = Tag, File = program });
                return;
            }
            LookForAStand(inProgram);
            if (inProgram && ++ranTicks == 3 && Locked.Count == 0)
            {
                Session.Add(new SimEvent { T = Session.State.T, Kind = "idle", Text = "holds nothing", Cpu = Tag, File = program });
            }
            else if (!inProgram && running)
            {
                running = false;
                if (Error == null)
                {
                    underWay = true;
                    Session.Add(new SimEvent { T = Session.State.T, Kind = "end", Text = "program ended", Cpu = Tag, File = program });
                }
            }
            LookForAStage();
        }

        /// <summary>
        /// True on the pad while the CPU is going to stage: its program, running
        /// or in a timed wait, has a call to STAGE in the code kOS has loaded
        /// for it. False while it sits in a WAIT UNTIL, once it has ended or
        /// parked, and once the craft has left the pad. A program that has yet to
        /// run any of its own code counts, since what it holds is not read yet.
        /// </summary>
        public bool WillStage { get; private set; }

        /*
         * A WAIT n yields on a game timer until its time is up, each wait its
         * own. A WAIT UNTIL yields on one too, and is a wait on a condition. A
         * trigger running at the tick's end says nothing about where the program
         * itself stands.
         */
        void LookForSleep(bool inProgram)
        {
            if (inProgram && cpu.CurrentPriority != InterruptPriority.Normal)
            {
                return;
            }
            var timer = inProgram && WaitUntil(out _, out _) == null ? GameTimer() : null;
            if (timer != sleep.Timer)
            {
                if (sleep.Said)
                {
                    Event("wakes", "time");
                }
                sleep = (timer, Session.State.T, false);
                return;
            }
            if (timer != null && !sleep.Said && Session.State.T - sleep.Since >= AsleepAfter)
            {
                sleep.Said = true;
                Event("sleeps", "time");
            }
        }

        object? GameTimer()
        {
            if (YieldsField?.GetValue(cpu) is not IList yields)
            {
                return null;
            }
            foreach (var y in yields)
            {
                if (y.GetType().GetField("detector")?.GetValue(y) is { } detector && detector.GetType().Name == "YieldFinishedGameTimer")
                {
                    return detector;
                }
            }
            return null;
        }

        void LookForAStage()
        {
            if (Error != null || parked || Session.State.Status != "PRELAUNCH")
            {
                WillStage = false;
                return;
            }
            /* While a file compiles, kOS runs only its own start up code, whose source is named in brackets. */
            var running = Where().Item1;
            underWay |= running != "" && !running.StartsWith("[", StringComparison.Ordinal);
            if (!underWay)
            {
                WillStage = true;
                return;
            }
            /* A trigger running at the tick's end says nothing about where the program itself stands. */
            if (cpu.CurrentPriority != InterruptPriority.Normal)
            {
                return;
            }
            if (cpu.GetCurrentContext() is not ProgramContext context || context == cpu.GetInterpreterContext() || WaitUntil(out _, out _) != null)
            {
                WillStage = false;
                return;
            }
            var code = context.Program;
            if (looked.Program != code || looked.Length != code.Count)
            {
                looked = (code, code.Count, code.Exists(op => op is OpcodeCall call && call.ToString().Contains("stage()")));
            }
            WillStage = looked.Stages;
        }

        /*
         * A COMPILE to a file packs it at the start of the first tick after it
         * was compiled, which shows beforehand as a yield in its FILE mode. With
         * a field kOS has renamed, every compile is taken for one.
         */
        bool WritesCompiled()
        {
            if (YieldsField?.GetValue(cpu) is not IList yields)
            {
                return true;
            }
            foreach (var y in yields)
            {
                if (y.GetType().GetField("detector")?.GetValue(y) is YieldFinishedCompile compile
                    && (CompileMode == null || CompileMode.GetValue(compile)?.ToString() == "FILE"))
                {
                    return true;
                }
            }
            return false;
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
                if (detector is YieldFinishedCompile compile)
                {
                    compiling = CompilingPath?.GetValue(compile)?.ToString() ?? "";
                }
                if (detector is YiedFinishedThreadedDetector threaded && ThreadEvent?.GetValue(threaded) is ManualResetEvent done)
                {
                    done.WaitOne();
                }
            }
        }

        /// <summary>Says once when the script starts waiting on something the plan can supply, a target, a manoeuvre node or an action group, and once when it has it.</summary>
        public void Waits(string what, bool waiting)
        {
            if (waiting && waitingFor != what)
            {
                waitingFor = what;
                WaitUntil(out waitTop, out waitEnd);
                Event("waits", what);
            }
            else if (!waiting && waitingFor == what)
            {
                Resumes();
            }
        }

        void Resumes()
        {
            var what = waitingFor;
            waitingFor = null;
            if (what != null)
            {
                Event("resumes", what);
            }
        }

        /* A wait that something else in its condition ended never reads what it waited on again, so it is over once the program is out of its loop. */
        bool OutOfItsWait()
        {
            return waitingFor != null && waitTop >= 0
                && cpu.GetCurrentContext() is ProgramContext context
                && (context.InstructionPointer < waitTop || context.InstructionPointer > waitEnd);
        }

        /// <summary>
        /// Called on each read of an action group. A WAIT UNTIL of the program
        /// reading the group off waits for the plan's steps when those can make
        /// its condition true, and says which group it waits for next: the first
        /// the plan fires, of those it reads, that is off. When nothing the plan
        /// fires can, a wait on action groups alone ends the program there as
        /// "waiting", naming a group the plan does not fire, and the CPU holds
        /// nothing from then on. A wait that also reads anything else is left to kOS.
        /// </summary>
        public void WaitsForGroup(int group, bool on)
        {
            if (on)
            {
                Waits("AG" + group, false);
                return;
            }
            /* The rest of the tick that parks a program still reads the other groups of its condition. */
            if (parked)
            {
                return;
            }
            var wait = WaitUntil(out var top, out var end);
            if (wait == null)
            {
                return;
            }
            var program = ((ProgramContext)cpu.GetCurrentContext()).Program;
            var read = GroupsRead(program, top + 2, end);
            var off = read.FindAll(g => !Session.State.ActionGroups.Contains(g));
            var given = Session.State.PlanGroups.FindAll(off.Contains);
            if (!wait.Value)
            {
                if (given.Count > 0)
                {
                    Waits("AG" + given[0], true);
                }
            }
            else if (CanBeMet(program, top + 2, end, given))
            {
                Waits("AG" + given[0], true);
            }
            else
            {
                var missing = off.FindIndex(g => !given.Contains(g));
                Event("waiting", "AG" + (missing < 0 ? group : off[missing]));
                parked = true;
                Locked.Clear();
                Throttle = 0;
                Steering = null;
            }
        }

        /*
         * True for a program at WAIT UNTIL FALSE with no WHEN and no ON set, which
         * kOS runs as triggers beside the wait. Nothing the craft or the plan does
         * can make it act again. A lock on a control is a trigger of its own
         * priority: the program keeps the control, as it was, for good.
         */
        bool CanNeverAct()
        {
            if (cpu.CurrentPriority != InterruptPriority.Normal
                || cpu.GetCurrentContext() is not ProgramContext context
                || WaitUntil(out var top, out var end) == null)
            {
                return false;
            }
            for (var k = 0; k < context.ActiveTriggerCount(); k++)
            {
                if (context.GetTriggerByIndex(k).Priority != InterruptPriority.RecurringControl || Locked.Count == 0)
                {
                    return false;
                }
            }
            return end == top + 3 && context.Program[top + 2].ToString() == "push False";
        }

        static List<int> GroupsRead(List<Opcode> program, int from, int to)
        {
            var groups = new List<int>();
            for (var k = from; k < to; k++)
            {
                var read = GroupRead.Match(program[k].ToString());
                if (read.Success && !groups.Contains(int.Parse(read.Groups[1].Value)))
                {
                    groups.Add(int.Parse(read.Groups[1].Value));
                }
            }
            return groups;
        }

        /* Whether the condition is true with some of the groups the plan gives on, the others as they are now. */
        bool CanBeMet(List<Opcode> program, int from, int to, List<int> given)
        {
            for (var some = 1; some < 1 << given.Count; some++)
            {
                var on = new HashSet<int>(Session.State.ActionGroups);
                for (var k = 0; k < given.Count; k++)
                {
                    if ((some & (1 << k)) != 0)
                    {
                        on.Add(given[k]);
                    }
                }
                if (Holds(program, from, to, on))
                {
                    return true;
                }
            }
            return false;
        }

        /* Runs the instructions of a condition on action groups alone, as GroupsOnly admits them, with the groups in `on` on. They only branch forward. */
        static bool Holds(List<Opcode> program, int from, int to, HashSet<int> on)
        {
            var stack = new Stack<bool>();
            for (var k = from; k < to;)
            {
                var op = program[k];
                var step = 1;
                switch (op)
                {
                    case OpcodePush:
                        var read = GroupRead.Match(op.ToString());
                        stack.Push(read.Success ? on.Contains(int.Parse(read.Groups[1].Value)) : Truth(op.ToString()));
                        break;
                    case OpcodeBranchIfTrue branch:
                        step = stack.Pop() ? branch.Distance : 1;
                        break;
                    case OpcodeBranchIfFalse branch:
                        step = stack.Pop() ? 1 : branch.Distance;
                        break;
                    case OpcodeBranchJump branch:
                        step = branch.Distance;
                        break;
                    case OpcodeLogicNot:
                        stack.Push(!stack.Pop());
                        break;
                    case OpcodeLogicAnd:
                        stack.Push(stack.Pop() & stack.Pop());
                        break;
                    case OpcodeLogicOr:
                        stack.Push(stack.Pop() | stack.Pop());
                        break;
                }
                k += step;
            }
            return stack.Count > 0 && stack.Pop();
        }

        /* A literal in a condition, as kOS reads it for its truth. */
        static bool Truth(string push) => push != "push False" && push != "push 0";

        /*
         * kOS compiles WAIT UNTIL as a push of 0 and a wait, then the condition,
         * then a branch back to that push while it is false. An AND or OR inside
         * the condition branches forward, so the first backward branch after the
         * running instruction is the loop's. A trigger runs above normal priority
         * and cannot wait, so its reads are never a wait. Answers null when the
         * read is not in a WAIT UNTIL, else whether the condition reads nothing
         * but action groups.
         */
        bool? WaitUntil(out int first, out int last)
        {
            first = last = -1;
            if (cpu.CurrentPriority != InterruptPriority.Normal || cpu.GetCurrentContext() is not ProgramContext context || context == cpu.GetInterpreterContext())
            {
                return null;
            }
            var program = context.Program;
            var at = context.InstructionPointer;
            for (var i = at; i < program.Count && i <= at + ConditionReach; i++)
            {
                var op = program[i];
                if (op is OpcodeWait)
                {
                    return null;
                }
                if (op is not OpcodeBranchIfFalse branch || branch.Distance >= 0)
                {
                    continue;
                }
                var top = i + branch.Distance;
                if (top < 0 || top + 2 > at || program[top] is not OpcodePush || program[top + 1] is not OpcodeWait)
                {
                    return null;
                }
                first = top;
                last = i;
                for (var k = top + 2; k < i; k++)
                {
                    if (!GroupsOnly(program[k]))
                    {
                        return false;
                    }
                }
                return true;
            }
            return null;
        }

        /* True for an instruction a condition on action groups alone is made of: their reads, literals, logic and the branches of AND and OR. */
        static bool GroupsOnly(Opcode op) => op switch
        {
            OpcodePush => !op.ToString().StartsWith("push $", StringComparison.Ordinal) || GroupRead.IsMatch(op.ToString()),
            BranchOpcode or OpcodeLogicNot or OpcodeLogicToBool or OpcodeLogicAnd or OpcodeLogicOr => true,
            _ => false,
        };

        /// <summary>Releases or takes a lock, as kOS does when a script locks or unlocks a control or its program ends.</summary>
        public void FlyByWire(string control, bool enabled)
        {
            var name = control.ToUpperInvariant();
            var was = Locked.Contains(name);
            if (enabled)
            {
                Locked.Add(name);
                if (name == "STEERING")
                {
                    SteeringLocks++;
                }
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
