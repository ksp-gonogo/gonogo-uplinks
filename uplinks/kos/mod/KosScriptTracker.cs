// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KosUplink
{
    /// <summary>One look at what a CPU is doing, as <see cref="KosScriptTracker.Observe"/> takes it.</summary>
    public sealed class KosScriptSample
    {
        /// <summary>An identity for the program the CPU runs, new for each program started; null at the prompt.</summary>
        public object? Program;

        /// <summary>False when the CPU is off or without power.</summary>
        public bool Powered = true;

        /// <summary>False when the look landed in a trigger, so <see cref="File"/> and the wait say nothing about the script.</summary>
        public bool Settled = true;

        /// <summary>The file the program was started from; null while kOS has not compiled it.</summary>
        public string? Script;

        /// <summary>The file the program is in; null when it is in no file.</summary>
        public string? File;

        /// <summary>An identity for the wait the program is at, new for each wait begun; null when it is at none.</summary>
        public object? WaitKey;

        /// <summary>What that wait is for.</summary>
        public KosScriptWait? Wait;
    }

    /// <summary>
    /// Turns repeated looks at each CPU into the <c>kos.scripts</c> rows: what
    /// runs, what it waits for, and the scripts that ended. The rows it hands
    /// out are never changed afterwards, and the list is the same instance for
    /// as long as no row differs. Safe to call from any thread.
    /// </summary>
    public sealed class KosScriptTracker
    {
        /// <summary>How long, in game seconds, a script stays at one wait before the row says it waits.</summary>
        public const double WaitSettleSeconds = 1;

        /// <summary>How long, in game seconds, a script stays in a called file before the row names it.</summary>
        public const double FileSettleSeconds = 0.5;

        /// <summary>The most ended scripts kept for one CPU.</summary>
        public const int RecentKept = 5;

        /// <summary>The longest error message kept.</summary>
        public const int MessageKept = 500;

        public const string Idle = "idle";
        public const string Running = "running";
        public const string Waiting = "waiting";
        public const string Ended = "ended";
        public const string Error = "error";
        public const string PoweredOff = "poweredOff";

        private sealed class Run
        {
            public object Program = null!;
            public string? Script;
            public string? File;
            public double FileSince;
            public object? WaitKey;
            public KosScriptWait? Wait;
            public double WaitSince;
        }

        private sealed class Cpu
        {
            public Run? Run;
            // A program an error already ended, which kOS may still show as running.
            public object? Stopped;
            public KosCpuScripts Row = null!;
        }

        private readonly object _gate = new object();
        private readonly Dictionary<int, Cpu> _cpus = new Dictionary<int, Cpu>();
        private IReadOnlyList<KosCpuScripts>? _rows = new List<KosCpuScripts>();

        /// <summary>One row for each CPU, in core id order.</summary>
        public IReadOnlyList<KosCpuScripts> Rows
        {
            get
            {
                lock (_gate)
                {
                    return _rows ??= _cpus.Values.Select(c => c.Row).OrderBy(r => r.CoreId).ToList();
                }
            }
        }

        /// <summary>
        /// Takes one look at a CPU at game time <paramref name="ut"/>. A null
        /// <paramref name="sample"/> is a CPU that could not be read: the row
        /// reads unknown, and nothing is taken to have ended.
        /// </summary>
        public void Observe(int coreId, KosScriptSample? sample, double ut)
        {
            lock (_gate)
            {
                var cpu = CpuFor(coreId);
                if (sample == null)
                {
                    Set(cpu, null, null, null, null, cpu.Row.Recent);
                    return;
                }
                var program = sample.Powered ? sample.Program : null;
                var recent = cpu.Row.Recent;
                if (cpu.Run != null && !ReferenceEquals(cpu.Run.Program, program))
                {
                    // A program seen only before kOS named its file leaves nothing to list.
                    if (cpu.Run.Script != null)
                    {
                        recent = Add(recent, new KosScriptEnd { Script = cpu.Run.Script, How = sample.Powered ? Ended : PoweredOff, At = ut });
                    }
                    cpu.Run = null;
                }
                if (program == null || !ReferenceEquals(cpu.Stopped, program))
                {
                    cpu.Stopped = null;
                }
                if (program == null || cpu.Stopped != null)
                {
                    Set(cpu, Idle, null, null, null, recent);
                    return;
                }

                var run = cpu.Run ??= new Run { Program = program };
                run.Script ??= sample.Script;
                if (sample.Settled)
                {
                    if (run.File != sample.File)
                    {
                        run.File = sample.File;
                        run.FileSince = ut;
                    }
                    if (!ReferenceEquals(run.WaitKey, sample.WaitKey))
                    {
                        run.WaitKey = sample.WaitKey;
                        run.Wait = sample.Wait;
                        run.WaitSince = ut;
                    }
                }
                var inScript = cpu.Row.InScript;
                var wait = cpu.Row.WaitingFor;
                if (sample.Settled)
                {
                    inScript = run.File != null && run.Script != null && run.File != run.Script && ut - run.FileSince >= FileSettleSeconds
                        ? run.File
                        : null;
                    wait = run.WaitKey != null && ut - run.WaitSince >= WaitSettleSeconds ? run.Wait : null;
                }
                Set(cpu, wait == null ? Running : Waiting, run.Script, inScript, wait, recent);
            }
        }

        /// <summary>
        /// kOS stopped the program the CPU runs on an error. Does nothing when the
        /// last look found no program there, which is an error from a command typed
        /// at the prompt.
        /// </summary>
        public void Fail(int coreId, string? errorFile, int? line, string message, double ut)
        {
            lock (_gate)
            {
                if (!_cpus.TryGetValue(coreId, out var cpu) || cpu.Run == null)
                {
                    return;
                }
                var recent = Add(cpu.Row.Recent, new KosScriptEnd
                {
                    Script = cpu.Run.Script,
                    How = Error,
                    At = ut,
                    ErrorFile = errorFile,
                    Line = line,
                    Message = message.Length > MessageKept ? message.Substring(0, MessageKept) : message,
                });
                cpu.Stopped = cpu.Run.Program;
                cpu.Run = null;
                Set(cpu, Idle, null, null, null, recent);
            }
        }

        /// <summary>Drops every CPU not named: it is no longer loaded, so neither is anything it ran.</summary>
        public void Retain(ICollection<int> coreIds)
        {
            lock (_gate)
            {
                List<int>? gone = null;
                foreach (var coreId in _cpus.Keys)
                {
                    if (!coreIds.Contains(coreId))
                    {
                        (gone ??= new List<int>()).Add(coreId);
                    }
                }
                if (gone == null)
                {
                    return;
                }
                foreach (var coreId in gone)
                {
                    _cpus.Remove(coreId);
                }
                _rows = null;
            }
        }

        /// <summary>Drops everything, for a loaded save or a reverted flight.</summary>
        public void Clear()
        {
            lock (_gate)
            {
                _cpus.Clear();
                _rows = null;
            }
        }

        private Cpu CpuFor(int coreId)
        {
            if (_cpus.TryGetValue(coreId, out var cpu))
            {
                return cpu;
            }
            cpu = new Cpu { Row = new KosCpuScripts { CoreId = coreId } };
            _cpus[coreId] = cpu;
            _rows = null;
            return cpu;
        }

        private static List<KosScriptEnd> Add(List<KosScriptEnd> recent, KosScriptEnd end)
        {
            var next = new List<KosScriptEnd>(RecentKept) { end };
            next.AddRange(recent.Take(RecentKept - 1));
            return next;
        }

        private void Set(Cpu cpu, string? activity, string? script, string? inScript, KosScriptWait? wait, List<KosScriptEnd> recent)
        {
            var row = cpu.Row;
            if (row.Activity == activity && row.Script == script && row.InScript == inScript
                && SameWait(row.WaitingFor, wait) && ReferenceEquals(row.Recent, recent))
            {
                return;
            }
            cpu.Row = new KosCpuScripts
            {
                CoreId = row.CoreId,
                Activity = activity,
                Script = script,
                InScript = inScript,
                WaitingFor = wait,
                Recent = recent,
            };
            _rows = null;
        }

        private static bool SameWait(KosScriptWait? a, KosScriptWait? b)
        {
            if (a == null || b == null)
            {
                return a == null && b == null;
            }
            if (a.Kind != b.Kind)
            {
                return false;
            }
            return a.ActionGroups == null || b.ActionGroups == null
                ? a.ActionGroups == b.ActionGroups
                : a.ActionGroups.SequenceEqual(b.ActionGroups);
        }
    }
}
