// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Threading;
using Sitrep.Contract;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("GonogoKosUplink.Tests")]

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The kOS bridge Uplink: the <c>kos.processors</c> CPU listing, each
    /// CPU's live terminal, and scripts run on a CPU by path with
    /// <c>kos.run</c>, whose result a script hands back with
    /// <c>ADDONS:GONOGO:RETURN</c> (<c>KosGonogoAddon</c>).
    ///
    /// <para><b>Every kOS call runs on the KSP main thread</b>: CPU
    /// enumeration and every command route through <see cref="Dispatcher"/>.
    /// The engine's own capture-on-main / handle-on-Courier seam
    /// (<see cref="IUplinkHost.AddSampledSource"/>) carries the processor
    /// listing across to the Courier thread.</para>
    ///
    /// <para><b>File split:</b> this file is the KSP/Unity/kOS-FREE half,
    /// everything <c>GonogoKosUplink.Tests</c> Compile-Includes directly (mirrors
    /// <c>GonogoScansatUplink</c>/<c>GonogoScansatUplink.Tests</c>'s pure-logic
    /// split). The kOS/Unity-touching half (<c>Register</c>, the
    /// <c>kOSProcessor</c> reads, the real GameObject
    /// wiring) lives in the other half of this <c>partial class</c>,
    /// <see cref="KosExtension"/> in <c>KosExtension.Ksp.cs</c>, which the test
    /// project deliberately does not compile, a headless build has no
    /// kOS.dll/UnityEngine.dll reference assemblies to link against. The two
    /// halves meet at <see cref="InstallProductionDefaults"/>, a partial
    /// method: implemented (real kOS/Unity wiring) in the production
    /// assembly, silently a no-op when the implementing file isn't part of
    /// the compilation (the test build): the standard "optional partial
    /// method" behaviour, not a special-cased seam.</para>
    /// </summary>
    [SitrepUplink("kos")]
    public sealed partial class KosExtension : ISitrepUplink, IUplinkTimelineListener
    {
        // Bound in InstallProductionDefaults() (KosExtension.Ksp.cs) for a
        // production instance; a caller-supplied value (e.g. a test) is left
        // untouched: see the ctor's useProductionDefaults gate below. Never
        // readonly: the production path fills it in AFTER construction-time
        // field initialisers/params have run, from the same class's
        // KSP-touching half.
        private Action<MainThreadDispatcher> _bindDispatcherAddon;

        // Assigned only in RegisterKspBindings (KosExtension.Ksp.cs): the
        // headless test build never calls Register, so the compiler can't see
        // an assignment in THIS half and warns. Harmless; suppressed rather
        // than worked around, so the CI log stays clean without inventing a
        // fake assignment.
#pragma warning disable CS0649 // field is never assigned to in this compilation unit
        private IChannelPublisher? _processorsPublisher;

        // Health state (see ISitrepUplink.Health / KosHealth), mirroring
        // KerbcastUplink's volatile-field pattern exactly: _unavailableReason
        // is written once, in RegisterKspBindings (KosExtension.Ksp.cs), when
        // the kOS version guard fails; _sampledOnce/_lastProcessorCount are
        // written on the Courier thread by HandleProcessors below, every
        // kos.processors sample. Health() itself is polled on EVERY
        // system.uplinks sample and must stay cheap/non-blocking, hence
        // volatile reads of cached state rather than touching kOS directly.
        private volatile string? _unavailableReason;
        private volatile bool _sampledOnce;
        private int _lastProcessorCount = -1;

        // Interactive terminal-over-Uplink: the kos.terminal.<coreId> screen
        // downlink + single-owner keystroke/resize/open/close commands that
        // replace the standalone telnet proxy. Null until Register wires them.
#pragma warning disable CS0169 // field is never read in this compilation unit (RegisterKspBindings is the only reader)
        private IDynamicChannelSource? _terminalSource;
#pragma warning restore CS0169
        private KosTerminalManager? _terminalManager;
#pragma warning restore CS0649

        // kos.run: start a script by path and answer on kos.run.<coreId> when
        // it returns, fails or ends. _runManager is pure bookkeeping,
        // constructed unconditionally so headless tests can wire a recording
        // publisher via WireRunForTests without needing KosExtension.Register
        // at all. _runSource (the actual wire publisher) is assigned only in
        // RegisterKspBindings, same "assigned in the other half" story as
        // _terminalSource above.
        private readonly KosRunManager _runManager = new KosRunManager();

        private readonly KosScriptTracker _scripts = new KosScriptTracker();

        /// <summary>
        /// Disarms every pending <c>kos.run</c> and forgets what each CPU ran: a
        /// load or revert destroys the processors the scripts were running on.
        /// </summary>
        public void OnTimelineReset(bool saveChanged)
        {
            _runManager.Reset();
            _scripts.Clear();
        }

        /// <summary>
        /// Whether a CPU's interpreter is back at its prompt with nothing queued
        /// to type, so a run armed on it has ended. Wired to kOS in
        /// <c>RegisterKspBindings</c>; null in headless tests that do not need it.
        /// </summary>
        internal Func<int, bool>? CpuIsIdle { get; set; }

        /// <summary>
        /// Reads which craft each CPU is aboard, as core id and vessel id (null
        /// when the part has no vessel). Main thread only. Wired to kOS in
        /// <c>RegisterKspBindings</c>; null in headless tests that do not need it.
        /// </summary>
        internal Func<IEnumerable<KeyValuePair<string, string?>>>? ObserveCoreVessels { get; set; }

        /// <summary>
        /// Swaps in the routing map for one pass over the CPUs. Called from the
        /// main-thread update on every frame, so a <c>kos.run</c> finds its CPU's
        /// craft whether or not any client holds a <c>kos.processors</c>
        /// subscription, which is what gates the sampled capture.
        /// </summary>
        internal void RefreshCoreVessels(IEnumerable<KeyValuePair<string, string?>> observed) =>
            Volatile.Write(ref _coreVessels, KosCoreVesselMap.Next(Volatile.Read(ref _coreVessels), observed));

        /// <summary>Ends armed runs whose CPU has returned to its prompt without printing a block. Driven from the main-thread update.</summary>
        internal void PollRuns()
        {
            var observe = ObserveCoreVessels;
            if (observe != null)
            {
                RefreshCoreVessels(observe());
            }
            var idle = CpuIsIdle;
            if (idle != null)
            {
                _runManager.PollIdle(idle);
            }
        }
#pragma warning disable CS0169 // field is never read in this compilation unit (RegisterKspBindings is the only reader)
        private IDynamicChannelSource? _runSource;
        private IDynamicChannelSource? _logSource;
#pragma warning restore CS0169

        // Error sink for the command main-thread path. Kept as a delegate (not
        // a direct UnityEngine.Debug call) so the KSP-free half of this class
        // never references UnityEngine at compile time. Defaults to a no-op;
        // InstallProductionDefaults() swaps in Debug.LogError for a production
        // instance.
        private Action<string> _logError = _ => { };

        public MainThreadDispatcher Dispatcher { get; }

        public KosExtension() : this(null, null)
        {
        }

        internal KosExtension(MainThreadDispatcher? dispatcher, Action<MainThreadDispatcher>? bindDispatcherAddon)
        {
            // Only the true default path (the public parameterless ctor,
            // i.e. real production construction) picks up the real kOS/Unity
            // wiring. A caller that supplies either argument explicitly (every
            // headless test) keeps exactly what it passed. The real defaults
            // sit behind InstallProductionDefaults() rather than in `??`
            // expressions here, so this constructor itself stays KSP-free.
            bool useProductionDefaults = dispatcher == null && bindDispatcherAddon == null;

            Dispatcher = dispatcher ?? new MainThreadDispatcher(
                ex => _logError("[Gonogo.KosUplink] dispatched action threw: " + ex));
            _bindDispatcherAddon = bindDispatcherAddon ?? (_ => { });

            if (useProductionDefaults)
            {
                InstallProductionDefaults();
            }
        }

        /// <summary>
        /// KSP-touching production wiring seam. Implemented in
        /// <c>KosExtension.Ksp.cs</c> (installs the real Debug.LogError sink
        /// and the real GameObject/addon binder):
        /// that file is excluded from the headless test build, so there this
        /// partial method has no implementing declaration and every call
        /// below compiles away to nothing (standard C# optional-partial-method
        /// behaviour), leaving the KSP-free placeholders in place.
        /// </summary>
        partial void InstallProductionDefaults();

        /// <summary>
        /// <see cref="ISitrepUplink.Register"/>. The interface member itself
        /// must exist in this KSP-free half, <c>UplinkDiscovery</c>'s
        /// reflection scan (exercised headlessly by
        /// <c>KosExtensionDiscoveryTests</c>) requires a fully-implemented
        /// <see cref="ISitrepUplink"/> even though it never calls
        /// <see cref="Register"/>: so it forwards, unconditionally, to
        /// <see cref="RegisterKspBindings"/>: the real kOS/Unity wiring in
        /// <c>KosExtension.Ksp.cs</c>, a silent no-op here when that file
        /// isn't part of the compilation (the headless test build).
        /// </summary>
        public void Register(IUplinkHost host)
        {
            RegisterKspBindings(host);
        }

        /// <summary>The kOS/Unity-touching body of <see cref="Register"/>: see <c>KosExtension.Ksp.cs</c>.</summary>
        partial void RegisterKspBindings(IUplinkHost host);

        /// <summary>Publishes the <c>kos.available</c> presence gate: true once the version guard has bound kOS, false when this Uplink went inert.</summary>
        internal static void PublishAvailability(IUplinkHost host, bool bound) =>
            host.AddChannelSource(KosChannels.AvailableTopic, _ => bound);

        /// <summary>
        /// Every kOS channel and command needs a CPU, and a CPU needs a part
        /// this career has researched: core's part-module evaluator names the
        /// cheapest node carrying one, read off the installed parts, so a tree
        /// that moves the kOS parts is answered by its own placement.
        /// </summary>
        internal static CommandRequirement[] NeedsProcessor => new[]
        {
            new CommandRequirement { Kind = "part-module-researched", Quantity = "kOSProcessor" },
        };

        private UplinkManifest? _manifest;

        public UplinkManifest Manifest => _manifest ??= BuildManifest();

        private UplinkManifest BuildManifest() => new UplinkManifest
        {
            Id = "kos",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty so the loader degrades to the two-way
            // check. It is a real sha256-...: baked from the bundle the app's own build emits
            // (packages/app/scripts/bake-uplink-hash.ts → ExpectedClientHash.g.cs) and held
            // current by bakedClientHash.test.ts, because a hash that has fallen behind its
            // client source is a refusal on every load rather than a stale artifact.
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
                // Whether kOS is here: a ground-side fact about the install,
                // so TrueNow and needing no researched processor.
                new ChannelDeclaration
                {
                    Topic = KosChannels.AvailableTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // CPU listing: vessel-derived (which CPUs exist), rides the
                // delay clock like every other vessel-sourced channel.
                new ChannelDeclaration
                {
                    Topic = KosChannels.ProcessorsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    Requires = NeedsProcessor,
                },
                // What each CPU runs and how its last scripts ended: heard from
                // the craft as the CPU list is. Only the latest is delivered,
                // since each row carries its own recent history.
                new ChannelDeclaration
                {
                    Topic = KosChannels.ScriptsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    Requires = NeedsProcessor,
                },
                // The Archive and the shared texts are held at mission control:
                // no CPU part is needed, a ground centre hears them at once, and
                // a centre aboard a craft after its own delay home.
                new ChannelDeclaration
                {
                    Topic = KosChannels.ArchiveFilesTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    HeldAtHome = true,
                },
                ArchiveChannel(KosChannels.ArchiveResultTopic),
                SimChannel(),
                ArchiveChannel(KosChannels.ArchiveChangedTopic),
                ArchiveChannel(KosChannels.DocTopic),
                // The CPUs of a craft being built are at the space centre, as
                // the Archive is: a centre there hears them at once. They need
                // a researched CPU part, as kos.processors does.
                new ChannelDeclaration
                {
                    Topic = KosChannels.LoadoutTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    HeldAtHome = true,
                    Requires = NeedsProcessor,
                },
                // The charge each processor draws, for Planning's prediction:
                // the editor craft's held at home like the rest of the
                // editor's channels, the active vessel's on the delay clock.
                new ChannelDeclaration
                {
                    Topic = KosChannels.EditorPowerTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    HeldAtHome = true,
                    Requires = NeedsProcessor,
                },
                new ChannelDeclaration
                {
                    Topic = KosChannels.VesselPowerTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    Requires = NeedsProcessor,
                },
                // P2: kos.file. The kos.terminal.<coreId> screen downlink is a
                // ReliableOrdered dynamic namespace registered in Register (like
                // the compute feed), not a static manifest channel.
            },
            Commands = new List<CommandDeclaration>
            {
                // All five ride gonogo's SignalDelay to the craft, declared on
                // their args types in this Uplink's contract slice rather than
                // here, so the client reads the same answer
                // (SitrepCommandAttribute.Delay). Keystrokes, open and close
                // are genuine remote input, with the lease-token and idle guards
                // re-checked at delivery on the main thread.
                new CommandDeclaration { Command = KosChannels.TerminalOpenCommand, Subject = KosChannels.TerminalPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.KeystrokeCommand, Subject = KosChannels.TerminalPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                // Resize delays with the rest, which costs a converging
                // terminal: the mod keeps diffing its cursor-addressed screen at
                // the old width for a light-time round trip, so xterm draws
                // those diffs at the wrong column until the new width lands. The
                // alternative, applying it instantly, would let one console
                // reflow a terminal another console is reading in real time, and
                // a resize is an order like any other.
                new CommandDeclaration { Command = KosChannels.TerminalResizeCommand, Subject = KosChannels.TerminalPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.TerminalCloseCommand, Subject = KosChannels.TerminalPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                // kos.run, general-purpose ad-hoc RPC. Single-in-flight-per-CPU:
                // a second kos.run for a CPU that already has one in flight is
                // rejected (KosRunManager.TryArm), mirroring the idle-prompt
                // guard every other CPU-targeted command re-checks at delivery
                // on the main thread.
                new CommandDeclaration { Command = KosChannels.RunCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                // kos.files.list: a volume's file list read in-process, answered on
                // the same per-CPU result channel as kos.run.
                // kos.cancel: abandons the run a client stopped waiting for.
                new CommandDeclaration { Command = KosChannels.CancelCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.FilesListCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                // kos.files.read/write/delete/rename: one file's text, read and
                // saved through the CPU's own volumes like the listing, and
                // answered on the same channel.
                new CommandDeclaration { Command = KosChannels.FilesReadCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.FilesWriteCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.FilesDeleteCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.FilesRenameCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.FilesHashesCommand, Subject = KosChannels.RunPrefix + "{args.CoreId}", Requires = NeedsProcessor },
                // kos.archive.*: the Archive itself, read and saved with no CPU,
                // so not gated on a kOS part. Addressed to a channel held at
                // home, as a career order is: a craft reads the Archive only
                // when a script it runs does, so editing it sends nothing to one.
                new CommandDeclaration { Command = KosChannels.ArchiveReadCommand, Subject = KosChannels.ArchiveResultTopic },
                new CommandDeclaration { Command = KosChannels.SimCommand, Subject = KosChannels.ArchiveResultTopic, Requires = NeedsProcessor },
                // kos.sim.session: only a simulation kos.sim opened is stepped,
                // and that open passed the gate, so this states none. It runs on
                // a worker thread: it touches no game object.
                new CommandDeclaration { Command = KosChannels.SimSessionCommand, OffMainThread = true },
                new CommandDeclaration { Command = KosChannels.ArchiveWriteCommand, Subject = KosChannels.ArchiveResultTopic },
                new CommandDeclaration { Command = KosChannels.ArchiveDeleteCommand, Subject = KosChannels.ArchiveResultTopic },
                new CommandDeclaration { Command = KosChannels.ArchiveRenameCommand, Subject = KosChannels.ArchiveResultTopic },
                new CommandDeclaration { Command = KosChannels.ArchiveMkdirCommand, Subject = KosChannels.ArchiveResultTopic },
                new CommandDeclaration { Command = KosChannels.ArchiveRevisionsCommand, Subject = KosChannels.ArchiveResultTopic },
                // kos.doc.*: the shared text of a file open in a Script Editor,
                // held at home beside the Archive in the same way.
                new CommandDeclaration { Command = KosChannels.DocOpenCommand, Subject = KosChannels.DocTopic },
                new CommandDeclaration { Command = KosChannels.DocPushCommand, Subject = KosChannels.DocTopic },
                new CommandDeclaration { Command = KosChannels.DocCursorCommand, Subject = KosChannels.DocTopic },
                new CommandDeclaration { Command = KosChannels.DocSaveCommand, Subject = KosChannels.DocTopic },
                new CommandDeclaration { Command = KosChannels.DocCloseCommand, Subject = KosChannels.DocTopic },
                // kos.loadout.*: a craft being built, held at home beside the
                // Archive, so a choice made in the editor is not delayed.
                new CommandDeclaration { Command = KosChannels.LoadoutFileCommand, Subject = KosChannels.LoadoutTopic, Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.LoadoutBootCommand, Subject = KosChannels.LoadoutTopic, Requires = NeedsProcessor },
                new CommandDeclaration { Command = KosChannels.LoadoutTagCommand, Subject = KosChannels.LoadoutTopic, Requires = NeedsProcessor },
            },
            ErrorCodes = ErrorCodeCatalog.Of(typeof(KosErrorCodes)),
            Namespaces = new[]
            {
                new NamespaceDeclaration { Prefix = KosChannels.TerminalPrefix, Template = TerminalNamespace() },
                new NamespaceDeclaration { Prefix = KosChannels.RunPrefix, Template = RunNamespace() },
                new NamespaceDeclaration { Prefix = KosChannels.LogPrefix, Template = RunNamespace() },
                new NamespaceDeclaration { Prefix = KosChannels.DocHerePrefix, Template = HereNamespace() },
            },
        };

        /// <summary>
        /// Which craft each CPU is aboard, keyed by <c>KOSCoreId</c> as a string
        /// because that is the form a topic segment arrives in.
        ///
        /// <para>Written whole on the main thread by <see cref="RefreshCoreVessels"/>
        /// and swapped in by reference; read on the Courier thread by
        /// <see cref="VesselIdForCore"/>. Never mutated in place, so a reader
        /// always sees one complete pass rather than a half-updated map, and no
        /// lock is needed on a path that runs per topic.</para>
        /// </summary>
        private Dictionary<string, string> _coreVessels = new Dictionary<string, string>(StringComparer.Ordinal);

        /// <summary>
        /// The vessel a kOS topic's <c>coreId</c> segment belongs to, or null
        /// when the last main-thread pass did not see that CPU.
        /// The map is refreshed every frame, never from a Courier thread, because the
        /// kOS and Unity objects it reads are main-thread only.
        ///
        /// <para>Null means the core's craft is not known yet, and the engine
        /// gives the topic an <c>UnplacedLensNode</c> and refuses it. Handing back the
        /// coreId itself would mint <c>trackingStation.vessel.&lt;coreId&gt;</c>: a node no
        /// delay is ever written for, which is a quieter wrong answer than the
        /// one being fixed.</para>
        /// </summary>
        internal string? VesselIdForCore(string coreId) =>
            Volatile.Read(ref _coreVessels).TryGetValue(coreId, out var vesselId) ? vesselId : null;

        // The two per-CPU namespaces. Declared here, in the half that needs no
        // game, so the manifest lists them and the engine registers them before
        // Register runs. Each is keyed by coreId, not by craft, so routing needs
        // the map RefreshCoreVessels maintains: without the resolver the coreId
        // would be read as a vessel id and address a node nothing writes a delay for.

        /// <summary>
        /// kos.terminal.&lt;coreId&gt;. Reliable-ordered because the screen is a diff
        /// stream and a dropped frame corrupts the buffer; delayed because the
        /// screen is vessel telemetry. A late subscriber's catch-up must land on a
        /// self-contained full repaint, never a bare incremental diff, so the
        /// keyframe test reads the flattened dictionary that is actually published.
        /// </summary>
        private ChannelDeclaration TerminalNamespace() => new ChannelDeclaration
        {
            Kind = SampleKind.Event,
            Delivery = Delivery.ReliableOrdered,
            Emission = new EmissionPolicy(keyframeIntervalUt: 3600, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            PerVesselNode = true,
            VesselIdForKey = VesselIdForCore,
            IsKeyframe = value => value is IDictionary<string, object?> d
                && d.TryGetValue("fullRepaint", out var fr) && fr is bool isFullRepaint && isFullRepaint,
            Requires = NeedsProcessor,
        };

        /// <summary>kos.run.&lt;coreId&gt;, the ad-hoc RPC result; reliable-ordered because a lost result strands the caller's promise until its own timeout.</summary>
        private static ChannelDeclaration ArchiveChannel(string topic) => new ChannelDeclaration
        {
            Topic = topic,
            Kind = SampleKind.Event,
            Delivery = Delivery.ReliableOrdered,
            Emission = new EmissionPolicy(keyframeIntervalUt: 3600, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            HeldAtHome = true,
        };

        /// <summary>The answers of the kOS flying predicted runs: sent to every command centre as they are published, since a run is flown at mission control and sent to no craft, and only for a career with a kOS part to put on a craft.</summary>
        private static ChannelDeclaration SimChannel() => new ChannelDeclaration
        {
            Topic = KosChannels.SimResultTopic,
            Kind = SampleKind.Event,
            Delivery = Delivery.ReliableOrdered,
            Emission = new EmissionPolicy(keyframeIntervalUt: 3600, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.TrueNow,
            SentAtOnce = true,
            Requires = NeedsProcessor,
        };

        private static ChannelDeclaration HereNamespace() => new ChannelDeclaration
        {
            Kind = SampleKind.Event,
            Delivery = Delivery.ReliableOrdered,
            Emission = new EmissionPolicy(keyframeIntervalUt: 3600, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            HeldAtHome = true,
        };

        private ChannelDeclaration RunNamespace() => new ChannelDeclaration
        {
            Kind = SampleKind.Event,
            Delivery = Delivery.ReliableOrdered,
            Emission = new EmissionPolicy(keyframeIntervalUt: 3600, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            PerVesselNode = true,
            VesselIdForKey = VesselIdForCore,
            Requires = NeedsProcessor,
        };

        // ----------------------------------------------------------------
        // Interactive terminal commands: dispatched on the Courier thread,
        // marshalled to the KSP main thread (same drop-not-run discipline as
        // Exec). The KosTerminalManager holds the lease + screen state; every
        // call here runs on the main thread so no locking is needed. None of
        // this touches kOS/Unity types directly (KosTerminalManager doesn't
        // either): it's all KSP-free.
        // ----------------------------------------------------------------

        private CommandResult TerminalOpen(KosTerminalOpenArgs args)
        {
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            return RunOnMainThread(() =>
                _terminalManager?.Open(args.CoreId, args.LeaseToken) ?? CommandResult.Fail(CommandErrorCode.ModeUnavailable));
        }

        private CommandResult Keystroke(KosKeystrokeArgs args)
        {
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            return RunOnMainThread(() =>
                _terminalManager?.Keystroke(args.CoreId, args.LeaseToken, args.Chars) ?? CommandResult.Fail(CommandErrorCode.ModeUnavailable));
        }

        private CommandResult TerminalResize(KosTerminalResizeArgs args)
        {
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            return RunOnMainThread(() =>
                _terminalManager?.Resize(args.CoreId, args.LeaseToken, args.Cols, args.Rows) ?? CommandResult.Fail(CommandErrorCode.ModeUnavailable));
        }

        private CommandResult TerminalClose(KosTerminalCloseArgs args)
        {
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            return RunOnMainThread(() =>
                _terminalManager?.Close(args.CoreId, args.LeaseToken) ?? CommandResult.Fail(CommandErrorCode.ModeUnavailable));
        }

        /// <summary>
        /// Test-only: arm a <c>kos.run</c> request and/or wire a recording
        /// publisher directly against <see cref="_runManager"/>, bypassing the
        /// KSP-touching <c>Run</c> command handler (<c>KosExtension.Ksp.cs</c>)
        /// entirely, that handler's own guard (idle-prompt check, kOS type
        /// access) can't run headlessly. Pair with <see cref="OnScriptReturn"/>
        /// to exercise a script handing its result back.
        /// </summary>
        internal void WireRunForTests(Action<int, KosRunResult> publish)
        {
            _runManager.SetPublisher(publish);
        }

        /// <summary>
        /// A script on <paramref name="coreId"/> called
        /// <c>ADDONS:GONOGO:RETURN</c> with <paramref name="fields"/>: the run
        /// armed on that CPU ends with them. Returns false when no run was
        /// armed there, so the value had nowhere to go.
        /// </summary>
        internal bool OnScriptLog(int coreId, object? value) => _runManager.Log(coreId, value);

        internal void WireLogForTests(Action<int, KosLogEntry> publish) => _runManager.SetLogPublisher(publish);

        internal bool OnScriptReturn(int coreId, Dictionary<string, object?> fields) =>
            _runManager.Complete(coreId, fields);

        /// <summary>Test-only: arm a run directly, bypassing the KSP-touching Run command handler.</summary>
        internal bool ArmRunForTests(int coreId, string requestId) => _runManager.TryArm(coreId, requestId);

        // ----------------------------------------------------------------
        // kos.processors
        // ----------------------------------------------------------------

        /// <summary>
        /// COURIER-THREAD handle: flatten the captured list through
        /// <see cref="KosProcessorInfoBuilder"/> and publish. Touches no kOS
        /// API. The flatten happens here, at the actual publish boundary,
        /// rather than inside <c>CaptureProcessors</c>: <see cref="ProcessorsCapture.List"/>
        /// stays a typed <c>List&lt;KosProcessorInfo&gt;</c> so the capture
        /// step itself stays simple to read/test; only the wire-facing value
        /// this method hands to <see cref="IChannelPublisher.Publish"/> is a
        /// self-flattened <c>Dictionary&lt;string, object?&gt;</c> per CPU:
        /// see <see cref="KosProcessorInfoBuilder"/>'s own doc comment for why
        /// JsonWriter needs no hardcoded case for the raw POCO.
        /// </summary>
        internal void HandleProcessors(object? captured)
        {
            if (captured is ProcessorsCapture capture)
            {
                var flattened = new List<Dictionary<string, object?>>(capture.List.Count);
                foreach (var p in capture.List)
                {
                    flattened.Add(KosProcessorInfoBuilder.Build(p.CoreId, p.Tag, p.HasBooted, p.BootFilePath, p.ProcessorMode, p.PartName, p.NoRoomAtLaunch, p.MissingAtLaunch, p.FailedAtLaunch));
                }
                _processorsPublisher?.Publish(flattened, capture.Ut);

                // Health bookkeeping (see ISitrepUplink.Health / KosHealth):
                // cache the CPU count this sample saw, same seam as the
                // publish above, so Health() never re-reads kOS itself.
                Volatile.Write(ref _lastProcessorCount, capture.List.Count);
                _sampledOnce = true;
            }
        }

        // kos.scripts

        /// <summary>COURIER-THREAD handle for the rows captured on the main thread.</summary>
        internal void HandleScripts(IChannelPublisher publisher, object? captured)
        {
            if (!(captured is ScriptsCapture capture))
            {
                return;
            }
            if (!ReferenceEquals(capture.Rows, _scriptsBuiltFrom))
            {
                _scriptsBuiltFrom = capture.Rows;
                _scriptsPayload = KosScriptsBuilder.Build(capture.Rows);
            }
            publisher.Publish(_scriptsPayload, capture.Ut);
        }

        /* The tracker hands out the same list while no row differs, so its wire shape is built once. Courier thread only. */
        private IReadOnlyList<KosCpuScripts>? _scriptsBuiltFrom;
        private List<Dictionary<string, object?>>? _scriptsPayload;

        /// <summary>The rows as they stood on the main thread at <see cref="Ut"/>; a handed-out row never changes.</summary>
        internal sealed class ScriptsCapture
        {
            public double Ut;
            public IReadOnlyList<KosCpuScripts> Rows = new List<KosCpuScripts>();
        }

        /// <summary>The tracker the main-thread look feeds, for the capture and the headless tests.</summary>
        internal KosScriptTracker Scripts => _scripts;

        /// <summary>
        /// The mandatory healthcheck (see <see cref="ISitrepUplink.Health"/>):
        /// polled on the Courier thread every <c>system.uplinks</c> sample, so
        /// it only ever reads cached volatile state written above by the
        /// main-thread-fed processor capture. Never touches kOS/Unity
        /// directly. The state machine itself is <see cref="KosHealth"/>,
        /// see that type's doc comment for the divergence from the original
        /// "no active CPU selected" design framing (a client-side concept
        /// this mod-side interface cannot observe).
        /// </summary>
        public UplinkHealth Health() => KosHealth.Evaluate(
            _unavailableReason, _sampledOnce, Volatile.Read(ref _lastProcessorCount));

        /// <summary>Plain cross-thread payload bundle: no live kOS references (mirrors CommsCoreUplink.CommsCapture).</summary>
        private sealed class ProcessorsCapture
        {
            // Only CaptureProcessors (KosExtension.Ksp.cs) constructs one of
            // these with a real Ut: the headless test build never calls it,
            // hence the compiler-visible "never assigned" warning here.
#pragma warning disable CS0649
            public double Ut;
#pragma warning restore CS0649
            public List<KosProcessorInfo> List = new List<KosProcessorInfo>();
        }

        // ----------------------------------------------------------------
        // Commands: dispatched on the Courier thread, marshalled to main
        // ----------------------------------------------------------------

        /// <summary>Bounded wait for a main-thread kOS call to complete before the Courier gives up (F2 backstop analogue). Instance field so headless tests can shorten it.</summary>
        internal TimeSpan CommandMainThreadTimeout { get; set; } = TimeSpan.FromSeconds(5);

        /// <summary>
        /// Marshals <paramref name="work"/> onto the main-thread dispatcher and
        /// blocks the Courier thread until it completes or
        /// <see cref="CommandMainThreadTimeout"/> elapses, which answers with the
        /// <see cref="FaultCode.MainThreadTimeout"/> fault. An exception from
        /// <paramref name="work"/> answers with <see cref="FaultCode.CommandUnavailable"/>:
        /// nothing was decided, and the command stays available.
        ///
        /// <para><b>Timeout is drop-not-run</b> (adversarial-review M1, mirroring
        /// the engine's F2/F3 fix): the naive <c>using var done</c> form had two
        /// faults when the dispatcher drained the action after the 5s wait
        /// expired: (1) the deferred action's <c>Set()</c> hit an already-
        /// disposed handle (a spurious <see cref="ObjectDisposedException"/>),
        /// and (2) the kOS <c>RUNPATH</c> mutation still executed, seconds after
        /// the client was told the command timed out, so a
        /// client retry double-fired the script. Here the waiter marks the job
        /// <see cref="MainThreadJob.Abandoned"/> on timeout and does not dispose
        /// the handle; the dispatcher then drops an abandoned job (never runs
        /// <paramref name="work"/>) and disposes the handle itself. Exactly one
        /// side disposes, and no <c>Set()</c> ever lands on a disposed handle.</para>
        /// </summary>
        internal CommandResult RunOnMainThread(Func<CommandResult> work)
        {
            // Reentrancy guard (kos-uplink-gap self-deadlock). In production the
            // ChannelEngine is built executeCommandsOnMainThread:true, so it has
            // ALREADY marshalled this command handler onto the KSP main thread
            // (drained by GonogoAddon.Update -> ChannelEngine.RunPendingCommands)
            // before the handler body runs. Dispatcher.Drain runs on that SAME
            // Unity main thread (KosMainThreadDispatcherAddon.Update). So when we
            // reach here we are frequently ALREADY on the dispatcher's drain
            // thread: and Dispatch-and-block would park that thread inside
            // Done.Wait, where it can never reach the Drain that would run
            // `work`. The whole main thread wedges; the engine's own 4s backstop
            // fires first and the client sees a timeout while the
            // kOS side effect (starting a script) is abandoned and never runs,
            // exactly the live kos.run failure. When already on the drain thread,
            // run inline: no second hop, no block, no deadlock. The Courier-thread
            // / headless path (Dispatch + bounded wait below) is unchanged.
            if (Dispatcher.IsOnDrainThread)
            {
                try
                {
                    return work();
                }
                catch (Exception ex)
                {
                    _logError("[Gonogo.KosUplink] command main-thread work threw: " + ex);
                    throw new CommandFaultException(FaultCode.CommandUnavailable, "the command's main-thread work threw: " + ex.Message);
                }
            }

            var job = new MainThreadJob();
            Dispatcher.Dispatch(() =>
            {
                // Drop if the waiter already timed out: running the kOS mutation
                // now would fire RUNPATH after the client got Timeout (M1). The
                // waiter left disposal of the handle to us on that path.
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
                    _logError("[Gonogo.KosUplink] command main-thread work threw: " + ex);
                    job.Error = ex;
                }
                finally
                {
                    job.Done.Set();
                    // If the waiter abandoned this job WHILE work ran (flag flipped
                    // after the top-of-action check), nobody will observe the
                    // result or dispose the handle: so this side owns disposal.
                    if (job.Abandoned)
                    {
                        job.Done.Dispose();
                    }
                }
            });

            if (!job.Done.Wait(CommandMainThreadTimeout))
            {
                // Do NOT dispose here, the dispatcher may still dequeue this job
                // and would Set()/Dispose() it; a Set() on a disposed handle
                // throws. The abandoned flag routes both the drop and the
                // disposal to whichever side drains the job.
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
                // Completed path: the dispatcher's Set() has already returned and
                // the action left Abandoned false, so nothing else touches Done.
                job.Done.Dispose();
            }
        }

        /// <summary>
        /// One <see cref="RunOnMainThread"/> marshaled call. Mirrors the engine's
        /// <c>MainThreadCommand</c>: the <see cref="Abandoned"/> flag (set by the
        /// waiter on timeout) is the sole signal that routes both "drop the work"
        /// and "who disposes <see cref="Done"/>" between the waiter and the
        /// dispatcher, so the handle is disposed exactly once and never
        /// <c>Set()</c>-after-dispose.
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
