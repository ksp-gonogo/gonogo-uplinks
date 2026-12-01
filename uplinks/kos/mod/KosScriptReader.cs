// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using kOS.Safe.Compilation;
using kOS.Safe.Exceptions;
using kOS.Safe.Execution;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Looks at where a kOS CPU's program stands, without stepping, locking or
    /// running anything. Uses kOS.Safe only, so it runs in the headless tests.
    /// One instance remembers each CPU's last look, so a look that finds nothing
    /// new reads a few fields and builds nothing.
    /// </summary>
    /*
     * No field, closure or iterator here may be typed by kOS: the plugin loads
     * before kOS on a case-sensitive filesystem, so everything of kOS's is held
     * as object.
     */
    public sealed class KosScriptReader
    {
        /* The furthest a WAIT UNTIL's branch back to its wait can sit past the position. */
        private const int ConditionReach = 64;

        private static readonly Regex GroupRead = new Regex(@"^push \$ag(\d+)$", RegexOptions.IgnoreCase);

        private sealed class Last
        {
            public object? Program;
            public object? Path;
            public readonly KosScriptSample Sample = new KosScriptSample();
            public int WaitTop = -1;
        }

        private readonly Dictionary<int, Last> _last = new Dictionary<int, Last>();
        private readonly string _hiddenVolume;
        private FieldInfo? _yields;
        private FieldInfo? _detector;
        private Type? _yieldType;

        /// <param name="hiddenVolume">The volume of the line this Uplink types to start a run, which is not the operator's script.</param>
        public KosScriptReader(string hiddenVolume)
        {
            _hiddenVolume = hiddenVolume;
        }

        /// <summary>
        /// What the CPU is doing now, or null when kOS will not say. The sample is
        /// reused: it holds until the next look at the same CPU.
        /// </summary>
        /// <param name="cpuObject">The CPU, a kOS <c>CPU</c>.</param>
        public KosScriptSample? Read(int coreId, object cpuObject)
        {
            try
            {
                var cpu = (CPU)cpuObject;
                if (!_last.TryGetValue(coreId, out var last))
                {
                    _last[coreId] = last = new Last();
                }
                var sample = last.Sample;
                var context = cpu.GetCurrentContext();
                if (context == null)
                {
                    return null;
                }
                if (!(context is ProgramContext program) || context == cpu.GetInterpreterContext())
                {
                    Forget(last);
                    return sample;
                }
                if (!ReferenceEquals(last.Program, program))
                {
                    Forget(last);
                    last.Program = program;
                }
                sample.Program = program;
                sample.Settled = cpu.CurrentPriority == InterruptPriority.Normal;
                sample.Script ??= StartedFrom(cpu);
                if (!sample.Settled)
                {
                    return sample;
                }
                var at = program.InstructionPointer;
                var code = program.Program;
                if (at >= 0 && at < code.Count)
                {
                    var op = code[at];
                    if (!ReferenceEquals(last.Path, op.SourcePath))
                    {
                        var file = FileOf(op);
                        // kOS's own frames sit between two files, and say nothing of which the script is in.
                        if (file != null)
                        {
                            last.Path = op.SourcePath;
                            sample.File = file;
                        }
                    }
                }
                ReadWait(cpu, code, at, last);
                return sample;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// Records the error kOS is logging on a CPU against the script it
        /// stopped. Call before kOS's own logger runs, while the CPU still points
        /// at the line.
        /// </summary>
        /// <param name="cpuObject">The CPU, a kOS <c>CPU</c>.</param>
        public void Failed(KosScriptTracker tracker, int coreId, object cpuObject, Exception error, double ut)
        {
            var sample = Read(coreId, cpuObject);
            if (sample?.Program != null)
            {
                // A script that started since the last look is seen here first.
                tracker.Observe(coreId, sample, ut);
            }
            else if (!(error is KOSCompileException || error is KOSParseException))
            {
                // At the prompt only a script that would not compile has already left its program; anything else is a typed command's.
                return;
            }
            var at = KosTraceReader.Read((ICpu)cpuObject, _hiddenVolume, _ => (null, null)).FirstOrDefault();
            var message = string.IsNullOrEmpty(error.Message) ? error.GetType().Name : error.Message.Trim();
            tracker.Fail(coreId, at?.Path, at?.Line, message, ut);
        }

        /// <summary>Drops what is remembered of every CPU not named.</summary>
        public void Retain(ICollection<int> coreIds)
        {
            List<int>? gone = null;
            foreach (var coreId in _last.Keys)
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
                _last.Remove(coreId);
            }
        }

        private static void Forget(Last last)
        {
            last.Program = null;
            last.Path = null;
            last.WaitTop = -1;
            var sample = last.Sample;
            sample.Program = null;
            sample.Settled = true;
            sample.Script = null;
            sample.File = null;
            sample.WaitKey = null;
            sample.Wait = null;
        }

        /* The outermost frame that is a file: what was started, with whatever it has run on top. */
        private string? StartedFrom(CPU cpu)
        {
            var trace = cpu.GetCallTrace();
            for (var i = (trace?.Count ?? 0) - 1; i >= 0; i--)
            {
                var file = FileOf(cpu.GetOpcodeAt(trace![i]));
                if (file != null)
                {
                    return file;
                }
            }
            return null;
        }

        private string? FileOf(Opcode? op)
        {
            if (op == null || op is OpcodeEOF || op.SourcePath == null || op.SourcePath is InternalPath
                || Equals(op.SourcePath.VolumeId, _hiddenVolume) || op.SourceLine <= 0)
            {
                return null;
            }
            var path = op.SourcePath.ToString();
            return path.StartsWith("[", StringComparison.Ordinal) ? null : path;
        }

        private void ReadWait(CPU cpu, List<Opcode> code, int at, Last last)
        {
            var sample = last.Sample;
            var top = WaitUntilTop(code, at, out var end);
            if (top >= 0)
            {
                if (top != last.WaitTop)
                {
                    last.WaitTop = top;
                    sample.WaitKey = new object();
                    sample.Wait = Classify(code, top + 2, end);
                }
                return;
            }
            last.WaitTop = -1;
            var timer = PendingTimer(cpu);
            if (timer == null)
            {
                sample.WaitKey = null;
                sample.Wait = null;
                return;
            }
            if (!ReferenceEquals(sample.WaitKey, timer))
            {
                sample.WaitKey = timer;
                sample.Wait = new KosScriptWait { Kind = "time" };
            }
        }

        /*
         * kOS compiles WAIT UNTIL as a push of 0 and a wait, then the condition,
         * then a branch back to that push while it is false. An AND or OR inside
         * the condition branches forward, so the first backward branch after the
         * position is the loop's. Another wait in between means the position is
         * not inside a WAIT UNTIL.
         */
        private static int WaitUntilTop(List<Opcode> code, int at, out int end)
        {
            end = -1;
            for (var i = at; i >= 0 && i < code.Count && i <= at + ConditionReach; i++)
            {
                var op = code[i];
                if (op is OpcodeWait)
                {
                    return -1;
                }
                if (!(op is OpcodeBranchIfFalse branch) || branch.Distance >= 0)
                {
                    continue;
                }
                var top = i + branch.Distance;
                if (top < 0 || top + 2 > at || !(code[top] is OpcodePush) || !(code[top + 1] is OpcodeWait))
                {
                    return -1;
                }
                end = i;
                return top;
            }
            return -1;
        }

        /*
         * Only a condition made of reads, literals, AND and OR asks for the
         * things it reads to be so. A NOT or a comparison can ask for the
         * opposite, so any other instruction leaves it a plain condition.
         */
        private static KosScriptWait Classify(List<Opcode> code, int from, int to)
        {
            var groups = new SortedSet<int>();
            var node = false;
            var target = false;
            var other = false;
            for (var i = from; i < to; i++)
            {
                var op = code[i];
                if (op is BranchOpcode || op is OpcodeLogicAnd || op is OpcodeLogicOr || op is OpcodeLogicToBool)
                {
                    continue;
                }
                if (!(op is OpcodePush))
                {
                    return new KosScriptWait { Kind = "condition" };
                }
                var text = op.ToString();
                if (!text.StartsWith("push $", StringComparison.Ordinal))
                {
                    continue;
                }
                var group = GroupRead.Match(text);
                if (group.Success)
                {
                    groups.Add(int.Parse(group.Groups[1].Value, CultureInfo.InvariantCulture));
                    continue;
                }
                if (string.Equals(text, "push $hasnode", StringComparison.OrdinalIgnoreCase))
                {
                    node = true;
                    continue;
                }
                if (string.Equals(text, "push $hastarget", StringComparison.OrdinalIgnoreCase))
                {
                    target = true;
                    continue;
                }
                other = true;
            }
            var kinds = (groups.Count > 0 ? 1 : 0) + (node ? 1 : 0) + (target ? 1 : 0);
            if (other || kinds != 1)
            {
                return new KosScriptWait { Kind = "condition" };
            }
            if (groups.Count > 0)
            {
                return new KosScriptWait { Kind = "actionGroups", ActionGroups = new List<int>(groups) };
            }
            return new KosScriptWait { Kind = node ? "maneuverNode" : "target" };
        }

        /* The timer of a WAIT with a number of seconds, which kOS holds in a private list. */
        private object? PendingTimer(CPU cpu)
        {
            _yields ??= typeof(CPU).GetField("yields", BindingFlags.NonPublic | BindingFlags.Instance);
            if (!(_yields?.GetValue(cpu) is IList yields))
            {
                return null;
            }
            for (var i = 0; i < yields.Count; i++)
            {
                var item = yields[i];
                if (item == null)
                {
                    continue;
                }
                if (_yieldType != item.GetType())
                {
                    _yieldType = item.GetType();
                    _detector = _yieldType.GetField("detector");
                }
                var detector = _detector?.GetValue(item);
                if (detector is YieldFinishedGameTimer)
                {
                    return detector;
                }
            }
            return null;
        }
    }
}
