// GonogoMechJebUplink: GPLv3. See GonogoMechJebUplink.csproj's header comment
// for the licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Threading;
using Sitrep.Contract;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("GonogoMechJebUplink.Tests")]

namespace Gonogo.MechJebUplink
{
    /// <summary>
    /// The MechJeb2 remote-autopilot bridge Uplink. It exposes the three
    /// commands the MechJeb client widget dispatches
    /// (<c>mechjeb.engageAscentAutopilot</c>, <c>mechjeb.executeNextNode</c>,
    /// <c>mechjeb.landAtTarget</c>), and one channel, <c>mechjeb.editorAscent</c>:
    /// MechJeb's ascent settings for the craft in the vehicle editor, read from
    /// MechJeb's own settings files. MechJeb's readouts are derivable
    /// client-side (see the widget's own doc comment), so there is no other
    /// channel.
    ///
    /// <para><b>Every MechJeb2 call runs on the KSP main thread</b>: the
    /// active-vessel/computer-module reads and the <c>Users.Add</c>/
    /// <c>ExecuteOneNode</c>/<c>LandAtPositionTarget</c> writes all touch
    /// Unity/KSP state, so every command handler is wrapped in
    /// <see cref="RunOnMainThread"/> (bounded timeout, drop-not-run on
    /// timeout so a delayed command can never double-fire): copied from
    /// <c>GonogoKosUplink.KosExtension.RunOnMainThread</c>'s exact discipline.</para>
    ///
    /// <para><b>Live-KSP validation pending.</b> The MechJeb2-touching engage
    /// path (<c>MechJebController.cs</c>) compiles against the linked
    /// MechJeb2 assembly but the <c>Users.Add</c> handshake + the settings
    /// write cannot be exercised without a running KSP+MechJeb2 flight
    /// scene; the pure logic (version guard, main-thread marshalling, the
    /// inert-when-absent path) is fully headlessly tested, see
    /// <c>GonogoMechJebUplink.Tests</c>.</para>
    ///
    /// <para><b>File split:</b> this file is the KSP/Unity/MechJeb2-FREE
    /// half, everything <c>GonogoMechJebUplink.Tests</c> Compile-Includes
    /// directly (mirrors <c>GonogoKosUplink</c>/<c>GonogoKosUplink.Tests</c>'s
    /// pure-logic split). The MechJeb2/Unity-touching half (<c>Register</c>,
    /// the actual engage calls in <c>MechJebController.cs</c>, the real
    /// Debug.LogError/GameObject wiring) lives in
    /// <c>MechJebUplink.Ksp.cs</c>, which the test project deliberately does
    /// not compile: a headless build has no MechJeb2.dll/UnityEngine.dll
    /// reference assemblies to link against. The two halves meet at
    /// <see cref="InstallProductionDefaults"/>, a partial method: implemented
    /// (real MechJeb2/Unity wiring) in the production assembly, silently a
    /// no-op when the implementing file isn't part of the compilation (the
    /// test build).</para>
    /// </summary>
    [SitrepUplink("mechjeb")]
    public sealed partial class MechJebUplink : ISitrepUplink
    {
        // Bound in InstallProductionDefaults() (MechJebUplink.Ksp.cs) for a
        // production instance; a caller-supplied value (e.g. a test) is left
        // untouched, see the ctor's useProductionDefaults gate below.
        private Action<MainThreadDispatcher> _bindDispatcherAddon;

        // Set at Register when the MechJeb2 version-guard fails (the uplink
        // goes inert); read by Health() on the Courier thread. Null ==
        // available. The guard probe runs at Register only, so Health()
        // reads this cached result rather than a live (main-thread-only)
        // MechJeb2 read. Volatile: Register runs on the main thread, Health()
        // is polled on the Courier thread.
        //
        // Assigned only in RegisterMechJebBindings (MechJebUplink.Ksp.cs):
        // the headless test build never calls Register, so the compiler
        // can't see an assignment in THIS half and warns. Harmless;
        // suppressed rather than worked around, mirroring
        // GonogoKosUplink.KosExtension's identical pattern. Internal (not
        // private) so GonogoMechJebUplink.Tests can drive Health() into its
        // Unavailable state directly, without needing the MechJeb2-touching
        // Register path (excluded from the headless test build).
#pragma warning disable CS0649 // field is never assigned to in this compilation unit
        internal volatile string? _unavailableReason;
#pragma warning restore CS0649

        // Error sink for the command main-thread path. Kept as a delegate
        // (not a direct UnityEngine.Debug call) so this KSP-free half never
        // references UnityEngine at compile time. Defaults to a no-op;
        // InstallProductionDefaults() swaps in Debug.LogError for a
        // production instance.
        private Action<string> _logError = _ => { };

        // Set in InstallProductionDefaults; null in the headless build, where
        // the unlock gate answers Unknown rather than reading a game.
        private IMechJebUnlockReads? _unlockReads;

        public MainThreadDispatcher Dispatcher { get; }

        public MechJebUplink() : this(null, null)
        {
        }

        internal MechJebUplink(MainThreadDispatcher? dispatcher, Action<MainThreadDispatcher>? bindDispatcherAddon)
        {
            // Only the true default path (the public parameterless ctor, i.e.
            // real production construction) picks up the real MechJeb2/Unity
            // wiring. A caller that supplies either argument explicitly
            // (every headless test) keeps exactly what it passed.
            bool useProductionDefaults = dispatcher == null && bindDispatcherAddon == null;

            Dispatcher = dispatcher ?? new MainThreadDispatcher(
                ex => _logError("[Gonogo.MechJebUplink] dispatched action threw: " + ex));
            _bindDispatcherAddon = bindDispatcherAddon ?? (_ => { });

            if (useProductionDefaults)
            {
                InstallProductionDefaults();
            }
        }

        /// <summary>
        /// KSP-touching production wiring seam. Implemented in
        /// <c>MechJebUplink.Ksp.cs</c> (installs the real Debug.LogError sink
        /// + the real GameObject/addon binder): that file is excluded from
        /// the headless test build, so there this partial method has no
        /// implementing declaration and every call below compiles away to
        /// nothing (standard C# optional-partial-method behaviour).
        /// </summary>
        partial void InstallProductionDefaults();

        /// <summary>
        /// <see cref="ISitrepUplink.Register"/>. The interface member itself
        /// must exist in this KSP-free half (<c>UplinkDiscovery</c>'s
        /// reflection scan requires a fully-implemented <see cref="ISitrepUplink"/>
        /// even though a headless test never calls <see cref="Register"/>):
        /// forwards, unconditionally, to <see cref="RegisterMechJebBindings"/>,
        /// the real MechJeb2/Unity wiring in <c>MechJebUplink.Ksp.cs</c>, a
        /// silent no-op here when that file isn't part of the compilation.
        /// </summary>
        public void Register(IUplinkHost host)
        {
            // Ahead of the bindings, which return early when the version guard
            // fails: see MechJebUnlockGate on why it is registered regardless.
            host.AddGateEvaluator(new MechJebUnlockGate(() => _unavailableReason, _unlockReads));
            RegisterMechJebBindings(host);
        }

        /// <summary>The MechJeb2/Unity-touching body of <see cref="Register"/>: see <c>MechJebUplink.Ksp.cs</c>.</summary>
        partial void RegisterMechJebBindings(IUplinkHost host);

        public UplinkManifest Manifest { get; } = new UplinkManifest
        {
            Id = "mechjeb",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty so the loader degrades to
            // the two-way check. It is a real sha256-...: baked from the bundle
            // the app's own build emits (packages/app/scripts/bake-uplink-hash.ts
            // -> ExpectedClientHash.g.cs) and held current by
            // bakedClientHash.test.ts, because a hash that has fallen behind its
            // client source is a refusal on every load rather than a stale
            // artifact.
            Name = Provenance.Name,
            Author = Provenance.Author,
            Repo = Provenance.Repo,
            ExpectedClientHash = string.IsNullOrEmpty(ExpectedClientHash.Value) ? null : ExpectedClientHash.Value,
            // DevPath is null unless a dev build supplied one: the loader prefers it,
            // so a released DLL carrying one points every user at another machine.
            ClientSource = new UplinkClientSource
            {
                Url = ClientSource.Url,
                DevPath = string.IsNullOrEmpty(ClientSource.DevPath) ? null : ClientSource.DevPath,
            },
            Channels = new List<ChannelDeclaration>
            {
                new ChannelDeclaration
                {
                    Topic = MechJebChannels.EditorAscentTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
            },
            Commands = new List<CommandDeclaration>
            {
                // All three are Delayed: engaging a remote autopilot is a
                // genuine signal to the craft, rides the Courier's light-time
                // delay exactly like every other vessel-actuation command
                // (mirrors VesselUplink's classification, NOT FlightOpsUplink's
                // game-level delayed:false commands).
                //
                // Each is locked exactly as MechJeb locks the window it stands
                // in for (MechJebUnlockGate), and the two that MechJeb also
                // holds back until the Tracking Station draws patched conics
                // say so through core's orbit-display requirement.
                new CommandDeclaration
                {
                    Command = MechJebChannels.EngageAscentAutopilotCommand,
                    Subject = MechJebChannels.ControlSubject,
                    Requires = new[] { MechJebUnlockGate.For("MechJebModuleAscentMenu") },
                },
                new CommandDeclaration
                {
                    Command = MechJebChannels.ExecuteNextNodeCommand,
                    Subject = MechJebChannels.ControlSubject,
                    Requires = new[] { MechJebUnlockGate.For("MechJebModuleManeuverPlanner"), PatchedConics },
                },
                new CommandDeclaration
                {
                    Command = MechJebChannels.LandAtTargetCommand,
                    Subject = MechJebChannels.ControlSubject,
                    Requires = new[] { MechJebUnlockGate.For("MechJebModuleLandingGuidance"), PatchedConics },
                },
            },
        };

        /// <summary>Core's evaluator for the Tracking Station's orbit display, the same switch MechJeb's own check reads off the vessel.</summary>
        private static CommandRequirement PatchedConics => new CommandRequirement
        {
            Kind = "orbit-display",
            Facility = "TrackingStation",
            Quantity = "patchedConics",
        };

        /// <summary>
        /// Mandatory health self-report (see <see cref="ISitrepUplink.Health"/>):
        /// Unavailable with the version-guard reason when MechJeb2 is absent
        /// or its API drifted (the uplink went inert at Register), else
        /// Healthy. Courier-thread cheap: reads a cached field, never a live
        /// main-thread MechJeb2 read.
        /// </summary>
        public UplinkHealth Health() =>
            _unavailableReason != null
                ? new UplinkHealth(UplinkHealthState.Unavailable, _unavailableReason)
                : UplinkHealth.Healthy;

        // ----------------------------------------------------------------
        // Commands: dispatched on the Courier thread, marshalled to main.
        // Copied from GonogoKosUplink.KosExtension.RunOnMainThread verbatim
        // (see that method's doc comment for the full drop-not-run-on-timeout
        // rationale); MechJeb2 has the identical "a delayed command's side
        // effect must never fire after the client was told Timeout" hazard.
        // ----------------------------------------------------------------

        /// <summary>Bounded wait for a main-thread MechJeb2 call to complete before the Courier gives up. Instance field so headless tests can shorten it.</summary>
        internal TimeSpan CommandMainThreadTimeout { get; set; } = TimeSpan.FromSeconds(5);

        /// <summary>
        /// Marshals <paramref name="work"/> onto the main-thread dispatcher
        /// and blocks the Courier thread until it completes or
        /// <see cref="CommandMainThreadTimeout"/> elapses, which answers with the
        /// <see cref="FaultCode.MainThreadTimeout"/> fault. An exception from
        /// <paramref name="work"/> answers with <see cref="FaultCode.CommandUnavailable"/>:
        /// nothing was decided, and the command stays available.
        ///
        /// <para><b>Timeout is drop-not-run</b> (mirrors
        /// <c>GonogoKosUplink.KosExtension.RunOnMainThread</c>'s M1 fix): the
        /// waiter marks the job <see cref="MainThreadJob.Abandoned"/> on
        /// timeout and does not dispose the handle; the dispatcher then drops
        /// an abandoned job (never runs <paramref name="work"/>) and disposes
        /// the handle itself. Exactly one side disposes, and no
        /// <c>Set()</c> ever lands on a disposed handle. This is what
        /// guarantees an ascent-engage / node-execute / land command can
        /// never double-fire against the vessel after the client has already
        /// been told it timed out.</para>
        /// </summary>
        internal CommandResult RunOnMainThread(Func<CommandResult> work)
        {
            // Reentrancy guard: production's ChannelEngine is built
            // executeCommandsOnMainThread:true, so a command handler is
            // frequently ALREADY running on the KSP main thread by the time
            // this runs. When we are already on Dispatcher's own drain
            // thread, run inline: no second hop, no block, no deadlock
            // (mirrors the kOS Uplink's identical reentrancy fix).
            if (Dispatcher.IsOnDrainThread)
            {
                try
                {
                    return work();
                }
                catch (Exception ex)
                {
                    _logError("[Gonogo.MechJebUplink] command main-thread work threw: " + ex);
                    throw new CommandFaultException(FaultCode.CommandUnavailable, "the command's main-thread work threw: " + ex.Message);
                }
            }

            var job = new MainThreadJob();
            Dispatcher.Dispatch(() =>
            {
                if (job.Abandoned)
                {
                    job.Done.Dispose();
                    return;
                }

                try
                {
                    job.Result = work();
                }
                catch (Exception ex)
                {
                    _logError("[Gonogo.MechJebUplink] command main-thread work threw: " + ex);
                    job.Error = ex;
                }
                finally
                {
                    job.Done.Set();
                    if (job.Abandoned)
                    {
                        job.Done.Dispose();
                    }
                }
            });

            if (!job.Done.Wait(CommandMainThreadTimeout))
            {
                job.Abandoned = true;
                throw new CommandFaultException(
                    FaultCode.MainThreadTimeout,
                    "the game's main thread did not run the command within " + CommandMainThreadTimeout.TotalSeconds + "s");
            }

            try
            {
                if (job.Error != null)
                {
                    throw new CommandFaultException(FaultCode.CommandUnavailable, "the command's main-thread work threw: " + job.Error.Message);
                }
                return job.Result ?? throw new CommandFaultException(FaultCode.CommandUnavailable, "the command's main-thread work returned no result");
            }
            finally
            {
                job.Done.Dispose();
            }
        }

        /// <summary>
        /// One <see cref="RunOnMainThread"/> marshaled call. Mirrors
        /// <c>GonogoKosUplink.KosExtension.MainThreadJob</c>: the
        /// <see cref="Abandoned"/> flag is the sole signal that routes both
        /// "drop the work" and "who disposes <see cref="Done"/>" between the
        /// waiter and the dispatcher, so the handle is disposed exactly once
        /// and never <c>Set()</c>-after-dispose.
        /// </summary>
        private sealed class MainThreadJob
        {
            public readonly ManualResetEventSlim Done = new ManualResetEventSlim(false);
            public volatile bool Abandoned;
            public CommandResult? Result;
            public Exception? Error;
        }
    }
}
