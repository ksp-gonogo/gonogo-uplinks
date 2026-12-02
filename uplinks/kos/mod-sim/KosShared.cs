using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Encapsulation;
using kOS.Safe.Function;
using kOS.Safe.Persistence;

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

        /// <summary>Set by the stress test alone, to show that its threads do collide when nothing holds them apart.</summary>
        internal static bool Unguarded;

        /// <summary>The lock itself, or while <see cref="Unguarded"/> a new object on each ask, which excludes nobody.</summary>
        public static object Gate => Unguarded ? new object() : gate;

        /*
         * kOS.Safe packs and unpacks every .ksm through one set of static
         * buffers, builds its JSON reader and writer on first use, keeps the
         * seeded random generators in one unguarded table, and opens an Archive
         * file so that two threads reading and appending to it can fail.
         */
        static readonly HashSet<Type> Guarded = new()
        {
            typeof(FunctionRun),
            typeof(FunctionLoad),
            typeof(FunctionReadJson),
            typeof(FunctionWriteJson),
            typeof(FunctionRandom),
            typeof(FunctionRandomSeed),
            typeof(FunctionLogFile),
            typeof(FunctionOpen),
            typeof(FunctionExists),
            typeof(FunctionCreate),
            typeof(FunctionCreateDirectory),
            typeof(FunctionCopyPath),
            typeof(FunctionMove),
            typeof(FunctionDeletePath),
        };

        /// <summary>True for a kOS function that has to run holding <see cref="Gate"/>.</summary>
        public static bool Guards(SafeFunctionBase function) => Guarded.Contains(function.GetType());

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
            lock (KosShared.Gate)
            {
                return base.Compile(filePath, startLineNum, scriptText, contextId, options);
            }
        }
    }
}
