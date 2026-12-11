// The [SitrepUplink("principia")] uplink: detection, plus the flight plan.
//
// Presence is still conveyed by system.uplinks health (Health() below) rather than
// by a principia.available topic, because nothing needs one: a client gates on the
// flight-plan channel carrying a sample, which is a stronger fact than the mod being
// loaded.
//
// It is ALSO the answer to a narrower question. `VesselPhysicsMode.IsPrincipiaActive`
// was deleted in the Major 2 -> 3 bump because "core detecting a specific
// third-party mod was a mod-seam violation; that awareness belongs to a future
// Principia Uplink instead". This is that Uplink, and detection is the whole of
// what it owns: nothing in core learns the mod's name, and the substantive fact
// reaches clients as a property of the ANSWER (an integrated trajectory, bounded
// by a horizon) rather than as the vendor's identity.
using Sitrep.Contract;

using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// Partial, and the other half is the only part that needs the game.
    ///
    /// <para><c>AttachObserver</c> is a partial method implemented in
    /// <c>PrincipiaUplink.Observer.cs</c>, which is the one file here that names a
    /// Harmony or KSP type. A build that omits that file (this uplink's headless
    /// test project) still compiles: an unimplemented partial method call is
    /// removed, the observer stays null, and every publish decision below remains
    /// exercisable with a fake. That is why the publish rule is testable at all,
    /// and it is the property to preserve when adding to this class.</para>
    /// </summary>
    [SitrepUplink("principia")]
    public sealed partial class PrincipiaUplink : ISitrepUplink
    {
        private readonly PrincipiaGuardResult _guard;

        public PrincipiaUplink()
            : this(PrincipiaVersionGuard.ProbeLoaded())
        {
        }

        /// <summary>Test seam: probe result injected, so the absent and present cases are both reachable without Principia.</summary>
        internal PrincipiaUplink(PrincipiaGuardResult guard)
        {
            _guard = guard;
            _detecting = PrincipiaBinaryHealth.Detecting(guard.DetectedVersion);
            _planCommands = new PlanCommands(() => _settings, () => _lastSettings);
        }

        /// <summary>Test seam for the settings half, same reasoning.</summary>
        internal PrincipiaUplink(PrincipiaGuardResult guard, ISettingsSource settings)
            : this(guard)
        {
            _settings = settings;
        }

        /// <summary>Test seam for the force model, same reasoning: the registration
        /// is provable with no config database to read.</summary>
        internal PrincipiaUplink(PrincipiaGuardResult guard, IGravityModelSource gravityModel)
            : this(guard)
        {
            _gravityModel = gravityModel;
        }

        public const string SettingsTopic = "principia.settings";
        public const string PlanTopic = "principia.plan";
        public const string AnalysisTopic = "principia.analysis";

        /// <summary>
        /// The host, kept so a Courier-thread handle can ask what is subscribed
        /// before publishing. Written once in <see cref="Register"/> and only read
        /// afterward; the query it is used for reads the engine's thread-safe
        /// subscribed-topics mirror and is documented callable from any thread.
        /// </summary>
        private IUplinkHost? _host;

        private ISettingsSource? _settings;
        private readonly SettingsReflection _settingsReader = new SettingsReflection();
        private readonly NativeSettingsReader _nativeSettingsReader = new NativeSettingsReader();
        private IChannelPublisher? _settingsPublisher;
        private IChannelPublisher? _planPublisher;
        private IChannelPublisher? _analysisPublisher;
        private readonly AnalysisReader _analysisReader = new AnalysisReader();
        private readonly PrincipiaSecularSeeds _secularSeeds = new PrincipiaSecularSeeds();

        /// <summary>How Principia turns each body, read on the game's thread and answered on any.</summary>
        private readonly PrincipiaOrientation _orientation = new PrincipiaOrientation();

        /// <summary>Milliseconds between two readings of the bodies' rotations: the reading holds exactly between them.</summary>
        private const int OrientationRefreshMs = 10_000;

        private int _orientationReadAt;
        private bool _orientationRead;
        private string? _orientationNote;

        /* Logged once each time what the orientation reading says changes, so a body with no orientation can be traced. */
        private void NoteOrientation(string note)
        {
            if (note == _orientationNote)
            {
                return;
            }
            _orientationNote = note;
            HostLog?.Invoke(UplinkLogLevel.Info, "body orientation " + note);
        }

        /// <summary>
        /// Whether the gate has already answered, read and written on the main
        /// thread only.
        ///
        /// <para>Separate from <see cref="_binaryHealth"/>, which the Courier thread
        /// owns, so neither thread has to see the other's field to do its job. The
        /// gate runs at most once per session because its answer cannot change while
        /// the process lives (the mapped build stays mapped) and establishing it
        /// means scanning tens of megabytes and starting a worker process.</para>
        /// </summary>
        private bool _binaryGateHasRun;

        /// <summary>
        /// What the gate concluded, in roster terms.
        ///
        /// <para>Unsynchronised, and the reason is that only one thread touches it:
        /// the handle-on-Courier half of the sampled source writes it and
        /// <see cref="Health"/> reads it, and the host documents both as running on
        /// the Courier thread. The value itself is immutable once built, so a reader
        /// that somehow saw the reference early would still see a complete reading
        /// rather than a half-populated one.</para>
        /// </summary>
        private PrincipiaBinaryHealth? _binaryHealth;

        /// <summary>What the roster is told before the gate answers. Built once
        /// because it is polled on every sample and never changes.</summary>
        private readonly PrincipiaBinaryHealth _detecting;
        private readonly PlanReader _planReader = new PlanReader();

        /// <summary>
        /// The write half, reading its session from the same seam the settings
        /// channel does, through a lambda rather than a captured value: the settings
        /// source is attached during <c>Register</c> and a command handler runs long
        /// after, so a value captured at construction would be the null it was then.
        /// </summary>
        private readonly PlanCommands _planCommands;

        public UplinkManifest Manifest { get; } = new UplinkManifest
        {
            Id = "principia",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty so the loader degrades to the
            // two-way check; a real sha256-... once the release build bakes it.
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
                // TrueNow, unlike the plan beside it, and the difference is
                // real rather than an oversight. These are the operator's own
                // settings and the producer's local configuration: ground-side
                // facts about how the numbers are being computed, not observations
                // travelling from a craft. Delaying them would mean an operator
                // adjusting a tolerance could not see the new basis for their
                // readouts until light-time had passed, which is nonsense for a
                // setting they just changed on the same machine.
                new ChannelDeclaration
                {
                    Topic = SettingsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.TrueNow,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                },
                // Delayed, like the flight plan and unlike the settings beside it:
                // this is a per-vessel telemetry fact about a craft, not a
                // ground-side configuration.
                new ChannelDeclaration
                {
                    Topic = PlanTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.Delayed,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                },
                // Delayed, like the plan: mean elements are a statement about where
                // a craft has been and is going, so a distant command centre must
                // not have them before the light does.
                new ChannelDeclaration
                {
                    Topic = AnalysisTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.Delayed,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                },
            },
            Commands = new List<CommandDeclaration>
            {
                // All Delayed. A flight plan is what the craft will fly, and every
                // one of these writes moves a stock maneuver node on the vessel and
                // is persisted into the save, so they are craft actuation rather
                // than console preferences. The arm is Delayed too, and that is not
                // an oversight: arming RUNS the round-trip probe, which is a real
                // write of Principia's own burn back into the plan.
                // Each names principia.plan as its Subject, the craft's plan it
                // writes, so the order rides that craft's light-time.
                new CommandDeclaration { Command = PlanCommands.ArmCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.ReplaceBurnCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.InsertBurnCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.RemoveBurnCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.HorizonCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.IntegratorCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.CreateCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.DeleteCommand, Subject = PlanTopic },
                new CommandDeclaration { Command = PlanCommands.DuplicateCommand, Subject = PlanTopic },
                // The composed send is Delayed like the rest, and more obviously so:
                // it is a command centre telling a craft what to fly, which is the
                // case the whole delay model exists for.
                new CommandDeclaration { Command = PlanCommands.SendCommand, Subject = PlanTopic },
            },
            ErrorCodes = ErrorCodeCatalog.Of(typeof(PrincipiaErrorCodes)),
        };

        /// <summary>
        /// Attaches the flight-plan observer and sources its channel.
        ///
        /// <para>It also registers the propagation provider and the force model, in
        /// that order, and both are registrations rather than channels: nobody reads
        /// them on a screen, they are what a propagation is run through and against.
        /// See <see cref="RegisterPropagation"/> for what winning propagation
        /// actually states.</para>
        /// </summary>
        public void Register(IUplinkHost host)
        {
            if (!_guard.IsAvailable)
            {
                // The guard normally supplies a reason; the fallback names the
                // generic fact rather than an empty string, so an operator reading
                // the roster is never told nothing at all.
                host.SetAvailability(Availability.Unavailable(_guard.Reason ?? "Principia not detected"));
                return;
            }

            _host = host;
            HostLog = (level, message) => host.Log(level, "principia", message);
            RegisterPropagation(host);
            RegisterControlFrame(host);
            RegisterManeuverPlan(host);
            AttachObserver();
            _settings?.TryAttach();
            _settingsPublisher = host.Publisher(SettingsTopic);
            // Read on EVERY tick, whatever is subscribed, because the control frame
            // is derived from this same observation rather than from the settings
            // topic. A subscription-gated source is skipped entirely while nothing
            // under its prefixes is watched, which would make system.frame a dead
            // channel for a client that subscribes it alone: this uplink holds the
            // controlFrame capability exclusively, so answering null does not fall
            // through to the vanilla, and the topic emits nothing with no exception
            // and no log line to say why.
            //
            // Falling back to stock's answer would be worse than the silence. Stock
            // reports body-centred inertial, so a player sitting in a pulsating
            // frame would be told they were somewhere else.
            //
            // The subscription check moves to the PUBLISH, where it costs nothing
            // that anything else depends on. Gating the reading is what was unsafe.
            host.AddSampledSource(CaptureSettingsOnMain, HandleSettingsOnCourier);
            _planPublisher = host.Publisher(PlanTopic);
            // Ungated for the same reason and with the same publish check: the
            // maneuver-plan capability answers vessel.maneuver out of this
            // observation, that election is exclusive too, and a null plan there
            // does not read as silence. The payload still goes out, with its planner
            // field absent, and an absent planner means "there is no planner": an
            // operator whose craft has a plan is told positively that it has none.
            host.AddSampledSource(CapturePlanOnMain, HandlePlanOnCourier);
            _analysisPublisher = host.Publisher(AnalysisTopic);
            // Subscription-gated, unlike the two sources above, and the difference
            // is that nothing else reads this one. No election is answered from it,
            // so skipping the reading starves nothing, and skipping it is worth
            // real work: the coast reading is one native call per coast per tick.
            host.AddSampledSource(CaptureAnalysisOnMain, HandleAnalysisOnCourier, AnalysisTopic);
            // No topic prefixes, so the engine never skips it. What this source
            // feeds is the uplink's own health, which the roster polls whether or
            // not a client has subscribed to anything of ours; gating it on a
            // subscription would leave the roster describing a build nobody had
            // read yet for as long as nobody was looking.
            host.AddSampledSource(CaptureBinaryHealthOnMain, AdoptBinaryHealthOnCourier);
            host.AddSampledSource(
                _ =>
                {
                    if (FrameReading?.Invoke() is { } frame) GameFrame.Adopt(frame.Ut, frame.Degrees, frame.MainBody);
                    if (GameReading?.Invoke() is { } reading) Diagnostic.Adopt(reading);
                    return null;
                },
                _ => { });
            RegisterPlanCommands(host);
        }

        /// <summary>
        /// Wires the ten plan-write handlers, and records the thread the host
        /// registered them on.
        ///
        /// <para>The thread is the point of doing this here. The host documents
        /// <c>Register</c> as running on the main thread, and every write on this
        /// surface has to run there too: Principia's plan members are main-thread
        /// only and a write destroys trajectory segments a renderer may be walking.
        /// Capturing the thread turns that requirement into something a refusal can
        /// state, instead of a comment nobody can test.</para>
        /// </summary>
        internal void RegisterPlanCommands(IUplinkHost host)
        {
            _planCommands.BindToCallingThread();
            host.AddCommandHandler<PrincipiaPlanArmArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.ArmCommand, _planCommands.Arm);
            host.AddCommandHandler<PrincipiaBurnEditArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.ReplaceBurnCommand, _planCommands.ReplaceBurn);
            host.AddCommandHandler<PrincipiaBurnEditArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.InsertBurnCommand, _planCommands.InsertBurn);
            host.AddCommandHandler<PrincipiaBurnRemoveArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.RemoveBurnCommand, _planCommands.RemoveBurn);
            host.AddCommandHandler<PrincipiaPlanHorizonArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.HorizonCommand, _planCommands.SetHorizon);
            host.AddCommandHandler<PrincipiaPlanIntegratorArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.IntegratorCommand, _planCommands.SetIntegrator);
            host.AddCommandHandler<PrincipiaPlanSlotArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.CreateCommand, _planCommands.CreatePlan);
            host.AddCommandHandler<PrincipiaPlanSlotArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.DeleteCommand, _planCommands.DeletePlan);
            host.AddCommandHandler<PrincipiaPlanSlotArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.DuplicateCommand, _planCommands.DuplicatePlan);
            host.AddCommandHandler<PrincipiaPlanSendArgs, CommandResult<Dictionary<string, object?>>>(
                PlanCommands.SendCommand, _planCommands.SendPlan);
        }

        /// <summary>
        /// MAIN-THREAD capture: asks the plugin for the selected plan, every tick.
        ///
        /// <para>Published every tick rather than on change, unlike the window
        /// mirror, and the difference is what the payload claims. That one asserts a
        /// past observation, so re-stamping it would move the observation forward in
        /// time; this one is the plugin's answer as of now and saying so repeatedly
        /// is honest.</para>
        ///
        /// <para>Null when there is nothing to say: no settings source, no session,
        /// no vessel, or a vessel Principia has forgotten. That is not the same fact
        /// as a vessel having no plan, which arrives as a sample with
        /// <c>planExists</c> false.</para>
        /// </summary>
        internal object? CapturePlanOnMain(KspSnapshot? snapshot)
        {
            var settings = _settings;
            if (settings == null)
            {
                return null;
            }
            var plan = _planReader.Read(
                settings.Session,
                settings.ActiveVesselGuid,
                UtOf(snapshot),
                settings.Celestials);
            // Kept for the maneuver-plan source, which answers an election on the
            // Courier thread and cannot reach the producer itself. A reference
            // assignment, so a reader sees the previous observation or this one and
            // never a half-built one.
            _lastPlan = plan;
            return plan;
        }

        /// <summary>
        /// The most recent plan observation, or null before the first capture.
        /// Written on the main thread, read from the plan election.
        /// </summary>
        private volatile PlanObservation? _lastPlan;

        /// <summary>
        /// MAIN-THREAD capture: whether the Principia build this game loaded is one
        /// the Uplink may call into, in the shape <see cref="Health"/> reports.
        ///
        /// <para>The check runs on a thread of its own and is adopted by the first
        /// tick that finds it finished, so the game never waits for it. It is asked
        /// for from the sampled-source loop rather than from <c>Register</c>, and
        /// answers only once. Two reasons, and neither is tidiness. The gate scans tens
        /// of megabytes to find the embedded descriptor and starts a worker process,
        /// which is not something to do while the game is still building its scene.
        /// And the native build is mapped during Principia's own startup, so a read
        /// taken during registration can legitimately find nothing mapped at all and
        /// would record "Principia is not loaded" about a game that is about to load
        /// it.</para>
        ///
        /// <para>Returning null leaves the roster reading whatever it already had,
        /// which for the not-yet-mapped case is the detecting line. The gate is asked
        /// again on the next tick, which is what makes "still starting" resolve
        /// itself instead of sticking.</para>
        /// </summary>
        internal object? CaptureBinaryHealthOnMain(KspSnapshot? snapshot)
        {
            if (_binaryGateHasRun)
            {
                return null;
            }

            if (_binaryCheck == null)
            {
                _binaryCheck = Task.Run(CheckBinary);
                return null;
            }
            if (!_binaryCheck.IsCompleted)
            {
                return null;
            }

            var check = _binaryCheck;
            _binaryCheck = null;
            var answer = check.GetAwaiter().GetResult();
            if (answer == null)
            {
                return null;
            }

            var (verdict, decision) = answer.Value;
            _integrator.Authorise(verdict.ActivePath, verdict.ReleaseName, decision);
            _integrator.Preload();

            _binaryGateHasRun = true;
            return PrincipiaBinaryHealth.Of(_guard.DetectedVersion, verdict, decision);
        }

        /// <summary>The check in hand, or null when none has been started or the last one found nothing mapped. Main thread only.</summary>
        private Task<(PrincipiaConformanceVerdict Verdict, PrincipiaWorkerDecision Decision)?>? _binaryCheck;

        /// <summary>Test seam: what the check establishes, or null while no build is mapped. Called off the game's thread.</summary>
        internal Func<(PrincipiaConformanceVerdict Verdict, PrincipiaWorkerDecision Decision)?> CheckBinary { get; set; } =
            CheckMappedBinary;

        /* Reads files and asks the native half, and names no game member, so it may run on any thread. */
        private static (PrincipiaConformanceVerdict Verdict, PrincipiaWorkerDecision Decision)? CheckMappedBinary()
        {
            var verdict = PrincipiaConformanceGate.Check(
                MappedModules.OfThisProcess(),
                path => File.OpenRead(path));

            if (verdict.State == PrincipiaConformance.NotEstablished)
            {
                return null;
            }

            // The private copy runs in this process, so the machine it asks about is the game's.
            var hostFacts = AskTheWorker(verdict);
            return (verdict, PrincipiaWorkerHost.Decide(verdict, hostFacts, hostFacts, UsesCorrectSinCos));
        }

        /// <summary>
        /// COURIER-THREAD half: adopts the reading so the next roster poll reports
        /// it. Ignores anything else, including the null a tick with no verdict
        /// returns.
        /// </summary>
        internal void AdoptBinaryHealthOnCourier(object? captured)
        {
            if (captured is PrincipiaBinaryHealth reading)
            {
                _binaryHealth = reading;
                if (reading.RefusesToStart)
                {
                    _host?.SetAvailability(Availability.Unavailable(reading.Detail));
                }
            }
        }

        /// <summary>
        /// Whether the save routes trigonometry through Principia's own functions
        /// or the platform's C library.
        ///
        /// <para>Null, and honestly so. It is a field of the serialized plugin, no
        /// export reports it, and reading it means asking the plugin to serialise
        /// itself uncompressed and parsing field 21 out of the result. That is a
        /// real and known route and it is not built. Null makes the decision report
        /// `ReproducedExceptTrig` rather than claiming reproduction it has not
        /// established, which is the answer that costs nothing to be wrong
        /// about.</para>
        /// </summary>
        private static bool? UsesCorrectSinCos => null;

        /// <summary>
        /// Asks what the CPU reports, through the native half and the copy of the build
        /// the game already loaded.
        ///
        /// <para>Every failure is unknown rather than false. A machine where the native
        /// half will not run is not a CPU without FMA, and treating it as one would have
        /// the decision claim a match nobody measured.</para>
        /// </summary>
        private static PrincipiaHostFacts AskTheWorker(PrincipiaConformanceVerdict verdict)
        {
            var osFamily = OsFamily();
            if (verdict.State != PrincipiaConformance.Conformant || verdict.ActivePath == null)
            {
                return new PrincipiaHostFacts(osFamily, null);
            }

            return PrincipiaWorkerProcess.AskCpuidFeatureFlags(
                PrincipiaPrivateCopy.Open(NativeDirectory()), verdict.ActivePath, osFamily);
        }

        /// <summary>The folder the native half is written to, beside the plugin it ships in.</summary>
        private static string NativeDirectory()
        {
            var plugins = Path.GetDirectoryName(typeof(PrincipiaUplink).Assembly.Location);
            return plugins ?? string.Empty;
        }

        private static string OsFamily()
        {
            var platform = Environment.OSVersion.Platform;
            if (platform == PlatformID.Unix)
            {
                // KSP on macOS also reports Unix, so the two are told apart by a path
                // only one of them has. Getting this wrong would call a Linux worker
                // and a macOS game the same machine.
                return Directory.Exists("/System/Library") ? "macos" : "linux";
            }
            return platform == PlatformID.MacOSX ? "macos" : "windows";
        }

        internal void HandlePlanOnCourier(object? captured)
        {
            if (captured is not PlanObservation observation || !IsSubscribed(PlanTopic))
            {
                return;
            }
            // The capture stamps the game's UT rather than Principia's, so the null
            // arm belongs to a command receipt and cannot arrive on this path. Where
            // it somehow does, the publish still needs an instant for the timeline
            // and the game's clock is the honest one to take it from: the payload's
            // own sampledAtUt stays null and goes on saying the reading was unstamped.
            _planPublisher?.Publish(
                PlanBuilder.Build(observation), observation.SampledAtUt ?? _host!.NowUt());
        }

        /// <summary>
        /// MAIN-THREAD capture: the producer's own orbit analyses, for the vessel
        /// and for each coast of its plan.
        ///
        /// <para>Main thread because the producer's analysis slot is documented as
        /// read and cleared there, and the read this makes publishes into it.</para>
        ///
        /// <para>Null when there is nothing to say: no settings source, no session,
        /// or a vessel the producer has forgotten. A vessel the producer knows and
        /// is not analysing arrives as a sample with an absent orbit, which is a
        /// different fact and the one an operator needs.</para>
        /// </summary>
        internal object? CaptureAnalysisOnMain(KspSnapshot? snapshot)
        {
            var settings = _settings;
            var session = settings?.Session;
            var guid = settings?.ActiveVesselGuid;
            if (settings == null || session == null || string.IsNullOrEmpty(guid))
            {
                return null;
            }
            if (!session.TryBeginFrame(out var frame))
            {
                return null;
            }
            using (frame)
            {
                return _analysisReader.ReadInFrame(
                    frame, settings.Celestials, guid!, UtOf(snapshot));
            }
        }

        internal void HandleAnalysisOnCourier(object? captured)
        {
            if (captured is not AnalysisObservation observation)
            {
                return;
            }
            _secularSeeds.Observe(observation);
            if (!IsSubscribed(AnalysisTopic))
            {
                return;
            }
            _analysisPublisher?.Publish(
                AnalysisBuilder.Build(observation), observation.SampledAtUt);
        }


        /// <summary>
        /// MAIN-THREAD capture: reads every setting this tick, or says why it did
        /// not.
        ///
        /// <para>Published every tick rather than on change, unlike the flight plan.
        /// The difference is what the payload claims: a flight-plan sample asserts a
        /// past observation, so re-stamping it would move that observation forward in
        /// time, while these settings are true now and saying so repeatedly is
        /// honest.</para>
        ///
        /// <para><b>The journal check comes first, and it decides whether we read at
        /// all.</b> With a recorder running, the producer writes every call made
        /// through its plugin interface into the player's replay journal, ours
        /// included, and that journal is the artefact one of its bug reports is made
        /// of. So the managed half is read, the actual journaling state is taken from
        /// it, and if a recorder is active the whole reading is thrown away and
        /// replaced by a stated outage before the plugin is touched at all. It gates
        /// on the actual state rather than the requested one deliberately: the
        /// request only takes effect on load, so gating on it would stop us a session
        /// early and then fail to stop us at all in the case that matters.</para>
        /// </summary>
        internal object? CaptureSettingsOnMain(KspSnapshot? snapshot)
        {
            if (_settings == null)
            {
                return null;
            }
            var ut = UtOf(snapshot);
            var version = _settings.Session?.Version;
            var observation = new SettingsObservation { SampledAtUt = ut, PluginVersion = version };
            _settingsReader.Read(_settings, observation);

            if (observation.Journaling == true)
            {
                _orientation.Clear();
                _orientationRead = false;
                return SettingsObservation.Suspended(ut, version, JournalSuspensionReason);
            }

            observation.TargetCelestialBody = _settings.TargetCelestialBody;
            _nativeSettingsReader.Read(_settings, observation);
            CaptureOrientationOnMain(_settings);
            // Kept for the control-frame source, which answers a channel on the
            // Courier thread and so cannot reach the producer itself. A reference
            // assignment, which is atomic: the reader sees either the previous
            // observation or this one, never a half-built one.
            _lastSettings = observation;
            return observation;
        }

        /*
         * Reads how Principia turns each body the game lists, at most once every
         * OrientationRefreshMs, after the journal check has let this tick read at all.
         * The rotation now and the period give every other instant, so a slower
         * reading loses nothing.
         */
        private void CaptureOrientationOnMain(ISettingsSource settings)
        {
            var now = Environment.TickCount;
            if (_orientationRead && unchecked(now - _orientationReadAt) < OrientationRefreshMs)
            {
                return;
            }
            var session = settings.Session;
            if (!(InverseRotDegrees?.Invoke() is double turn))
            {
                NoteOrientation("not read: the game's world frame is not up yet");
                return;
            }
            if (session == null || !session.TryBeginFrame(out var frame) || frame == null)
            {
                NoteOrientation("not read: no Principia plugin to read from");
                return;
            }
            using (frame)
            {
                var held = frame.Celestials();
                var principiaNow = frame.CurrentTime();
                if (held == null || principiaNow == null)
                {
                    NoteOrientation(held == null
                        ? "not read: this Principia build gives no list of its celestials"
                        : "not read: Principia gave no current time");
                    return;
                }
                var names = settings.Celestials;
                var read = _orientation.Capture(
                    names.Indices,
                    index => names.CityOf(index) is ulong city ? frame.RotationOf(held, city) : null,
                    principiaNow.Value,
                    turn);
                NoteOrientation("read for " + read + " of " + names.Indices.Count + " bodies, Principia holding " + held.Count);
            }
            _orientationReadAt = now;
            _orientationRead = true;
        }

        /// <summary>
        /// The most recent settings observation, or null before the first capture.
        /// Written on the main thread, read from a channel mapper.
        /// </summary>
        private volatile SettingsObservation? _lastSettings;

        /// <summary>What an operator is told while we have stopped reading, and the
        /// one action that resumes it.</summary>
        internal const string JournalSuspensionReason =
            "Principia is recording a journal, so Gonogo has stopped reading from it. A journal "
            + "with our polling interleaved is no longer a replay of your session, and it is the "
            + "file a Principia bug report is made of. Turn off Record journal in Principia's "
            + "logging settings to resume.";

        internal void HandleSettingsOnCourier(object? captured)
        {
            if (captured is not SettingsObservation observation
                || !IsSubscribed(SettingsTopic))
            {
                return;
            }
            _settingsPublisher?.Publish(
                SettingsBuilder.Build(observation), observation.SampledAtUt);
        }

        /// <summary>
        /// Is anyone watching <paramref name="topic"/>?
        ///
        /// <para>Asked on the publish rather than on the reading. The reading feeds
        /// an election as well as a channel, so skipping it starves the election;
        /// skipping the publish starves nothing, because a late subscriber is given
        /// the current value by the emitter's keyframe-on-subscribe. That is the
        /// division the gate should have had: an early-out is safe exactly where
        /// nothing else reads what it skips.</para>
        ///
        /// <para>True when there is no host to ask, which is the state in a test
        /// that drives a capture directly: refusing to publish because nobody
        /// answered would make every such test assert silence.</para>
        /// </summary>
        private bool IsSubscribed(string topic) =>
            _host == null || _host.IsAnyTopicSubscribed(topic);

        /// <summary>
        /// The instant to stamp a capture with: the snapshot's own, or the live
        /// clock on a tick that carries no snapshot.
        ///
        /// <para>It used to coalesce to <c>0.0</c>, which is year 1 day 1 and
        /// therefore a real instant: a reading stamped with it says it came from
        /// the start of the game rather than from a time nobody measured. A null
        /// <c>_host</c> is a wiring fault rather than a tick without a snapshot,
        /// because a capture cannot run before <see cref="Register"/> sets it, so
        /// this throws rather than substituting an instant of its own. That is the
        /// opposite reading of the same null from <see cref="IsSubscribed"/> above,
        /// deliberately: a missing subscription answer has a safe default and a
        /// missing clock has none.</para>
        /// </summary>
        private double UtOf(KspSnapshot? snapshot) => snapshot?.Ut ?? _host!.NowUt();

        /// <summary>
        /// Unavailable is the ordinary answer, not a fault: Principia is optional
        /// and the stock two-body provider stays correct without it. The reason
        /// string is carried so the roster can say which of "not installed" and
        /// "installed but not a version we know" it is, because those want
        /// different actions from an operator.
        /// </summary>

        /// <summary>
        /// Wins the propagation capability, and by winning it states that
        /// trajectories in this install are integrated rather than closed-form.
        ///
        /// <para><b>That statement is the reason this exists, and nothing in core
        /// can make it.</b> An elected provider marked
        /// <see cref="IIntegratedTrajectorySource"/> is what turns a craft's
        /// published horizon from "these elements hold forever" into "they hold
        /// until this instant". Core is not
        /// allowed to know which physics mod is installed, so without a registration
        /// from here the marker had no implementer and the horizon reported
        /// closed-form on every frame of every install, including this one.</para>
        ///
        /// <para><b>Registered on the producer being present, not on the force model
        /// being readable.</b> Those are different facts with different remedies:
        /// the physics is n-body either way, and an unreadable model leaves the
        /// integrated horizon with no bound rather than no provider.
        /// Standing down here instead would publish conic elements with no complaint
        /// attached, which reads as a working analytic install.</para>
        ///
        /// <para>The factory takes the displaced two-body solver from
        /// <see cref="ProviderContext.Vanilla{T}"/> and forwards every closed-form
        /// question to it. Winning propagation means answering the encounter and the
        /// visibility sweep too, and those are conic questions whose conic answers
        /// were already correct; a second copy of two-body motion in here to serve
        /// them is the duplication the seam exists to prevent.</para>
        ///
        /// <para>Resolved lazily inside the factory rather than constructed now:
        /// the vanilla does not exist until the election runs, which is after every
        /// Uplink has registered.</para>
        /// </summary>
        internal void RegisterPropagation(IUplinkHost host)
        {
            AttachGravityModel();
            AttachPerturbers();
            AttachSystemRequest();
            var perturbers = _perturbers ?? (_ => NoPerturbers);
            var parentOf = _bodyParents ?? (_ => (int?)null);
            host.Kernel.RegisterProvider(new ProviderRegistration
            {
                Capability = PropagationCapability.Id,
                Id = PrincipiaPropagationProvider.ProviderIdValue,
                // The force model reaches the provider DIRECTLY rather than through
                // the capability it is also registered under. Those are different
                // questions: what an integration runs against is core's to resolve
                // from whoever won, but how far THIS Uplink will vouch for a craft is
                // a statement about its OWN model, and asking the election for it
                // would let one mod's provider bound itself with another's masses.
                Factory = ctx => new PrincipiaPropagationProvider(
                    ctx.Vanilla<IPropagationProvider>(PropagationCapability.Id),
                    () => _gravityModel?.Model,
                    perturbers,
                    parentOf,
                    _bodyNames,
                    _secularSeeds,
                    _integrator,
                    ProbeSeed,
                    WriteProbePath,
                    _orientation),
            });
        }

        /// <summary>Answers an accurate propagate-from-state with the player's own build.</summary>
        private readonly PrincipiaIntegrator _integrator = new PrincipiaIntegrator(
            OpenRoute,
            () => SystemRequest?.Invoke(),
            PrincipiaPrivateCopy.PrivateFileDirectory,
            ForceCheckRequested,
            (level, message) => HostLog?.Invoke(level, message),
            Diagnostic,
            GameFrame.At,
            () => GameFrame.FirstUt);

        /// <summary>The game's frame over time, which every ask sends to the copy as it was at the seed.</summary>
        private static readonly PrincipiaGameFrame GameFrame = new PrincipiaGameFrame();

        /// <summary>The body the craft orbits, by the name Principia's frames give it, or null when the game cannot say.</summary>
        private string? OrbitedBody() =>
            FrameReading?.Invoke() is { } frame ? _settings?.Celestials.NameOf(frame.MainBody) : null;

        /// <summary>Reads the game's UT, planetarium rotation and main body. Set only by the game-facing partial.</summary>
        private static Func<(double Ut, double Degrees, int MainBody)?>? FrameReading;

        /// <summary>Sets the game's plugin beside the private copy's in the game's log.</summary>
        private static readonly PrincipiaDiagnostic Diagnostic = new PrincipiaDiagnostic();

        /// <summary>Reads the game for <see cref="Diagnostic"/>. Set only by the game-facing partial.</summary>
        private static Func<PrincipiaGameReading?>? GameReading;

        /// <summary>Writes through the host's log, which reaches KSP.log. Set when the host registers this Uplink.</summary>
        private static Action<UplinkLogLevel, string>? HostLog;

        /// <summary>
        /// Writes a warning to KSP.log through the host, which is safe from any
        /// thread. A line written before the host registers this Uplink goes
        /// nowhere.
        /// </summary>
        internal static void Warn(string message) => HostLog?.Invoke(UplinkLogLevel.Warn, message);

        /// <summary>The roster fact a client reads to learn that forecasts stopped this session.</summary>
        private const string ForecastsFact = "forecasts";

        /// <summary>The Uplink's health with stopped forecasts counted in; a refused build stays refused.</summary>
        internal static UplinkHealth WithForecasts(UplinkHealth health, string? stoppedReason)
        {
            if (stoppedReason == null || health.State == UplinkHealthState.Unavailable)
            {
                return health;
            }
            var facts = new List<UplinkHealthFact>(health.Facts)
            {
                new UplinkHealthFact(ForecastsFact, "stopped"),
            };
            return new UplinkHealth(UplinkHealthState.Degraded, stoppedReason, facts);
        }

        /// <summary>
        /// The copy inside the game, unless a file named <c>use-separate-process</c> sits
        /// beside the native half, which selects the separate program so a test run can
        /// measure the two routes side by side.
        /// </summary>
        private static IPrincipiaWorkerChannel? OpenRoute()
        {
            var directory = NativeDirectory();
            return File.Exists(Path.Combine(directory, "use-separate-process"))
                ? PrincipiaPrivateCopy.OpenSeparateProcess(directory)
                : PrincipiaPrivateCopy.Open(directory);
        }

        /// <summary>The development seed file beside the native half, or null (see <see cref="PrincipiaProbeSeed"/>).</summary>
        private static string? ProbeSeed()
        {
            try
            {
                var path = Path.Combine(NativeDirectory(), PrincipiaProbeSeed.FileName);
                return File.Exists(path) ? File.ReadAllText(path) : null;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>Writes a path from the development seed beside it, named by the seed's UT.</summary>
        private static void WriteProbePath(double seedUt, string lines)
        {
            try
            {
                var name = "prinprobe-path-" + Math.Round(seedUt, 2).ToString("R", System.Globalization.CultureInfo.InvariantCulture) + ".jsonl";
                File.WriteAllText(Path.Combine(NativeDirectory(), name), lines);
            }
            catch (Exception e)
            {
                HostLog?.Invoke(UplinkLogLevel.Warn, "could not write the development path: " + e.Message);
            }
        }

        /// <summary>
        /// Whether a file named <c>force-check</c> sits beside the native half, taken once
        /// and deleted. It lets a test run in the real game show that a fatal check in the
        /// private copy leaves the player's game running.
        /// </summary>
        private static bool ForceCheckRequested()
        {
            try
            {
                var flag = Path.Combine(NativeDirectory(), "force-check");
                if (!File.Exists(flag))
                {
                    return false;
                }
                File.Delete(flag);
                return true;
            }
            catch (Exception)
            {
                return false;
            }
        }

        /// <summary>
        /// The solar system as the private copy has to rebuild it, as text. Set only by the
        /// game-facing partial; a build that omits it has nothing to build from and
        /// refuses every accurate ask.
        /// </summary>
        private static Func<string?>? SystemRequest;

        /// <summary>
        /// The game's world frame's turn about the pole, <c>Planetarium.InverseRotAngle</c>,
        /// in degrees. Set only by the game-facing partial; a build that omits it reads no
        /// body's rotation.
        /// </summary>
        private static Func<double?>? InverseRotDegrees;

        /// <summary>
        /// Sets <c>_perturbers</c> to the real body-tree walk. Implemented only in
        /// the game-facing partial, on the same terms as
        /// <see cref="AttachGravityModel"/>: a build that omits that file sums
        /// nothing, and a bound with nothing summed is the cycle ceiling alone, which
        /// is never longer than the horizon this Uplink used to get.
        /// </summary>
        partial void AttachPerturbers();

        /// <summary>Sets <see cref="SystemRequest"/>. Implemented only in the game-facing partial.</summary>
        partial void AttachSystemRequest();

        /// <summary>Test seam: the neighbourhood injected, so the bound is provable with no game.</summary>
        private Func<int, IReadOnlyList<PrincipiaPerturber>>? _perturbers;

        /// <summary>
        /// Test seam: which body a body orbits, injected on the same terms as
        /// <see cref="_perturbers"/>. A build that omits the game-facing partial says
        /// nothing about any body's parent, and a body with no primary gets no
        /// ephemeris bound rather than an invented one.
        /// </summary>
        private Func<int, int?>? _bodyParents;

        /// <summary>Test seam: the gravity model's name for a body index, on the same terms as <see cref="_bodyParents"/>.</summary>
        private Func<int, string?>? _bodyNames;

        private static readonly PrincipiaPerturber[] NoPerturbers = new PrincipiaPerturber[0];

        /// <summary>
        /// Offers the producer's plotting frame as the game's control frame.
        ///
        /// <para>Registered unconditionally, unlike the gravity model beside it: a
        /// build with nothing to read answers null, which is the same answer stock
        /// gives before a craft has an orbit, and a client is told the same thing
        /// by both. There is nothing here that a missing config could make
        /// unanswerable, so there is no case for registering nothing.</para>
        /// </summary>
        internal void RegisterControlFrame(IUplinkHost host)
        {
            host.Kernel.RegisterProvider(new ProviderRegistration
            {
                Capability = ControlFrameCapability.Id,
                Id = "principia",
                Factory = _ => new PrincipiaControlFrameSource(() => _lastSettings),
            });
        }

        /// <summary>
        /// Offers the producer's flight-plan burns as the craft's maneuver plan.
        ///
        /// <para>Winning this election is what makes stock's write path refuse:
        /// the plan owner is read off whoever won, and a stock actuator resolving
        /// a producer's burn id would answer NotFound to every edit. Refusing with
        /// a reason is the correct outcome there, and it is reachable only because
        /// something now competes for the capability at all.</para>
        /// </summary>
        internal void RegisterManeuverPlan(IUplinkHost host)
        {
            host.Kernel.RegisterProvider(new ProviderRegistration
            {
                Capability = ManeuverPlanCapability.Id,
                Id = "principia",
                Factory = _ => new PrincipiaManeuverPlanSource(
                    () => _lastPlan,
                    new PrincipiaManeuverAuthor(_planCommands, () => _settings?.ActiveVesselGuid, OrbitedBody),
                    OrbitedBody),
            });
        }

        /// <summary>
        /// Sets <c>_gravityModel</c> to the real reader. Implemented only in the
        /// game-facing partial, on the same terms as <see cref="AttachObserver"/>:
        /// a build that omits that file reads no model, and the propagation
        /// provider states no bound.
        /// </summary>
        partial void AttachGravityModel();

        /// <summary>Test seam: the source injected, so the bounds are provable with no game.</summary>
        private IGravityModelSource? _gravityModel;

        /// <summary>Attaches the game-facing settings source. Implemented only in
        /// the game-facing partial, so a headless build has none and says so by
        /// publishing nothing.</summary>
        partial void AttachObserver();

        /// <summary>
        /// Presence from the managed assembly, and everything else from the native
        /// build the game mapped.
        ///
        /// <para>The two are different questions and the roster answers both here
        /// rather than on a channel of this uplink's own. Which Principia is
        /// installed is not an observation of a craft: it is the identity of a file
        /// on the operator's machine, in the same class as every other fact this
        /// surface already carries about whether an uplink is working. A topic for
        /// it would have been a second place to look for the same answer, in a
        /// vocabulary only a Principia-aware client could read.</para>
        ///
        /// <para>Polled on every roster sample, so it does no work: the gate's answer
        /// is established once by the sampled source and this reads it.</para>
        /// </summary>
        public UplinkHealth Health()
        {
            if (!_guard.IsAvailable)
            {
                return new UplinkHealth(UplinkHealthState.Unavailable, _guard.Reason);
            }
            return WithForecasts((_binaryHealth ?? _detecting).ToHealth(), _integrator.StoppedReason);
        }
    }
}
