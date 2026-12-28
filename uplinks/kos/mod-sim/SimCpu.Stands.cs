using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using kOS.Safe.Compilation;
using kOS.Safe.Encapsulation;
using kOS.Safe.Execution;

namespace Gonogo.KosUplink.Sim
{
    /*
     * Whether the program stands on the pad at a wait that only the craft
     * moving or staging can end. It is said only where that is certain: every
     * instruction the wait and the script's triggers run is one known to give
     * the same answer for as long as the craft stands there, and any other
     * leaves the program running.
     */
    public sealed partial class SimCpu
    {
        /* What a script reads off the craft that is still for as long as it stands on the pad with no engine lit, as bound names and as suffixes. */
        static readonly HashSet<string> StillNames = new(StringComparer.OrdinalIgnoreCase)
        {
            "ALTITUDE", "APOAPSIS", "PERIAPSIS", "VERTICALSPEED", "AIRSPEED", "GROUNDSPEED", "SURFACESPEED", "MAXTHRUST", "AVAILABLETHRUST", "STATUS",
        };
        static readonly HashSet<string> StillSuffixes = new(StillNames, StringComparer.OrdinalIgnoreCase)
        {
            "NUMBER", "STAGENUM", "RADAR", "VELOCITY", "SURFACE", "ORBIT", "MAG", "SOLIDFUEL", "Q", "DYNAMICPRESSURE",
        };

        /* The kOS functions that give one answer for one set of arguments and do nothing else. */
        static readonly HashSet<string> Sums = new(StringComparer.OrdinalIgnoreCase) { "abs", "ceiling", "floor", "round", "min", "max", "sqrt", "mod", "ln", "log10" };

        /* The functions a steering or throttle lock is made of beside those, each of which only works out a direction or a number. */
        static readonly HashSet<string> Aims = new(Sums, StringComparer.OrdinalIgnoreCase)
        {
            "heading", "r", "v", "q", "lookdirup", "angleaxis", "rotatefromto", "vcrs", "vdot", "vxcl", "vang",
            "sin", "cos", "tan", "arcsin", "arccos", "arctan", "arctan2",
        };

        static readonly Regex Pushed = new(@"^push \$([^\s*]+)$");
        static readonly Regex Member = new(@"^getmember (\w+)$");
        static readonly Regex Called = new(@"^call ([^\s$]+)\(\)$");
        static readonly Regex Lock = new(@"^call (\$[^\s]+\*)$");
        static readonly Regex Kept = new(@"\$keep-(when|on)-");
        const int LocksDeep = 8;

        void LookForAStand(bool inProgram)
        {
            var top = -1;
            string? on = null;
            standTicks = inProgram && StandsOn(out top, out on) ? standTicks + 1 : 0;
            /* Looked at on two ticks running, as a trigger set in the last one is in the list by the next. */
            if (standTicks != 2 && (standTicks < 2 || stood == (top, Session.State.Stage)))
            {
                return;
            }
            stood = (top, Session.State.Stage);
            Event("stands", on!);
        }

        bool StandsOn(out int top, out string on)
        {
            on = "launch";
            top = -1;
            var craft = Session.State;
            if (craft.Status != "PRELAUNCH" || craft.AvailableThrust > 0 || WaitUntil(out top, out var end) == null)
            {
                return false;
            }
            var context = (ProgramContext)cpu.GetCurrentContext();
            var triggers = false;
            for (var k = 0; k < context.ActiveTriggerCount(); k++)
            {
                var trigger = context.GetTriggerByIndex(k);
                if (trigger.Priority == InterruptPriority.RecurringControl)
                {
                    continue;
                }
                if (trigger.Priority == InterruptPriority.Recurring && LeftAlone(context, trigger.EntryPoint))
                {
                    continue;
                }
                if (trigger.Priority != InterruptPriority.Recurring || !NeverFires(context, trigger.EntryPoint))
                {
                    return false;
                }
                triggers = true;
            }
            foreach (var control in Locked)
            {
                if (!ChangesNothing(context, "$" + control.ToLowerInvariant() + "*", LocksDeep))
                {
                    return false;
                }
            }
            /* A program at WAIT UNTIL FALSE with nothing set to act is parked or keeps its controls, which is said of it already. */
            if (end == top + 3 && context.Program[top + 2].ToString() == "push False" && !triggers)
            {
                return false;
            }
            for (var k = top + 2; k < end; k++)
            {
                if (!Still(context, context.Program[k], LocksDeep))
                {
                    return false;
                }
                if (Regex.IsMatch(context.Program[k].ToString(), "^getmember (number|stagenum)$", RegexOptions.IgnoreCase))
                {
                    on = "stage";
                }
            }
            return true;
        }

        /* True for an instruction that gives the same answer each time it runs while the craft stands on the pad, and changes nothing. */
        bool Still(ProgramContext context, Opcode op, int deep)
        {
            var text = op.ToString();
            switch (op)
            {
                case OpcodePush:
                    var name = Pushed.Match(text);
                    return !text.StartsWith("push $", StringComparison.Ordinal) || (name.Success && StillValue(name.Groups[1].Value));
                case OpcodeGetMember:
                    var member = Member.Match(text);
                    return member.Success && StillSuffixes.Contains(member.Groups[1].Value);
                case OpcodeCall:
                    var function = Called.Match(text);
                    if (function.Success)
                    {
                        return Sums.Contains(function.Groups[1].Value);
                    }
                    var locked = Lock.Match(text);
                    return locked.Success && deep > 0 && Body(context, locked.Groups[1].Value, o => Still(context, o, deep - 1));
                case BranchOpcode or OpcodeCompareEqual or OpcodeCompareNE or OpcodeCompareGT or OpcodeCompareGTE or OpcodeCompareLT or OpcodeCompareLTE:
                case OpcodeMathAdd or OpcodeMathSubtract or OpcodeMathMultiply or OpcodeMathDivide or OpcodeMathPower or OpcodeMathNegate:
                case OpcodeLogicNot or OpcodeLogicToBool or OpcodeLogicAnd or OpcodeLogicOr:
                case OpcodeEval or OpcodeDup or OpcodePop or OpcodeNOP:
                case OpcodePushScope or OpcodePopScope or OpcodeArgBottom:
                    return true;
                default:
                    return false;
            }
        }

        /* A figure of the craft that is still, or a script's own variable holding a plain value, which nothing but the script sets. */
        bool StillValue(string name)
        {
            if (StillNames.Contains(name))
            {
                return true;
            }
            var bound = shared.BindingMgr is SimBindingManager bindings && bindings.HasGetter(name);
            try
            {
                var value = cpu.GetValue("$" + name);
                return bound ? value is Vessel or StageValues or Altitudes : value is PrimitiveStructure or string or bool or double or int;
            }
            catch (Exception)
            {
                return false;
            }
        }

        /* Whether every instruction of the code a LOCK gave `name` passes `each`. */
        bool Body(ProgramContext context, string name, Func<Opcode, bool> each)
        {
            object value;
            try
            {
                value = cpu.GetValue(name);
            }
            catch (Exception)
            {
                return false;
            }
            if (value is not IUserDelegate code || code.ProgContext != context)
            {
                return false;
            }
            for (var k = code.EntryPoint; k >= 0 && k < context.Program.Count; k++)
            {
                if (context.Program[k] is OpcodeReturn)
                {
                    return true;
                }
                if (!each(context.Program[k]))
                {
                    return false;
                }
            }
            return false;
        }

        /* Whether the code of a lock may read what it likes and leaves every variable and the craft as they were. */
        bool ChangesNothing(ProgramContext context, string name, int deep) => Body(context, name, op =>
        {
            if (op is OpcodeCall)
            {
                var text = op.ToString();
                var locked = Lock.Match(text);
                var function = Called.Match(text);
                return locked.Success
                    ? deep > 0 && ChangesNothing(context, locked.Groups[1].Value, deep - 1)
                    : function.Success && Aims.Contains(function.Groups[1].Value);
            }
            return op is OpcodePush or OpcodeGetMember or OpcodeGetIndex || Still(context, op, 0);
        });

        /* A lock on a name of the script's own runs once a tick too, only to push the value: `push $name` and a return. */
        static bool LeftAlone(ProgramContext context, int at) =>
            at >= 0 && at + 1 < context.Program.Count && context.Program[at] is OpcodePush && context.Program[at + 1] is OpcodeReturn;

        /*
         * A WHEN or an ON whose condition is still. kOS compiles each as its
         * condition, a branch over `push True` and a return, then its body. An
         * ON never fires on a value that stays the same. A WHEN set on an
         * earlier tick that has not fired has a false condition, unless its body
         * keeps it set after it fires, so one that does is not known.
         */
        bool NeverFires(ProgramContext context, int at)
        {
            var program = context.Program;
            var k = at;
            for (; k + 2 < program.Count; k++)
            {
                if (program[k] is BranchOpcode && program[k + 1].ToString() == "push True" && program[k + 2] is OpcodeReturn)
                {
                    break;
                }
                /* An ON puts the value it read by for the next tick. */
                if (!Still(context, program[k], LocksDeep) && !OldValue(program[k]))
                {
                    return false;
                }
            }
            for (k += 5; k + 1 < program.Count; k++)
            {
                if (program[k + 1] is OpcodeReturn)
                {
                    return Kept.IsMatch(program[k].ToString());
                }
                if (Kept.IsMatch(program[k].ToString()))
                {
                    return false;
                }
            }
            return false;
        }

        static bool OldValue(Opcode op) => op is OpcodeStoreLocal && op.ToString().Contains("$old-on-");
    }
}
