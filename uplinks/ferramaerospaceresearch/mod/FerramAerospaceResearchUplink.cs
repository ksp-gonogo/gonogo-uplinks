using System;
using System.Collections.Generic;
using Sitrep.Contract;
using UnityEngine;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// GonogoFerramAerospaceResearchUplink: the active vessel's aerodynamic state
    /// on the wire. Angle of attack, sideslip, stall fraction, the lift and drag
    /// coefficients and their reference area, indicated and equivalent airspeed,
    /// terminal velocity, ballistic coefficient and specific excess power, read
    /// from Ferram Aerospace Research by reflection.
    ///
    /// <para><b>What this adds and what it deliberately does not.</b> The
    /// atmospheric state is already correct on <c>vessel.flight</c> with FAR
    /// installed and is not repeated here: FAR's integrator registration replaces
    /// aerodynamic forces and exposed areas, not the atmosphere, and FAR's own
    /// display reads the stock dynamic pressure. What no channel carried is the
    /// vessel's attitude to that atmosphere and what the attitude is costing it,
    /// which on an ascent or an entry is the half an operator is actually flying
    /// to.</para>
    ///
    /// <para>Two channels, the shape a reflection-probed Uplink takes here.
    /// The bare <c>aero.available</c> presence primitive is TrueNow and is sourced
    /// whether or not FAR is installed, so a client can gate on it definitively
    /// rather than inferring absence from silence. The per-vessel
    /// <c>aero.state</c> reading is Delayed like any other telemetry taken from a
    /// craft, and declares <c>AbsenceIsData</c>: FAR legitimately holds no reading
    /// for a vessel in a scene it does not run in, and a client should be told
    /// that rather than left waiting for a first value.</para>
    ///
    /// <para>The capture/handle split is load-bearing rather than ceremony. The
    /// reflection walk reads live Unity objects off the vessel's module list,
    /// which is only legal on the main thread;
    /// <see cref="HandleOnCourier"/> receives plain data and publishes, touching
    /// no game API at all.</para>
    /// </summary>
    [SitrepUplink("aero")]
    public sealed class FerramAerospaceResearchUplink : ISitrepUplink
    {
        public const string AvailableTopic = "aero.available";

        /// <summary>True while FAR's editor simulator can build the tables the Planning aerodynamics fly by, whichever FAR is installed.</summary>
        public const string TablesAvailableTopic = "aero.tables.available";
        public const string StateTopic = "aero.state";
        public const string TablesTopic = "aero.editorTables";
        public const string FlightTablesTopic = "aero.flightTables";

        /// <summary>
        /// The FAR build every member name in <see cref="AeroReflection"/> was
        /// read out of. Surfaced as a health fact so an operator reporting an
        /// empty readout can be asked which FAR they are running rather than
        /// guessing, which matters here because the whole reading hangs off one
        /// struct's field names.
        /// </summary>
        private const string ReadAgainstVersion = "FAR v0.16.1.2 for the aerodynamic state, v0.17.0.0 for the editor and flight tables";

        /// <summary>
        /// Fields published per UT second. One capture per tick emits one payload
        /// of fifteen fields, so steady state is fifteen; this is set at five
        /// times that, which is loose enough for a keyframe landing beside a
        /// change emission and tight enough that a capture running per frame
        /// rather than per tick breaches it within the first second.
        ///
        /// <para>Counting fields rather than payloads is what makes the number
        /// mean anything: a payload count for a single-vessel channel is one per
        /// tick whatever goes wrong with it, so it could only ever catch a cadence
        /// fault, and it would catch it against a threshold of one.</para>
        /// </summary>
        private static readonly PerfBudget AeroFieldBudget = new PerfBudget(
            "FerramAerospaceResearchUplink fields published", threshold: 75, windowSec: 1.0, unit: "fields");

        /// <summary>
        /// Table builds published per ten seconds. A build waits for the craft to
        /// hold still and for FAR to go quiet, so even a continuous edit gives
        /// one every few seconds; a faster rate means a build is being restarted
        /// by something that is not an edit.
        /// </summary>
        private static readonly PerfBudget AeroTableBudget = new PerfBudget(
            "FerramAerospaceResearchUplink tables published", threshold: 8, windowSec: 10.0, unit: "tables");

        /// <summary>
        /// Flight table builds published per ten seconds. A build waits for the
        /// craft to hold still and for FAR to keep one shape of it, so a faster
        /// rate means builds are being restarted by something that is not a
        /// change to the craft.
        /// </summary>
        private static readonly PerfBudget AeroFlightTableBudget = new PerfBudget(
            "FerramAerospaceResearchUplink flight tables published", threshold: 8, windowSec: 10.0, unit: "tables");

        private readonly FarFlightSim _flightSim = new FarFlightSim();
        private AeroFlightService? _flight;
        private IChannelPublisher? _flightOut;
        private readonly AeroReflection _far = new AeroReflection();
        private readonly FarEditorSim _editor = new FarEditorSim();
        private AeroTableService? _tables;
        private IChannelPublisher? _tablesOut;

        /// <summary>
        /// Core's capability registry, held from <see cref="Register"/>. See
        /// <see cref="ScopedVessel"/>.
        /// </summary>
        private Kernel? _kernel;

        private IChannelPublisher? _state;

        public UplinkManifest Manifest { get; } = new UplinkManifest
        {
            Id = "aero",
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
                new ChannelDeclaration
                {
                    Topic = AvailableTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.TrueNow,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                },
                new ChannelDeclaration
                {
                    Topic = TablesAvailableTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.TrueNow,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                },
                new ChannelDeclaration
                {
                    Topic = StateTopic,
                    Kind = SampleKind.Continuous,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.Delayed,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    // A vessel FAR holds no flight information for is a real
                    // subject with no reading, not a subject that has yet to
                    // appear. Without this the client waits for a first value
                    // through every scene FAR does not run in.
                    AbsenceIsData = true,
                },
                // A fact about the craft on the editor floor, so it follows the
                // editor Topics it is read beside: delayed and held at the home
                // command, never revealed apart from the craft it describes. No
                // table is a real state (the editor is closed, or none is built
                // yet), not a table still to come.
                new ChannelDeclaration
                {
                    Topic = TablesTopic,
                    Kind = SampleKind.Discrete,
                    Requires = Requirement.None,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.Delayed,
                    HeldAtHome = true,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    AbsenceIsData = true,
                },
                // A reading of the flying craft, delayed like any other. No table
                // is a real state (nothing is flying, or none is built for the
                // craft yet), not a table still to come.
                new ChannelDeclaration
                {
                    Topic = FlightTablesTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Delay = DelayRole.Delayed,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    AbsenceIsData = true,
                },
            },
        };

        public void Register(IUplinkHost host)
        {
            _kernel = host.Kernel;

            // Sourced with the real answer even when FAR is absent, so a client
            // can gate on it definitively.
            host.AddChannelSource(AvailableTopic, _ => _far.IsAvailable);

            // Also the real answer when FAR is absent or too old to give tables, so
            // Planning says there is no aero model for the craft instead of waiting
            // for tables that cannot come.
            host.AddChannelSource(TablesAvailableTopic, _ => _editor.IsAvailable);

            if (!_far.IsAvailable)
            {
                host.SetAvailability(Availability.Unavailable("Ferram Aerospace Research not loaded"));
                return;
            }

            FarAerodynamics.Register(host.Kernel);

            _state = host.Publisher(StateTopic);

            // Gated, and safe to gate: this capture's ENTIRE effect is its return
            // value. It stashes nothing, elects nothing, and no command pre-filter
            // reads it, so a tick nobody is watching skips a reflection walk and
            // starves nothing downstream.
            host.AddSampledSource(CaptureOnMain, HandleOnCourier, StateTopic);

            if (_flightSim.IsAvailable)
            {
                _flight = new AeroFlightService(_flightSim, () => Time.realtimeSinceStartup);
                _flightOut = host.Publisher(FlightTablesTopic);
                host.AddSampledSource(CaptureFlightOnMain, HandleFlightOnCourier, FlightTablesTopic);

                // Ungated, for the same reason as the editor's scene check below.
                host.AddSampledSource(CaptureFlightExitOnMain, HandleFlightOnCourier);
            }

            if (_editor.IsAvailable)
            {
                _tables = new AeroTableService(_editor);
                _tablesOut = host.Publisher(TablesTopic);
                host.AddSampledSource(CaptureTablesOnMain, HandleTablesOnCourier, TablesTopic);

                // Ungated: with the editor pane closed nothing subscribes, so the gated
                // source never sees the scene change and the tables would stay standing.
                host.AddSampledSource(CaptureSceneOnMain, HandleTablesOnCourier);
            }
        }

        /// <summary>
        /// MAIN-THREAD: one step of the editor table build. A build that throws
        /// reports itself through health and starts nothing more until the craft
        /// changes, because a capture that throws would take the whole Uplink
        /// inert.
        /// </summary>
        internal object? CaptureTablesOnMain(KspSnapshot? snapshot)
        {
            if (snapshot == null || _tables == null)
            {
                return null;
            }

            try
            {
                return _tables.Step(snapshot.Ut);
            }
            catch (Exception ex)
            {
                host_Log(ex);
                return null;
            }
        }

        /// <summary>MAIN-THREAD: the scene check that owes the withdrawal when the editor is left unwatched.</summary>
        internal object? CaptureSceneOnMain(KspSnapshot? snapshot)
        {
            if (snapshot == null || _tables == null)
            {
                return null;
            }

            try
            {
                return _tables.CheckScene(snapshot.Ut);
            }
            catch (Exception ex)
            {
                host_Log(ex);
                return null;
            }
        }

        /// <summary>MAIN-THREAD: one step of the flight table build for the reported vessel.</summary>
        internal object? CaptureFlightOnMain(KspSnapshot? snapshot)
        {
            if (snapshot == null || _flight == null)
            {
                return null;
            }

            try
            {
                var vessel = FlyingVessel();
                return _flight.Step(vessel == null ? null : GatherFlight(vessel), snapshot.Ut);
            }
            catch (Exception ex)
            {
                host_Log(ex);
                return null;
            }
        }

        /// <summary>MAIN-THREAD: the check that owes the withdrawal when flight is left unwatched.</summary>
        internal object? CaptureFlightExitOnMain(KspSnapshot? snapshot) =>
            snapshot == null || _flight == null || FlyingVessel() != null ? null : _flight.Step(null, snapshot.Ut);

        /// <summary>COURIER-THREAD: publish a finished flight table, or the withdrawal when flight was left.</summary>
        internal void HandleFlightOnCourier(object? captured)
        {
            if (captured is not AeroTablesCaptured cap)
            {
                return;
            }

            if (cap.Payload != null)
            {
                AeroFlightTableBudget.Record(1, cap.Ut);
            }

            _flightOut?.Publish(cap.Payload, cap.Ut);
        }

        /// <summary>The reported vessel while it is flying with its parts loaded.</summary>
        private Vessel? FlyingVessel()
        {
            if (!HighLogic.LoadedSceneIsFlight)
            {
                return null;
            }

            var vessel = ScopedVessel();
            return vessel != null && vessel.loaded && vessel.rootPart != null ? vessel : null;
        }

        /// <summary>
        /// MAIN-THREAD: the craft as plain numbers. Part ids and positions are
        /// the ones <c>vessel.parts</c> publishes: each part's flight id, at its
        /// original position in the root part's frame.
        /// </summary>
        private FlightCraft GatherFlight(Vessel vessel)
        {
            var root = vessel.rootPart.transform;
            var control = vessel.ReferenceTransform != null ? vessel.ReferenceTransform : root;
            var body = vessel.mainBody;
            var centre = root.InverseTransformPoint(vessel.CoM);
            var parts = new List<Part>(vessel.parts);
            static double[] V(Vector3 v) => new double[] { v.x, v.y, v.z };
            static string Id(Part p) => p.flightID.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return new FlightCraft
            {
                Vessel = vessel,
                Body = body,
                BodyName = body.bodyName,
                AtmosphereDepth = body.atmosphere ? body.atmosphereDepth : 0,
                UnderPhysics = !vessel.packed,
                Parts = parts.ConvertAll(p => new ConfigPart(Id(p), null, p.inverseStage, false, p.orgPos.x, p.orgPos.y, p.orgPos.z)),
                CraftAxesInWorld = new[] { V(root.right), V(root.up), V(root.forward) },
                BodyAxesInWorld = new[] { V(control.up), V(control.right), V(-control.forward) },
                CentreOfMass = V(centre),
                Latitude = vessel.latitude,
                Longitude = vessel.longitude,
                Parachutes = () =>
                {
                    var chutes = new List<BuiltParachute>();
                    foreach (var part in parts)
                    {
                        foreach (PartModule module in part.Modules)
                        {
                            if (_editor.ReadChute(module) is { } c)
                            {
                                chutes.Add(new BuiltParachute(Id(part), c.MinPressureAtm, c.DeployAltitude, c.PreDeployedArea, c.DeployedArea));
                            }
                        }
                    }

                    return chutes;
                },
            };
        }

        private static void host_Log(Exception ex) =>
            Console.Error.WriteLine("[FerramAerospaceResearchUplink] table build step failed: " + ex.Message);

        /// <summary>COURIER-THREAD: publish a finished table set, or the withdrawal when the editor was left.</summary>
        internal void HandleTablesOnCourier(object? captured)
        {
            if (captured is not AeroTablesCaptured cap)
            {
                return;
            }

            if (cap.Payload != null)
            {
                AeroTableBudget.Record(1, cap.Ut);
            }

            _tablesOut?.Publish(cap.Payload, cap.Ut);
        }

        /// <summary>
        /// The craft this channel is about, from core's <c>activeVessel</c>
        /// capability rather than from KSP.
        ///
        /// <para>KSP's answer during an EVA is the kerbal, and FAR does have a
        /// reading for one: a kerbal in atmosphere has drag and dynamic pressure
        /// of their own. So this is not a channel that would merely go quiet, it
        /// would publish plausible aerodynamics for the wrong body while the
        /// craft it names is the one descending. Queried per call, as
        /// <see cref="IActiveVessel"/> requires.</para>
        /// </summary>
        private Vessel? ScopedVessel() => _kernel.ReportedVessel() as Vessel;

        /// <summary>
        /// MAIN-THREAD capture: the reflection walk, returning plain data with no
        /// live FAR or Unity object in it. Null when there is no reported vessel at
        /// all, which is a different thing from a vessel FAR has no reading for:
        /// the first publishes nothing, the second publishes an explicit absence.
        /// </summary>
        internal object? CaptureOnMain(KspSnapshot? snapshot)
        {
            // No snapshot, no UT. The publish UT is what the reveal buffer gates
            // on, so a sample stamped 0 is older than every edge and goes straight
            // past the signal delay: live data on a delayed link, with nothing
            // saying so. A tick we cannot date is skipped, the same fail-soft this
            // method already uses when there is no vessel. It also feeds
            // `_far.Read`, so a substituted 0 dated the reading twice over.
            if (snapshot == null)
            {
                return null;
            }
            var vessel = ScopedVessel();
            if (vessel == null)
            {
                return null;
            }
            var ut = snapshot.Ut;
            return new AeroCaptured { Ut = ut, Raw = _far.Read(vessel, ut) };
        }

        /// <summary>COURIER-THREAD handle: map to the wire dict and publish. No game API.</summary>
        internal void HandleOnCourier(object? captured)
        {
            if (captured is not AeroCaptured cap)
            {
                return;
            }
            var payload = AeroCapture.Build(cap.Raw);
            AeroFieldBudget.Record(payload?.Count ?? 0, cap.Ut);
            _state?.Publish(payload, cap.Ut);
        }

        /// <summary>
        /// Health, and which Ferram. The version caveat on
        /// <see cref="ReadAgainstVersion"/> is why these rows are load-bearing
        /// rather than decorative: every reading hangs off one struct's field
        /// names, so an operator seeing an empty aerodynamic panel needs to be
        /// able to say which build the mod resolved against.
        /// </summary>
        public UplinkHealth Health()
        {
            var facts = new List<UplinkHealthFact>
            {
                new UplinkHealthFact("FAR assembly", _far.AssemblyIdentity),
                new UplinkHealthFact("FlightGUI", _far.IsAvailable ? "resolved" : "type or members not found"),
                new UplinkHealthFact("airspeed", _far.AirspeedAvailable ? "resolved" : "IAS/EAS not found"),
                new UplinkHealthFact("voxelisation", _far.VoxelizationAvailable ? "resolved" : "qualifier not found"),
                new UplinkHealthFact("read against", ReadAgainstVersion),
                new UplinkHealthFact("editor simulator", _editor.IsAvailable ? "resolved" : "type or members not found"),
                new UplinkHealthFact("flight predictor", _flightSim.IsAvailable ? "resolved" : "type or members not found"),
            };
            if (_flight != null)
            {
                facts.Add(new UplinkHealthFact("flight tables", _flight.State));
                if (!double.IsNaN(_flight.LastBuildSeconds))
                {
                    facts.Add(new UplinkHealthFact(
                        "last flight table build",
                        _flight.LastBuildSeconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)
                            + " s, worst hold-out error "
                            + (_flight.LastHoldOutError * 100).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " %"));
                }
            }
            if (_tables != null)
            {
                facts.Add(new UplinkHealthFact("editor tables", _tables.State));
                if (!double.IsNaN(_tables.LastBuildSeconds))
                {
                    facts.Add(new UplinkHealthFact(
                        "last table build",
                        _tables.LastBuildSeconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)
                            + " s, " + _tables.LastConfigurations + " configurations, worst hold-out error "
                            + (_tables.LastHoldOutError * 100).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " %"));
                }
            }

            if (!_far.IsAvailable)
            {
                return new UplinkHealth(UplinkHealthState.Unavailable, "Ferram Aerospace Research not loaded", facts);
            }
            if (!_far.AirspeedAvailable || !_far.VoxelizationAvailable || !_editor.IsAvailable || !_flightSim.IsAvailable)
            {
                // Degraded rather than Unavailable: the aerodynamic state still
                // reaches the operator, and naming which part of it does not is
                // more useful than reporting the whole Uplink dark.
                return new UplinkHealth(
                    UplinkHealthState.Degraded,
                    "FAR is loaded but part of its surface has moved: some readings will be absent",
                    facts);
            }
            return new UplinkHealth(UplinkHealthState.Healthy, null, facts);
        }

        private sealed class AeroCaptured
        {
            public double Ut;
            public AeroRaw? Raw;
        }
    }
}
