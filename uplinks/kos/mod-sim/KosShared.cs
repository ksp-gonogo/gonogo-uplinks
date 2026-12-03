using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Encapsulation;
using kOS.Safe.Function;
using kOS.Safe.Persistence;
using kOS.Safe.Serialization;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// What every simulated CPU shares in kOS.Safe, and the one lock the
    /// simulation's threads take around it. The player's own CPUs, on the game's
    /// main thread, take no lock, so this covers the simulation's threads against
    /// each other and no more.
    /// </summary>
    static class KosShared
    {
        static readonly object gate = new();

        /// <summary>The kinds of shared state the simulation holds its lock around, each of which the stress test can leave unguarded alone.</summary>
        [Flags]
        internal enum Shared
        {
            None = 0,
            Compile = 1,
            Pack = 2,
            Run = 4,
            All = Compile | Pack | Run,
        }

        /// <summary>Set by the stress test alone, to show that its threads do collide when nothing holds them apart.</summary>
        internal static Shared Unguarded;

        /// <summary>The lock itself, which a test takes to show that a tick waits for it.</summary>
        public static object Gate => gate;

        /// <summary>The lock to take around <paramref name="what"/>, or while it is <see cref="Unguarded"/> a new object on each ask, which excludes nobody.</summary>
        public static object Hold(Shared what) => (Unguarded & what) != 0 ? new object() : gate;

        /*
         * Every .ksm is packed and unpacked through one set of static buffers, and
         * every instruction, compiled or unpacked, takes its id from one counter
         * that two threads can hand out twice. The other file functions reach only
         * the session's own volumes and take no lock.
         */
        static readonly Dictionary<Type, Shared> Guarded = new()
        {
            [typeof(FunctionRun)] = Shared.Run,
            [typeof(FunctionLoad)] = Shared.Run,
        };

        /// <summary>What a kOS function reaches that every CPU shares, or <see cref="Shared.None"/> for one that runs without the lock.</summary>
        public static Shared Reaches(SafeFunctionBase function) => Guarded.TryGetValue(function.GetType(), out var what) ? what : Shared.None;

        /*
         * A structure fills in its suffixes the first time one is asked for.
         * These are single instances every script can reach, so they are filled
         * in here, before a second thread could be doing the same.
         */
        static KosShared()
        {
            foreach (var shared in new Structure[]
            {
                ScalarIntValue.Zero, ScalarIntValue.One, ScalarIntValue.Two, ScalarDoubleValue.Zero,
                StringValue.Empty, StringValue.None, NoDelegate.Instance,
            })
            {
                shared.HasSuffix(new StringValue("TOSTRING"));
            }
            WarmJson();
        }

        /* kOS.Safe builds its JSON reader, writer and type tables on first use, which two threads could do together. */
        static void WarmJson()
        {
            var mgr = new SafeSerializationMgr(new SimShared());
            var sample = new Lexicon();
            sample.Add(new StringValue("n"), ScalarDoubleValue.Zero);
            sample.Add(new StringValue("s"), new StringValue("x"));
            sample.Add(new StringValue("l"), new ListValue { ScalarIntValue.One, BooleanValue.True });
            mgr.Deserialize(mgr.Serialize(sample, JsonFormatter.WriterInstance), JsonFormatter.ReaderInstance);
        }

        /// <summary>Runs the static set-up, which otherwise waits for the first use of the lock.</summary>
        public static void Prepare() => RuntimeHelpers.RunClassConstructor(typeof(KosShared).TypeHandle);
    }

    /// <summary>
    /// kOS's compiler, one compile at a time. Each instruction takes its id from
    /// one unguarded counter, and a program finds its place again by that id when
    /// a RUN adds to it, so an id given twice could resume it at the wrong instruction.
    /// </summary>
    sealed class SimScript : KSScript
    {
        public override List<CodePart> Compile(GlobalPath filePath, int startLineNum, string scriptText, string contextId, CompilerOptions options)
        {
            lock (KosShared.Hold(KosShared.Shared.Compile))
            {
                return base.Compile(filePath, startLineNum, scriptText, contextId, options);
            }
        }
    }
}
