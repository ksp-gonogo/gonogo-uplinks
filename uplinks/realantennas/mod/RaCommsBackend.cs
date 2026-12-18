using System;
using System.Collections.Generic;
using CommNet;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The RealAntennas <see cref="ICommsBackend"/>: the higher-priority
    /// backend elected for the exclusive <c>"comms"</c> capability when RA is
    /// loaded (comms-uplink-design.md §2.2). Connectivity/strength/control-state
    /// and hop geometry come from the same stock CommNet graph CommNet uses
    /// (§4.3: <c>RACommLink : CommNet.CommLink</c>, <c>RACommNode : CommNet.CommNode</c>,
    /// so <c>precisePosition</c>/<c>ControlPath</c> are stock reads under either
    /// backend): no RA reflection is needed for those. The one RA-specific
    /// enrichment here is the per-hop <c>Extensions["realantennas"]</c> bag (band,
    /// tech level, modulation, reverse rate, ...), read via
    /// <see cref="RaReflection"/> off the live RACommLink. The forward band rate is
    /// no longer set on the hop: it rides this Uplink's own
    /// <c>realantennas.hopRates</c> channel instead, keyed by the same
    /// <see cref="NodeId"/>s these hops carry.
    ///
    /// <para>Main-thread only (live KSP reads), called from the RA uplink's
    /// capture-on-main sampler.</para>
    /// </summary>
    public sealed class RaCommsBackend : CommsBackendBase, ICommsContactModel, ICommsPathStrength, ICommsRetargetBackend, ILinkStrengthRestorer, ILinkModelRestorer, ICommsGroundStations
    {
        public const string Id = "realantennas";

        private readonly RaReflection _ra;
        private readonly Kernel? _kernel;
        private readonly RaRetargetRegister? _retargets;
        private readonly Func<RaDishTurner?>? _turner;

        /// <summary>
        /// Every node's antennas as the last capture read them, by plan id, for the
        /// retarget model to answer questions about a peer. Written on the main
        /// thread during a capture and read by the planner after it, so it is a
        /// concurrent map; a value is replaced whole and never edited.
        /// </summary>
        private readonly System.Collections.Concurrent.ConcurrentDictionary<string, IReadOnlyList<RaPlannedAntenna>> _rosterAntennas =
            new System.Collections.Concurrent.ConcurrentDictionary<string, IReadOnlyList<RaPlannedAntenna>>(StringComparer.Ordinal);

        private readonly System.Collections.Concurrent.ConcurrentDictionary<string, RaLinkSide> _rosterSides =
            new System.Collections.Concurrent.ConcurrentDictionary<string, RaLinkSide>(StringComparer.Ordinal);

        /// <summary>Each node's antennas, read again only when RealAntennas has changed one.</summary>
        private readonly RaPlannedAntennas _planned;

        /// <summary>
        /// Each pair's reach from its antennas alone, by the two lists it was
        /// worked from. A list is replaced whenever its node changes, so an entry
        /// can never answer for antennas other than the ones it was made of, and
        /// the whole map is dropped at the next full read so it holds no list
        /// longer than that.
        /// </summary>
        private readonly Dictionary<(List<RaPlannedAntenna>, List<RaPlannedAntenna>), ICommsReachModel> _reach =
            new Dictionary<(List<RaPlannedAntenna>, List<RaPlannedAntenna>), ICommsReachModel>();
        private long _reachReads;

        /// <summary>What is read of the game once per frame and shared by every ask in it: who owns each node, and which nodes hold charge.</summary>
        private readonly Dictionary<CommNode, Vessel> _owners = new Dictionary<CommNode, Vessel>();
        private readonly Dictionary<CommNode, bool?> _charge = new Dictionary<CommNode, bool?>();
        private long _factsAt = long.MinValue;

        /// <summary>The bodies read at one instant, shared by every model made at it. Nothing that holds the list changes it.</summary>
        private List<RaOccluder>? _occludersAt;
        private double _occludersUt = double.NaN;

        /// <param name="kernel">
        /// Core's capability registry, for the <c>activeVessel</c> resolution
        /// described on <see cref="ScopedVessel"/>. Optional, and null resolves
        /// no vessel at all: this backend then reports a link it could not see,
        /// which is the honest degradation, rather than the wrong craft's.
        /// </param>
        /// <param name="retargets">The loans and opt-outs of dish turning. Null where this backend turns none.</param>
        /// <param name="turner">The game-touching half of a dish turn, resolved when asked so it can be built after the backend.</param>
        internal RaCommsBackend(RaReflection ra, Kernel? kernel, RaRetargetRegister? retargets, Func<RaDishTurner?>? turner)
        {
            _ra = ra;
            _kernel = kernel;
            _retargets = retargets;
            _turner = turner;
            _planned = new RaPlannedAntennas(
                ra,
                new NodeFacts(this),
                (key, antennas) => _rosterAntennas[key] = antennas,
                (key, node) => _rosterSides[key] = SideOf(node as CommNode));
        }

        public RaCommsBackend(RaReflection ra, Kernel? kernel = null)
            : this(ra, kernel, null, null)
        {
        }

        public override string ProviderId => Id;

        private RaGroundStations? _stations;

        /// <summary>
        /// Every ground station with its place on its body, each carrying its
        /// tech level and antenna count in the <c>"realantennas"</c> extension bag.
        /// Main thread only.
        /// </summary>
        public IReadOnlyList<CommsGroundStation> GroundStations() =>
            (_stations ??= new RaGroundStations(_ra)).Read();

        /// <summary>
        /// The craft this backend answers for, from core's <c>activeVessel</c>
        /// capability rather than from KSP.
        ///
        /// <para>KSP's answer during an EVA is the kerbal, whose
        /// <c>connection</c> is the suit's: no antenna, a control path that is
        /// not the ship's, and a signal strength that has nothing to do with the
        /// craft the operator is watching. Queried per call, as
        /// <see cref="IActiveVessel"/> requires: the answer changes on a vessel
        /// switch, a dock, an undock, and on both ends of an EVA.</para>
        /// </summary>
        private Vessel? ScopedVessel() => _kernel.ReportedVessel() as Vessel;

        private CommNetVessel? Connection() => ScopedVessel()?.connection;

        // ── What CommsBackendBase cannot read for itself ────────────────────

        /// <summary>
        /// The craft this backend answers for. Same question the stock backend
        /// answers, reached by a different route: core's <c>activeVessel</c>
        /// capability through the kernel, since an Uplink has no
        /// <c>ActiveVesselScope</c> to read. Both resolve to
        /// <c>KspActiveVessel</c>, so they agree.
        /// </summary>
        protected override CommsSubject Subject()
        {
            var vessel = ScopedVessel();
            return vessel == null
                ? CommsSubject.None
                : new CommsSubject(vessel.id.ToString());
        }

        /// <summary>
        /// The three live readings off the link.
        ///
        /// <para>All three are stock reads even here, and deliberately so:
        /// <c>RACommNetVessel</c> sets <c>IsConnected</c> from RA's own gates
        /// (canComm, an explicit electric-charge <c>powered</c> flag, occlusion,
        /// and a positive data rate both ways) and <c>FindClosestWhere</c>'s
        /// <c>minRelayTL</c>, and it overrides neither <c>GetControlLevel</c> nor
        /// <c>UpdateControlState</c>. So the determination differs wildly and the
        /// reported value is the same stock accessor, which is exactly the case
        /// for reading it through the shared half rather than reimplementing
        /// it.</para>
        ///
        /// <para>The strength is the one reading that means something different
        /// here: RA fills it with a rate-ladder headroom fraction, stock with a
        /// range fraction. It is declared as
        /// <see cref="SignalQuantity.DataRateHeadroom"/> so a client does not
        /// compare it with a stock figure.</para>
        /// </summary>
        protected override CommsLinkState? LinkState()
        {
            var conn = Connection();
            if (conn == null)
            {
                return null;
            }
            return new CommsLinkState(conn.IsConnected, GradeOf(conn.GetControlLevel()), conn.SignalStrength,
                SignalQuantity.DataRateHeadroom);
        }

        /// <summary>
        /// The control path as KSP-free link views. Stock reads throughout,
        /// because <c>RACommLink : CommNet.CommLink</c> and
        /// <c>RACommNode : CommNet.CommNode</c>: the objects RA solves over are
        /// stock's, so <c>ControlPath</c> and <c>precisePosition</c> need no RA
        /// reflection at all. Any vessel's path, loaded or not, since CommNet
        /// solves every vessel's route, not only the scoped one's.
        /// </summary>
        protected override IReadOnlyList<CommsLinkView>? ControlPath(object? vessel)
        {
            var path = (vessel as Vessel)?.connection?.ControlPath;
            if (path == null)
            {
                return null;
            }

            var links = new List<CommsLinkView>();
            foreach (var link in path)
            {
                if (link?.a == null || link.b == null)
                {
                    continue;
                }
                links.Add(new CommsLinkView(View(link.a), View(link.b), link));
            }
            return links;
        }

        /// <summary>
        /// The one genuinely RA-specific thing on a hop: the per-hop extras
        /// (band, tech level, modulation, encoder, required Eb/N0, beamwidth, EC
        /// draw, reverse rate) under this provider's own namespace, typed
        /// client-side by <c>RealAntennasHopExt</c>. The forward band rate is
        /// deliberately absent: it rides this Uplink's own
        /// <c>realantennas.hopRates</c> channel, keyed by the same
        /// <see cref="NodeId"/>s these hops carry.
        ///
        /// <para>Read back off <see cref="CommsLinkView.Handle"/>, which is
        /// what that handle is for: a link-level fact has no home on either
        /// node, so the view carries the link itself. Main-thread only, on the
        /// capture that produced the view.</para>
        /// </summary>
        protected override Dictionary<string, object?>? HopExtensions(CommsLinkView link)
            => link.Handle is CommLink raLink
                ? RaHopExtensions.ForHop(_ra, raLink, ReferenceEquals(raLink.a, link.A.Handle?.As<CommNode>()))
                : null;

        /// <summary>
        /// Stock's <c>Vessel.ControlLevel</c> in the contract's vocabulary; the
        /// collapse to the three states the wire carries happens once, in
        /// <see cref="CommsBackendBase"/>.
        /// </summary>
        private static CommsControlGrade GradeOf(Vessel.ControlLevel level) => level switch
        {
            Vessel.ControlLevel.FULL => CommsControlGrade.Full,
            Vessel.ControlLevel.PARTIAL_MANNED => CommsControlGrade.PartialManned,
            Vessel.ControlLevel.PARTIAL_UNMANNED => CommsControlGrade.PartialUnmanned,
            _ => CommsControlGrade.None,
        };

        /// <summary>One node as the base's view of it, positions converted into the contract's own vector.</summary>
        private static CommsNodeView View(CommNode node)
        {
            var p = node.precisePosition;
            return new CommsNodeView(
                CommsNodeHandle.Of(node),
                NodeId(node),
                NodeDisplayName(node),
                node.isHome,
                node.isControlSource,
                new Sitrep.Contract.Vector3d(p.x, p.y, p.z));
        }

        /// <summary>
        /// RA's own route between two nodes (see <see cref="RaRouting"/> for why
        /// that is a different question from stock's, and what it costs to get
        /// wrong).
        /// </summary>
        public override IReadOnlyList<CommsRouteHop>? RouteBetween(CommsNodeHandle? from, CommsNodeHandle? to)
            => RaRouting.Between(
                from?.As<CommNode>(),
                to?.As<CommNode>(),
                link => (_ra.ForwardDataRate(link), _ra.ReverseDataRate(link)));

        /// <summary>
        /// RA's own reach rule between two nodes (see <see cref="RaReach"/> for
        /// why stock's rule silently reports zero reach for every craft on an RA
        /// install, which is what asking the seam instead of core fixes).
        /// </summary>
        public override ICommsReachModel ReachModel(CommsNodeHandle? from, CommsNodeHandle? to)
        {
            try
            {
                var fromNode = from?.As<CommNode>();
                var toNode = to?.As<CommNode>();
                return RaReach.WithPower(BudgetReach(fromNode, toNode), HasCharge(fromNode), HasCharge(toNode));
            }
            catch (Exception)
            {
                return CommsReachModels.Unknown;
            }
        }

        private ICommsReachModel BudgetReach(CommNode? fromNode, CommNode? toNode)
        {
            var from = Planned(fromNode);
            var to = Planned(toNode);
            if (from == null || to == null)
            {
                return CommsReachModels.Unknown;
            }
            if (_planned.Reads != _reachReads)
            {
                _reach.Clear();
                _reachReads = _planned.Reads;
            }
            if (!_reach.TryGetValue((from, to), out var reach))
            {
                reach = RaReach.BudgetReach(from, to, StationPlanet(fromNode), StationPlanet(toNode));
                _reach[(from, to)] = reach;
            }
            return reach;
        }

        /// <summary>
        /// The planet under a ground station node, centred on the origin, or null for a
        /// craft. A planet that cannot be read is given no temperature, which leaves the
        /// station the air alone.
        /// </summary>
        private RaOccluderFacts? StationPlanet(CommNode? node)
        {
            if (node == null || !node.isHome)
            {
                return null;
            }
            var index = RaGroundStations.BodyIndexOf(node);
            var body = index == null ? null : FlightGlobals.Bodies?[index.Value];
            var temperature = body == null ? null : _ra.BodyBaseTemperature(body);
            return new RaOccluderFacts(new RaD3(0, 0, 0), (float)(body?.Radius ?? 0.0), (float)(temperature ?? 0.0), false);
        }

        /// <summary>The frame, which is the finest step the game changes in: two asks in one frame are answered from one read.</summary>
        private long Now()
        {
            var frame = (long)UnityEngine.Time.frameCount;
            if (frame != _factsAt)
            {
                _factsAt = frame;
                _owners.Clear();
                _charge.Clear();
                var vessels = FlightGlobals.Vessels;
                if (vessels != null)
                {
                    foreach (var candidate in vessels)
                    {
                        var conn = candidate?.connection;
                        var comm = conn != null ? conn.Comm : null;
                        // The first vessel that holds a node owns it, as a walk of the list would find.
                        if (comm != null && !_owners.ContainsKey(comm))
                        {
                            _owners[comm] = candidate!;
                        }
                    }
                }
            }
            return frame;
        }

        private Vessel? OwnerOf(CommNode node)
        {
            Now();
            return _owners.TryGetValue(node, out var vessel) ? vessel : null;
        }

        private bool? HasCharge(CommNode? node)
        {
            if (node == null)
            {
                return _ra.NodeHasCharge(null);
            }
            Now();
            if (!_charge.TryGetValue(node, out var charge))
            {
                charge = _ra.NodeHasCharge(node);
                _charge[node] = charge;
            }
            return charge;
        }

        /// <summary>The game's half of the antenna read.</summary>
        private sealed class NodeFacts : IRaNodeFacts
        {
            private readonly RaCommsBackend _backend;

            public NodeFacts(RaCommsBackend backend)
            {
                _backend = backend;
            }

            public string? VesselNodeId(object node) =>
                node is CommNode comm && _backend.OwnerOf(comm) is Vessel vessel ? "vessel:" + vessel.id : null;

            public string? GroundKey(object node) =>
                node is CommNode comm && comm.isHome ? "ground:" + NodeId(comm) : null;

            public (uint Part, int Ordinal)?[] PartIds(object node, IReadOnlyList<object> antennas) =>
                RaPartIds.Of(_backend._ra, node is CommNode comm ? _backend.OwnerOf(comm) : null, antennas);

            public int? GroundBodyIndex(object node)
            {
                if (!(node is CommNode comm) || !comm.isHome)
                {
                    return null;
                }
                return RaGroundStations.BodyIndexOf(comm);
            }

            public (int Index, double RadiusMeters)? Body(string? name)
            {
                var body = FlightGlobals.Bodies?.Find(b => b != null && b.bodyName == name);
                return body == null ? ((int, double)?)null : (FlightGlobals.Bodies!.IndexOf(body), body.Radius);
            }
        }

        /// <summary>
        /// The pair's link as RA would close it, from every antenna's figures and
        /// aim as they stand now, with RealAntennas' relay gate. Null when either end
        /// has no antennas RA can read. A dish aimed somewhere the plan cannot place
        /// (a point on a surface, an azimuth and elevation, an orbit-relative
        /// direction) takes no part in a pairing.
        /// </summary>
        public IContactLinkModel? LinkModel(CommsNodeHandle? from, CommsNodeHandle? to, double ut)
        {
            var fromNode = from?.As<CommNode>();
            var toNode = to?.As<CommNode>();
            // The plan leaves the pair to the reach rule, which says no reach and why, rather than model a link nothing powers.
            if (RaReach.AnEndIsUnpowered(HasCharge(fromNode), HasCharge(toNode)))
            {
                return null;
            }
            var fromAntennas = Planned(fromNode);
            var toAntennas = Planned(toNode);
            return fromAntennas == null || toAntennas == null || fromAntennas.Count == 0 || toAntennas.Count == 0
                ? null
                : new RaLiveLinkModel(
                    fromAntennas, toAntennas, SideOf(fromNode), SideOf(toNode), _ra.MinRelayTechLevel() ?? 0, Occluders(ut), BodyRadiusOf);
        }

        /// <summary>
        /// The whole input of RealAntennas' link model as <c>realantennas.commsModel</c> carries it:
        /// every craft's antennas, read afresh only where RealAntennas changed one, beside the
        /// stations given, every body, and the relay minimum. Main thread.
        /// </summary>
        internal Dictionary<string, object?> CommsModelPayload(IReadOnlyList<RaModelNode> stations, double ut)
        {
            var nodes = new List<RaModelNode>(stations);
            var vessels = FlightGlobals.Vessels;
            if (vessels != null)
            {
                foreach (var vessel in vessels)
                {
                    var node = vessel?.connection?.Comm;
                    var read = node == null ? null : _planned.Of(node, Now());
                    if (read?.NodeId == null)
                    {
                        continue;
                    }
                    nodes.Add(new RaModelNode
                    {
                        Id = read.NodeId,
                        BodyIndex = SideOf(node).BodyIndex,
                        IsGroundStation = false,
                        Antennas = read.Planned,
                    });
                }
            }
            if (HighLogic.LoadedSceneIsEditor)
            {
                nodes.AddRange(SavedCraftNodes());
            }
            return RaCommsModelWire.Payload(nodes, Occluders(ut), _ra.MinRelayTechLevel());
        }

        private object? _savedCraftOf;
        private int _savedCraftCount = -1;
        private List<RaModelNode> _savedCraft = new List<RaModelNode>();

        /// <summary>
        /// The save's other craft as the link model reads them in the vehicle editor,
        /// where the game builds none of them: each craft that stores charge, with
        /// the stored antennas RealAntennas would give it while it is not loaded,
        /// rebuilt by RealAntennas' own loader. Read once for a save's stored craft
        /// and kept, since nothing flies in the editor. Main thread.
        /// </summary>
        private List<RaModelNode> SavedCraftNodes()
        {
            var state = HighLogic.CurrentGame?.flightState;
            var saved = state?.protoVessels;
            if (saved == null)
            {
                return new List<RaModelNode>();
            }
            if (ReferenceEquals(_savedCraftOf, state) && _savedCraftCount == saved.Count)
            {
                return _savedCraft;
            }
            var nodes = new List<RaModelNode>();
            foreach (var craft in saved)
            {
                var node = SavedCraftNode(craft);
                if (node != null)
                {
                    nodes.Add(node);
                }
            }
            _savedCraftOf = state;
            _savedCraftCount = saved.Count;
            _savedCraft = nodes;
            return nodes;
        }

        /// <summary>One saved craft's node, or null for a craft with no antenna RealAntennas would link through, or with no charge.</summary>
        private RaModelNode? SavedCraftNode(ProtoVessel? craft)
        {
            if (craft?.protoPartSnapshots == null)
            {
                return null;
            }
            var charge = new List<double>();
            var antennas = new List<RaPlannedAntenna>();
            foreach (var part in craft.protoPartSnapshots)
            {
                if (part == null)
                {
                    continue;
                }
                foreach (var resource in part.resources)
                {
                    if (resource != null && resource.resourceName == "ElectricCharge")
                    {
                        charge.Add(resource.amount);
                    }
                }
                var deployable = part.FindModule(RaSavedCraft.DeployableModule);
                var deployState = deployable?.moduleValues?.GetValue("deployState");
                foreach (var module in part.modules)
                {
                    if (module == null || module.moduleName != RaSavedCraft.AntennaModule || module.moduleValues == null)
                    {
                        continue;
                    }
                    var transmitter = TransmitterOf(part.partInfo?.partPrefab);
                    if (!RaSavedCraft.Carries(
                            module.moduleValues.GetValue("Condition"),
                            transmitter != null && transmitter.CanCommUnloaded(module),
                            deployable != null,
                            deployState))
                    {
                        continue;
                    }
                    var id = antennas.Count.ToString();
                    var antenna = _ra.SavedAntenna(part.partInfo?.title, module.moduleValues);
                    if (antenna == null)
                    {
                        // An antenna that cannot be rebuilt is listed with no figures, so a link through it is not known and never taken as down.
                        antennas.Add(new RaPlannedAntenna { Id = id, Aim = RaAimKind.Unplaced });
                        continue;
                    }
                    var one = RaAntennaFigures.Of(_ra, antenna, id);
                    _planned.Aim(_ra.Target(antenna), one);
                    // In flight RealAntennas gives a dish with no stored aim one of its own, which the editor cannot work out.
                    if (one.Steerable && one.Aim == RaAimKind.Untargeted)
                    {
                        one.Aim = RaAimKind.Unplaced;
                    }
                    antennas.Add(one);
                }
            }
            if (antennas.Count == 0 || !RaSavedCraft.HasCharge(charge))
            {
                return null;
            }
            var bodies = FlightGlobals.Bodies;
            var index = craft.orbitSnapShot == null ? -1 : craft.orbitSnapShot.ReferenceBodyIndex;
            return new RaModelNode
            {
                Id = "vessel:" + craft.vesselID,
                BodyIndex = bodies != null && index >= 0 && index < bodies.Count ? index : (int?)null,
                IsGroundStation = false,
                Antennas = antennas,
            };
        }

        /// <summary>The part's RealAntennas antenna module as the stock transmitter it is, or null for a part with none.</summary>
        private static ModuleDataTransmitter? TransmitterOf(Part? prefab)
        {
            if (prefab?.Modules == null)
            {
                return null;
            }
            foreach (var module in prefab.Modules)
            {
                if (module is ModuleDataTransmitter transmitter && module.GetType().Name == RaSavedCraft.AntennaModule)
                {
                    return transmitter;
                }
            }
            return null;
        }

        /// <summary>Who a link's end is: a craft by its plan id and the body it orbits, a station by the body it stands on.</summary>
        private RaLinkSide SideOf(CommNode? node)
        {
            var bodies = FlightGlobals.Bodies;
            var vessel = node == null ? null : OwnerOf(node) as Vessel;
            var side = new RaLinkSide { IsHome = node?.isHome == true };
            if (vessel != null)
            {
                side.NodeId = "vessel:" + vessel.id;
                var index = bodies?.IndexOf(vessel.mainBody) ?? -1;
                side.BodyIndex = index >= 0 ? index : (int?)null;
            }
            else if (side.IsHome && node != null)
            {
                side.BodyIndex = RaGroundStations.BodyIndexOf(node);
            }
            return side;
        }

        /// <summary>A body's radius in metres by its index, or null for one the game does not list.</summary>
        private static double? BodyRadiusOf(int index)
        {
            var bodies = FlightGlobals.Bodies;
            return bodies != null && index >= 0 && index < bodies.Count && bodies[index] != null ? bodies[index].Radius : (double?)null;
        }

        /// <summary>
        /// What RealAntennas reads of a body to give it a temperature: the body's own
        /// albedo and core temperature offset, whether it has air and the air's
        /// temperature one metre up, the Sun's luminosity RealAntennas holds, and the
        /// game's Stefan-Boltzmann constant. Null where RealAntennas' luminosity cannot be
        /// read, which leaves the body with the temperature it was captured at.
        /// </summary>
        private RaBodyThermal? ThermalOf(CelestialBody body)
        {
            var luminosity = _ra.SolarLuminosity();
            if (luminosity == null)
            {
                return null;
            }
            return new RaBodyThermal
            {
                IsSun = body.isStar,
                HasAtmosphere = body.atmosphere,
                AtmosphereTemperature = body.GetTemperature(1.0),
                Albedo = body.albedo,
                CoreTemperatureOffset = body.coreTemperatureOffset,
                SolarLuminosity = luminosity.Value,
                StefanBoltzmann = PhysicsGlobals.StefanBoltzmanConstant,
            };
        }

        /// <summary>Every body, with the temperature RealAntennas gives it, for the noise a dish picks up from one in its beam.</summary>
        private List<RaOccluder> Occluders(double ut)
        {
            /*
             * One capture asks for a link model for every pair of nodes and a retarget
             * model for every craft, all at the same instant, and each wants this list.
             * Read once for the instant, it is one call into RealAntennas for each body
             * and not one for each body of each pair.
             */
            if (_occludersAt != null && ut == _occludersUt)
            {
                return _occludersAt;
            }
            var occluders = new List<RaOccluder>();
            _occludersAt = occluders;
            _occludersUt = ut;
            var bodies = FlightGlobals.Bodies;
            if (bodies == null)
            {
                return occluders;
            }
            for (var i = 0; i < bodies.Count; i++)
            {
                var temperature = bodies[i] == null ? null : _ra.BodyBaseTemperature(bodies[i]);
                if (temperature != null)
                {
                    occluders.Add(new RaOccluder
                    {
                        BodyIndex = i,
                        RadiusMeters = bodies[i].Radius,
                        TemperatureKelvin = temperature.Value,
                        IsStar = bodies[i].isStar,
                        Thermal = ThermalOf(bodies[i]),
                    });
                }
            }
            return occluders;
        }

        /// <summary>
        /// What a link between two nodes is worth at a separation, from both
        /// ends' antennas as they stand now: RealAntennas' own rate-ladder
        /// strength (<see cref="RaLiveLinkStrength"/>), worked from RealAntennas' own
        /// link computation with both ends placed. Null when either end has no antenna
        /// to read.
        /// </summary>
        public IContactLinkStrength? LinkStrength(CommsNodeHandle? from, CommsNodeHandle? to, double ut)
        {
            var fromAntennas = Planned(from?.As<CommNode>());
            var toAntennas = Planned(to?.As<CommNode>());
            return fromAntennas == null || toAntennas == null || fromAntennas.Count == 0 || toAntennas.Count == 0
                ? null
                : new RaLiveLinkStrength(
                    fromAntennas,
                    toAntennas,
                    SideOf(from?.As<CommNode>()),
                    SideOf(to?.As<CommNode>()),
                    _ra.MinRelayTechLevel() ?? 0,
                    Occluders(ut),
                    BodyRadiusOf);
        }

        /// <summary>The least of the hops: a path carries the rate of its slowest link.</summary>
        public double Combine(IReadOnlyList<double> hopStrengths) => RaLiveLinkStrength.Weakest(hopStrengths);

        public IContactLinkStrength? RestoreLinkStrength(string modelId, IReadOnlyDictionary<string, object?> data) =>
            RaLiveLinkStrength.From(modelId, data, BodyRadiusOf);

        public IContactLinkModel? RestoreLinkModel(string modelId, IReadOnlyDictionary<string, object?> data) =>
            RaLiveLinkModel.From(modelId, data, BodyRadiusOf);

        private List<RaPlannedAntenna>? Planned(CommNode? commNode) => _planned.Of(commNode, Now())?.Planned;

        // ── Turning an idle dish ──────────────────────────────────────────

        /// <summary>
        /// What turning this node's dishes could do, from its antennas as they stand
        /// now. A model is returned for every RealAntennas node, a craft with no
        /// steered dish included, since a node that can only receive is still the
        /// peer another node's dish is turned to.
        /// </summary>
        public IRetargetModel? RetargetModel(CommsNodeHandle? node, double ut)
        {
            var read = _planned.Of(node?.As<CommNode>(), Now());
            if (read == null || read.NodeId == null || _retargets == null)
            {
                return null;
            }
            return new RaRetargetModel(
                read.NodeId,
                read.Planned,
                id => _rosterAntennas.TryGetValue(id, out var antennas) ? antennas : null,
                id => AutoRetargetAllowed(id),
                occluders: Occluders(ut),
                side: SideOf(node?.As<CommNode>()),
                sideOf: id => _rosterSides.TryGetValue(id, out var peerSide) ? peerSide : null,
                bodyRadius: BodyRadiusOf,
                minRelayTechLevel: _ra.MinRelayTechLevel() ?? 0);
        }

        public bool AutoRetargetAllowed(string nodeId) =>
            _retargets != null && RaDishIds.VesselGuid(nodeId) is string guid && _retargets.Allowed(guid);

        /// <summary>
        /// Whether the peer could receive what a node sent it, from the antennas the
        /// last capture read: a peer with an omni can, one that is a ground station can,
        /// and a peer whose antennas are all dishes can only when one is aimed at the
        /// node. A peer nothing was read of is taken to receive.
        /// </summary>
        public bool PeerCanReceive(string peerId, string nodeId, double ut)
        {
            if (!_rosterAntennas.TryGetValue(peerId, out var antennas) || antennas.Count == 0)
            {
                return true;
            }
            foreach (var antenna in antennas)
            {
                if (!antenna.Steerable || antenna.Aim == RaAimKind.Untargeted
                    || (antenna.Aim == RaAimKind.Vessel && string.Equals(antenna.AimNodeId, nodeId, StringComparison.Ordinal)))
                {
                    return true;
                }
            }
            return false;
        }

        public string? TurnDish(string nodeId, string dishId, string peerId, double ut)
        {
            var record = _turner?.Invoke()?.Turn(nodeId, dishId, peerId, ut);
            // A turn changes an aim inside the frame, so an ask later in the same frame is not answered from before it.
            _planned.CheckAgain();
            return record;
        }

        public bool RestoreDish(string recordId, double ut)
        {
            var settled = _turner?.Invoke()?.Restore(recordId, ut) ?? true;
            _planned.CheckAgain();
            return settled;
        }

        /// <summary>
        /// RA's occlusion geometry: the bare body radius, no multiplier (see
        /// <see cref="RaOcclusion"/>). Nothing live to read, unlike the stock
        /// backend whose multipliers are a per-save difficulty setting, so this
        /// is a constant.
        /// </summary>
        public override ICommsOcclusionModel OcclusionModel() => RaOcclusion.Model;

        /// <summary>
        /// RA's own grading of the live link (see <see cref="RaDegrade"/> for the
        /// rule, for why it grades the rate ladder rather than the dB margin this
        /// Uplink also publishes, and for why it is not shared with the stock
        /// backend that computes the same expression over a different quantity).
        /// </summary>
        public override ICommsDegradeModel DegradeModel() => RaDegrade.From(LinkState());

        /// <summary>
        /// A node's unique join key, matching CommNetBackend.NodeId (that
        /// backend's own doc comment carries the full rationale): the owning
        /// vessel's persistent id for a vessel node, since two craft can share
        /// a name and merging them into one node loses a link; for a ground
        /// station, which RSS/RA fly a dozen of, its command centre's id
        /// without <c>"ground:"</c> (<see cref="RaStationIds"/>), never its
        /// display name.
        ///
        /// <para>Internal rather than private so this Uplink's
        /// <c>realantennas.hopRates</c> capture keys its per-hop entries by
        /// exactly this derivation, which is what guarantees the client can join
        /// a rate onto the route <c>comms.path</c> already published.</para>
        /// </summary>
        internal static string NodeId(CommNode node)
        {
            if (node == null) return "unknown";
            var vessel = ResolveOwningVessel(node);
            if (vessel != null) return vessel.id.ToString();
            if (node.isHome && RaGroundStations.IdOf(node) is string station) return station;
            if (!string.IsNullOrEmpty(node.name)) return node.name;
            if (!string.IsNullOrEmpty(node.displayName)) return node.displayName;
            return node.isHome ? "home" : "node";
        }

        /// <summary>The human label, independent of the (now unique) id.</summary>
        internal static string NodeDisplayName(CommNode node)
        {
            if (node == null) return "unknown";
            if (!string.IsNullOrEmpty(node.displayName)) return node.displayName;
            if (!string.IsNullOrEmpty(node.name)) return node.name;
            return node.isHome ? "home" : "node";
        }

        /// <summary>
        /// The vessel owning <paramref name="node"/>, recovered by
        /// reference-comparing against every known vessel's own CommNet node:
        /// stock <see cref="CommNode"/> has no vessel back-reference.
        /// </summary>
        private static Vessel? ResolveOwningVessel(CommNode node)
        {
            var vessels = FlightGlobals.Vessels;
            if (vessels == null) return null;
            foreach (var candidate in vessels)
            {
                var conn = candidate?.connection;
                if (conn != null && ReferenceEquals(conn.Comm, node))
                {
                    return candidate;
                }
            }
            return null;
        }

    }
}
