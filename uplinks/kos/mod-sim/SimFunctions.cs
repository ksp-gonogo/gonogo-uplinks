using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using kOS.Safe;
using kOS.Safe.Encapsulation;
using kOS.Safe.Exceptions;
using kOS.Safe.Execution;
using kOS.Safe.Function;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// The functions a simulated CPU can call: kOS.Safe's own builtins, and the
    /// few flight functions written against the predicted craft. Every other
    /// function the game's kOS provides stops the script with its name.
    /// </summary>
    sealed class SimFunctionManager : IFunctionManager
    {
        static readonly FieldInfo? RawAttributes = typeof(FunctionManager).GetField("rawAttributes", BindingFlags.NonPublic | BindingFlags.Static);

        readonly SimShared shared;
        readonly Dictionary<string, SafeFunctionBase> functions = new(StringComparer.OrdinalIgnoreCase);

        public SimFunctionManager(SimShared shared) { this.shared = shared; }

        /// <summary>
        /// kOS.Safe's builtins, from the table kOS filled at startup. In the game
        /// that table also holds kOS.dll's functions, which act on the real craft,
        /// so only the types kOS.Safe itself defines are taken from it.
        /// </summary>
        public static IEnumerable<(string name, Type type)> SafeBuiltins()
        {
            if (RawAttributes?.GetValue(null) is not Dictionary<FunctionAttribute, Type> raw)
            {
                yield break;
            }
            var safe = typeof(SafeFunctionBase).Assembly;
            foreach (var pair in raw.ToList())
            {
                if (pair.Value?.Assembly != safe)
                {
                    continue;
                }
                foreach (var name in pair.Key.Names)
                {
                    if (name != "")
                    {
                        yield return (name, pair.Value);
                    }
                }
            }
        }

        public void Load()
        {
            functions.Clear();
            var made = new Dictionary<Type, SafeFunctionBase>();
            foreach (var (name, type) in SafeBuiltins())
            {
                if (!made.TryGetValue(type, out var instance))
                {
                    instance = (SafeFunctionBase)Activator.CreateInstance(type);
                    made[type] = instance;
                }
                functions[name] = instance;
            }
            foreach (var pair in FlightFunctions.Make())
            {
                functions[pair.Key] = pair.Value;
            }
        }

        public bool Exists(string functionName) => functions.ContainsKey(functionName) || FlightFunctions.GameOnly.Contains(functionName);

        public void CallFunction(string functionName)
        {
            if (!functions.TryGetValue(functionName, out var function))
            {
                throw FlightBindings.Unanswered($"{functionName.ToUpperInvariant()}()");
            }
            var reaches = KosShared.Reaches(function);
            if (reaches != KosShared.Shared.None)
            {
                lock (KosShared.Hold(reaches))
                {
                    function.Execute(shared);
                }
            }
            else
            {
                function.Execute(shared);
            }
            if (function.UsesAutoReturn)
            {
                shared.Cpu.PushArgumentStack(function.ReturnValue);
            }
            function.ReturnValue = null;
        }
    }

    /// <summary>The flight functions a predicted craft can answer, registered by hand under the names kOS gives them.</summary>
    static class FlightFunctions
    {
        /// <summary>Functions only the game's kOS provides. A script calling one stops there, with its name.</summary>
        public static readonly HashSet<string> GameOnly = new(StringComparer.OrdinalIgnoreCase)
        {
            "add", "addalarm", "allwaypoints", "angleaxis", "body", "bodyatmosphere", "bodyexists", "bounds",
            "career", "clearguis", "clearvecdraws", "createorbit", "deletealarm", "edit", "getvoice", "gui",
            "highlight", "hsv", "hsva", "hudtext", "listalarms", "lookdirup", "node", "note", "orbitat",
            "positionat", "printlist", "q", "r", "rgb", "rgba", "rotatefromto", "slidenote",
            "stopallvoices", "time", "timespan", "timestamp", "transfer", "transferall",
            "vecdraw", "vecdrawargs", "velocityat", "vessel", "waypoint",
        };

        public static Dictionary<string, SafeFunctionBase> Make() => new(StringComparer.OrdinalIgnoreCase)
        {
            ["heading"] = new HeadingFunction(),
            ["latlng"] = new LatLngFunction(),
            ["buildlist"] = new BuildListFunction(),
            ["stage"] = new StageFunction(),
            ["clearscreen"] = new ClearScreenFunction(),
            ["processor"] = new ProcessorFunction(),
            ["v"] = new VFunction(),
            ["vdot"] = TwoVectorFunction.Dot(),
            ["vectordotproduct"] = TwoVectorFunction.Dot(),
            ["vcrs"] = TwoVectorFunction.Cross(),
            ["vectorcrossproduct"] = TwoVectorFunction.Cross(),
            ["vang"] = TwoVectorFunction.Angle(),
            ["vectorangle"] = TwoVectorFunction.Angle(),
            ["vxcl"] = TwoVectorFunction.Exclude(),
            ["warpto"] = new WarpToFunction(),
            ["remove"] = new RemoveFunction(),
            ["random"] = new RandomFunction(),
            ["randomseed"] = new RandomSeedFunction(),
            ["vectorexclude"] = TwoVectorFunction.Exclude(),
        };
    }

    /// <summary>HEADING(compass, pitch): where the craft steers. A roll angle is refused, since the predicted craft has no roll.</summary>
    sealed class HeadingFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var n = CountRemainingArgs(shared);
            if (n == 3)
            {
                PopValueAssert(shared);
                throw FlightBindings.Unanswered("HEADING() with a roll angle");
            }
            var pitch = GetDouble(PopValueAssert(shared));
            var heading = GetDouble(PopValueAssert(shared));
            AssertArgBottomAndConsume(shared);
            ReturnValue = new Direction(new Steering { Kind = "heading", Heading = heading, Pitch = pitch }, ((SimShared)shared).Owner.Session);
        }
    }

    /// <summary>RANDOM() and RANDOM(name): the next draw of the run's own generator of that name, started unseeded where the script never seeded it.</summary>
    sealed class RandomFunction : SafeFunctionBase
    {
        /* The name kOS keeps the generator of a RANDOM() with no name under. */
        const string Unnamed = "\0\0\0";

        public override void Execute(SafeSharedObjects shared)
        {
            var name = CountRemainingArgs(shared) != 0 ? PopValueAssert(shared).ToString() : Unnamed;
            AssertArgBottomAndConsume(shared);
            var randoms = ((SimShared)shared).Owner.Session.Randoms;
            if (!randoms.TryGetValue(name, out var random))
            {
                random = new Random();
                randoms[name] = random;
            }
            ReturnValue = Structure.FromPrimitive(random.NextDouble());
        }
    }

    /// <summary>RANDOMSEED(name, seed): starts the run's own generator of that name again from the seed.</summary>
    sealed class RandomSeedFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var seed = GetInt(PopValueAssert(shared));
            var name = PopValueAssert(shared).ToString();
            AssertArgBottomAndConsume(shared);
            ((SimShared)shared).Owner.Session.Randoms[name] = new Random(seed);
        }
    }

    /// <summary>STAGE: fires the next stage, when the craft is ready to separate again.</summary>
    sealed class StageFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            AssertArgBottomAndConsume(shared);
            var cpu = ((SimShared)shared).Owner;
            var session = cpu.Session;
            if (!session.StageReady)
            {
                cpu.Event("note", "STAGE ignored: not ready");
                return;
            }
            if (session.StagesLeft <= 0)
            {
                cpu.Event("note", "STAGE with no stages left");
                return;
            }
            session.Staged();
            cpu.Stages++;
            cpu.Event("stage", $"stage {session.State.Stage - 1}");
            shared.Cpu.YieldProgram(new YieldFinishedNextTick());
        }
    }

    /// <summary>
    /// WARPTO(time): in the game it starts a time warp and returns at once,
    /// and the script waits for the time itself. The predicted run already
    /// moves as fast as it can, so here it only returns.
    /// </summary>
    sealed class WarpToFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            while (CountRemainingArgs(shared) > 0)
            {
                PopValueAssert(shared);
            }
            AssertArgBottomAndConsume(shared);
        }
    }

    /// <summary>REMOVE(node): takes a manoeuvre node out of the flight plan. Anything else stops the script, as kOS's cast to a node does.</summary>
    sealed class RemoveFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var value = PopValueAssert(shared);
            AssertArgBottomAndConsume(shared);
            if (value is not Node node)
            {
                throw new KOSException($"REMOVE takes a maneuver node, not {value}");
            }
            node.Remove();
        }
    }

    /// <summary>CLEARSCREEN, which only touches the CPU's own screen.</summary>
    sealed class ClearScreenFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            AssertArgBottomAndConsume(shared);
            shared.Screen?.ClearScreen();
        }
    }

    /// <summary>PROCESSOR(tag): another CPU on the craft, to send messages to.</summary>
    sealed class ProcessorFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var tag = PopValueAssert(shared).ToString();
            AssertArgBottomAndConsume(shared);
            var cpu = ((SimShared)shared).Owner;
            var other = cpu.Session.Cpu(tag);
            if (other == null)
            {
                throw new KOSException($"No processor with the name tag {tag} on this craft");
            }
            ReturnValue = new KOSProcessor(cpu, other);
        }
    }
}
