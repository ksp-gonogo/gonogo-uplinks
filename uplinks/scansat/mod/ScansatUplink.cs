using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;
using SCANsat;
using SCANsat.SCAN_PartModules;
using UnityEngine;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// The GonogoScansatUplink reference implementation: the first
    /// separate (non-bundled) Uplink, establishing the packaging pattern
    /// U2-U4 reuse (see <c>.superpowers/sdd/uplink-packaging-pattern.md</c>).
    /// Reads SCANsat's public API in-process (zero Harmony,
    /// scansat-migration-spec.md §4).
    ///
    /// Scope note (the dynamic-topic gap U1 flagged is closed): U1 wired the
    /// version-guard (§3) and the two STATIC-topic channels
    /// (<c>scansat.available</c>, <c>scansat.scanningVessels</c>) only,
    /// because <c>IUplinkHost</c> had no way to register a topic set
    /// parametrized by which body a vessel is orbiting.
    /// <see cref="IUplinkHost.RegisterDynamicNamespace"/> (Minor bump: see
    /// <c>.superpowers/sdd/contract-dynamic-delay-report.md</c>) closed that,
    /// and <see cref="Sample"/> now publishes, per the active vessel's main
    /// body, the full set of dynamic channels the client consumes:
    /// <c>scansat.coverage.&lt;body&gt;.&lt;typeBit&gt;</c> (scalar %),
    /// <c>scansat.mask.&lt;body&gt;.&lt;typeBit&gt;</c> (packed
    /// <c>SCANCoverageBitmap</c>) for every client SCANtype
    /// (<see cref="ScanChannels.ClientScanTypes"/>: 1/2/8/16/128/256),
    /// <c>scansat.height.&lt;body&gt;</c> (<c>SCANHeightGrid</c>, stock PQS
    /// §0E), <c>scansat.biome.&lt;body&gt;</c> (<c>SCANBiomeGrid</c>,
    /// stock BiomeMap §0E), and <c>scansat.anomalies.&lt;body&gt;</c>
    /// (<c>SCANAnomalyEntry[]</c>, SCANsat's own <c>SCANdata.Anomalies</c>:
    /// see <see cref="BuildAnomalies"/>). Sub-topic type components are the
    /// numeric SCANtype bit (matching the client) for coverage/mask; coverage
    /// carries the GetCoverage percentage (not the plane), all keyframe-on-
    /// change per concrete (body,type); height/biome once per body visit;
    /// anomalies ride the same body-level coverage-hash gate as coverage/mask
    /// (Known/Detail are themselves derived from that grid).
    ///
    /// Known gaps, disclosed not invented away:
    /// (1) threading, fixed (F1): the KSP/stock reads now run on the Unity
    ///     main thread via the capture-on-main / handle-on-Courier seam
    ///     (<see cref="IUplinkHost.AddSampledSource"/>): see
    ///     <see cref="CaptureOnMain"/>/<see cref="HandleOnCourier"/> and
    ///     <c>.superpowers/sdd/f1-main-thread-sampler-report.md</c>. (The
    ///     one remaining Courier-thread KSP read is <c>scansat.scanningVessels</c>'
    ///     <see cref="BuildScanningVessels"/>, still on the old
    ///     AddChannelSource path: a separate follow-up.)
    /// (2) No live-KSP validation (no launch/scan capture available).
    /// (3) closed: <c>scansat.anomalies.&lt;body&gt;</c> now publishes from
    ///     <see cref="BuildAnomalies"/> (the P4c-b pre-deletion build, see
    ///     <c>docs/superpowers/plans/2026-07-11-p4cb-deletion-plan.md</c> §1).
    ///     The display moved out of core MapView into the client's
    ///     <c>AnomalyOverlay</c> augment (Uplink invariant #5, "augment don't
    ///     embed"): the mod no longer has any client-side reader of raw
    ///     SCANsat state for this Topic.
    /// See the report for the full status and follow-ups.
    /// </summary>
    [SitrepUplink("scansat")]
    public sealed class ScansatUplink : ISitrepUplink, IUplinkTimelineListener
    {
        public const string AvailableTopic = "scansat.available";
        public const string ScanningVesselsTopic = "scansat.scanningVessels";
        public const string ScienceTopic = "scansat.science";
        public const string EditorScannersTopic = "scansat.editor.scanners";
        public const string VesselScannersTopic = "scansat.vessel.scanners";

        // Numeric SCANtype bits (matching ScanChannels.ClientScanTypes/
        // VersionGuard's own ("AltimetryLoRes", 1) assertion), not the
        // SCANsat.SCAN_Data.SCANtype enum type: avoids a new compile-time
        // dependency this file doesn't currently have.
        private const int AltimetryLoResBit = 1;
        private const int AltimetryHiResBit = 2;

        // Set at Register when the SCANsat version-guard fails (the uplink goes
        // inert); read by Health() on the Courier thread. Null == available. The
        // guard probe runs at Register only, so Health() reads this cached result
        // rather than a live (main-thread-only) KSP read.
        private string? _unavailableReason;

        private IChannelPublisher? _scienceSource;
        private IChannelPublisher? _editorScannersSource;
        private IChannelPublisher? _vesselScannersSource;
        private bool _editorScannersLive;
        private bool _vesselScannersLive;

        private IDynamicChannelSource? _coverageSource;
        private IDynamicChannelSource? _maskSource;
        private IDynamicChannelSource? _savedSource;
        private IDynamicChannelSource? _heightSource;
        private IDynamicChannelSource? _biomeSource;
        private IDynamicChannelSource? _anomaliesSource;
        private IDynamicChannelSource? _savedHeightSource;
        private IDynamicChannelSource? _savedBiomeSource;

        // Everything this Uplink remembers of what it published: the change gates,
        // the once-per-body height/biome gate and the late-subscriber reseed cache.
        // Cleared on a timeline reset (see OnTimelineReset).
        private readonly ScanPublishState _state = new ScanPublishState();

        // The height and biome grids being read, a few milliseconds a frame.
        private readonly BodyGridWork _gridWork = new BodyGridWork(onGridRead: LogGridRead);

        // Set when a frame's grid reads throw and cleared when a body's grids are finished, so a run of failures logs once.
        private bool _gridWorkFailLogged;

        // One-shot guard so a capture that fails because the game isn't ready yet
        // (Planetarium/SCANsat reads throwing at early ticks) logs ONCE per
        // failure-streak rather than every tick. Reset on the next successful
        // capture. MAIN-thread-owned (CaptureOnMain only).
        private bool _captureFailLogged;

        // Reseed support (late-subscriber grid delivery). A dynamic grid keyframe
        // (biome/height captured once; mask/coverage change-gated) is only RECORDED
        // when the reveal gate releases it, and the reveal gate consults
        // ConnectivityAt(entry.Ut): connectivity at the keyframe's OWN ut. A
        // keyframe first published while the vessel was dark is withheld forever
        // (biome/height are then never re-captured), so it never seeds a subscriber
        // that joins later, which is every real client. Fix: ScanPublishState caches
        // the last payload per topic at PUBLISH time (before the reveal gate), and on
        // a new subscription it is re-emitted at the CURRENT (hopefully connected) ut
        // so the reveal gate releases it to the new subscriber. All Courier-thread.
        private IUplinkHost? _host;

        public UplinkManifest Manifest { get; } = new UplinkManifest
        {
            Id = "scansat",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty (dev / never-released) so the loader
            // degrades to the two-way check; a real sha256-… once the release build bakes it
            // (mod/scripts/bake-client-hash.mjs → ExpectedClientHash.g.cs).
            // Provenance for the consent dialog, from uplink.json.
            Name = Provenance.Name,
            Author = Provenance.Author,
            Repo = Provenance.Repo,
            ExpectedClientHash = string.IsNullOrEmpty(ExpectedClientHash.Value) ? null : ExpectedClientHash.Value,
            // Where this Uplink's CLIENT bundle lives, so the app never needs to
            // know the id: it reads the URL off the roster the mod publishes.
            // Both values are generated by `uplink-tools bake`, Url
            // from uplink.json and DevPath from the build that produced the DLL.
            // DevPath is null unless a dev build supplied one, because the loader
            // PREFERS it and a released DLL carrying one points every user at a
            // machine that is not theirs.
            ClientSource = new UplinkClientSource
            {
                Url = ClientSource.Url,
                DevPath = string.IsNullOrEmpty(ClientSource.DevPath) ? null : ClientSource.DevPath,
            },
            Channels = new List<ChannelDeclaration>
            {
                // Ground-side fact (mod/sensor presence) - true-now, per
                // spec §2.2 the ONE channel that bypasses the delay clock.
                new ChannelDeclaration
                {
                    Topic = AvailableTopic,
                    Kind = SampleKind.Discrete,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // Vessel-derived (discover-by-scanning fiction, spec §2.2) -
                // rides the delay clock alongside every other vessel-sourced
                // channel, same as VesselUplink's channels.
                new ChannelDeclaration
                {
                    Topic = ScanningVesselsTopic,
                    Kind = SampleKind.Continuous,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                },
                // The active vessel's SCANsat map-experiment state (what its
                // scanners hold) - vessel-derived, so it rides the delay clock
                // alongside scanningVessels and every other vessel-sourced
                // channel, NOT TrueNow.
                new ChannelDeclaration
                {
                    Topic = ScienceTopic,
                    Kind = SampleKind.Discrete,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                },
                // The scanners on the craft in the vehicle editor, for Planning's
                // prediction: held at home like the rest of the editor's channels.
                new ChannelDeclaration
                {
                    Topic = EditorScannersTopic,
                    Kind = SampleKind.Discrete,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    HeldAtHome = true,
                    AbsenceIsData = true,
                },
                // The active vessel's scanners, on the delay clock like every
                // other vessel-derived channel.
                new ChannelDeclaration
                {
                    Topic = VesselScannersTopic,
                    Kind = SampleKind.Discrete,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    AbsenceIsData = true,
                },
            },
        };

        /// <summary>Mandatory health self-report (see <see cref="ISitrepUplink.Health"/>):
        /// Unavailable with the version-guard reason when SCANsat is absent or its API drifted
        /// (the uplink went inert at Register), else Healthy. Courier-thread cheap; reads a
        /// cached field, never a live main-thread KSP read.</summary>
        public UplinkHealth Health() =>
            _unavailableReason != null
                ? new UplinkHealth(UplinkHealthState.Unavailable, _unavailableReason)
                : UplinkHealth.Healthy;

        /// <summary>
        /// Forgets every grid and plane already published, so the next capture sends
        /// height, biome, coverage and mask again to subscribers that survived the
        /// load or quickload.
        /// </summary>
        public void OnTimelineReset(bool saveChanged)
        {
            // Ahead of the publish state, so grids read before the reset are never taken as the ones it asks for.
            _gridWork.RequestForget();
            _state.OnTimelineReset(saveChanged);
            _savedPlanes?.RequestForget();
        }

        public void Register(IUplinkHost host)
        {
            // Ahead of the version guard, which returns early: see ScanTypeGate.
            host.AddGateEvaluator(new ScanTypeGate(() => _unavailableReason, new ScanTypeReads()));

            VersionGuardResult guard;
            try
            {
                guard = VersionGuard.Probe(typeof(SCANUtil).Assembly);
            }
            catch (Exception ex)
            {
                // Fail-soft per the contract: a probe exception must never
                // crash the engine or take down other registered uplinks.
                guard = VersionGuardResult.Fail($"version-guard probe threw: {ex.Message}");
            }

            if (!guard.IsAvailable)
            {
                // Make the fail-soft VISIBLE: before this, a guard failure took
                // every scansat.* channel silently inert (client subscribes,
                // never gets stream-data) with no trace of WHY. Log the reason so
                // a future API-drift / probe bug is never invisible again.
                Debug.LogWarning("[Gonogo.ScansatUplink] SCANsat uplink UNAVAILABLE: "
                    + (guard.Reason ?? "SCANsat unavailable")
                    + " (all scansat.* channels disabled)");
                _unavailableReason = guard.Reason ?? "SCANsat unavailable";
                host.SetAvailability(Availability.Unavailable(guard.Reason ?? "SCANsat unavailable"));
                host.AddChannelSource(AvailableTopic, _ => false);
                host.AddChannelSource(ScanningVesselsTopic, _ => new List<object>());
                host.AddChannelSource(ScienceTopic, _ => new List<object>());
                host.AddChannelSource(EditorScannersTopic, _ => null);
                host.AddChannelSource(VesselScannersTopic, _ => null);
                return;
            }

            host.AddChannelSource(AvailableTopic, _ => true);
            host.AddChannelSource(ScanningVesselsTopic, _ => BuildScanningVessels());

            // The active vessel's SCANsat map-experiment state. The SCANexperiment
            // read (FindPartModulesImplementing + part.flightID/title) is a live
            // KSP read, so it runs in CaptureScienceOnMain on the Unity main
            // thread; HandleScienceOnCourier just publishes the plain shaped list
            // off-thread. Subscription-gated on the exact topic so the per-tick
            // part-module scan is skipped whenever no client is watching.
            _scienceSource = host.Publisher(ScienceTopic);
            host.AddSampledSource(CaptureScienceOnMain, HandleScienceOnCourier, ScienceTopic);

            // The scanner parts of the editor craft and of the active vessel,
            // read on the main thread like the science rows above.
            _editorScannersSource = host.Publisher(EditorScannersTopic);
            host.AddSampledSource(
                CaptureEditorScanners,
                captured => PublishScanners(_editorScannersSource, captured, ref _editorScannersLive),
                EditorScannersTopic);
            _vesselScannersSource = host.Publisher(VesselScannersTopic);
            host.AddSampledSource(
                CaptureVesselScanners,
                captured => PublishScanners(_vesselScannersSource, captured, ref _vesselScannersLive),
                VesselScannersTopic);

            // Every dynamic grid namespace is Delayed, per
            // delay-architecture-resolution.md §3: "EVERYTHING scansat.* is
            // DELAYED except available" (a big keyframed asset can still be
            // delayed; ASSET-class and delay-role are orthogonal). Height and
            // biome ride the delay clock too even though their SOURCE is stock
            // PQS/BiomeMap (SCANsat-independent): they're released under the
            // discover-by-scanning fiction alongside the delayed coverage
            // that reveals them (spec §2.2).
            ChannelDeclaration Template(SampleKind kind, string prefix) => ScanChannels.NamespaceTemplate(kind, prefix);
            _coverageSource = host.RegisterDynamicNamespace(ScanChannels.CoveragePrefix, Template(SampleKind.Continuous, ScanChannels.CoveragePrefix));
            _maskSource = host.RegisterDynamicNamespace(ScanChannels.MaskPrefix, Template(SampleKind.Discrete, ScanChannels.MaskPrefix));
            _savedSource = host.RegisterDynamicNamespace(ScanChannels.SavedPrefix, Template(SampleKind.Discrete, ScanChannels.SavedPrefix));
            _heightSource = host.RegisterDynamicNamespace(ScanChannels.HeightPrefix, Template(SampleKind.Discrete, ScanChannels.HeightPrefix));
            _biomeSource = host.RegisterDynamicNamespace(ScanChannels.BiomePrefix, Template(SampleKind.Discrete, ScanChannels.BiomePrefix));
            _anomaliesSource = host.RegisterDynamicNamespace(ScanChannels.AnomaliesPrefix, Template(SampleKind.Discrete, ScanChannels.AnomaliesPrefix));
            _savedHeightSource = host.RegisterDynamicNamespace(ScanChannels.SavedHeightPrefix, Template(SampleKind.Discrete, ScanChannels.SavedHeightPrefix));
            _savedBiomeSource = host.RegisterDynamicNamespace(ScanChannels.SavedBiomePrefix, Template(SampleKind.Discrete, ScanChannels.SavedBiomePrefix));

            // Capture-on-main / handle-on-Courier (see
            // IUplinkHost.AddSampledSource): EVERY KSP/SCANsat/stock read now
            // happens in CaptureOnMain, which the engine runs on the Unity
            // main thread (where KspSnapshot is built); HandleOnCourier does
            // the hashing/packing/publishing off-thread from the plain
            // ScanCapture payload alone. This replaces the previous
            // AddSampler(this) path, whose Sample() read KSP APIs on the
            // Courier thread (the F1 fix: see
            // .superpowers/sdd/f1-main-thread-sampler-report.md).
            // Subscription-gated (F1-hardening Fix #3): the coverage-grid copy,
            // per-type GetCoverage calls, and the start of a body's stock PQS/BiomeMap
            // grids in CaptureOnMain are ALL skipped on the main thread
            // when no client is subscribed to any topic this source produces.
            // The prefixes cover every dynamic namespace it publishes to; the
            // wire shape when subscribed is unchanged.
            host.AddSampledSource(
                CaptureOnMain,
                HandleOnCourier,
                ScanChannels.CoveragePrefix,
                ScanChannels.MaskPrefix,
                ScanChannels.SavedPrefix,
                ScanChannels.HeightPrefix,
                ScanChannels.BiomePrefix,
                ScanChannels.AnomaliesPrefix,
                ScanChannels.SavedHeightPrefix,
                ScanChannels.SavedBiomePrefix);

            // Reseed a NEW subscriber with the last cached grid/scalar, re-emitted
            // at the current ut so the reveal gate releases it (see _lastPublishedByTopic).
            // The engine fires OnSubscribed on the Courier thread per session
            // subscribe, right after ProcessSubscribe forced a keyframe for the
            // topic: so the re-publish emits even though the value is unchanged.
            _host = host;
            var gridWorkObject = new GameObject("Gonogo.ScansatUplink.GridWork");
            UnityEngine.Object.DontDestroyOnLoad(gridWorkObject);
            gridWorkObject.AddComponent<BodyGridWorkAddon>().Step = RunGridWork;
            _coverageSource.OnSubscribed(ReseedTopic);
            _maskSource.OnSubscribed(ReseedTopic);
            _heightSource.OnSubscribed(ReseedTopic);
            _biomeSource.OnSubscribed(ReseedTopic);
            _anomaliesSource.OnSubscribed(ReseedTopic);
            _savedSource.OnSubscribed(ReseedTopic);
            _savedHeightSource.OnSubscribed(ReseedTopic);
            _savedBiomeSource.OnSubscribed(ReseedTopic);
        }

        /// <summary>
        /// COURIER-THREAD reseed (see <see cref="IDynamicChannelSource.OnSubscribed"/>):
        /// re-emit the last cached payload for <paramref name="fullTopic"/> at the
        /// current ut so the reveal gate releases it to the newly-subscribed client.
        /// No main-thread state and no grid rebuild, the cached payload is
        /// re-published as-is. Coalesced per topic within
        /// <see cref="ReseedGraceSeconds"/> so a subscribe burst is one re-emit.
        /// </summary>
        private void ReseedTopic(string fullTopic)
        {
            // Coalesced per topic so a burst of subscribes (StrictMode double-mount,
            // multiple clients) is one re-emit.
            if (!_state.TryTakeReseed(fullTopic, _host?.NowUt(), out var pub, out var nowUt))
            {
                return; // nothing captured for this topic yet, the first capture will publish it
            }
            // Force a keyframe so the re-emit of the UNCHANGED cached payload is not
            // change-gate-suppressed. ProcessSubscribe's own NotifySubscribed only
            // forces on a 0->1 subscribe, but a late subscriber (every real client)
            // joins while others are already subscribed (1->N), so we must force it.
            _host?.ForceKeyframe(fullTopic);
            SourceForKind(pub.Kind)?.Publisher(pub.SubTopic).Publish(pub.Payload, nowUt);
        }

        private IDynamicChannelSource? SourceForKind(ScanChannelKind kind) => kind switch
        {
            ScanChannelKind.Coverage => _coverageSource,
            ScanChannelKind.Mask => _maskSource,
            ScanChannelKind.SavedMask => _savedSource,
            ScanChannelKind.Height => _heightSource,
            ScanChannelKind.Biome => _biomeSource,
            ScanChannelKind.Anomalies => _anomaliesSource,
            ScanChannelKind.SavedHeight => _savedHeightSource,
            ScanChannelKind.SavedBiome => _savedBiomeSource,
            _ => null,
        };

        /// <summary>
        /// MAIN-THREAD capture (see
        /// <see cref="IUplinkHost.AddSampledSource"/>): the engine runs this on
        /// the Unity main thread during the sample tick, where every KSP/
        /// SCANsat/stock read below is safe. Scoped to the bodies a client is
        /// watching (<see cref="ScanChannels.BodyWatched"/>), whichever vessel
        /// is active: scanners on unloaded craft keep scanning, and a map can
        /// show any body. Per body, reads the coverage grid + per-type coverage
        /// percentages, and (once per body visit) starts the (expensive)
        /// stock PQS height and BiomeMap grids, which <see cref="RunGridWork"/>
        /// reads over the following frames, and hands them over once whole. The height grid's per-cell
        /// elevation sample branches on <c>SCANUtil.isCovered(..., AltimetryHiRes)</c>
        /// per SCANsat's own <c>SCANmap.terrainElevation</c> tiering rule:
        /// see <see cref="TerrainTiering.ResolveSampleCoordinate"/>. Everything is packed into a
        /// plain <see cref="ScanCapture"/> (no live KSP handles) so the
        /// Courier-side <see cref="HandleOnCourier"/> can do the
        /// hashing/keyframe/packing/publishing entirely off that data. Returns
        /// null when no body is watched (nothing to sample).
        ///
        /// <para><b>threading:</b> this is the F1 fix, the SCANsat/stock reads
        /// (<c>FlightGlobals.Bodies</c>, <c>SCANUtil.getData</c>/
        /// <c>GetCoverage</c>, <c>pqs.GetSurfaceHeight</c>, <c>BiomeMap.GetAtt</c>)
        /// now run on the Unity main thread, where the rest of the mod reads
        /// KSP (<c>KspHost.Sample</c>), instead of the Courier thread they ran
        /// on before. See
        /// <c>.superpowers/sdd/f1-main-thread-sampler-report.md</c>.</para>
        /// </summary>
        internal object? CaptureOnMain(KspSnapshot? snapshot)
        {
            // Exception-safe: every KSP/SCANsat/stock read below can throw before
            // the game is fully initialised (e.g. Planetarium not ready at the
            // early ticks right after load). Returning null (skip this tick)
            // rather than letting the throw propagate is what keeps the sampler
            // ALIVE. A propagated capture throw is how this source ends up
            // disabled for a whole session, which presents as "coverage never
            // surfaces". The host does retry a capture throw, but not throwing
            // in the first place avoids the startup throw/retry churn.
            try
            {
                // No snapshot, no UT. The publish UT is what the reveal buffer
                // gates on, so a sample stamped 0 is older than every edge and
                // goes straight past the signal delay: live coverage on a delayed
                // link, with nothing saying so. A tick we cannot date is skipped,
                // the same fail-soft this method already uses when the game is
                // not ready.
                if (snapshot == null || _host == null)
                {
                    return null;
                }

                var bodies = FlightGlobals.Bodies.Where(b => b != null).ToDictionary(b => b.name);
                // A body with no live SCANsat data, whose saved grid the Courier has already seen and with nothing built for it this tick, has nothing to hand over.
                var captures = ScanChannels.WatchedBodies(bodies.Keys, _host.IsAnyTopicSubscribed)
                    .Select(name => CaptureBody(snapshot.Ut, name, bodies[name]))
                    .Where(capture => capture.IncludeHeightBiome || capture.Coverage != null || capture.CoveragePercents != null)
                    .ToList();

                _captureFailLogged = false; // a good capture clears the failure streak
                return captures.Count == 0 ? null : captures;
            }
            catch (Exception ex)
            {
                if (!_captureFailLogged)
                {
                    _captureFailLogged = true;
                    Debug.LogWarning("[Gonogo.ScansatUplink] CaptureOnMain skipped "
                        + "(game/Planetarium likely not ready yet), will retry: " + ex.Message);
                }
                return null;
            }
        }

        /// <summary>One watched body's grids, for <see cref="CaptureOnMain"/>. Main thread only.</summary>
        private ScanCapture CaptureBody(double ut, string bodyName, CelestialBody body)
        {
            var capture = new ScanCapture
            {
                Ut = ut,
                BodyName = bodyName,
            };

            // Height/biome first: they don't depend on SCANsat coverage at
            // all (stock PQS/BiomeMap), so they're captured once per body even
            // if that body has no SCANdata yet. The once-per-body gate lives
            // HERE (main thread) so the expensive grid build itself is skipped
            // on revisits, not merely the publish. Mark the body captured only
            // AFTER the (Planetarium-dependent) build succeeds: otherwise an
            // early not-ready failure would mark it done and height/biome would
            // never be retried for that body.
            if (_state.NeedsHeightBiome(bodyName, out var generation))
            {
                if (_gridWork.TryTake(bodyName, out var grids))
                {
                    capture.IncludeHeightBiome = true;
                    capture.GridGeneration = generation;
                    capture.HeightGrid = grids!.Heights;
                    capture.BiomeEntries = BuildBiomeEntries(body);
                    capture.BiomeIndices = grids.BiomeIndices;
                    _state.MarkHeightBiomeCaptured(bodyName, generation);
                    _gridWorkFailLogged = false;
                }
                else if (!_gridWork.Has(bodyName))
                {
                    StartGrids(bodyName, body);
                }
            }

            /*
             * The percentages are read on every capture, grid changed or not: they are SCANsat's cached sums and
             * are refreshed on SCANsat's own schedule, so the Courier compares them against what it last published.
             * With no SCANsat controller (the editor) the coverage is the save's own, and SCANsat's percentage
             * read answers 0.0 for a body it holds no data for, so none is asked.
             */
            var hasLiveData = SCANUtil.getData(body) != null;
            if (hasLiveData)
            {
                var percents = new Dictionary<short, double?>();
                foreach (var typeBit in ScanChannels.ClientScanTypes)
                {
                    percents[typeBit] = GetCoveragePercent(typeBit, body);
                }
                capture.CoveragePercents = percents;
            }

            if (TryGetBodyCoverage(body, bodyName, out var coverage))
            {
                capture.Coverage = coverage;
                capture.FromSave = !hasLiveData;
                capture.Anomalies = BuildAnomalies(body);
            }

            return capture;
        }

        /// <summary>
        /// Queues the body's height and biome grids for <see cref="RunGridWork"/>. Main thread only. A body whose PQS
        /// controller cannot be reached abandons its grids at the first cell and is queued again by the next capture.
        /// </summary>
        private void StartGrids(string bodyName, CelestialBody body)
        {
            // With no SCANsat controller (the editor) the tiers are read off the save's own plane.
            var controllerMissing = SCANUtil.getData(body) == null;
            var savedPlane = controllerMissing ? SavedPlane(bodyName) : null;
            /*
             * The editor's tiers come from the save's plane. While that plane is unknown the grids are not started, so
             * they are built once it has been read: a grid built from coverage nobody read would be published untiered,
             * as if the save held none, and kept for the whole visit.
             */
            if (SavedCoverage.MustWaitForPlane(controllerMissing, HighLogic.LoadedSceneIsEditor, savedPlane != null))
            {
                return;
            }

            bool Covered(double lon, double lat, int bit) => savedPlane != null
                ? CoveragePlane.IsCovered(savedPlane, lon, lat, bit)
                : SCANUtil.isCovered(lon, lat, body, bit);
            _gridWork.Start(bodyName, new BodyGridSweep(
                ScanGrids.Width,
                ScanGrids.Height,
                (lon, lat) =>
                {
                    bool hiRes = Covered(lon, lat, AltimetryHiResBit);
                    bool loRes = !hiRes && Covered(lon, lat, AltimetryLoResBit);
                    var (sLon, sLat) = TerrainTiering.ResolveSampleCoordinate(lon, lat, hiRes, loRes);
                    return SampleElevation(body, sLon, sLat);
                },
                (lon, lat) => SampleBiomeIndex(body, lon, lat),
                // SCANsat's controller comes and goes with the scene, and the tiers of one grid must all come from one place.
                () => (SCANUtil.getData(body) == null) == controllerMissing));
        }

        private static void LogGridRead(string bodyName, string grid, int cells, double readMs, int frames) =>
            Debug.Log("[Gonogo.ScansatUplink] " + bodyName + " " + grid + " grid read: " + cells + " cells, "
                + readMs.ToString("F0", System.Globalization.CultureInfo.InvariantCulture) + " ms of reading over " + frames + " frames");

        /// <summary>One frame's share of the queued grids, for the bodies a client is still watching. Main thread only.</summary>
        private void RunGridWork()
        {
            var host = _host;
            if (host == null || !HighLogic.LoadedSceneIsGame)
            {
                return;
            }
            try
            {
                _gridWork.RunFrame(name => ScanChannels.BodyWatched(name, host.IsAnyTopicSubscribed));
            }
            catch (Exception ex)
            {
                if (!_gridWorkFailLogged)
                {
                    _gridWorkFailLogged = true;
                    Debug.LogWarning("[Gonogo.ScansatUplink] terrain and biome grids not read, will retry: " + ex.Message);
                }
            }
        }

        /// <summary>
        /// COURIER-THREAD handle (see
        /// <see cref="IUplinkHost.AddSampledSource"/>): runs off the main
        /// thread with the plain <see cref="ScanCapture"/> the capture
        /// produced, applies the coarse-hash + per-(body,type) plane-changed
        /// gates via <see cref="ScanPublications.Compute"/>, and publishes each
        /// resulting keyframe to its dynamic channel. Touches no KSP/Unity API,
        /// all KSP reads already happened in <see cref="CaptureOnMain"/>.
        /// </summary>
        internal void HandleOnCourier(object? captured)
        {
            if (captured is not List<ScanCapture> captures)
            {
                return;
            }
            if (_coverageSource == null || _maskSource == null || _savedSource == null || _heightSource == null || _biomeSource == null || _anomaliesSource == null || _savedHeightSource == null || _savedBiomeSource == null)
            {
                return; // Register hasn't wired the dynamic sources (unavailable uplink), nothing to publish.
            }

            foreach (var capture in captures)
            {
                foreach (var publication in _state.Compute(capture))
                {
                    SourceForKind(publication.Kind)?.Publisher(publication.SubTopic).Publish(publication.Payload, publication.Ut);
                }
                // No publication holds the grid: a mask is packed into bytes of its own. So it goes back for the next capture to fill.
                if (capture.Coverage != null && _spareGrids.Count < SpareGridsKept)
                {
                    _spareGrids.Enqueue(capture.Coverage);
                }
                capture.Coverage = null;
            }
        }

        /// <summary>
        /// MAIN-THREAD capture of the active vessel's SCANsat map-experiment
        /// state (see <see cref="IUplinkHost.AddSampledSource"/>). Reads each
        /// <c>SCANexperiment</c> module's public members
        /// (<c>experimentType</c>, <c>part.flightID</c>/<c>part.partInfo.title</c>,
        /// <c>GetScienceCount()</c>, <c>IsRerunnable()</c>): all live KSP/SCANsat
        /// reads, safe here on the Unity main thread, and shapes each into a
        /// plain wire dict via the pure <see cref="ScanScience.Build"/>. Returns a
        /// self-contained holder (no live KSP handles) for
        /// <see cref="HandleScienceOnCourier"/>, or null when there is no active
        /// vessel (nothing to sample; the last value stands).
        /// </summary>
        internal object? CaptureScienceOnMain(KspSnapshot? snapshot)
        {
            // Exception-safe for the same reason as CaptureOnMain: the KSP reads
            // below can throw before the game is ready. Return null (skip this
            // tick) rather than propagate, so an early not-ready throw never
            // disables this sampler.
            try
            {
            // Same rule as CaptureOnMain: a tick with no snapshot has no UT to
            // publish under, and a sample stamped 0 slips the reveal gate.
            if (snapshot == null)
            {
                return null;
            }

            var vessel = FlightGlobals.ActiveVessel;
            if (vessel == null)
            {
                return null;
            }

            var capture = new ScienceCapture { Ut = snapshot.Ut };
            var modules = vessel.FindPartModulesImplementing<SCANexperiment>();
            if (modules == null)
            {
                // Skip the tick, do not publish an empty capture. A capture with
                // no entries contributes NO instrument rows to Experiments,
                // which the operator reads as "this vessel carries no SCANsat
                // scanners" for a vessel whose part modules we simply could not
                // enumerate. The last published value standing is the honest
                // answer, and the next tick retries.
                return null;
            }

            foreach (var exp in modules)
            {
                // Same rule, per module: the contributed list has no spelling
                // for "one more scanner here that we could not read", so a
                // `continue` hands Experiments a SHORT complement and the
                // widget counts it in its header as a complete one.
                if (exp == null)
                {
                    return null;
                }
                var part = exp.part;
                if (part == null)
                {
                    return null;
                }
                capture.Entries.Add(ScanScience.Build(
                    part.flightID.ToString(),
                    part.partInfo?.title ?? "",
                    exp.experimentType ?? "",
                    exp.GetScienceCount() > 0,
                    exp.IsRerunnable()));
            }
            return capture;
            }
            catch (Exception)
            {
                // Not ready yet: skip this tick; the last value stands.
                return null;
            }
        }

        /// <summary>
        /// COURIER-THREAD handle for the science capture: publishes the shaped
        /// entry list (a bare array or empty) on <see cref="ScienceTopic"/>.
        /// Touches no KSP/Unity API: every SCANsat read already happened in
        /// <see cref="CaptureScienceOnMain"/>.
        /// </summary>
        internal void HandleScienceOnCourier(object? captured)
        {
            if (captured is not ScienceCapture capture)
            {
                return;
            }
            _scienceSource?.Publish(capture.Entries, capture.Ut);
        }

        /// <summary>The scanner rows of the craft in the vehicle editor, by the editor's part id. A null payload outside the editor.</summary>
        internal object? CaptureEditorScanners(KspSnapshot? snapshot)
        {
            try
            {
                if (snapshot == null)
                {
                    return null;
                }
                var ship = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch?.ship : null;
                if (ship == null)
                {
                    return new ScannersCapture { Ut = snapshot.Ut, Payload = null };
                }
                return new ScannersCapture
                {
                    Ut = snapshot.Ut,
                    Payload = ScanScanners.Build(
                        ScannerRows(ship.parts, p => p.persistentId.ToString(System.Globalization.CultureInfo.InvariantCulture)),
                        DaylightCheck(),
                        Planetarium.fetch.Home.Radius),
                };
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>The scanner rows of the active vessel, by the vessel's part id. A null payload outside flight.</summary>
        internal object? CaptureVesselScanners(KspSnapshot? snapshot)
        {
            try
            {
                if (snapshot == null)
                {
                    return null;
                }
                var vessel = HighLogic.LoadedSceneIsFlight ? FlightGlobals.ActiveVessel : null;
                if (vessel == null)
                {
                    return new ScannersCapture { Ut = snapshot.Ut, Payload = null };
                }
                return new ScannersCapture
                {
                    Ut = snapshot.Ut,
                    Payload = ScanScanners.Build(
                        ScannerRows(vessel.parts, p => p.flightID.ToString(System.Globalization.CultureInfo.InvariantCulture), LitAt(vessel)),
                        DaylightCheck(),
                        Planetarium.fetch.Home.Radius),
                };
            }
            catch (Exception)
            {
                return null;
            }
        }

        /* SCANsat's own setting: with it off, InDarkness is never true and a scanner that needs light takes data at night. */
        private static bool DaylightCheck() =>
            SCAN_Settings_Config.Instance != null
                ? SCAN_Settings_Config.Instance.DaylightCheck
                : throw new InvalidOperationException("SCANsat settings are not loaded");

        private static void PublishScanners(IChannelPublisher? publisher, object? captured, ref bool live)
        {
            if (captured is not ScannersCapture capture || !ScanScanners.ShouldPublish(live, capture.Payload != null))
            {
                return;
            }
            live = capture.Payload != null;
            publisher?.Publish(capture.Payload, capture.Ut);
        }

        /// <summary>
        /// Whether the craft is in the light SCANsat checks, by SCANsat's own rule: the angle between the line from the
        /// craft to the body's centre and the line from the star to it, past a right angle being the dark. With the
        /// daylight check off it is always lit. <c>null</c> where the sun's place cannot be read.
        /// </summary>
        internal static bool? LitAt(Vessel vessel)
        {
            try
            {
                if (!DaylightCheck())
                {
                    return true;
                }
                var body = vessel.mainBody;
                if (body == null)
                {
                    return null;
                }
                var sun = body;
                while (sun.referenceBody != null && sun.referenceBody != sun)
                {
                    sun = sun.referenceBody;
                }
                var toCentre = body.position - vessel.GetWorldPos3D();
                var fromSun = body.position - sun.position;
                return Vector3d.Angle(toCentre, fromSun) <= 90.0;
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static List<Dictionary<string, object?>> ScannerRows(IEnumerable<Part> parts, Func<Part, string> id, bool? lit = null)
        {
            var rows = new List<Dictionary<string, object?>>();
            foreach (var part in parts)
            {
                if (part?.Modules == null)
                {
                    continue;
                }
                foreach (var scanner in part.Modules.GetModules<SCANsat.SCAN_PartModules.SCANsat>())
                {
                    if (scanner == null || scanner.sensorType == 0)
                    {
                        continue;
                    }
                    var inputs = new List<KeyValuePair<string, double>>();
                    var declared = scanner.resHandler?.inputResources;
                    if (declared != null)
                    {
                        foreach (var input in declared)
                        {
                            inputs.Add(new KeyValuePair<string, double>(input.name, input.rate));
                        }
                    }
                    rows.Add(ScanScanners.Row(
                        id(part),
                        part.partInfo?.title ?? "",
                        scanner.sensorType,
                        scanner.fov,
                        scanner.min_alt,
                        scanner.max_alt,
                        scanner.best_alt,
                        scanner.requireLight,
                        ScanScanners.ChargeRate(inputs),
                        IsScanning(scanner),
                        lit,
                        scanner.Actions["startScanAction"]?.guiName,
                        scanner.Actions["stopScanAction"]?.guiName,
                        scanner.Actions["toggleScanAction"]?.guiName,
                        scanner.Events["startScan"]?.guiName,
                        scanner.Events["stopScan"]?.guiName));
                }
            }
            return rows;
        }

        /* `scanning` is a protected persistent field, so it is read by name. */
        private static bool IsScanning(SCANsat.SCAN_PartModules.SCANsat scanner)
        {
            var field = typeof(SCANsat.SCAN_PartModules.SCANsat).GetField(
                "scanning",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public);
            return field?.GetValue(scanner) is bool on && on;
        }

        private sealed class ScannersCapture
        {
            public double Ut;

            /// <summary>Null outside the scene the Topic describes, which withdraws it.</summary>
            public Dictionary<string, object?>? Payload;
        }

        /// <summary>
        /// The plain capture the science capture-on-main hands to its
        /// handle-on-Courier: the tick UT plus the already-shaped wire dicts (no
        /// live KSP/SCANsat handles).
        /// </summary>
        private sealed class ScienceCapture
        {
            public double Ut;
            public List<object> Entries = new List<object>();
        }

        // ----------------------------------------------------------------
        // KSP/stock reads, invoked ONLY from CaptureOnMain (main thread).
        // Kept as thin wrappers so ScanGrids/CoveragePlane stay pure +
        // headlessly tested.
        // ----------------------------------------------------------------

        /// <summary>How many grids are kept for reuse: one per capture that can be between the two threads at once, and one over.</summary>
        private const int SpareGridsKept = 4;

        /// <summary>Grids the Courier has finished with, for the main thread to fill again.</summary>
        private readonly System.Collections.Concurrent.ConcurrentQueue<short[,]> _spareGrids =
            new System.Collections.Concurrent.ConcurrentQueue<short[,]>();

        /// <summary>Main thread only: the cells of a grid laid out in one row, for hashing it without a copy that outlives the call.</summary>
        private short[] _hashCells = new short[0];

        /// <summary>
        /// Snapshots the body's <c>SCANdata.Coverage</c> grid, which is the live
        /// array and so is copied per read. False when SCANsat has no data for
        /// the body yet (never scanned), and when the grid is the one the
        /// Courier last saw, which would publish nothing.
        ///
        /// <para>The grid is hashed here before it is copied. A copy is about
        /// 130 KB of new memory, and taking one on every tick for every watched
        /// body makes the game's collector run, which stops every thread while
        /// it does.</para>
        /// </summary>
        /*
         * The save's coverage of a body, for a scene that has no SCANsat controller (the editor). A plane the save gave is
         * kept for the visit to a scene, since the save does not change while the craft is edited; a read that could not
         * say is not kept and is asked again after a second. Unknown, with no plane, wherever the save cannot say.
         */
        private SavedPlaneCache? _savedPlanes;

        /* One second before a read that could not say is asked again: the first visit to the editor after the game boots may ask before the scenario is readable. */
        private const double SavedPlaneRetrySeconds = 1.0;

        private short[,]? SavedPlane(string bodyName)
        {
            if (!HighLogic.LoadedSceneIsEditor)
            {
                return null;
            }

            _savedPlanes ??= new SavedPlaneCache(
                ReadSavedPlane,
                () => System.Diagnostics.Stopwatch.GetTimestamp() / (double)System.Diagnostics.Stopwatch.Frequency,
                SavedPlaneRetrySeconds,
                body => Debug.Log("[Gonogo.ScansatUplink] the save's coverage of " + body + " is not readable yet, asking again"));
            /* A visit to the editor has its own EditorLogic and a loaded save its own Game, so each new one is read afresh. */
            return _savedPlanes.Get(bodyName, EditorLogic.fetch, HighLogic.CurrentGame);
        }

        /// <summary>The body's plane as the save holds it, or null where the save cannot say (never an empty plane for one it could not read).</summary>
        private short[,]? ReadSavedPlane(string bodyName)
        {
            short[,]? plane = null;
            try
            {
                ConfigNode? scenario = null;
                var scenarios = HighLogic.CurrentGame?.scenarios;
                if (scenarios != null)
                {
                    foreach (var held in scenarios)
                    {
                        if (held != null && held.moduleName == "SCANcontroller")
                        {
                            scenario = held.GetData();
                            break;
                        }
                    }
                }

                var progress = scenario?.GetNode("Progress");
                ConfigNode? bodyNode = null;
                if (progress != null)
                {
                    foreach (var node in progress.GetNodes("Body"))
                    {
                        if (node.GetValue("Name") == bodyName)
                        {
                            bodyNode = node;
                            break;
                        }
                    }
                }

                bool upgraded = scenario != null
                    && bool.TryParse(scenario.GetValue("storageUpgraded"), out var flag)
                    && flag;
                SavedCoverage.Resolve(
                    scenario != null && progress != null,
                    upgraded,
                    bodyNode != null,
                    bodyNode?.GetValue("Map"),
                    DecodeSavedMap,
                    out plane);
            }
            catch (Exception)
            {
                plane = null;
            }

            return plane;
        }

        /// <summary>SCANsat's own packed map: URL-safe base64 of a compressed, serialised byte array of 360 by 180 little-endian shorts.</summary>
        private static short[,]? DecodeSavedMap(string blob)
        {
            var packed = Convert.FromBase64String(blob.Replace("-", "/").Replace("_", "="));
            using var stream = new System.IO.MemoryStream(SCANsat.SCAN_Platform.SCAN_CLZF2.Decompress(packed), false);
            var bytes = new System.Runtime.Serialization.Formatters.Binary.BinaryFormatter().Deserialize(stream) as byte[];
            if (bytes == null || bytes.Length < SavedCoverage.Longitudes * SavedCoverage.Latitudes * 2)
            {
                return null;
            }

            var grid = new short[SavedCoverage.Longitudes, SavedCoverage.Latitudes];
            var at = 0;
            for (var lon = 0; lon < SavedCoverage.Longitudes; lon++)
            {
                for (var lat = 0; lat < SavedCoverage.Latitudes; lat++)
                {
                    grid[lon, lat] = BitConverter.ToInt16(bytes, at);
                    at += 2;
                }
            }

            return grid;
        }

        private bool TryGetBodyCoverage(CelestialBody body, string bodyName, out short[,] coverage)
        {
            coverage = null!;
            var data = SCANUtil.getData(body);
            var live = data?.Coverage ?? SavedPlane(bodyName);
            if (live == null)
            {
                return false;
            }
            if (_hashCells.Length < live.Length)
            {
                _hashCells = new short[live.Length];
            }
            Buffer.BlockCopy(live, 0, _hashCells, 0, live.Length * sizeof(short));
            if (_state.AlreadySeen(bodyName, CoverageHash.Hash(_hashCells, live.Length)))
            {
                return false;
            }
            if (!_spareGrids.TryDequeue(out var snapshot)
                || snapshot.GetLength(0) != live.GetLength(0)
                || snapshot.GetLength(1) != live.GetLength(1))
            {
                snapshot = new short[live.GetLength(0), live.GetLength(1)];
            }
            Array.Copy(live, snapshot, live.Length);
            coverage = snapshot;
            return true;
        }

        /// <summary>
        /// Reads <c>SCANdata.Anomalies</c> for the body, SCANsat's own
        /// per-anomaly Known/Detail re-derivation off the coverage grid
        /// already happened by the time this property returns, so this is a
        /// pure read + shape, no computation.
        ///
        /// <para>Null when the array could not be read at all, and the caller
        /// publishes no anomalies channel for the tick. It used to return an
        /// empty list, which the client draws as "None known." for the body: a
        /// definite claim that this body has no anomalies. The two are not the
        /// same answer, and this method only runs once
        /// <see cref="TryGetBodyCoverage"/> has already proved SCANsat has data
        /// for the body, so an unreadable array here is a read failure rather
        /// than a never-scanned body.</para>
        ///
        /// <para>One unreadable element takes the whole array with it, for the
        /// same reason: a short list presented as complete is indistinguishable
        /// from a complete one, and the wire array has no per-element spelling
        /// for "there is one more here that we could not read".</para>
        /// </summary>
        private static List<object?>? BuildAnomalies(CelestialBody body)
        {
            var data = SCANUtil.getData(body);
            var live = data?.Anomalies;
            if (live == null)
            {
                return null;
            }
            var inputs = new List<ScanAnomalies.AnomalyInput>(live.Length);
            foreach (var a in live)
            {
                if (a == null)
                {
                    return null;
                }
                inputs.Add(new ScanAnomalies.AnomalyInput(a.Name ?? "", a.Longitude, a.Latitude, a.Known, a.Detail));
            }
            return ScanAnomalies.Build(inputs);
        }

        /// <summary>
        /// SCANUtil.GetCoverage(int SCANtype, CelestialBody) -> double [0,100]
        /// (SCANUtil.cs:163). Null when SCANsat throws on an odd type: 0.0 was
        /// the fail-soft, and 0% is not a quiet value here. It is the figure an
        /// operator plans a mapping campaign around, and it says this body is
        /// untouched, so a substituted one sends them to fly a survey that may
        /// already be done.
        /// </summary>
        private static double? GetCoveragePercent(short scanTypeBit, CelestialBody body)
        {
            try
            {
                return SCANUtil.GetCoverage(scanTypeBit, body);
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Stock PQS elevation per the exact §0E convention (verbatim from
        /// SCANUtil.getElevation, SCANUtil.cs:774-784): axis order
        /// x=cos(lat)cos(lon), y=sin(lat), z=cos(lat)sin(lon); subtract
        /// <c>pqsController.radius</c>; round to 0.1 m. SCANsat-independent.
        ///
        /// <para>Null when the body has no PQS controller, which is a whole-body
        /// condition rather than a per-cell one: 0.0 put every cell of the grid
        /// at sea level and drew a flat world as if it had been surveyed. The
        /// grid builder abandons the keyframe on a null and the capture retries
        /// it on the next visit.</para>
        /// </summary>
        private static double? SampleElevation(CelestialBody body, double lon, double lat)
        {
            var pqs = body.pqsController;
            if (pqs == null)
            {
                return null;
            }
            double rlon = Mathf.Deg2Rad * lon;
            double rlat = Mathf.Deg2Rad * lat;
            var rad = new Vector3d(
                Math.Cos(rlat) * Math.Cos(rlon),
                Math.Sin(rlat),
                Math.Cos(rlat) * Math.Sin(rlon));
            return Math.Round(pqs.GetSurfaceHeight(rad) - pqs.radius, 1);
        }

        /// <summary>
        /// Stock BiomeMap index per the exact §0E convention (verbatim from
        /// SCANUtil.getBiomeIndex, SCANUtil.cs:837-860): note the argument
        /// order is <c>GetAtt(Deg2Rad*lat, Deg2Rad*lon)</c>, then linear-scan
        /// <c>Attributes[]</c>; -1 when no BiomeMap or no match.
        /// SCANsat-independent.
        /// </summary>
        private static int SampleBiomeIndex(CelestialBody body, double lon, double lat)
        {
            var map = body.BiomeMap;
            if (map == null)
            {
                return -1;
            }
            var att = map.GetAtt(Mathf.Deg2Rad * lat, Mathf.Deg2Rad * lon);
            for (int i = 0; i < map.Attributes.Length; i++)
            {
                if (map.Attributes[i] == att)
                {
                    return i;
                }
            }
            return -1;
        }

        private static List<object?> BuildBiomeEntries(CelestialBody body)
        {
            var entries = new List<object?>();
            var map = body.BiomeMap;
            if (map?.Attributes == null)
            {
                return entries;
            }
            foreach (var att in map.Attributes)
            {
                if (att == null)
                {
                    continue;
                }
                // colour: pack the stock mapColor RGB into 0xRRGGBB, matching
                // the client's SCANBiomeEntry.colour contract.
                var c = att.mapColor;
                int rgb = ((int)Math.Round(c.r * 255) << 16)
                          | ((int)Math.Round(c.g * 255) << 8)
                          | (int)Math.Round(c.b * 255);
                entries.Add(ScanGrids.BuildBiomeEntry(att.name, att.name, rgb));
            }
            return entries;
        }

        internal static List<object> BuildScanningVessels()
        {
            // SCANcontroller.Known_Vessels is public (SCANcontroller.cs:555)
            // and allocates fresh per call (spec §0C cost caveat) - fine at
            // a coarse cadence, not per frame. Each SCANvessel -> one wire
            // dict via the pure ScanningVessels.Build (the [SitrepTopic]
            // ScanningVesselEntry shape), reading only public SCANvessel/
            // SCANsensor fields (SCANcontroller.cs:32-74).
            var controller = SCANcontroller.controller;
            if (controller == null) return new List<object>();

            // Nullable, and carried nullable all the way to the wire: it scales
            // every ground track, so an unready Planetarium must suppress the
            // swath rather than silently pin it to the home body's scale. See
            // ScanningVessels.Build's homeRadius note.
            double? homeRadius = Planetarium.fetch?.Home?.Radius;
            var result = new List<object>();
            foreach (var v in controller.Known_Vessels)
            {
                if (v == null) continue;
                var entry = MapScanningVessel(v, homeRadius);
                if (entry != null) result.Add(entry);
            }
            return result;
        }

        /// <summary>
        /// Reads one SCANsat <c>SCANvessel</c>'s public fields
        /// (SCANcontroller.cs:55-74) + its sensors' public fields
        /// (SCANcontroller.cs:32-53) into plain scalars and hands them to the
        /// pure <see cref="ScanningVessels.Build"/>. This is the only
        /// SCANsat-typed step; all shaping (sensor array, per-side FoV widths,
        /// trackColor packing) lives in the headlessly-tested pure builder.
        /// Returns null when the vessel has no main body (nothing to scope to).
        /// </summary>
        private static Dictionary<string, object?>? MapScanningVessel(SCANcontroller.SCANvessel v, double? homeRadius)
        {
            var body = v.body;
            if (body == null) return null;

            var sensorList = v.sensors ?? new List<SCANcontroller.SCANsensor>();
            var sensors = new List<ScanningVessels.SensorInput>(sensorList.Count);
            foreach (var s in sensorList)
            {
                // One unreadable sensor takes the whole vessel with it. The
                // wire's sensor array has no spelling for "one more here that
                // we could not read", so a `continue` published a SHORT
                // complement as a complete one, and it is not only the rows: the
                // ground-track swath is DERIVED from this list, so a dropped
                // sensor paints a footprint on the map narrower than the one
                // SCANsat is actually scanning with.
                if (s == null)
                {
                    return null;
                }
                sensors.Add(new ScanningVessels.SensorInput(
                    (int)s.sensor,
                    s.fov,
                    s.min_alt,
                    s.max_alt,
                    s.best_alt,
                    s.inRange,
                    s.bestRange));
            }

            // trackColor is the per-VESSEL Color32 (SCANvessel.trackColor,
            // SCANcontroller.cs:61): the same tint SCANsat paints the ground
            // track with, mirrored on the minimap/MapView footprint.
            var tc = v.trackColor;
            return ScanningVessels.Build(
                v.id.ToString(),
                // Null, not "", for the same reason and from the same cause as
                // the altitude below: a Known_Vessels entry whose KSP Vessel
                // does not resolve has a name nobody read. Published blank, the
                // widget drew "(unnamed)" and told the operator the craft has no
                // name.
                v.vessel?.GetDisplayName(),
                body.name,
                v.latitude,
                v.longitude,
                // Null, not 0: SCANsat tracks unloaded vessels, and a Known_Vessels
                // entry whose KSP Vessel does not resolve has an altitude nobody
                // read. Published as 0 the operator saw a mapping satellite sitting
                // at sea level, and the readout's own null token was unreachable.
                v.vessel?.altitude,
                sensors,
                body.Radius,
                body.sphereOfInfluence,
                homeRadius,
                tc.r,
                tc.g,
                tc.b,
                tc.a);
        }
    }
}
