using System;
using System.Collections.Generic;
using Kerbcast.Api;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// What the Uplink drives each capture tick to keep Kerbcast's command feeds to
    /// what Gonogo's command centres know. Names no Kerbcast type, so the Uplink
    /// can hold one before it knows Kerbcast.API resolves.
    /// </summary>
    public interface IKerbcastGovernor : IDisposable
    {
        /// <summary>Main thread: one capture tick.</summary>
        void Tick(double nowUt, double realSeconds);

        /// <summary>Main thread: a game state was read, as a load, a revert or a craft switch does. It stored <paramref name="savedLongestDelay"/> as the longest delay its camera history covers, or null for none, and what it stored of the delays and of what each camera network was told to watch.</summary>
        void OnGameStateLoad(double? savedLongestDelay, IReadOnlyDictionary<uint, CameraDelay>? savedCameraDelays = null, IReadOnlyDictionary<uint, uint>? savedNetworkChoices = null);

        /// <summary>Main thread: a game was loaded or a flight reverted, after its state was read. A craft switch never calls this.</summary>
        void OnGameStatePostLoad();

        /// <summary>Any thread: how many times a game has been loaded or a flight reverted.</summary>
        int LoadCount { get; }

        /// <summary>The longest delay the camera history covers, in game seconds, to store with the game.</summary>
        double LongestDelay { get; }

        /// <summary>The delay each camera was last shown at, for saving with the game.</summary>
        IReadOnlyDictionary<uint, CameraDelay> CameraDelays { get; }

        /// <summary>Main thread: what each saved camera network was told to watch, by its <c>FlightId</c>, for saving with the game: a craft's persistentId, or <see cref="Gonogo.KerbcastUplink.NetworkChoices.ActiveCraft"/>.</summary>
        IReadOnlyDictionary<uint, uint> NetworkChoices { get; }

        /// <summary>Main thread: the delay in game seconds the cameras of a craft are shown at, by its <c>Vessel.id</c>, or null when none is being shown.</summary>
        double? DelayOf(Guid vessel);

        /// <summary>Any thread: a countdown to liftoff has <paramref name="remainingSeconds"/> left of its <paramref name="lengthSeconds"/>.</summary>
        void SayLaunchCountdown(double remainingSeconds, double lengthSeconds);

        /// <summary>Any thread: the countdown to liftoff was called off.</summary>
        void CancelLaunchCountdown();

        /// <summary>Any thread: an operator aimed command feed <paramref name="flightId"/> at <paramref name="craft"/>.</summary>
        void SayViewerAim(uint flightId, uint craft);

        /// <summary>Main thread: whether an aim Kerbcast refused, because no member of network <paramref name="flightId"/> knows <paramref name="craft"/> yet or because the network is not in this scene, is kept to be sent again once one does.</summary>
        bool KeepAim(uint flightId, uint craft);

        /// <summary>Main thread: an operator set network <paramref name="flightId"/> back to following the active craft. Returns Kerbcast's answer as the name of its <c>AimResult</c>, "Ok" for an order kept to be carried out on a later tick, or null when Kerbcast is not in this scene.</summary>
        string? SayViewerFollow(uint flightId);
    }

    /// <summary>
    /// <see cref="KerbcastAuthority"/> and <see cref="KerbcastWorldModel"/> fed from
    /// Gonogo's capabilities: <c>signalSpeed</c> decides whether to govern at all,
    /// <c>lensSites</c> places each feed, <c>craftKnowledge</c> fills its scope, and
    /// <c>craftEdges</c> sets the time each camera on a loaded craft shows.
    /// A capability this Gonogo does not offer is absence: with no signal speed
    /// nothing is governed, and with no lens sites or knowledge every governed
    /// feed reads every craft as unknown.
    /// </summary>
    public sealed class KerbcastGovernor : IKerbcastGovernor
    {
        private readonly Func<IKerbcast?> _kerbcast;
        private readonly Func<Kernel?> _kernel;
        private readonly KerbcastAuthority _authority;
        private readonly KerbcastWorldModel _model;
        private readonly Action<bool>? _onFollowing;
        private readonly Action<IReadOnlyList<CraftKnowledgeFact>, double>? _onKnowledge;
        private readonly Action<IReadOnlyList<NetworkCraftFact>, IReadOnlyList<NetworkFact>, IReadOnlyList<AwaitingCameraFact>, double>? _onNetworks;
        private readonly Action<IReadOnlyList<RecordEnd>, double>? _onRecordEnds;
        private readonly Action<IReadOnlyList<CameraSiteFact>, double>? _onCameraSites;
        private readonly Func<ApiFeature, bool> _supports;
        private readonly Func<ICraftEdges?> _edges;
        private readonly Func<IReadOnlyList<Guid>> _loadedCraft;
        private readonly Func<double> _warp;
        private readonly KerbcastShownTime _shown;
        private readonly KerbcastNetworkTime _networkTime;
        private readonly DeletedNetworks _deleted = new DeletedNetworks();
        private readonly Action<string>? _log;
        private readonly Dictionary<string, string> _failures = new Dictionary<string, string>();

        /// <param name="kerbcast">Kerbcast in this scene, normally <see cref="KerbcastApi.Instance"/>.</param>
        /// <param name="supports">Which API features this Kerbcast implements, normally <see cref="KerbcastApi.Supports"/>.</param>
        /// <param name="labels">Craft names and kinds, fed on the main thread.</param>
        /// <param name="kernel">The host's capability kernel.</param>
        /// <param name="supportsOcclusion">Whether this Kerbcast reports a command feed's view as blocked (API 1.2), normally <see cref="KerbcastApiMinor2.Supported"/>; null means it does not.</param>
        /// <param name="onKnowledge">Told on every governed tick how each command centre knows each craft it knows of, and the game time that describes.</param>
        /// <param name="edges">Each craft's edge, normally Gonogo's <c>craftEdges</c> asked for on each use; with none, no camera is told a time to show.</param>
        /// <param name="crewCameras">Every kerbal camera, normally <see cref="KerbcastApiMinor6.CrewCameras"/>; read only on a Kerbcast with <see cref="KerbcastApiMinor6.CrewStill"/>.</param>
        /// <param name="crewAboard">The craft the game has each loaded kerbal in now, by the name their camera carries.</param>
        /// <param name="onShow">Whether any screen has a camera's feed on show, by its <c>FlightId</c>; null means it can not be told.</param>
        /// <param name="networksRead">Whether any screen reads the state of the networks' members; null means none does.</param>
        /// <param name="inContact">Whether a craft has a link home now, by its <c>Vessel.id</c> string.</param>
        /// <param name="groundNodes">Every ground station in the scene, which the elected <c>homeCommand</c> claimant picks home from.</param>
        /// <param name="linkedHome">Whether any craft, loaded or not, has a link home now, by its <c>Vessel.id</c> string.</param>
        /// <param name="onCameraSites">Told on every tick each site a command camera can stand at with its delay home, governed or not; no site at all with no Kerbcast in the scene.</param>
        /// <param name="routeMetres">How long the route from a craft to home is now, in metres, by its <c>Vessel.id</c> string; null while it has none.</param>
        /// <param name="onNetworks">Told on every tick which craft home knows of that could join a network, each running network as it is now, and each camera of a craft's own that waits for its target.</param>
        /// <param name="sceneSettled">Whether the scene's craft are in place; null means they always are.</param>
        /// <param name="craftExists">Whether the game still has a craft, by its persistentId; null means it has every one.</param>
        /// <param name="game">The save folder of the game being played; null, or a null answer, when it is not known.</param>
        /// <param name="onFollowing">Told on every tick whether a command feed is following a craft, so the caller can ask for fresher samples only while one is.</param>
        public KerbcastGovernor(
            Func<IKerbcast?> kerbcast,
            Func<ApiFeature, bool> supports,
            CraftLabels labels,
            Func<Kernel?> kernel,
            CraftPlaces? places = null,
            Action<string>? log = null,
            Action<IReadOnlyDictionary<string, string>>? onFeedSites = null,
            Func<string, LaunchSiteReading>? launchSite = null,
            Func<uint?>? activeCraft = null,
            Func<int, double?>? bodyMu = null,
            Func<bool>? supportsAcceleration = null,
            Action<bool>? onFollowing = null,
            Func<bool>? supportsOcclusion = null,
            Action<IReadOnlyList<CraftKnowledgeFact>, double>? onKnowledge = null,
            Func<ICraftEdges?>? edges = null,
            Func<IReadOnlyList<Guid>>? loadedCraft = null,
            Func<double>? warp = null,
            Func<IKerbcast, IReadOnlyList<CameraView>?>? crewCameras = null,
            Func<IReadOnlyDictionary<string, CrewPlace>>? crewAboard = null,
            Func<uint, bool>? onShow = null,
            Func<string, bool>? inContact = null,
            Action<IReadOnlyList<RecordEnd>, double>? onRecordEnds = null,
            Func<IReadOnlyList<GroundNode>>? groundNodes = null,
            Func<string, bool?>? linkedHome = null,
            Action<IReadOnlyList<CameraSiteFact>, double>? onCameraSites = null,
            Func<string, double?>? routeMetres = null,
            Func<bool>? networksRead = null,
            Action<IReadOnlyList<NetworkCraftFact>, IReadOnlyList<NetworkFact>, IReadOnlyList<AwaitingCameraFact>, double>? onNetworks = null,
            Func<bool>? sceneSettled = null,
            Func<uint, bool>? craftExists = null,
            Func<string?>? game = null)
        {
            _log = log;
            _game = game ?? (() => null);
            _onCameraSites = onCameraSites;
            _onRecordEnds = onRecordEnds;
            _supports = supports;
            _shown = new KerbcastShownTime(crewStill: () => supports(KerbcastApiMinor6.CrewStill), crewCameras: crewCameras, crewAboard: crewAboard, onShow: onShow, log: log, inContact: inContact);
            _edges = edges ?? (() => Query<ICraftEdges>(CraftEdgesCapability.Id));
            _loadedCraft = loadedCraft ?? (() => Array.Empty<Guid>());
            _warp = warp ?? (() => 1.0);
            _onFollowing = onFollowing;
            _onKnowledge = onKnowledge;
            _onNetworks = onNetworks;
            _kerbcast = kerbcast;
            _kernel = kernel;
            _authority = new KerbcastAuthority(kerbcast, supports, () => DrivesShownTime && TellsEveryCamera);
            _model = new KerbcastWorldModel(labels, supports, places, log, onFeedSites, launchSite, activeCraft, bodyMu, supportsAcceleration, supportsOcclusion, onKnowledge, KerbcastApiMinor5.Supported,
                groundNodes == null ? null : sites => HomeStation.Find(sites, Query<IHomeCommandProvider>(HomeCommandCapability.Id), groundNodes()),
                linkedHome,
                onCameraSites,
                routeMetres,
                onShow,
                networksRead,
                onNetworks,
                sceneSettled,
                craftExists);
            _networkTime = new KerbcastNetworkTime(onShow, log, KerbcastApiUnpackaged.Loaded.SetSite, _deleted.Has);
            _model.BehindSeconds = _networkTime.BehindSeconds;
            _model.Deleted = _deleted.Has;
            if (KerbcastApiUnpackaged.Loaded.ChosenCraft is { } chosenCraft)
            {
                _model.ChosenCraft = feed => DrawsNetworksInThePast ? chosenCraft(feed) : 0u;
            }
            _model.KeepsOrders = () => DrawsNetworksInThePast;
            _model.GroundNodes = groundNodes;
            KerbcastApi.Identity += _model.OnIdentity;
        }

        private readonly Func<string?> _game;
        private double? _savedLongestDelay;
        private IReadOnlyDictionary<uint, CameraDelay>? _savedCameraDelays;

        public AuthorityState State => _authority.State;

        public double? DelayOf(Guid vessel) => _shown.DelayOf(vessel.ToString());

        public void Tick(double nowUt, double realSeconds)
        {
            _model.NoteTime(nowUt);
            _model.EnterGame(_game());
            var speed = Query<ISignalSpeed>(SignalSpeedCapability.Id)?.Current?.MetresPerSecond;
            var state = _authority.Tick(realSeconds, speed);
            var kerbcast = _kerbcast();
            var publisher = _authority.Publisher;
            if (state != AuthorityState.Governing || kerbcast == null || publisher == null)
            {
                _shown.Idle();
                _networkTime.Forget();
                _deleted.Forget();
                _onFollowing?.Invoke(false);
                // A centre that is not being governed is not known to know anything: say so, so no entry outlives its tick.
                _onKnowledge?.Invoke(Array.Empty<CraftKnowledgeFact>(), nowUt);
                _onRecordEnds?.Invoke(_shown.RecordEnds, nowUt);
                IReadOnlyList<CameraSiteFact> cameraSites = Array.Empty<CameraSiteFact>();
                if (kerbcast != null)
                {
                    Attempt("passing on the orders kept for this scene", () => _model.PassOnOrders(kerbcast, nowUt));
                    Attempt("reading what each camera network watches", () => _model.ReadChoices(kerbcast, realSeconds, state != AuthorityState.HeldByOther));
                    Attempt("listing where the command cameras stand", () =>
                        cameraSites = _model.UngovernedSites(kerbcast, Query<ILensSites>(LensSitesCapability.Id), nowUt, realSeconds, speed,
                            Query<ICraftKnowledge>(CraftKnowledgeCapability.Id) as IBulkCraftKnowledge));
                }
                else
                {
                    _onNetworks?.Invoke(Array.Empty<NetworkCraftFact>(), Array.Empty<NetworkFact>(), Array.Empty<AwaitingCameraFact>(), nowUt);
                }
                _onCameraSites?.Invoke(cameraSites, nowUt);
                return;
            }
            Attempt("reading which camera networks were deleted", () =>
            {
                if (DrawsNetworksInThePast)
                {
                    _deleted.Read(kerbcast, _authority.Tenure);
                }
            });
            /* Apart, because a camera told no time is black: what the command feeds
               know must not cost the part cameras their pictures, and neither may
               cost the caller its camera list. */
            Attempt("telling the command feeds what mission control knows", () =>
            {
                _model.Publish(
                    kerbcast,
                    publisher,
                    _authority.Tenure,
                    Query<ILensSites>(LensSitesCapability.Id),
                    Query<ICraftKnowledge>(CraftKnowledgeCapability.Id) as IBulkCraftKnowledge,
                    nowUt,
                    realSeconds,
                    speed);
                _onFollowing?.Invoke(_model.Following);
            });
            Attempt("telling the camera networks which instant to show", () =>
            {
                if (!DrawsNetworksInThePast)
                {
                    return;
                }
                _shown.Cover(_model.LongestDelayHome);
                _networkTime.Tick(kerbcast, _authority.Tenure, _model.DelayHome, nowUt, _warp(), realSeconds);
            });
            Attempt("telling the cameras which instant to show", () =>
            {
                var edges = _edges();
                if (edges != null && DrivesShownTime)
                    _shown.Tick(kerbcast, _authority.Tenure, _loadedCraft(), edges.EdgeOf, nowUt, _warp(), realSeconds);
                else
                    _shown.ForgetRecordEnds();
            });
            _onRecordEnds?.Invoke(_shown.RecordEnds, nowUt);
        }

        /* Logged when it starts failing or fails differently, never on every tick. */
        private void Attempt(string what, Action work)
        {
            try
            {
                work();
                _failures.Remove(what);
            }
            catch (Exception ex)
            {
                var failure = ex.GetType().Name + ": " + ex.Message;
                var says = LogText.WithoutFigures(failure);
                if (_failures.TryGetValue(what, out var last) && last == says)
                {
                    return;
                }
                _failures[what] = says;
                _log?.Invoke("[Kerbcast] " + what + " failed, " + failure);
            }
        }

        private bool DrawsNetworksInThePast => KerbcastApiMinor8.DrawsNetworksInThePast(_supports);

        /* Only with an edge to plan from: under WithholdUnordered a camera told no time is black. */
        private bool DrivesShownTime => _supports(ApiFeature.ShownTime) && _edges() != null;

        /* The lock withholds part and kerbal cameras alike, so with kerbal cameras nobody can list it must withhold neither. */
        private bool TellsEveryCamera => _kerbcast() is { } kerbcast && _shown.CanTellEveryCamera(kerbcast);

        public double LongestDelay => _shown.LongestDelay;

        public IReadOnlyDictionary<uint, CameraDelay> CameraDelays => _shown.CameraDelays;

        public IReadOnlyDictionary<uint, uint> NetworkChoices => _model.ChoicesToSave();

        public void OnGameStateLoad(double? savedLongestDelay, IReadOnlyDictionary<uint, CameraDelay>? savedCameraDelays = null, IReadOnlyDictionary<uint, uint>? savedNetworkChoices = null)
        {
            _savedLongestDelay = savedLongestDelay;
            _savedCameraDelays = savedCameraDelays;
            _model.EnterGame(_game());
            _model.OnGameLoaded(savedNetworkChoices);
        }

        public void OnGameStatePostLoad()
        {
            _loadCount++;
            _networkTime.Forget();
            _deleted.Forget();
            _shown.OnGameLoaded(_savedLongestDelay, Array.Empty<double>(), _savedCameraDelays);
        }

        private volatile int _loadCount;

        public int LoadCount => _loadCount;

        public void SayLaunchCountdown(double remainingSeconds, double lengthSeconds) => _model.SayLaunchCountdown(remainingSeconds, lengthSeconds);

        public void CancelLaunchCountdown() => _model.CancelLaunchCountdown();

        public void SayViewerAim(uint flightId, uint craft) => _model.SayViewerAim(flightId, craft);

        public bool KeepAim(uint flightId, uint craft) =>
            _authority.State switch
            {
                AuthorityState.Governing => _model.KeepAim(_kerbcast(), flightId, craft),
                /* No Kerbcast at the last tick: one that has come since has been told nothing yet, so it knows no craft. */
                AuthorityState.Absent => _model.RemembersNetwork(flightId) && _model.KeepAim(_kerbcast(), flightId, craft),
                _ => false,
            };

        public string? SayViewerFollow(uint flightId)
        {
            var kerbcast = _kerbcast();
            if (_authority.State == AuthorityState.Governing || (_authority.State == AuthorityState.Absent && _model.RemembersNetwork(flightId)))
            {
                /* Absent is of the last tick: for a Kerbcast that has come since, the next tick takes the lock, which resets every aim, before it carries this out. */
                _model.SayViewerFollow(flightId);
                return "Ok";
            }
            return kerbcast == null ? null : _model.FollowNow(kerbcast, flightId);
        }

        public void Dispose()
        {
            KerbcastApi.Identity -= _model.OnIdentity;
            _authority.Dispose();
        }

        /* Query throws for a capability that is unknown or unresolved; both are this Gonogo not offering it. */
        private T? Query<T>(string capability) where T : class
        {
            var kernel = _kernel();
            if (kernel == null)
            {
                return null;
            }
            try
            {
                return kernel.Query<T>(capability);
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
