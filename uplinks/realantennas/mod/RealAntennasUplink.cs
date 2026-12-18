using System;
using System.Collections.Generic;
using CommNet;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The GonogoRealAntennasUplink (comms-uplink-design.md §2.2, §4). A
    /// separate (non-bundled) uplink, discovered by the same
    /// <c>[SitrepUplink]</c> assembly scan as every other. It does three things:
    ///
    /// <list type="number">
    /// <item>When RealAntennas is loaded (the <see cref="RaReflection"/> probe,
    /// §4.2), it registers a higher-priority <c>"comms"</c> provider on the
    /// engine Kernel so <see cref="RaCommsBackend"/> wins the exclusive comms
    /// election: geometry/connectivity via stock CommNet, hops enriched with RA
    /// data rate. Registering the provider is the gate (§2.2): absent RA, no
    /// provider is registered and CommNet vanilla stays elected.</item>
    /// <item>It declares + sources the RA-ONLY channels
    /// (<c>comms.dataRate</c>/<c>comms.linkMargin</c>)
    /// in its own manifest, bypassing the election entirely (§2.2). Data rate is
    /// read live off the RACommLink; margin/quality are RE-DERIVED by
    /// <see cref="RaLinkBudget"/> from RA's public antenna props (§4.3), never
    /// reflected off a live field.</item>
    /// <item>When RealAntennas is loaded, it claims the exclusive
    /// <c>"homeCommand"</c> capability with <see cref="RaHomeCommandProvider"/>:
    /// home is the ground station nearest KSP's space centre.</item>
    /// </list>
    ///
    /// <para>No compile-time reference to RA's CC-BY-SA-4.0 assembly, every RA
    /// member is reached by reflection (§4.1/§4.2). Compile surface is
    /// <c>Sitrep.Contract</c> + stock KSP only.</para>
    /// </summary>
    [SitrepUplink("realantennas")]
    public sealed class RealAntennasUplink : ISitrepUplink, IModSettingsSource, IModSettingsWriter
    {
        public const string DataRateTopic = RealAntennasManifest.DataRateTopic;
        public const string LinkMarginTopic = RealAntennasManifest.LinkMarginTopic;
        public const string HopRatesTopic = RealAntennasManifest.HopRatesTopic;
        public const string AvailableTopic = RealAntennasManifest.AvailableTopic;
        public const string AntennasTopic = RealAntennasManifest.AntennasTopic;
        public const string EditorPowerTopic = RealAntennasManifest.EditorPowerTopic;
        public const string EditorFiguresTopic = RealAntennasManifest.EditorFiguresTopic;
        public const string VesselFiguresTopic = RealAntennasManifest.VesselFiguresTopic;
        public const string StationFiguresTopic = RealAntennasManifest.StationFiguresTopic;

        public const string CommsModelTopic = RealAntennasManifest.CommsModelTopic;
        public const string ChainsTopic = RealAntennasManifest.ChainsTopic;
        public const string TargetCommand = RealAntennasManifest.TargetCommand;
        public const string TargetHomeCommand = RealAntennasManifest.TargetHomeCommand;
        public const string TargetChainCommand = RealAntennasManifest.TargetChainCommand;
        public const string RetargetingTopic = RealAntennasManifest.RetargetingTopic;
        public const string FleetTopic = RealAntennasManifest.FleetTopic;
        public const string SetAutoRetargetCommand = RealAntennasManifest.SetAutoRetargetCommand;

        // Fallback link-budget inputs, used only when the live per-link read
        // returns null. RA exposes both per antenna: the receiver noise
        // temperature via RealAntenna.AMWTemp (tech-level driven, TL0 ~27000 K, TL9
        // ~200 K) and the required Eb/N0 via RealAntenna.RequiredCI
        // (= Encoder.RequiredEbN0). CaptureOnMain wires those in below and only
        // falls back to these constants (the pre-wiring display estimates) when a
        // read fails, the existing fail-soft posture.
        private const double DefaultReceiverNoiseTempKelvin = 200.0;
        private const double DefaultRequiredEbN0Db = 2.5;

        private RaReflection? _ra;

        /// <summary>
        /// Core's capability registry, held from <see cref="Register"/> so
        /// <see cref="CaptureOnMain"/> can ask which craft these channels are
        /// about. See <see cref="ScopedVessel"/> for why it is not KSP's answer.
        /// </summary>
        private Kernel? _kernel;

        /// <summary>
        /// The host, held from <see cref="Register"/> for its clock. See
        /// <see cref="UtOf"/>.
        /// </summary>
        private IUplinkHost? _host;

        private IChannelPublisher? _dataRate;
        private IChannelPublisher? _linkMargin;
        private IChannelPublisher? _hopRates;
        private IChannelPublisher? _antennas;
        private IChannelPublisher? _editorPower;
        private IChannelPublisher? _editorFigures;
        private IChannelPublisher? _vesselFigures;
        private IChannelPublisher? _stationFigures;
        private IChannelPublisher? _commsModel;

        /// <summary>The comms backend the factory made, for the link model's input. Null until the election has built one.</summary>
        private RaCommsBackend? _backend;

        private Dictionary<string, object?>? _lastCommsModel;
        private long _commsModelReadAt = long.MinValue;
        private RaGroundStations? _stationRead;
        private IChannelPublisher? _fleet;
        private IChannelPublisher? _chains;
        private IChannelPublisher? _retargeting;

        /// <summary>The dishes on loan and the choices about dish turning, per craft and save-wide: the process's own register, saved with the game.</summary>
        private readonly RaRetargetRegister _retargets = RaChainScenario.Retargets;

        /// <summary>Turns another craft's idle dish and puts it back, built at Register beside targeting.</summary>
        private RaDishTurner? _turner;

        /// <summary>Targeting's reflection + KSP half, built at Register once RA is confirmed present.</summary>
        private RaTargeting? _targeting;

        /// <summary>The fallback-chain walk and its read-back, built at Register beside targeting.</summary>
        private RaChains? _chainWalk;

        public UplinkManifest Manifest { get; } = RealAntennasManifest.Build();

        private RaRetargetModSettings? _modSettings;

        private RaRetargetModSettings ModSettings =>
            _modSettings ??= new RaRetargetModSettings(_retargets, RestoreStoppedLoans);

        public IReadOnlyList<ModSetting> ListModSettings() => ModSettings.ListModSettings();

        public ModSettingValue ReadModSetting(string id) => ModSettings.ReadModSetting(id);

        public CommandResult WriteModSetting(string id, ModSettingValue value) => ModSettings.WriteModSetting(id, value);

        /// <summary>Puts back every dish on loan from a craft that may no longer have one turned.</summary>
        private void RestoreStoppedLoans()
        {
            foreach (var loan in new List<RaRetargetRegister.Borrow>(_retargets.Open))
            {
                if (!_retargets.Allowed(loan.VesselId))
                {
                    _turner?.Restore(loan.Id, UtOf(null));
                }
            }
        }

        /// <summary>Mandatory health self-report (see <see cref="ISitrepUplink.Health"/>), as
        /// <see cref="RaHealth.Of"/> answers it for the RealAntennas this Uplink found at Register.</summary>
        public UplinkHealth Health() =>
            RaHealth.Of(_ra != null && _ra.IsAvailable, _ra?.HasReceivedPower ?? false);

        public void Register(IUplinkHost host)
        {
            _kernel = host.Kernel;
            _host = host;
            _ra = RaReflection.Probe();
            if (_ra == null || !_ra.IsAvailable)
            {
                // RA not installed: go inert. The exclusive comms capability
                // keeps CommNet vanilla; the RA-only channels simply never emit.
                host.SetAvailability(Availability.Unavailable("RealAntennas assembly not loaded"));
                return;
            }

            // Register the RA comms provider directly on the Kernel (Kernel lives
            // in Sitrep.Contract: no engine reference needed). The bundled comms
            // core uplink OWNS the "comms" capability descriptor and declares it
            // in the two-pass discovery's capability pass (see
            // CommsCoreUplink.DeclareCapabilities / IUplinkCapabilityDeclarer),
            // which runs before ANY uplink's Register, so by the time this line
            // executes the capability is guaranteed present regardless of the
            // order the assembly scan discovered RA vs. the comms core. The
            // try/catch is now pure defence-in-depth (a genuinely absent comms
            // core, which cannot happen in a correctly bundled install): a throw
            // is surfaced, not swallowed, and RA still emits its own private
            // channels rather than taking itself down.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = "comms",
                    Id = "realantennas",
                    Priority = 100.0,
                    Factory = _ => _backend = new RaCommsBackend(_ra, host.Kernel, _retargets, () => _turner),
                });
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[RealAntennasUplink] could not register comms provider: " + ex.Message);
            }

            // RealAntennas decides for itself whether a craft with no charge can talk, so Gonogo's own setting would change nothing.
            if (host is ICoreSettingLocks locks)
            {
                locks.Lock(
                    CoreSettings.TelemetryRequiresCharge,
                    true,
                    "RealAntennas already cuts the link of a craft with no charge");
            }

            // Every RA ground station is home for comms, so stock's claimant, which
            // wants exactly one flagged station, names none of them. The capability is
            // declared in the comms core's capability pass, like "comms" above.
            try
            {
                host.Kernel.RegisterProvider(RaHomeCommandProvider.Registration(new RaSpaceCentre().Read));
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[RealAntennasUplink] could not register home-command provider: " + ex.Message);
            }

            // Bare-boolean presence gate: true while RA is loaded. Same shape as
            // any Uplink's <domain>.available, and what the RA client augments'
            // `requires` resolves against.
            host.AddChannelSource(AvailableTopic, _ => _ra != null && _ra.IsAvailable);

            _dataRate = host.Publisher(DataRateTopic);
            _linkMargin = host.Publisher(LinkMarginTopic);
            _hopRates = host.Publisher(HopRatesTopic);
            _antennas = host.Publisher(AntennasTopic);
            _editorPower = host.Publisher(EditorPowerTopic);
            _editorFigures = host.Publisher(EditorFiguresTopic);
            _vesselFigures = host.Publisher(VesselFiguresTopic);
            _stationFigures = host.Publisher(StationFiguresTopic);
            _commsModel = host.Publisher(CommsModelTopic);
            _chains = host.Publisher(ChainsTopic);
            _retargeting = host.Publisher(RetargetingTopic);
            _fleet = host.Publisher(FleetTopic);

            host.AddSampledSource(CaptureOnMain, HandleOnCourier, DataRateTopic, LinkMarginTopic, HopRatesTopic);

            // Its own sampled source rather than a sixth topic on the one above:
            // the antenna walk reads every antenna on the craft and the mode
            // table beside it, and there is no reason to pay for that on a tick
            // where only a data rate was subscribed.
            _targeting = new RaTargeting(_ra, _retargets);
            host.AddSampledSource(CaptureAntennasOnMain, HandleAntennasOnCourier, AntennasTopic);
            host.AddSampledSource(CaptureEditorPowerOnMain, HandleEditorPowerOnCourier, EditorPowerTopic);
            host.AddSampledSource(CaptureEditorFiguresOnMain, HandleFiguresOnCourier, EditorFiguresTopic);
            host.AddSampledSource(CaptureVesselFiguresOnMain, HandleFiguresOnCourier, VesselFiguresTopic);
            host.AddSampledSource(CaptureStationFiguresOnMain, HandleFiguresOnCourier, StationFiguresTopic);
            host.AddSampledSource(CaptureCommsModelOnMain, HandleCommsModelOnCourier, CommsModelTopic);

            // UNGATED, and it must be. This capture's effect is the retargeting,
            // not its return value: the gated overload skips the capture entirely
            // on a tick where nothing is subscribed, so a gated walk would be a
            // fallback that only worked while a client happened to have the chain
            // channel open. That is the failure the gated overload's own doc
            // comment describes, and here it would be total: an operator would
            // believe they had a fallback and the craft would sit dark.
            _turner = new RaDishTurner(_ra, _targeting, _retargets, RaChainScenario.Chains);
            _turner.Watch();
            _chainWalk = new RaChains(_ra, _targeting, RaChainScenario.Chains, _retargets);
            host.AddSampledSource(CaptureChainsOnMain, HandleChainsOnCourier);
            host.AddSampledSource(CaptureRetargetingOnMain, HandleRetargetingOnCourier, RetargetingTopic);
            host.AddSampledSource(CaptureFleetOnMain, HandleFleetOnCourier, FleetTopic);

            host.AddCommandHandler<RealAntennasTargetArgs, CommandResult>(
                TargetCommand, args => _targeting.Target(ScopedVessel(), args));
            host.AddCommandHandler<RealAntennasAntennaArgs, CommandResult>(
                TargetHomeCommand, args => _targeting.TargetHome(ScopedVessel(), args));
            host.AddCommandHandler<RealAntennasTargetChainArgs, CommandResult>(
                TargetChainCommand, args => _chainWalk.SetChain(ScopedVessel(), args));
            host.AddCommandHandler<RealAntennasSetAutoRetargetArgs, CommandResult>(
                SetAutoRetargetCommand, SetAutoRetarget);
        }

        /// <summary>
        /// Main thread: <c>realantennas.vessel.setAutoRetarget</c>. Records whether a
        /// craft may have a dish turned on its own. Opting a craft out while a dish of
        /// it is on loan puts the dish back at once, before the answer is given, so the
        /// operator who turned it off is not left with the dish still on a borrowed aim.
        /// </summary>
        private CommandResult SetAutoRetarget(RealAntennasSetAutoRetargetArgs? args)
        {
            if (args == null || !Guid.TryParse(args.Vessel, out var guid))
            {
                return CommandResult.Fail(CommandErrorCode.Range, "A craft is named by its id, as trackingStation.catalog gives it.");
            }
            var id = guid.ToString();
            var known = false;
            foreach (var vessel in FlightGlobals.Vessels ?? new List<Vessel>())
            {
                if (vessel != null && string.Equals(vessel.id.ToString(), id, StringComparison.OrdinalIgnoreCase))
                {
                    known = true;
                    break;
                }
            }
            if (!known)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound, "No craft with that id is in the game.");
            }
            _retargets.SetAllowed(id, args.Allow);
            if (!args.Allow)
            {
                foreach (var loan in new List<RaRetargetRegister.Borrow>(_retargets.Open))
                {
                    if (string.Equals(loan.VesselId, id, StringComparison.OrdinalIgnoreCase))
                    {
                        _turner?.Restore(loan.Id, UtOf(null));
                    }
                }
            }
            return CommandResult.Ok();
        }

        /// <summary>
        /// Main thread: the <c>realantennas.retargeting</c> value. Every craft that is
        /// opted out, has a dish on loan, or has had one: published whole each time,
        /// because the channel is LossyLatest and a craft whose loan has ended must
        /// leave the wire rather than stay on it.
        /// </summary>
        internal object? CaptureRetargetingOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            var vessels = new Dictionary<string, RealAntennasVesselRetargeting>(StringComparer.OrdinalIgnoreCase);
            RealAntennasVesselRetargeting EntryOf(string id)
            {
                if (!vessels.TryGetValue(id, out var entry))
                {
                    entry = new RealAntennasVesselRetargeting
                    {
                        VesselId = id,
                        Allowed = _retargets.Allowed(id),
                        Meta = new PayloadMeta { Source = "vessel:" + id },
                    };
                    vessels[id] = entry;
                }
                return entry;
            }
            var known = new List<string>();
            foreach (var vessel in FlightGlobals.Vessels ?? new List<Vessel>())
            {
                if (vessel != null)
                {
                    known.Add(vessel.id.ToString());
                }
            }
            foreach (var id in _retargets.NotAllowed(known))
            {
                EntryOf(id);
            }
            foreach (var loan in _retargets.Open)
            {
                EntryOf(loan.VesselId).Borrowed = new RealAntennasBorrowedDish
                {
                    DishId = loan.DishId,
                    PeerId = loan.PeerId,
                    DishName = loan.DishName,
                    SinceUt = loan.TurnedUt,
                    PreviousAim = loan.PreviousLabel,
                };
            }
            foreach (var pair in _retargets.LastEnded)
            {
                EntryOf(pair.Key).Last = new RealAntennasLastBorrow
                {
                    PeerId = pair.Value.PeerId,
                    TurnedUt = pair.Value.TurnedUt,
                    EndedUt = pair.Value.SettledUt,
                    Outcome = pair.Value.Outcome.ToString().ToLowerInvariant(),
                };
            }
            return new RaRetargetingCapture { Ut = ut, Vessels = new List<RealAntennasVesselRetargeting>(vessels.Values) };
        }

        /// <summary>
        /// Main thread: the <c>realantennas.fleet</c> value, one row for every craft
        /// that carries a RealAntennas antenna. A craft whose antennas cannot be read
        /// this tick is left out of the row set rather than shown with made-up
        /// figures, and a read that throws costs that craft's row only.
        /// </summary>
        internal object? CaptureFleetOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null)
            {
                return null;
            }
            var rows = new List<RealAntennasFleetRow>();
            var vessels = FlightGlobals.Vessels;
            if (vessels != null)
            {
                foreach (var vessel in vessels)
                {
                    try
                    {
                        var row = FleetRowOf(vessel);
                        if (row != null)
                        {
                            rows.Add(row);
                        }
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine("[RealAntennasUplink] fleet row read failed: " + ex.Message);
                    }
                }
            }
            return new RaFleetCapture { Ut = UtOf(snapshot), Rows = rows };
        }

        private RealAntennasFleetRow? FleetRowOf(Vessel? vessel)
        {
            var comm = vessel?.connection?.Comm;
            if (vessel == null || comm == null)
            {
                return null;
            }
            var antennas = _ra!.NodeAntennas(comm);
            if (antennas.Count == 0)
            {
                return null;
            }
            var readings = new List<RaFleet.Reading>(antennas.Count);
            foreach (var antenna in antennas)
            {
                readings.Add(new RaFleet.Reading(_ra.BandName(antenna), _ra.Frequency(antenna), _ra.Steerable(antenna)));
            }

            var route = new List<RaFleet.Hop>();
            CommNode near = comm;
            var path = vessel.connection.ControlPath;
            if (path != null)
            {
                foreach (var link in path)
                {
                    if (link?.a == null || link.b == null)
                    {
                        continue;
                    }
                    var nearIsA = ReferenceEquals(link.a, near);
                    route.Add(new RaFleet.Hop(_ra.ForwardDataRate(link), _ra.ReverseDataRate(link), nearIsA));
                    near = nearIsA ? link.b : link.a;
                }
            }

            var id = vessel.id.ToString();
            return new RealAntennasFleetRow
            {
                VesselId = id,
                BestBand = RaFleet.BestBand(readings),
                BitsPerSecToHome = RaFleet.RateToHome(route),
                DishCount = RaFleet.DishCount(readings),
                Meta = new PayloadMeta { Source = "vessel:" + id },
            };
        }

        internal void HandleFleetOnCourier(object? captured)
        {
            if (captured is not RaFleetCapture capture)
            {
                return;
            }
            _fleet?.Publish(RaWire.Fleet(capture.Rows), capture.Ut);
        }

        internal void HandleRetargetingOnCourier(object? captured)
        {
            if (captured is not RaRetargetingCapture capture)
            {
                return;
            }
            _retargeting?.Publish(RaWire.Retargeting(capture.Vessels), capture.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.antennaChains</c>, and the
        /// tick the fallback walk runs on.
        ///
        /// <para>The walk goes first, so the value published beside it describes
        /// the state the craft is now in rather than the one it was in before this
        /// tick moved it. An operator watching a chain advance would otherwise see
        /// every entry one tick late, which on a delayed channel is indistinguishable
        /// from the chain being slow.</para>
        /// </summary>
        internal object? CaptureChainsOnMain(KspSnapshot? snapshot)
        {
            if (_chainWalk == null)
            {
                return null;
            }

            var ut = UtOf(snapshot);
            _turner?.Evaluate(ut);
            _chainWalk.Evaluate(ut);
            return new RaChainCapture
            {
                Ut = ut,
                Chains = _chainWalk.ReadChains(ScopedVessel(), ut),
            };
        }

        /// <summary>
        /// COURIER-THREAD handle for <c>realantennas.antennaChains</c>: the
        /// flattened array. An empty array is published rather than withheld, for
        /// the same reason the antenna list is: the channel is LossyLatest, so
        /// withholding would leave the previous craft's chains on the wire.
        /// </summary>
        internal void HandleChainsOnCourier(object? captured)
        {
            if (captured is not RaChainCapture capture)
            {
                return;
            }
            _chains?.Publish(RaWire.Chains(capture.Chains), capture.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.antennas</c>. The vessel is
        /// resolved once and the whole list is read from it, so no two entries can
        /// describe different craft.
        /// </summary>
        internal object? CaptureAntennasOnMain(KspSnapshot? snapshot)
        {
            if (_targeting == null)
            {
                return null;
            }
            return new RaAntennaCapture
            {
                Ut = UtOf(snapshot),
                Antennas = _targeting.ReadAntennas(ScopedVessel()),
            };
        }

        /// <summary>
        /// COURIER-THREAD handle for <c>realantennas.antennas</c>: the flattened
        /// array. An empty array is published rather than withheld, because the
        /// channel is LossyLatest: withholding it on a craft with no antennas
        /// would leave the previous craft's list standing on the wire.
        /// </summary>
        internal void HandleAntennasOnCourier(object? captured)
        {
            if (captured is not RaAntennaCapture capture)
            {
                return;
            }
            _antennas?.Publish(RaWire.Antennas(capture.Antennas), capture.Ut);
        }

        /// <summary>A captured <c>realantennas.editor.power</c> payload and the game time it was read at.</summary>
        private sealed class EditorPowerCapture
        {
            public double Ut;
            public Dictionary<string, object?> Payload = new Dictionary<string, object?>();
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.editor.power</c>: the antennas
        /// on the craft in the vehicle editor, by the editor's part id, and outside
        /// the editor the payload that withdraws them, because a null does not
        /// replace a reading the channel already holds.
        /// </summary>
        internal object? CaptureEditorPowerOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null)
            {
                return null;
            }
            var ship = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch?.ship : null;
            if (ship == null)
            {
                return new EditorPowerCapture { Ut = UtOf(snapshot), Payload = RaEditorPower.Withdrawn() };
            }

            var modules = new List<KeyValuePair<string, object?>>();
            foreach (var part in ship.parts)
            {
                if (part?.Modules == null)
                {
                    continue;
                }
                var id = part.persistentId.ToString(System.Globalization.CultureInfo.InvariantCulture);
                foreach (var module in part.Modules)
                {
                    modules.Add(new KeyValuePair<string, object?>(id, module));
                }
            }
            return new EditorPowerCapture { Ut = UtOf(snapshot), Payload = RaEditorPower.Build(_ra, modules) };
        }

        /// <summary>A captured antenna figures payload, the Topic it is for and the game time it was read at.</summary>
        private sealed class FiguresCapture
        {
            public string Topic = "";
            public double Ut;
            public Dictionary<string, object?> Payload = new Dictionary<string, object?>();
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.editor.antennaFigures</c>: the link figures of each
        /// antenna on the craft in the vehicle editor, and outside the editor the payload
        /// that withdraws them.
        /// </summary>
        internal object? CaptureEditorFiguresOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null)
            {
                return null;
            }
            var ship = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch?.ship : null;
            if (ship == null)
            {
                return new FiguresCapture { Topic = EditorFiguresTopic, Ut = UtOf(snapshot), Payload = RaPlanWire.Withdrawn() };
            }

            var rows = new List<KeyValuePair<string?, RaPlannedAntenna>>();
            foreach (var part in ship.parts)
            {
                if (part?.Modules == null)
                {
                    continue;
                }
                var id = part.persistentId.ToString(System.Globalization.CultureInfo.InvariantCulture);
                var ordinal = 0;
                foreach (var module in part.Modules)
                {
                    var antenna = _ra.AntennaOfModule(module);
                    if (antenna != null)
                    {
                        rows.Add(new KeyValuePair<string?, RaPlannedAntenna>(id, RaAntennaFigures.Of(_ra, antenna, id + "/" + (ordinal++).ToString(System.Globalization.CultureInfo.InvariantCulture))));
                    }
                }
            }
            return new FiguresCapture { Topic = EditorFiguresTopic, Ut = UtOf(snapshot), Payload = RaPlanWire.Antennas(rows) };
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.vessel.antennaFigures</c>: the link figures of each
        /// antenna on the reported craft, under the ids <c>realantennas.antennas</c> gives them.
        /// </summary>
        internal object? CaptureVesselFiguresOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null || _targeting == null)
            {
                return null;
            }
            var antennas = _targeting.Antennas(ScopedVessel());
            var ids = _targeting.AntennaIds(antennas);
            var rows = new List<KeyValuePair<string?, RaPlannedAntenna>>(antennas.Count);
            for (var i = 0; i < antennas.Count; i++)
            {
                var slash = ids[i].IndexOf('/');
                rows.Add(new KeyValuePair<string?, RaPlannedAntenna>(slash > 0 ? ids[i].Substring(0, slash) : null, RaAntennaFigures.Of(_ra, antennas[i], ids[i])));
            }
            return new FiguresCapture { Topic = VesselFiguresTopic, Ut = UtOf(snapshot), Payload = RaPlanWire.Antennas(rows) };
        }

        /// <summary>MAIN-THREAD capture for <c>realantennas.stations.antennaFigures</c>: every ground station and its antennas' link figures.</summary>
        internal object? CaptureStationFiguresOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null)
            {
                return null;
            }
            return new FiguresCapture
            {
                Topic = StationFiguresTopic,
                Ut = UtOf(snapshot),
                Payload = RaPlanWire.Stations((_stationRead ??= new RaGroundStations(_ra)).Figures()),
            };
        }

        /// <summary>A captured link model input and the game time it was read at.</summary>
        private sealed class CommsModelCapture
        {
            public double Ut;
            public Dictionary<string, object?> Payload = new Dictionary<string, object?>();
        }

        /// <summary>
        /// MAIN-THREAD capture for <c>realantennas.commsModel</c>: every craft's and station's
        /// antennas, every body and the relay minimum, read at most once a second. An unchanged
        /// input keeps the payload the emitter's change gate already sent, so it is not published
        /// again. Null before the election has built the backend or RealAntennas has been read.
        /// </summary>
        internal object? CaptureCommsModelOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null || _backend == null)
            {
                return null;
            }
            var now = System.Diagnostics.Stopwatch.GetTimestamp();
            if (_commsModelReadAt != long.MinValue && now - _commsModelReadAt < System.Diagnostics.Stopwatch.Frequency)
            {
                return null;
            }
            _commsModelReadAt = now;
            var ut = UtOf(snapshot);
            var payload = _backend.CommsModelPayload((_stationRead ??= new RaGroundStations(_ra)).ModelNodes(), ut);
            if (_lastCommsModel != null && RaPayloadSame.Equal(_lastCommsModel, payload))
            {
                return null;
            }
            _lastCommsModel = payload;
            return new CommsModelCapture { Ut = ut, Payload = payload };
        }

        /// <summary>COURIER-THREAD handle for <c>realantennas.commsModel</c>.</summary>
        internal void HandleCommsModelOnCourier(object? captured)
        {
            if (captured is CommsModelCapture capture)
            {
                _commsModel?.Publish(capture.Payload, capture.Ut);
            }
        }

        /// <summary>COURIER-THREAD handle for the three antenna figures Topics: each capture goes to its own.</summary>
        internal void HandleFiguresOnCourier(object? captured)
        {
            if (!(captured is FiguresCapture capture))
            {
                return;
            }
            var publisher = capture.Topic == EditorFiguresTopic ? _editorFigures : capture.Topic == VesselFiguresTopic ? _vesselFigures : _stationFigures;
            publisher?.Publish(capture.Payload, capture.Ut);
        }

        /// <summary>COURIER-THREAD handle for <c>realantennas.editor.power</c>.</summary>
        internal void HandleEditorPowerOnCourier(object? captured)
        {
            if (captured is EditorPowerCapture capture)
            {
                _editorPower?.Publish(capture.Payload, capture.Ut);
            }
        }

        /// <summary>
        /// The craft these channels are about, from core's <c>activeVessel</c>
        /// capability rather than from KSP.
        ///
        /// <para>While a kerbal is outside, KSP's answer is the kerbal: one part,
        /// no antenna, and a <c>connection</c> whose control path is the EVA
        /// suit's. Every RA channel would then describe the suit while
        /// <c>comms.path</c> beside it, which core scopes, describes the ship.
        /// Null when core does not publish the capability, so the channels report
        /// a link they could not see rather than the wrong craft's.</para>
        /// </summary>
        private Vessel? ScopedVessel() => _kernel.ReportedVessel() as Vessel;

        /// <summary>
        /// The instant to stamp a capture with: the snapshot's own, or the live
        /// clock on a tick that carries no snapshot.
        ///
        /// <para>It used to coalesce to <c>0.0</c>, which is year 1 day 1 and
        /// therefore a real instant: a reading stamped with it says it came from
        /// the start of the game rather than from a time nobody measured. A null
        /// <c>_host</c> is a wiring fault rather than a tick without a snapshot,
        /// because a capture cannot run before <see cref="Register"/> sets it, so
        /// this throws rather than substituting an instant of its own.</para>
        /// </summary>
        private double UtOf(KspSnapshot? snapshot) => snapshot?.Ut ?? _host!.NowUt();

        /// <summary>
        /// MAIN-THREAD capture: reads the RA link off the live control path.
        ///
        /// <para>The vessel is resolved once here and threaded through every
        /// helper below. Five separate resolutions on one tick could disagree
        /// with each other across a vessel switch, and would give the hop rates a
        /// different subject from the margin computed beside them.</para>
        /// </summary>
        internal object? CaptureOnMain(KspSnapshot? snapshot)
        {
            if (_ra == null)
            {
                return null;
            }

            var vessel = ScopedVessel();
            var capture = new RaCapture { Ut = UtOf(snapshot), Source = Source(vessel) };

            // Per-hop forward rates for realantennas.hopRates: built from the FULL
            // ControlPath (not just the primary link), keyed by the same node ids
            // comms.path carries so the client can join a rate onto every hop the
            // core schedule renders. Independent of the link-budget block below, so
            // it is computed unconditionally: an empty list on a down link clears
            // any stale rates rather than leaving the last-good ones on the wire.
            capture.HopRates = BuildHopRates(vessel);

            // Authoritative link state comes from CommNet connectivity, NOT from
            // the geometry-only budget below. A geometric margin ignores occlusion
            // and out-of-cone relays, so it can read a healthy positive margin for
            // a link that is actually DOWN (bug: comms.linkMargin reported
            // closesLink:true, 49 dB, while comms.connectivity correctly reported
            // connected:false). Because these channels are LossyLatest, returning
            // null on a down link would leave the last-good positive margin stale
            // on the wire, which is exactly the observed failure. So when the link
            // is not actually connected we PUBLISH a definitive link-down state
            // (closesLink:false, zero throughput) rather than emit nothing.
            var link = PrimaryControlLink(vessel);
            if (!IsConnected(vessel) || link == null)
            {
                capture.LinkMargin = RaLinkDown.LinkMargin(capture.Source);
                capture.DataRate = RaLinkDown.DataRate(capture.Source);
                return capture;
            }

            var fwd = _ra.ForwardDataRate(link);
            var rev = _ra.ReverseDataRate(link);
            // Typed absence over a sentinel: only publish comms.dataRate when
            // BOTH directions read. CommsDataRate's Up/DownBitsPerSec are
            // non-nullable doubles (a per-field null would be a wire-shape change
            // and a contract Major/Minor bump), so a half-read has no way to say
            // "this side is missing" in the payload: filling it with `?? 0.0`
            // gives a false "no throughput" reading indistinguishable from a
            // genuinely idle link. Emitting nothing
            // (payload-level typed absence) when either side is missing is the
            // honest choice: the channel simply reports no value that tick rather
            // than a fabricated zero.
            //
            // Orientation-aware up/down. RA's FwdDataRate is the rate in the link's
            // stored a->b direction, and RA assigns a/b by NODE INDEX, not by
            // vessel-vs-home role (Precompute's MakeLink is called with a=Nodes[x],
            // b=Nodes[y], x<=y). So a fixed "Down = Fwd" is a coin-flip per link,
            // so it is swapped for roughly half of them. RaLinkDirection resolves
            // it the way RA's own MaxDataRateToHome does: Fwd is the downlink
            // (vessel->home) only when link.a is the active vessel's own comm
            // node. Falls back to the Down=Fwd mapping when the vessel node
            // cannot be identified, which is the coin-flip again but only for
            // the cases nothing can resolve.
            if (fwd != null && rev != null)
            {
                var (up, down) = RaLinkDirection.Resolve(ForwardIsDownlink(vessel, link), fwd.Value, rev.Value);
                capture.DataRate = new CommsDataRate
                {
                    UpBitsPerSec = up,
                    DownBitsPerSec = down,
                    Meta = new PayloadMeta { Source = capture.Source },
                };
            }

            // Re-derive margin/quality from RA's public antenna props (§4.3).
            // RealAntennas carries a link only while both directions close, so the margin
            // is the weaker direction's.
            var bodies = link.a != null && link.b != null ? NoiseBodies() : null;
            if (bodies != null)
            {
                double? forward = DirectionMarginDb(_ra.ForwardTxAntenna(link), _ra.ForwardRxAntenna(link), link.a!, link.b!, bodies);
                double? reverse = DirectionMarginDb(_ra.ReverseTxAntenna(link), _ra.ReverseRxAntenna(link), link.b!, link.a!, bodies);
                double margin = forward != null && reverse != null ? Math.Min(forward.Value, reverse.Value) : double.NaN;

                // Typed absence over a non-finite sentinel: LinkMarginDb
                // returns double.NegativeInfinity for a non-positive symbol
                // rate (and NaN is possible from degenerate inputs). A
                // non-finite double is not valid JSON on the wire, so instead
                // of publishing it we leave the whole payload unset
                // (payload-level typed absence: the derived quality is
                // meaningless when the margin it comes from is invalid). net48
                // has no double.IsFinite, hence the explicit NaN/Infinity test.
                if (!double.IsNaN(margin) && !double.IsInfinity(margin))
                {
                    capture.LinkMargin = RaLinkBudget.ConnectedLinkMargin(margin, capture.Source);
                }
            }

            return capture;
        }

        /// <summary>
        /// MAIN-THREAD: every body as a source of receiver noise, or null where one's
        /// temperature cannot be read, which would leave the noise figure too low.
        /// </summary>
        private List<RaOccluderFacts>? NoiseBodies()
        {
            var bodies = new List<RaOccluderFacts>();
            foreach (var body in FlightGlobals.Bodies)
            {
                var temperature = _ra!.BodyBaseTemperature(body);
                if (temperature == null)
                {
                    return null;
                }
                bodies.Add(new RaOccluderFacts(Point(body.position), (float)body.Radius, (float)temperature.Value, body.isStar));
            }
            return bodies;
        }

        /// <summary>
        /// MAIN-THREAD: one direction's margin at the slowest symbol rate both antennas
        /// run, in decibels, or null where a figure it needs cannot be read.
        /// </summary>
        private double? DirectionMarginDb(object? tx, object? rx, CommNode from, CommNode to, List<RaOccluderFacts> bodies)
        {
            if (tx == null || rx == null)
            {
                return null;
            }

            double? txPower = _ra!.TxPower(tx);
            double? txGain = _ra.Gain(tx);
            double? rxGain = _ra.Gain(rx);
            double? freq = _ra.Frequency(tx);
            double? rxFreq = _ra.Frequency(rx);
            double? symbolRate = _ra.SymbolRate(tx);
            if (txPower == null || txGain == null || rxGain == null || freq == null || rxFreq == null || symbolRate == null)
            {
                return null;
            }

            var txPos = Point(from.precisePosition);
            var rxPos = Point(to.precisePosition);
            var end = new RaLinkEnd { Position = rxPos, IsGroundStation = _ra.ReadPublicMember(to, "isGroundStation") is true };
            if (end.IsGroundStation)
            {
                if (!(_ra.SurfaceNormal(to) is Vector3d normal))
                {
                    return null;
                }
                end.SurfaceNormal = Point(normal);
            }

            // A dish with no target points at whoever it is talking to
            RaD3 rxDir;
            if (_ra.ReadPublicMember(rx, "IsTracking") is true)
            {
                rxDir = (txPos - rxPos).AsFloat3();
            }
            else if (_ra.ReadPublicMember(rx, "ToTarget") is UnityEngine.Vector3 aim)
            {
                rxDir = new RaD3(aim.x, aim.y, aim.z);
            }
            else
            {
                return null;
            }

            // The receiver's noise temperature and the required Eb/N0, off the lower-level
            // encoder of the two, fall back to constants when a read returns null
            var receiver = new RaLinkAntenna
            {
                Gain = (float)rxGain.Value,
                Frequency = (float)rxFreq.Value,
                Beamwidth = (float)(_ra.Beamwidth(rx) ?? RaPrecompute.Beamwidth((float)rxGain.Value)),
                MicrowaveTemp = (float)(_ra.NoiseTemperatureKelvin(rx) ?? DefaultReceiverNoiseTempKelvin),
            };
            double noiseTempKelvin = RaPrecompute.ReceiverNoiseTemperature(end, receiver, rxDir, txPos, bodies);
            var txLevel = _ra.EncoderTechLevel(tx);
            var rxLevel = _ra.EncoderTechLevel(rx);
            var encoderEnd = txLevel != null && rxLevel != null && rxLevel.Value < txLevel.Value ? rx : tx;
            double requiredEbN0Db = _ra.EncoderRequiredEbN0Db(encoderEnd) ?? _ra.RequiredEbN0Db(rx) ?? DefaultRequiredEbN0Db;

            // RealAntennas' own received power carries each end's pointing loss
            // towards the other; the geometry-only estimate does not, and is only
            // the fallback for an install that does not expose the calculation.
            double distance = (from.precisePosition - to.precisePosition).magnitude;
            double pr = _ra.ReceivedPowerDbm(tx, rx, distance, freq.Value)
                ?? RaLinkBudget.ReceivedPowerDbm(txPower.Value, txGain.Value, rxGain.Value, distance, freq.Value);
            return RaLinkBudget.MarginAtSlowestRateDb(
                pr, noiseTempKelvin, symbolRate, _ra.MinSymbolRate(tx), _ra.SymbolRate(rx), _ra.MinSymbolRate(rx), requiredEbN0Db);
        }

        private static RaD3 Point(Vector3d v) => new RaD3(v.x, v.y, v.z);

        /// <summary>
        /// COURIER-THREAD handle: publish only the payloads we could compute (typed
        /// absence otherwise), each flattened to its wire dictionary on the way out.
        ///
        /// <para>The flatten is what lets these types live in this Uplink's own
        /// contract slice rather than in core. Core's serializer carries no case per
        /// type, so <see cref="RaWire"/> writes the wire dictionary itself;
        /// publishing the POCO raw from here reaches the serializer's default branch
        /// and drops the frame.</para>
        /// </summary>
        internal void HandleOnCourier(object? captured)
        {
            if (captured is not RaCapture capture)
            {
                return;
            }
            if (capture.DataRate != null) _dataRate?.Publish(RaWire.DataRate(capture.DataRate), capture.Ut);
            if (capture.LinkMargin != null) _linkMargin?.Publish(RaWire.LinkMargin(capture.LinkMargin), capture.Ut);
            if (capture.HopRates != null) _hopRates?.Publish(RaWire.HopRates(capture.HopRates), capture.Ut);
        }

        /// <summary>
        /// MAIN-THREAD: the reported vessel's per-hop forward rates, one entry per hop
        /// whose <c>ForwardDataRate</c> reads (typed absence otherwise, never a 0
        /// entry), keyed by <see cref="RaCommsBackend.NodeId"/> so the ids match
        /// <c>comms.path</c> hop for hop. Empty when there is no control path.
        /// </summary>
        private List<RealAntennasHopRate> BuildHopRates(Vessel? vessel)
        {
            var rates = new List<RealAntennasHopRate>();
            var path = vessel?.connection?.ControlPath;
            if (_ra == null || path == null)
            {
                return rates;
            }
            foreach (var link in path)
            {
                if (link?.a == null || link.b == null)
                {
                    continue;
                }
                var rate = _ra.ForwardDataRate(link);
                if (rate == null)
                {
                    continue;
                }
                rates.Add(new RealAntennasHopRate
                {
                    FromNodeId = RaCommsBackend.NodeId(link.a),
                    ToNodeId = RaCommsBackend.NodeId(link.b),
                    BitsPerSec = rate.Value,
                });
            }
            return rates;
        }

        /// <summary>Whether the reported vessel currently has a working comms link (CommNet authority).</summary>
        private static bool IsConnected(Vessel? vessel)
        {
            var conn = vessel?.connection;
            return conn != null && conn.IsConnected;
        }

        /// <summary>The first hop of the reported vessel's control path (the vessel's own link), or null.</summary>
        private static CommLink? PrimaryControlLink(Vessel? vessel)
        {
            var path = vessel?.connection?.ControlPath;
            if (path == null)
            {
                return null;
            }
            foreach (var link in path)
            {
                return link; // first hop
            }
            return null;
        }

        /// <summary>
        /// Whether a link's forward direction (its stored <c>a -&gt; b</c>) is the
        /// operator's downlink (vessel -&gt; home). True when <c>link.a</c> is the
        /// reported vessel's own comm node, so <c>a -&gt; b</c> runs away from the
        /// vessel toward home. Falls back to true, the plain Down=Fwd mapping,
        /// when the vessel node cannot be identified: a coin-flip for that link
        /// rather than a confident swap.
        /// </summary>
        private static bool ForwardIsDownlink(Vessel? vessel, CommLink link)
        {
            var vesselNode = vessel?.connection?.Comm;
            return vesselNode == null || ReferenceEquals(link.a, vesselNode);
        }

        private static string Source(Vessel? vessel) =>
            vessel != null ? "vessel:" + vessel.id : "game";

        private sealed class RaCapture
        {
            public double Ut;
            public string Source = "";
            public CommsDataRate? DataRate;
            public CommsLinkMargin? LinkMargin;
            public List<RealAntennasHopRate>? HopRates;
        }

        private sealed class RaAntennaCapture
        {
            public double Ut;
            public List<RealAntennasAntennaState> Antennas = new List<RealAntennasAntennaState>();
        }

        private sealed class RaFleetCapture
        {
            public double Ut;
            public List<RealAntennasFleetRow> Rows = new List<RealAntennasFleetRow>();
        }

        private sealed class RaRetargetingCapture
        {
            public double Ut;
            public List<RealAntennasVesselRetargeting> Vessels = new List<RealAntennasVesselRetargeting>();
        }

        private sealed class RaChainCapture
        {
            public double Ut;
            public List<RealAntennasAntennaChain> Chains = new List<RealAntennasAntennaChain>();
        }
    }
}
