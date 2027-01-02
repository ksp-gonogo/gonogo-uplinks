using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using Kerbcast.Api;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>What a log line says once its figures are set aside, for writing it again only when that changes.</summary>
    internal static class LogText
    {
        public static string WithoutFigures(string text) => System.Text.RegularExpressions.Regex.Replace(text, @"\d+(\.\d+)?", "#");
    }

    /// <summary>
    /// Builds and publishes Gonogo's world model into Kerbcast: which scope each
    /// command feed's site reads, and in each scope every craft that site's
    /// command centre knows of. Main thread only, once per capture tick while
    /// Gonogo holds the lock.
    ///
    /// <para>A feed is bound only when its site resolves to a command centre: a
    /// ground station found by its network node name, or a craft by the id of the
    /// craft its lens rides. Every other feed stays unbound, and Kerbcast reads
    /// every craft as unknown on an unbound feed. A scope is keyed by the centre
    /// id and holds what that centre knows as of the instant its knowledge has
    /// reached the lens.</para>
    ///
    /// <para>A craft a centre hears or sees, or carries forward on a course it was
    /// holding, is positioned where the game had it when the centre last knew it, with
    /// the centre's uncertainty, so a feed aims at that place. A craft held with
    /// nothing to carry it forward, or one whose place or uncertainty is not known,
    /// is <see cref="CraftFixState.Listed"/>: it lists, and a feed may not aim at it.
    /// A craft Kerbcast cannot give a persistentId for is left out, so it reads as
    /// unknown.</para>
    /// </summary>
    public sealed class KerbcastWorldModel
    {
        /// <summary>Real seconds between snapshots when nothing has changed, so an accepted publish keeps arriving.</summary>
        public const double RefreshSeconds = 2.0;

        /// <summary>Seconds between records while the launch framing is widening or easing back.</summary>
        public const double FramingRefreshSeconds = 0.25;

        internal const string VesselCentrePrefix = "vessel:";

        /// <summary>How long a positioned record stands, measured from the instant it describes; each snapshot replaces the last long before this.</summary>
        private const double RecordValiditySeconds = 1e9;

        /// <summary>How far past the instant read a predicted place is read again, to give the craft the velocity its prediction implies.</summary>
        private const double VelocitySpanSeconds = 1.0;

        /// <summary>The fewest pixels across a craft must cover for a relay's camera to make it out.</summary>
        private const double RelaySightMinPixels = 2.0;

        /// <summary>The angle one pixel of a relay's camera covers when Kerbcast does not report it, in radians: its shipped tightest vertical field of view, 0.02 degrees, over its shipped frame height, 576 pixels.</summary>
        private const double RelayDefaultPixelRad = 0.02 * Math.PI / 180.0 / 576.0;

        /// <summary>The size of a craft whose size was not heard, in metres across: Kerbcast's nominal craft radius, twice.</summary>
        private const double RelaySightDefaultCraftAcrossM = 4.0;

        /// <summary>
        /// The furthest a relay's camera can make out a craft <paramref name="craftAcrossM"/>
        /// metres across, in metres, given the smallest angle it resolves toward the craft.
        ///
        /// <para>A craft spans <c>N</c> resolved angles at <c>range = size / (resolutionRad * N)</c>.
        /// N is 2 because a target takes two samples across to be told from a single stray
        /// pixel. Kerbcast reports the angle for the line tested: one pixel at its tightest zoom,
        /// or the wider blur of its lens when deep-space optics are drawn, as they are by default.
        /// From a craft in vacuum the top 1 arcsecond lens reads 206 km for a 2 m probe, 413 km for
        /// a default 4 m craft and 3,094 km for a 30 m station; the level 1 lens of 15 arcseconds
        /// reads 14 km, 28 km and 206 km.</para>
        /// </summary>
        public static double RelaySightRangeM(double craftAcrossM, double resolutionRad = RelayDefaultPixelRad) =>
            craftAcrossM / (resolutionRad * RelaySightMinPixels);

        /* Whether a tested line counts as sight of a craft this size: known, unblocked, on and within what the camera can resolve there. */
        private bool Sees(LineOfSightResult line, double? extentM)
        {
            if (!line.Known || !line.Visible || line.Disabled)
            {
                return false;
            }
            var resolution = _supports(ApiFeature.VantageResolution) ? KerbcastApiMinor5.ResolutionRad(line) : double.NaN;
            if (double.IsNaN(resolution) || resolution <= 0.0)
            {
                resolution = RelayDefaultPixelRad;
            }
            var across = extentM is double radius && radius > 0.0 ? 2.0 * radius : RelaySightDefaultCraftAcrossM;
            return line.RangeM <= RelaySightRangeM(across, resolution);
        }

        /// <summary>Real seconds a relay's line of sight is kept before it is tested again.</summary>
        private const double SightRefreshSeconds = 0.5;

        /// <summary>Real seconds a craft site's frontier may stand still between courier ticks before its path home is called lost.</summary>
        private const double PathLostSeconds = 2.0;

        /* Real seconds a path may go unlooked at before what was known of it is dropped, as across a change of scene. */
        private const double UnfollowedSeconds = 5.0;

        /* How long after a load a craft must still have no route before that is a loss, in game seconds and in real ones. */
        private const double NetworkSettleSeconds = 2.0;

        /// <summary>How much shorter a craft's delay home has to read before the figure said comes down, so a tick's jitter does not move the picture.</summary>
        private const double DelaySlackSeconds = 0.5;

        /// <summary>How much of itself a delay that changes as fast as light travels is noted in steps of; a slower change takes smaller steps.</summary>
        private const double DelayStepShare = 0.05;

        /// <summary>How many of a path's latest delays are kept whatever their age, for a command centre on another body, whose way from home is not known here.</summary>
        private const int DelaysAlwaysKept = 16;

        /// <summary>How many delays a path may have before those are dropped whose pictures are home but may still be on their way on from there.</summary>
        private const int DelaysKeptPastHome = 64;

        /// <summary>What Kerbcast starts a craft's site key with; the craft's persistentId follows.</summary>
        private const string VesselSitePrefix = "vessel:";

        /// <summary>Real seconds between asking the game which station is home, once it has said.</summary>
        private const double HomeRefreshSeconds = 2.0;

        /// <summary>Real seconds between looks at which craft home knows, for binding them before they join a network.</summary>
        private const double CandidateRefreshSeconds = 2.0;

        /// <summary>
        /// The most lines of sight tested in one tick for networks whose craft is not known,
        /// shared by all of them. A tick is at most about one a second at normal speed, so 50
        /// craft and two relays take about 25 seconds to go through.
        /// </summary>
        public const int SearchSightChecksPerTick = 8;

        /* What one relay looking at one craft can cost: where the craft is, then where its light left it. */
        private const int SightChecksPerLook = 2;

        /* Real seconds a member may see a network's remembered craft with Kerbcast naming none before the network may be watching another. */
        private const double UnnamedSeconds = 5.0;

        /* Real seconds the scene's craft must have been in place before a saved network with no aim is believed to have none: Kerbcast aims it a frame after they are. */
        private const double SceneSettleSeconds = 1.0;

        /* What the game lists as a craft that nobody would watch another craft from. */
        private static readonly HashSet<string> NeverMembers = new HashSet<string>(StringComparer.Ordinal)
        {
            "Debris", "SpaceObject", "Flag", "DroppedPart", "DeployedGroundPart", "DeployedSciencePart", "DeployedScienceController",
        };

        /** Net acceleration beyond gravity, in m/s², above which a record is given its acceleration; below it the craft follows its conic. */
        private const double ThrustThreshold = 0.1;


        private readonly CraftLabels _labels;
        private readonly CraftPlaces _places;
        private readonly Func<ApiFeature, bool> _supports;
        private readonly Action<string>? _log;
        private readonly Action<IReadOnlyList<CraftKnowledgeFact>, double>? _onKnowledge;
        private readonly Action<IReadOnlyList<NetworkCraftFact>, IReadOnlyList<NetworkFact>, IReadOnlyList<AwaitingCameraFact>, double>? _onNetworks;
        private readonly List<(uint Network, NetworkVantageStatus Vantage, string? Centre)> _members = new List<(uint, NetworkVantageStatus, string?)>();
        /* The command cameras that stand on a craft and are no part of a network. */
        private readonly List<uint> _craftsOwn = new List<uint>();
        private readonly List<NetworkCraftFact> _candidateCraft = new List<NetworkCraftFact>();
        private readonly Action<IReadOnlyDictionary<string, string>>? _onFeedSites;
        private readonly Func<string, LaunchSiteReading>? _launchSite;
        private readonly Func<uint?>? _activeCraft;
        private readonly Func<int, double?>? _bodyMu;
        private readonly Func<bool>? _supportsAcceleration;
        private readonly Func<bool>? _supportsNetworks;
        private readonly Dictionary<uint, uint> _followed = new Dictionary<uint, uint>();
        private readonly HashSet<(uint Feed, uint Craft)> _refusedSincePublish = new HashSet<(uint Feed, uint Craft)>();
        private int _followTenure = -1;
        private readonly HashSet<uint> _networksSeen = new HashSet<uint>();
        private readonly NetworkChoices _choices = new NetworkChoices();
        /* The networks whose aim in Kerbcast has been held against the operator's choice since the lock was taken or a game loaded. */
        private readonly HashSet<uint> _aimsChecked = new HashSet<uint>();
        /* The craft each network was aimed at when last read, 0 for none. */
        private readonly Dictionary<uint, uint> _lastAimed = new Dictionary<uint, uint>();
        /* The craft each network was aimed at when the lock was last taken or a game loaded, which is the aim Kerbcast may bring back. */
        private readonly Dictionary<uint, uint> _aimedBefore = new Dictionary<uint, uint>();
        private readonly ConcurrentQueue<ViewerAim> _viewerAims = new ConcurrentQueue<ViewerAim>();
        private readonly Dictionary<uint, NetworkWatch> _watches = new Dictionary<uint, NetworkWatch>();
        private readonly RelaySearch _search = new RelaySearch();
        /* Each find held this tick, which is read from its last look and not looked at again. */
        private readonly HashSet<string> _heldFinds = new HashSet<string>(StringComparer.Ordinal);
        private readonly Func<bool>? _sceneSettled;
        private readonly Func<uint, bool>? _craftExists;
        private double? _sceneSettledSince;
        private readonly Dictionary<uint, HashSet<string>> _feedScopes = new Dictionary<uint, HashSet<string>>();
        /* When the craft of a game or scene just loaded were first asked for their links; null once "no route" can be believed. */
        private (double Ut, double RealSeconds)? _networkSettles;
        private (double Ut, double RealSeconds)? _linksAsked;
        private readonly Dictionary<string, SitePath> _sitePaths = new Dictionary<string, SitePath>(StringComparer.Ordinal);
        private readonly Func<ILensSites, string?>? _homeStation;
        private readonly Func<string, bool?>? _linkedHome;
        private readonly Func<string, double?>? _routeMetres;
        private readonly Func<uint, bool>? _onShow;
        private readonly Func<bool>? _networksRead;
        /* The craft a camera someone is watching stands on or can cut to. */
        private readonly HashSet<string> _watchedCraft = new HashSet<string>(StringComparer.Ordinal);
        private readonly Action<IReadOnlyList<CameraSiteFact>, double>? _onCameraSites;
        /* Each craft that could join a network, by its centre id, with its persistentId. */
        private readonly Dictionary<string, uint> _candidates = new Dictionary<string, uint>(StringComparer.Ordinal);
        private double? _candidatesRead;
        private string? _home;
        private double _homeAsked;
        private readonly Dictionary<string, RelayReading> _relayReadings = new Dictionary<string, RelayReading>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _logged = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, double> _recordRadius = new Dictionary<string, double>(StringComparer.Ordinal);
        private readonly List<IdentityEvent> _pending = new List<IdentityEvent>();
        private readonly List<HeardAlias> _aliases = new List<HeardAlias>();
        private readonly Dictionary<string, string> _bound = new Dictionary<string, string>(StringComparer.Ordinal);
        private CraftKnowledgeSample[] _buffer = new CraftKnowledgeSample[64];
        private CraftKnowledgeSample[] _ahead = new CraftKnowledgeSample[64];
        private CraftKnowledgeSample[] _mid = new CraftKnowledgeSample[64];
        private CraftKnowledgeSample[] _heardBuffer = new CraftKnowledgeSample[64];
        private CraftKnowledgeSample[] _heardAhead = new CraftKnowledgeSample[64];
        private CraftKnowledgeSample[] _heardMid = new CraftKnowledgeSample[64];
        private long _sequence;
        private long _epoch;
        private double? _lastUt;
        private long? _lastVersion;
        private double? _lastPublish;
        private int _lastTenure = -1;
        private string _lastBindings = "";
        private string _lastRelaySight = "";
        private int _aliasVersion;
        private int _lastAliasVersion = -1;
        private long _lastEpoch = -1;
        private readonly KerbcastLaunchFraming _framing = new KerbcastLaunchFraming();
        private double _realSeconds;
        private bool _occluded;
        private double _occludedRangeM = double.NaN;
        private readonly Func<bool>? _supportsOcclusion;

        /// <param name="labels">Craft names and kinds, fed on the main thread.</param>
        /// <param name="supports">Which API features this Kerbcast implements, normally <see cref="KerbcastApi.Supports"/>.</param>
        /// <param name="places">Where each craft was, fed on the main thread; null positions nothing.</param>
        /// <param name="log">Receives one line each time a craft's place or radius in a scope changes; null logs nothing.</param>
        /// <param name="bodyMu">A body's gravitational parameter by index, which is what Kerbcast moves a record's craft by between snapshots; null leaves the velocity as the place implies it.</param>
        /// <param name="supportsAcceleration">Whether this Kerbcast takes a record's net acceleration (API 1.1), normally <see cref="KerbcastApiMinor1.Supported"/>; null means it does not.</param>
        /// <param name="supportsOcclusion">Whether this Kerbcast reports a command feed's view as blocked (API 1.2), normally <see cref="KerbcastApiMinor2.Supported"/>; null means it does not.</param>
        /// <param name="onNetworks">Receives, on every publish attempt, the craft home knows of that could join a network, every running network as it is now, every camera of a craft's own that waits for its target, and the game time; null reports nothing.</param>
        /// <param name="onKnowledge">Receives, on every publish attempt, how each command centre knows each craft it knows of, and the game time it describes; null reports nothing.</param>
        /// <param name="onFeedSites">Receives, on every publish and on a game load, each command feed's camera id in decimal mapped to the command centre its lens stands at; null reports nothing.</param>
        /// <param name="supportsNetworks">Whether this Kerbcast says which vantages a tracking network has and which feeds follow the active craft (API 1.5), normally <see cref="KerbcastApiMinor5.Supported"/>; null means it does not.</param>
        /// <param name="homeStation">The roster id of the ground station that is home, normally <see cref="HomeStation.Find"/>; null, or a null answer, leaves every camera that stands on a craft without a picture, since nothing says how old it should be.</param>
        /// <param name="linkedHome">Whether a craft has a link home now, by its <c>Vessel.id</c> string; null leaves it to what the craft's knowledge shows, which is slower to say so.</param>
        /// <param name="routeMetres">How long the route from a craft to home is now, hop by hop, in metres, by its <c>Vessel.id</c> string; null while it has none.</param>
        /// <param name="onShow">Whether any screen has a camera's feed on show, by its <c>FlightId</c>; a craft no such camera stands on or can cut to is not asked for its link or its route. Null asks for every craft.</param>
        /// <param name="networksRead">Whether any screen reads the state of the networks' members, which counts every member of every network as watched; null means none does.</param>
        /// <param name="onCameraSites">Receives, on every publish attempt, each site a command camera can stand at with its delay home, and the game time; null reports nothing.</param>
        /// <param name="sceneSettled">Whether the scene's craft are in place, which a saved network's own aim waits for; null means they always are.</param>
        /// <param name="craftExists">Whether the game still has a craft, by its persistentId, asked only once the scene's craft are in place; null means it has every one.</param>
        public KerbcastWorldModel(CraftLabels labels, Func<ApiFeature, bool> supports, CraftPlaces? places = null, Action<string>? log = null, Action<IReadOnlyDictionary<string, string>>? onFeedSites = null, Func<string, LaunchSiteReading>? launchSite = null, Func<uint?>? activeCraft = null, Func<int, double?>? bodyMu = null, Func<bool>? supportsAcceleration = null, Func<bool>? supportsOcclusion = null, Action<IReadOnlyList<CraftKnowledgeFact>, double>? onKnowledge = null, Func<bool>? supportsNetworks = null, Func<ILensSites, string?>? homeStation = null, Func<string, bool?>? linkedHome = null, Action<IReadOnlyList<CameraSiteFact>, double>? onCameraSites = null, Func<string, double?>? routeMetres = null, Func<uint, bool>? onShow = null, Func<bool>? networksRead = null, Action<IReadOnlyList<NetworkCraftFact>, IReadOnlyList<NetworkFact>, IReadOnlyList<AwaitingCameraFact>, double>? onNetworks = null, Func<bool>? sceneSettled = null, Func<uint, bool>? craftExists = null)
        {
            _sceneSettled = sceneSettled;
            _craftExists = craftExists;
            _linkedHome = linkedHome;
            _routeMetres = routeMetres;
            _onShow = onShow;
            _networksRead = networksRead;
            _onCameraSites = onCameraSites;
            _homeStation = homeStation;
            _supportsNetworks = supportsNetworks;
            _supportsOcclusion = supportsOcclusion;
            _bodyMu = bodyMu;
            _supportsAcceleration = supportsAcceleration;
            _log = log;
            _onKnowledge = onKnowledge;
            _onNetworks = onNetworks;
            _onFeedSites = onFeedSites;
            _launchSite = launchSite;
            _activeCraft = activeCraft;
            _labels = labels;
            _places = places ?? new CraftPlaces();
            _supports = supports;
        }

        /// <summary>Any thread: a countdown to liftoff of the active craft has <paramref name="remainingSeconds"/> left of its <paramref name="lengthSeconds"/>, so the camera widens over what is left.</summary>
        public void SayLaunchCountdown(double remainingSeconds, double lengthSeconds) => _framing.Start(remainingSeconds, lengthSeconds);

        /// <summary>Any thread: the countdown to liftoff was called off, so the camera eases back in.</summary>
        public void CancelLaunchCountdown() => _framing.Cancel();

        /// <summary>Any thread: an operator aimed command feed <paramref name="flightId"/> at <paramref name="craft"/>, so a tracking network no longer follows the active craft for the rest of this lock tenure.</summary>
        public void SayViewerAim(uint flightId, uint craft) => Say(flightId, craft, false);

        /// <summary>Any thread: an operator set network <paramref name="flightId"/> back to following the active craft.</summary>
        public void SayViewerFollow(uint flightId) => Say(flightId, 0u, false);

        /// <summary>
        /// Main thread, while Gonogo does not govern: sets network <paramref name="flightId"/>
        /// back to following the active craft at once, and forgets any craft chosen for it
        /// before. Returns Kerbcast's answer as the name of its <c>AimResult</c>, or null when
        /// it has no command feeds.
        /// </summary>
        public string? FollowNow(IKerbcast kerbcast, uint flightId)
        {
            if (!_supports(ApiFeature.CommandFeeds))
            {
                return null;
            }
            var answer = kerbcast.Command.SetAim(flightId, null, KerbcastAuthority.Owner);
            if (answer == AimResult.Ok)
            {
                foreach (var said in TakeOrders())
                {
                    if (said.Feed != flightId)
                    {
                        _viewerAims.Enqueue(said);
                    }
                }
                _watches.Remove(flightId);
            }
            return answer.ToString();
        }

        /// <summary>
        /// Main thread, on a tick Gonogo does not govern: hands Kerbcast the orders it has not
        /// been given, which arrived while it was not running, so none waits for signal delay
        /// to come on. One for a saved network this scene has not loaded yet is kept.
        /// </summary>
        public void PassOnOrders(IKerbcast kerbcast, double nowUt)
        {
            if (_viewerAims.IsEmpty || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            foreach (var said in TakeOrders())
            {
                if (Undone(said.ArrivedUt, nowUt))
                {
                    continue;
                }
                if ((said.Craft != 0u && !said.Kept) || (!HasFeed(kerbcast, said.Feed) && RemembersNetwork(said.Feed)))
                {
                    _viewerAims.Enqueue(said);
                }
                else if (said.Craft == 0u)
                {
                    kerbcast.Command.SetAim(said.Feed, null, KerbcastAuthority.Owner);
                    _watches.Remove(said.Feed);
                }
                else if (kerbcast.Command.SetAim(said.Feed, Aim.Vessel(said.Craft, 0.0, false), KerbcastAuthority.Owner) == AimResult.Ok)
                {
                    _viewerAims.Enqueue(new ViewerAim(said.Feed, said.Craft, false, said.ArrivedUt));
                }
            }
        }

        private List<ViewerAim> TakeOrders()
        {
            var orders = new List<ViewerAim>();
            while (_viewerAims.TryDequeue(out var said))
            {
                orders.Add(said);
            }
            return orders;
        }

        private void Say(uint flightId, uint craft, bool kept) =>
            _viewerAims.Enqueue(new ViewerAim(flightId, craft, kept, Volatile.Read(ref _notedUt)));

        /// <summary>
        /// Main thread: keeps an aim Kerbcast refused because the camera's craft, or every
        /// member of a network, does not know the craft yet, and sends it again once one
        /// does. A newer aim, the camera's end or the craft's end drops it. Returns false,
        /// keeping nothing, for a feed that is neither a craft's own camera nor a tracking
        /// network, and for a craft the game does not have. A saved
        /// network that is not there, as in a scene <paramref name="kerbcast"/> does not run
        /// in (null), keeps any aim for the next scene, where orders are kept.
        /// </summary>
        public bool KeepAim(IKerbcast? kerbcast, uint flightId, uint craft)
        {
            if (RemembersNetwork(flightId) && (kerbcast == null || !HasFeed(kerbcast, flightId)))
            {
                Say(flightId, craft, true);
                return true;
            }
            if (kerbcast == null || !_supports(ApiFeature.CommandFeeds) || !_supports(ApiFeature.CraftIdentity)
                || !kerbcast.Cameras.TryVessel(craft, out _) || _craftExists?.Invoke(craft) == false)
            {
                return false;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null && feed.FlightId == flightId && (IsNetwork(feed) || IsCraftsOwn(feed)))
                {
                    Say(flightId, craft, true);
                    return true;
                }
            }
            return false;
        }

        /// <summary>How long ago, in game seconds, what Kerbcast says of a network was so. Unset, all of it is so now.</summary>
        public Func<uint, double>? BehindSeconds { get; set; }

        /// <summary>The craft a feed's last aim names, for a Kerbcast whose <c>SubjectPersistentId</c> is of the instant it shows; 0 for none. Unset, the subject is taken for it.</summary>
        public Func<CommandFeed, uint>? ChosenCraft { get; set; }

        /// <summary>Whether a network has been deleted and its picture still plays, by its <c>FlightId</c>: it is given no aim. Unset, none has.</summary>
        public Func<uint, bool>? Deleted { get; set; }

        /// <summary>Whether an order stands from the game time it arrived at, so that one arriving while the scene has no Kerbcast waits for the next, and a load to before one drops it. Unset, it does not.</summary>
        public Func<bool>? KeepsOrders { get; set; }

        /// <summary>Main thread, on every tick of any scene: the game time now.</summary>
        public void NoteTime(double nowUt) => Volatile.Write(ref _notedUt, nowUt);

        /* NaN from a load until the next tick, so that an order arriving between them is not taken for one of the time before it. */
        private double _notedUt = double.NaN;

        /* The saved networks of the last scene Kerbcast ran in, which the next one has again. */
        private readonly HashSet<uint> _savedNetworks = new HashSet<uint>();

        /// <summary>Whether network <paramref name="flightId"/> is saved and comes back with the next scene, so that an order for it can wait.</summary>
        public bool RemembersNetwork(uint flightId) => _savedNetworks.Contains(flightId);

        private static bool HasFeed(IKerbcast kerbcast, uint flightId)
        {
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null && feed.FlightId == flightId)
                {
                    return true;
                }
            }
            return false;
        }

        private void RememberNetworks(IKerbcast kerbcast)
        {
            /* A scene still loading may not have its networks yet. */
            if (SceneHasSettled)
            {
                _savedNetworks.Clear();
            }
            if (KeepsOrders?.Invoke() != true || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null && IsNetwork(feed) && KerbcastApiMinor5.IsSaved(feed))
                {
                    _savedNetworks.Add(feed.FlightId);
                }
            }
        }

        /* An order that arrived after the time the game is now at was undone by a load. */
        private bool Undone(double arrivedUt, double nowUt) => arrivedUt > nowUt && KeepsOrders?.Invoke() == true;

        private void DropUndoneWatches(double nowUt)
        {
            foreach (var entry in new List<KeyValuePair<uint, NetworkWatch>>(_watches))
            {
                if (entry.Value.Kept && Undone(entry.Value.ArrivedUt, nowUt))
                {
                    _watches.Remove(entry.Key);
                }
            }
        }

        private void TakeViewerAims(IKerbcast kerbcast, double nowUt)
        {
            var early = new List<ViewerAim>();
            while (_viewerAims.TryDequeue(out var said))
            {
                if (Deleted?.Invoke(said.Feed) == true || Undone(said.ArrivedUt, nowUt))
                {
                    continue;
                }
                if (said.Craft == 0u)
                {
                    _watches.Remove(said.Feed);
                    if (!StartFollowing(kerbcast, said.Feed) && RemembersNetwork(said.Feed))
                    {
                        _choices.Set(said.Feed, NetworkChoices.ActiveCraft, saved: true);
                        early.Add(said);
                    }
                    continue;
                }
                early.RemoveAll(e => e.Feed == said.Feed);
                if (_choices.FollowsActive(said.Feed))
                {
                    _followed.Remove(said.Feed);
                }
                if (NetworkFeed(kerbcast, said.Feed) is { } network)
                {
                    _choices.Set(said.Feed, said.Craft, KerbcastApiMinor5.IsSaved(network));
                }
                else if (RemembersNetwork(said.Feed))
                {
                    _choices.Set(said.Feed, said.Craft, saved: true);
                }
                _watches[said.Feed] = new NetworkWatch(said.Craft, said.Kept, said.ArrivedUt);
            }
            foreach (var said in early)
            {
                _viewerAims.Enqueue(said);
            }
        }

        private CommandFeed? NetworkFeed(IKerbcast kerbcast, uint flightId)
        {
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null && feed.FlightId == flightId && IsNetwork(feed))
                {
                    return feed;
                }
            }
            return null;
        }

        /// <summary>
        /// Main thread: what each saved network was told to watch, by its <c>FlightId</c>, to store
        /// with the game: a craft, or <see cref="NetworkChoices.ActiveCraft"/>. An order that has
        /// arrived and waits to be carried out is counted.
        /// </summary>
        public IReadOnlyDictionary<uint, uint> ChoicesToSave()
        {
            var choices = _choices.ToSave();
            foreach (var said in _viewerAims)
            {
                if (choices.ContainsKey(said.Feed) || RemembersNetwork(said.Feed))
                {
                    choices[said.Feed] = said.Craft;
                }
            }
            return choices;
        }

        /// <summary>Main thread: which game is played, by its save folder; null when it is not known.</summary>
        public void EnterGame(string? game) => _choices.EnterGame(game);

        /// <summary>
        /// Main thread, on a tick Gonogo does not govern: reads what each saved network watches
        /// from Kerbcast. With no lock held that is what the player saved it to watch, or last
        /// aimed it at.
        /// </summary>
        /// <param name="lockFree">False while another mod holds the lock: the aims are that mod's then, and no choice of the operator's.</param>
        public void ReadChoices(IKerbcast kerbcast, double realSeconds, bool lockFree)
        {
            _choices.ForgetUnsaved();
            NoteScene(realSeconds);
            if (!lockFree || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            foreach (var said in TakeOrders())
            {
                if (said.Craft != 0u && !said.Kept && NetworkFeed(kerbcast, said.Feed) != null)
                {
                    /* Kerbcast has it already, and says so below; kept, it would undo whatever the player does next. */
                    continue;
                }
                _viewerAims.Enqueue(said);
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null || !IsNetwork(feed) || !KerbcastApiMinor5.IsSaved(feed))
                {
                    continue;
                }
                var craft = AimedCraft(feed);
                if (KerbcastApiMinor5.FollowsActive(feed))
                {
                    /* Kerbcast also shows the active craft while the scene loads, and once the chosen one is gone. */
                    if (!SceneHasSettled || (_choices.TryGet(feed.FlightId, out var chosen) && chosen != NetworkChoices.ActiveCraft && _craftExists?.Invoke(chosen) == false))
                    {
                        continue;
                    }
                }
                else if (craft == 0u)
                {
                    continue;
                }
                _choices.Set(feed.FlightId, KerbcastApiMinor5.FollowsActive(feed) ? NetworkChoices.ActiveCraft : craft, saved: true);
                if (_watches.TryGetValue(feed.FlightId, out var watch) && watch.Craft != craft)
                {
                    _watches.Remove(feed.FlightId);
                }
            }
        }

        private void NoteScene(double realSeconds)
        {
            _realSeconds = realSeconds;
            _sceneSettledSince = _sceneSettled?.Invoke() == false ? (double?)null : _sceneSettledSince ?? realSeconds;
        }

        /* A feed drawn in the past goes on naming the craft before for a whole delay after an aim, so the aim itself is asked for first. */
        private uint AimedCraft(CommandFeed feed)
        {
            var chosen = ChosenCraft?.Invoke(feed) ?? 0u;
            return chosen != 0u ? chosen : feed.SubjectPersistentId;
        }

        /* A player's choice for a feed: a craft, or 0 for the active one. Kept is one Kerbcast has yet to take. */
        private readonly struct ViewerAim
        {
            public ViewerAim(uint feed, uint craft, bool kept, double arrivedUt)
            {
                Feed = feed;
                Craft = craft;
                Kept = kept;
                ArrivedUt = arrivedUt;
            }

            public uint Feed { get; }

            public double ArrivedUt { get; }

            public uint Craft { get; }

            public bool Kept { get; }
        }

        /// <summary>Whether at least one command feed is aimed at a craft Gonogo follows for it.</summary>
        public bool Following => _followed.Count > 0;

        /// <summary>The epoch of the timeline the model describes, raised when game time goes backwards and on every game load.</summary>
        public long Epoch => _epoch;

        /// <summary>
        /// A game state was loaded: Kerbcast holds the model invalid until a
        /// snapshot under a newer epoch, and nothing the old timeline merged
        /// carries over.
        /// </summary>
        /// <param name="savedChoices">What the loaded save says each network was told to watch; null when it says nothing.</param>
        public void OnGameLoaded(IReadOnlyDictionary<uint, uint>? savedChoices = null)
        {
            _choices.Load(savedChoices);
            foreach (var entry in new List<KeyValuePair<uint, NetworkWatch>>(_watches))
            {
                if (savedChoices != null && savedChoices.TryGetValue(entry.Key, out var craft) && craft != entry.Value.Craft)
                {
                    _watches.Remove(entry.Key);
                }
            }
            _networksSeen.Clear();
            _aimsChecked.Clear();
            ForgetAims();
            _epoch++;
            _pending.Clear();
            _aliases.Clear();
            _aliasVersion++;
            _lastUt = null;
            NoteTime(double.NaN);
            _places.Clear();
            _logged.Clear();
            _recordRadius.Clear();
            _sitePaths.Clear();
            _delaysHome.Clear();
            _awaited.Clear();
            _linksAsked = null;
            _relayReadings.Clear();
            DoubtWatches();
            _candidates.Clear();
            _candidatesRead = null;
            _home = null;
            _onFeedSites?.Invoke(new Dictionary<string, string>());
        }

        /// <summary>
        /// Takes one of Kerbcast's identity events. A renumbered craft is aliased at
        /// once, since it is the same craft under a new id. A merge is aliased once
        /// every scope that lists the merged craft has heard from the craft it joined
        /// after the merge, and a split undoes the merged craft's alias once every
        /// scope that lists the craft it left has heard from it after the split.
        /// </summary>
        public void OnIdentity(IdentityEvent? change)
        {
            if (change == null)
            {
                return;
            }
            switch (change.Change)
            {
                case IdentityChange.Renumber:
                    _labels.Renumber(change.PersistentId, change.OtherPersistentId);
                    TryAlias(change.PersistentId, change.OtherPersistentId, change.Ut);
                    WatchInstead(change.PersistentId, change.OtherPersistentId);
                    break;
                case IdentityChange.Merge:
                    _pending.Add(change);
                    WatchInstead(change.PersistentId, change.OtherPersistentId);
                    break;
                case IdentityChange.Split:
                    _pending.Add(change);
                    break;
            }
        }

        /// <summary>
        /// Publishes a snapshot when anything it describes may have changed, and at
        /// least every <see cref="RefreshSeconds"/>. Returns Kerbcast's answer, or
        /// null when nothing was due or the snapshot could not be built.
        /// </summary>
        /// <param name="kerbcast">Kerbcast in this scene.</param>
        /// <param name="publisher">The publisher for this lock tenure.</param>
        /// <param name="tenure">The lock tenure the publisher belongs to, as <see cref="KerbcastAuthority.Tenure"/> counts it.</param>
        /// <param name="sites">Gonogo's lens sites, or null when the capability is missing.</param>
        /// <param name="knowledge">Gonogo's craft knowledge, or null when the capability is missing.</param>
        /// <param name="nowUt">Game time now.</param>
        /// <param name="realSeconds">A monotonic real-time clock in seconds.</param>
        /// <param name="lightSpeed">How fast signals travel, in metres per second; null gives a relay no sight of its own.</param>
        public PublishResult? Publish(
            IKerbcast kerbcast,
            IWorldModelPublisher publisher,
            int tenure,
            ILensSites? sites,
            IBulkCraftKnowledge? knowledge,
            double nowUt,
            double realSeconds,
            double? lightSpeed = null)
        {
            if (_lastUt.HasValue && nowUt < _lastUt.Value)
            {
                _epoch++;
                _places.DropAfter(nowUt);
                _sitePaths.Clear();
                _relayReadings.Clear();
                DoubtWatches();
                _pending.RemoveAll(m => m.Ut > nowUt);
                if (_aliases.RemoveAll(a => a.Ut > nowUt) > 0)
                {
                    _aliasVersion++;
                }
            }
            _lastUt = nowUt;
            NoteTime(nowUt);

            if (tenure != _followTenure)
            {
                _followed.Clear();
                _refusedSincePublish.Clear();
                _networksSeen.Clear();
                _aimsChecked.Clear();
                ForgetAims();
                _choices.ForgetUnsaved();
                DoubtWatches();
                _followTenure = tenure;
            }
            NoteScene(realSeconds);
            RememberNetworks(kerbcast);
            DropUndoneWatches(nowUt);
            TakeViewerAims(kerbcast, nowUt);
            var active = _activeCraft?.Invoke();
            DropEndedWatches(kerbcast);
            var bindings = Bindings(kerbcast, sites, out var feedSites);
            _onFeedSites?.Invoke(feedSites);
            var relays = RelayScopes(knowledge, bindings, nowUt);
            var home = Home(sites, realSeconds);
            LogHome(home, bindings);
            ReadCandidates(kerbcast, knowledge, home, nowUt, realSeconds);
            SyncLensSites(sites, bindings, home);
            ReadWatchedCraft(kerbcast, sites);
            foreach (var centre in _bound.Keys)
            {
                if (IsCraft(centre))
                {
                    FollowPath(centre, sites?.KnowledgeUt(centre), nowUt, realSeconds, lightSpeed);
                }
            }
            ReadDelaysHome(sites, bindings, home, nowUt);
            _onCameraSites?.Invoke(CameraSites(bindings), nowUt);

            var scopes = new List<string>();
            foreach (var scope in bindings.Values)
            {
                if (!scopes.Contains(scope))
                {
                    scopes.Add(scope);
                }
            }
            scopes.Sort(StringComparer.Ordinal);

            var identity = _supports(ApiFeature.CraftIdentity);
            var heard = new Dictionary<string, Dictionary<uint, double?>>(StringComparer.Ordinal);
            var listed = new Dictionary<string, List<ScopeCraft>>(StringComparer.Ordinal);
            var scopeUt = new Dictionary<string, double>(StringComparer.Ordinal);
            var facts = _onKnowledge == null ? null : new List<CraftKnowledgeFact>();
            long? version = null;
            var ownSight = new Dictionary<string, List<RelaySighting>>(StringComparer.Ordinal);
            var dark = new List<string>();
            var looks = LookForCraft(relays, active, lightSpeed.HasValue && knowledge != null && home != null, realSeconds);
            foreach (var scope in scopes)
            {
                var ut = sites?.KnowledgeUt(scope);
                if (IsCraft(scope))
                {
                    ut = home != null && PathStands(scope) ? nowUt : (double?)null;
                    if (!ut.HasValue)
                    {
                        dark.Add(scope);
                    }
                }
                var crafts = new List<ScopeCraft>();
                var lastHeard = new Dictionary<uint, double?>();
                if (relays.Contains(scope))
                {
                    if (ut.HasValue && home != null && knowledge != null)
                    {
                        scopeUt[scope] = ut.Value;
                        ownSight[scope] = RelaySights(kerbcast, knowledge, scope, home, ut.Value, nowUt, realSeconds, lightSpeed, crafts, lastHeard);
                    }
                    listed[scope] = crafts;
                    heard[scope] = lastHeard;
                    continue;
                }
                if (ut.HasValue && knowledge != null)
                {
                    scopeUt[scope] = ut.Value;
                    var count = Read(knowledge, scope, ut.Value, out var read);
                    version = version.HasValue ? Math.Max(version.Value, read) : read;
                    var aheadCount = 0;
                    var midCount = 0;
                    var aheadVersion = read;
                    for (var i = 0; i < count && aheadCount == 0; i++)
                    {
                        if (_buffer[i].State != CraftKnowledgeState.Unknown && (_buffer[i].Place != null || _buffer[i].UncertaintyM.HasValue))
                        {
                            aheadCount = Read(knowledge, scope, ut.Value + VelocitySpanSeconds, ref _ahead, out aheadVersion);
                            midCount = Read(knowledge, scope, ut.Value + VelocitySpanSeconds / 2.0, ref _mid, out _);
                        }
                    }
                    foreach (var (sample0, vesselId, pid) in OnePerCraft(kerbcast, identity ? count : 0))
                    {
                        var sample = sample0;
                        facts?.Add(new CraftKnowledgeFact(scope, pid, sample.State, sample.LastKnownUt));
                        var at = ut.Value;
                        var ahead = AheadOf(sample, aheadCount, _ahead);
                        var mid = AheadOf(sample, midCount, _mid);
                        var sampleRead = read;
                        var sampleAheadVersion = aheadVersion;
                        var uncertaintyNow = sample.UncertaintyM;
                        if (sample.State != CraftKnowledgeState.Held && sample.UncertaintyM.HasValue && sample.Place != null
                            && sample.LastKnownUt.HasValue && sample.LastKnownUt.Value < at
                            && TryHeard(knowledge, scope, sample, sample.LastKnownUt.Value, out var heardSample, out var heardAhead, out var heardMid, out var heardRead, out var heardAheadVersion))
                        {
                            at = sample.LastKnownUt.Value;
                            sample = heardSample;
                            ahead = heardAhead;
                            mid = heardMid;
                            sampleRead = heardRead;
                            sampleAheadVersion = heardAheadVersion;
                        }
                        crafts.Add(new ScopeCraft(pid, vesselId, sample, at, ahead, sampleRead, sampleAheadVersion, mid, uncertaintyNow));
                        lastHeard[pid] = sample.LastKnownUt;
                    }
                }
                listed[scope] = crafts;
                heard[scope] = lastHeard;
            }

            if (facts != null)
            {
                _onKnowledge!(facts, nowUt);
            }
            SayNetworks(nowUt);
            ApplyHeardChanges(listed, heard);
            foreach (var (network, scope, craft) in looks)
            {
                if (RelayKnows(scope, craft, listed, ownSight))
                {
                    _search.Found(network, scope, craft, realSeconds);
                }
            }
            SendKeptAims(kerbcast, listed, ownSight);
            DoubtUnnamedWatches(listed, ownSight, realSeconds);
            Follow(kerbcast, active, relays, feedSites, listed, ownSight);
            _occluded = LaunchpadOccluded(kerbcast, out _occludedRangeM);

            var bindingKey = BindingKey(bindings);
            var relaySight = RelaySightKey(ownSight, listed, relays) + "|dark:" + string.Join("|", dark);
            var due = tenure != _lastTenure
                || _epoch != _lastEpoch
                || version != _lastVersion
                || bindingKey != _lastBindings
                || relaySight != _lastRelaySight
                || _aliasVersion != _lastAliasVersion
                || !_lastPublish.HasValue
                || realSeconds - _lastPublish.Value >= RefreshSeconds
                || (_framing.Active && realSeconds - _lastPublish.Value >= FramingRefreshSeconds);
            if (!due)
            {
                return null;
            }

            var knowledgeUt = nowUt;
            foreach (var ut in scopeUt.Values)
            {
                knowledgeUt = Math.Min(knowledgeUt, ut);
            }

            var builder = publisher.Begin(++_sequence, _epoch, knowledgeUt);
            PublishResult result;            var sent = false;
            try
            {
                Fill(builder, bindings, scopes, listed, ownSight);
                sent = true;
                result = publisher.Publish(builder, out var refusal);
                if (result != PublishResult.Accepted)
                {
                    LogRefused(result + (string.IsNullOrEmpty(refusal) ? "" : " " + refusal));
                }
                else
                {
                    _logged.Remove("refused");
                }
            }
            catch (Exception)
            {
                /* The real store pools builder storage, and a builder neither published nor abandoned never returns it. */
                if (!sent)
                {
                    publisher.Abandon(builder);
                }
                return null;
            }

            _lastTenure = tenure;
            _lastEpoch = _epoch;
            _lastVersion = version;
            _lastBindings = bindingKey;
            _lastRelaySight = relaySight;
            _lastAliasVersion = _aliasVersion;
            _lastPublish = realSeconds;
            _refusedSincePublish.Clear();
            LogEligibility(kerbcast);
            return result;
        }

        /*
         * Each command feed follows the active craft while the centre at its site has
         * heard from it and Kerbcast judges it in view for that feed. The aim is sent
         * only when the subject changes, and again after a new lock tenure, since a new
         * tenure starts from Kerbcast's own default. A craft still heard whose view
         * Kerbcast judges too uncertain for now stays the subject, so its return to
         * view sends no aim and leaves the framing as it was. When the craft stops
         * qualifying otherwise the feed is left to Kerbcast, which shows its own waiting view for a subject it
         * cannot watch; the API has no call that clears an aim.
         *
         * Under the lock a feed with no aim has no subject, so a tracking network that
         * follows the active craft is only ever shown by being aimed at it here, and that
         * aim clears FollowsActiveVessel. So which networks follow is the operator's choice
         * as _choices has it, and a network told to watch a chosen craft is never aimed
         * here. The network chooses its own vantage per craft, so the on-air site's Targets says
         * nothing about it: a network is aimed once any of its vantages' scopes hears the
         * active craft or a relay among them sees it.
         *
         * Kerbcast judges an aim against the last world model it was given, and this runs
         * ahead of the publish that names a newly heard craft. A network is aimed on what
         * Gonogo knows, without Kerbcast's targets to hold it back, so its first aim can be
         * refused with the craft still unknown there. A refused aim is not recorded as
         * sent: only a new model can change the answer, so it goes again after the next
         * publish.
         */
        private void Follow(IKerbcast kerbcast, uint? active, HashSet<string> relays, Dictionary<string, string> feedSites, Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight)
        {
            if (_activeCraft == null || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null)
                {
                    continue;
                }
                var network = IsNetwork(feed);
                if (network && (!_choices.FollowsActive(feed.FlightId) || Deleted?.Invoke(feed.FlightId) == true))
                {
                    continue;
                }
                var subject = active.HasValue
                    && (network
                        ? KnownToNetwork(feed.FlightId, active.Value, relays, listed, ownSight)
                        : OnRelay(feed, relays, feedSites, out var relay)
                            ? RelayKnows(relay, active.Value, listed, ownSight)
                            : Qualifies(kerbcast, feed, active.Value, feedSites, listed))
                    ? active.Value
                    : 0u;
                if (subject == 0u && active.HasValue && _followed.TryGetValue(feed.FlightId, out var aimed) && aimed == active.Value && (network || OnRelay(feed, relays, feedSites, out _) || IsHeard(feed, active.Value, feedSites, listed)))
                {
                    continue;
                }
                if (subject == 0u)
                {
                    _followed.Remove(feed.FlightId);
                    LogFollow(feed.FlightId, "none");
                    continue;
                }
                if (_followed.TryGetValue(feed.FlightId, out var sent) && sent == subject)
                {
                    continue;
                }
                if (_refusedSincePublish.Contains((feed.FlightId, subject)))
                {
                    continue;
                }
                var result = kerbcast.Command.SetAim(feed.FlightId, Aim.Vessel(subject, 0.0, false), KerbcastAuthority.Owner);
                LogFollow(feed.FlightId, subject + " result=" + result);
                if (result == AimResult.Ok)
                {
                    _followed[feed.FlightId] = subject;
                    if (!network && _watches.TryGetValue(feed.FlightId, out var before) && !before.Kept)
                    {
                        _watches.Remove(feed.FlightId);
                    }
                }
                else
                {
                    _refusedSincePublish.Add((feed.FlightId, subject));
                }
            }
        }

        private bool KnownToNetwork(uint flightId, uint craft, HashSet<string> relays, Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight)
        {
            if (!_feedScopes.TryGetValue(flightId, out var scopes))
            {
                return false;
            }
            foreach (var scope in scopes)
            {
                if (relays.Contains(scope))
                {
                    if (ownSight.TryGetValue(scope, out var seen) && seen.Exists(s => s.PersistentId == craft))
                    {
                        return true;
                    }
                }
                else if (listed.TryGetValue(scope, out var crafts) && crafts.Exists(c => c.PersistentId == craft && c.Sample.State == CraftKnowledgeState.Heard))
                {
                    return true;
                }
            }
            return false;
        }

        private bool AnyMemberKnows(uint flightId, uint craft, Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight)
        {
            if (!_feedScopes.TryGetValue(flightId, out var scopes))
            {
                return false;
            }
            foreach (var scope in scopes)
            {
                if ((ownSight.TryGetValue(scope, out var seen) && seen.Exists(s => s.PersistentId == craft))
                    || (listed.TryGetValue(scope, out var crafts) && crafts.Exists(c => c.PersistentId == craft && c.Sample.State != CraftKnowledgeState.Unknown)))
                {
                    return true;
                }
            }
            return false;
        }

        /*
         * Kerbcast names a network's craft only while the member on air knows it, and a
         * relay knows only the craft it is told to look for. So the craft is remembered
         * here for every member to look for. A load or a new lock tenure may have changed
         * what the network watches, so what is remembered is then doubted, not dropped.
         */
        private void DoubtWatches()
        {
            foreach (var watch in _watches.Values)
            {
                watch.Certain = false;
                watch.UnnamedSince = null;
            }
            _search.Clear();
            _sceneSettledSince = null;
        }

        /* A player can change a network's craft in Kerbcast itself, which says nothing of it until the member on air knows the new one. */
        private void DoubtUnnamedWatches(Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight, double realSeconds)
        {
            foreach (var entry in _watches)
            {
                var watch = entry.Value;
                if (watch.Kept || !_unnamed.Contains(entry.Key) || !AnyMemberKnows(entry.Key, watch.Craft, listed, ownSight))
                {
                    watch.UnnamedSince = null;
                    continue;
                }
                watch.UnnamedSince ??= realSeconds;
                if (realSeconds - watch.UnnamedSince.Value >= UnnamedSeconds)
                {
                    watch.Certain = false;
                }
            }
        }

        private void WatchInstead(uint craft, uint becomes)
        {
            _choices.Renumber(craft, becomes);
            foreach (var watch in _watches.Values)
            {
                if (watch.Craft == craft && becomes != 0u)
                {
                    watch.Craft = becomes;
                }
            }
        }

        private bool SceneHasSettled => _sceneSettledSince.HasValue && _realSeconds - _sceneSettledSince.Value >= SceneSettleSeconds;

        private void DropEndedWatches(IKerbcast kerbcast)
        {
            if (!_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            var feeds = new HashSet<uint>();
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null)
                {
                    feeds.Add(feed.FlightId);
                }
            }
            foreach (var network in _networksSeen)
            {
                if (!feeds.Contains(network))
                {
                    _choices.Remove(network);
                }
            }
            foreach (var entry in new List<KeyValuePair<uint, NetworkWatch>>(_watches))
            {
                /* A scene still loading may have neither its networks nor its craft yet. */
                var deleted = !feeds.Contains(entry.Key) && (_networksSeen.Contains(entry.Key) || SceneHasSettled);
                if (deleted || (SceneHasSettled && _craftExists?.Invoke(entry.Value.Craft) == false))
                {
                    _watches.Remove(entry.Key);
                }
            }
        }

        /* Refused again until a model naming the craft is published, as the aim that follows the active craft is. */
        private void SendKeptAims(IKerbcast kerbcast, Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight)
        {
            foreach (var entry in new List<KeyValuePair<uint, NetworkWatch>>(_watches))
            {
                var craft = entry.Value.Craft;
                if (!entry.Value.Kept || Deleted?.Invoke(entry.Key) == true || _refusedSincePublish.Contains((entry.Key, craft)) || !AnyMemberKnows(entry.Key, craft, listed, ownSight))
                {
                    continue;
                }
                var result = kerbcast.Command.SetAim(entry.Key, Aim.Vessel(craft, 0.0, false), KerbcastAuthority.Owner);
                LogFollow(entry.Key, "kept " + craft + " result=" + result);
                if (result == AimResult.Ok)
                {
                    entry.Value.Kept = false;
                    entry.Value.Certain = true;
                }
                else if (result == AimResult.NotCommandFeed)
                {
                    _watches.Remove(entry.Key);
                }
                else
                {
                    _refusedSincePublish.Add((entry.Key, craft));
                }
            }
        }

        /*
         * Adds to what the relays look at this tick the craft found a moment ago and the
         * next few to look for. Each goes through the same sight, size and delay rules as a
         * craft a network is known to watch, and Kerbcast tells which one is the network's by
         * cutting to the relay that knows it.
         */
        private List<(uint Network, string Scope, uint Craft)> LookForCraft(HashSet<string> relays, uint? active, bool canSee, double realSeconds)
        {
            _heldFinds.Clear();
            _search.Keep(_searching, realSeconds);
            /* Just after a load a craft has no recorded path yet, so a pass made then would find none of them and rest. */
            if (!canSee || _searching.Count == 0 || !SceneHasSettled)
            {
                return new List<(uint, string, uint)>();
            }
            var searching = new Dictionary<uint, List<string>>();
            foreach (var network in _searching)
            {
                var from = new List<string>();
                foreach (var scope in _feedScopes[network])
                {
                    if (relays.Contains(scope) && PathStands(scope))
                    {
                        from.Add(scope);
                    }
                }
                from.Sort(StringComparer.Ordinal);
                searching[network] = from;
            }
            var allowed = SearchSightChecksPerTick;
            foreach (var find in _search.Finds)
            {
                if (!IsSubject(find.Scope, find.Craft))
                {
                    AddSubject(find.Scope, find.Craft);
                    _heldFinds.Add(ReadingKey(find.Scope, find.Craft));
                    /* A craft placed by what home told the relay is looked at once more on every tick. */
                    allowed -= _relayReadings.TryGetValue(ReadingKey(find.Scope, find.Craft), out var reading) && !reading.NoPlace ? 0 : 1;
                }
            }
            var craft = new List<uint>();
            foreach (var pid in _candidates.Values)
            {
                if (pid == active)
                {
                    craft.Insert(0, pid);
                }
                else
                {
                    craft.Add(pid);
                }
            }
            var looks = _search.Next(searching, craft,
                (scope, pid) => IsSubject(scope, pid) || (_candidates.TryGetValue(scope, out var self) && self == pid),
                allowed / SightChecksPerLook, realSeconds);
            foreach (var (_, scope, pid) in looks)
            {
                AddSubject(scope, pid);
            }
            return looks;
        }

        private static string ReadingKey(string scope, uint craft) => scope + "|" + craft;

        private static bool OnRelay(CommandFeed feed, HashSet<string> relays, Dictionary<string, string> feedSites, out string scope) =>
            feedSites.TryGetValue(KerbcastLensSites.KeyFor(feed.FlightId), out scope!) && relays.Contains(scope);

        /* Kerbcast names no target at a relay before the relay's first record is published, so its word is not asked: an aim it refuses goes again after the publish. */
        private static bool RelayKnows(string relay, uint craft, Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, List<RelaySighting>> ownSight) =>
            (ownSight.TryGetValue(relay, out var seen) && seen.Exists(s => s.PersistentId == craft))
            || (listed.TryGetValue(relay, out var told) && told.Exists(c => c.PersistentId == craft));

        /* The aim is dropped first, so the network does not hold its old craft while the active one is unknown to every member. */
        private bool StartFollowing(IKerbcast kerbcast, uint flightId)
        {
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null || feed.FlightId != flightId || !IsNetwork(feed))
                {
                    continue;
                }
                kerbcast.Command.SetAim(flightId, null, KerbcastAuthority.Owner);
                _followed.Remove(flightId);
                _choices.Set(flightId, NetworkChoices.ActiveCraft, KerbcastApiMinor5.IsSaved(feed));
                return true;
            }
            return false;
        }

        private uint AwaitedCraft(uint feed) =>
            _watches.TryGetValue(feed, out var watch) && watch.Kept ? watch.Craft : 0u;

        /* Which craft each network or craft's own camera has awaited since when, oldest first, for one whose picture shows an instant before now. */
        private readonly Dictionary<uint, List<(double FromUt, uint Craft)>> _awaited = new Dictionary<uint, List<(double FromUt, uint Craft)>>();
        private const int MostAwaited = 64;

        private uint AwaitedCraftAt(uint network, double ut, double nowUt)
        {
            if (!_awaited.TryGetValue(network, out var since))
            {
                /* Nothing is known of what came before, as after a load, so the first one stands for it too. */
                _awaited[network] = since = new List<(double FromUt, uint Craft)> { (double.NegativeInfinity, AwaitedCraft(network)) };
            }
            var craft = AwaitedCraft(network);
            if (craft != since[since.Count - 1].Craft)
            {
                since.Add((nowUt, craft));
                if (since.Count > MostAwaited)
                {
                    since.RemoveAt(0);
                }
            }
            var at = since.FindLastIndex(entry => entry.FromUt <= ut);
            return since[Math.Max(0, at)].Craft;
        }

        /* Each member as it is at the instant Kerbcast speaks of: the screen holds the news for what is left of the member's delay, as it holds the picture. */
        private void SayNetworks(double nowUt)
        {
            if (_onNetworks == null)
            {
                return;
            }
            var networks = new List<NetworkFact>();
            var members = new List<NetworkMemberFact>();
            var behind = 0.0;
            var awaiting = new List<AwaitingCameraFact>();
            foreach (var (network, vantage, centre) in _members)
            {
                if (networks.Count == 0 || networks[networks.Count - 1].FlightId != network)
                {
                    members = new List<NetworkMemberFact>();
                    behind = BehindSeconds?.Invoke(network) ?? 0.0;
                    networks.Add(new NetworkFact { FlightId = network, BehindSeconds = behind, Members = members, AwaitedCraftId = AwaitedCraftAt(network, nowUt - behind, nowUt), Watches = _choices.TryGet(network, out var craft) ? craft : (uint?)null });
                }
                var member = new NetworkMemberFact { SiteKey = vantage.SiteKey, CraftId = vantage.VantagePersistentId, OnAir = vantage.Active };
                var path = centre != null && IsCraft(centre) && _sitePaths.TryGetValue(centre, out var found) ? found : null;
                var lost = path != null && (behind > 0.0 ? path.LostAt(nowUt - behind) : path.Lost);
                if (vantage.State == NetworkMemberFact.Gone || lost)
                {
                    member.State = NetworkMemberFact.NoPath;
                }
                else if (vantage.SiteKind != SiteKind.Vessel || path != null)
                {
                    member.State = vantage.State;
                    member.Occluder = vantage.Occluder;
                }
                members.Add(member);
            }
            foreach (var camera in _craftsOwn)
            {
                behind = BehindSeconds?.Invoke(camera) ?? 0.0;
                var craft = AwaitedCraftAt(camera, nowUt - behind, nowUt);
                if (craft != 0u)
                {
                    awaiting.Add(new AwaitingCameraFact(camera, craft, behind));
                }
            }
            _onNetworks(_candidateCraft, networks, awaiting, nowUt);
        }

        private bool IsCraftsOwn(CommandFeed feed) => feed.SiteKind == SiteKind.Vessel && !IsNetwork(feed);

        private bool IsNetwork(CommandFeed feed) => _supportsNetworks?.Invoke() == true && KerbcastApiMinor5.IsNetwork(feed);

        private static bool IsHeard(CommandFeed feed, uint craft, Dictionary<string, string> feedSites, Dictionary<string, List<ScopeCraft>> listed)
        {
            if (!feedSites.TryGetValue(KerbcastLensSites.KeyFor(feed.FlightId), out var scope) || !listed.TryGetValue(scope, out var crafts))
            {
                return false;
            }
            foreach (var candidate in crafts)
            {
                if (candidate.PersistentId == craft && candidate.Sample.State == CraftKnowledgeState.Heard)
                {
                    return true;
                }
            }
            return false;
        }

        private static bool Qualifies(IKerbcast kerbcast, CommandFeed feed, uint craft, Dictionary<string, string> feedSites, Dictionary<string, List<ScopeCraft>> listed)
        {
            if (!IsHeard(feed, craft, feedSites, listed))
            {
                return false;
            }
            foreach (var target in kerbcast.Command.Targets(feed.FlightId))
            {
                if (target.PersistentId == craft)
                {
                    return string.Equals(target.Eligibility, "ok", StringComparison.OrdinalIgnoreCase);
                }
            }
            return false;
        }

        /* A refused snapshot leaves every feed on the last one Kerbcast took, so the reason is said once until one is accepted. */
        private void LogRefused(string detail)
        {
            var says = LogText.WithoutFigures(detail);
            if (_log == null || (_logged.TryGetValue("refused", out var last) && last == says))
            {
                return;
            }
            _logged["refused"] = says;
            _log("[Kerbcast][WORLD] snapshot refused: " + detail);
        }

        private void LogFollow(uint feedFlightId, string detail)
        {
            if (_log == null)
            {
                return;
            }
            var key = "follow" + feedFlightId;
            if (_logged.TryGetValue(key, out var last) && last == detail)
            {
                return;
            }
            _logged[key] = detail;
            _log("[Kerbcast][WORLD] follow feed=" + feedFlightId + " subject=" + detail);
        }

        private void Fill(
            WorldModelBuilder builder,
            Dictionary<string, string> bindings,
            List<string> scopes,
            Dictionary<string, List<ScopeCraft>> listed,
            Dictionary<string, List<RelaySighting>> ownSight)
        {
            foreach (var binding in bindings)
            {
                builder.BindSite(binding.Key, binding.Value);
            }
            foreach (var alias in _aliases)
            {
                builder.Alias(alias.From, alias.To);
            }
            foreach (var scope in scopes)
            {
                builder.Scope(scope);
                foreach (var craft in listed[scope])
                {
                    Describe(builder, scope, craft);
                    Label(builder, craft.PersistentId);
                }
                if (ownSight.TryGetValue(scope, out var seen))
                {
                    foreach (var sighting in seen)
                    {
                        DescribeSighting(builder, sighting);
                        Label(builder, sighting.PersistentId);
                    }
                }
            }
        }

        private void Label(WorldModelBuilder builder, uint pid)
        {
            if (!_labels.TryLabel(pid, out var label))
            {
                return;
            }
            if (label.Name != null)
            {
                builder.Name(label.Name);
            }
            if (label.Kind != null)
            {
                builder.Kind(label.Kind);
            }
        }

        /* A relay sees where the craft was when its light left, so the record starts there and Kerbcast carries it on from that instant. */
        private static void DescribeSighting(WorldModelBuilder builder, RelaySighting sighting)
        {
            var place = sighting.Place;
            var from = place.Ut;
            var until = place.Ut + RecordValiditySeconds;
            if (place.OnSurface)
            {
                builder.Surface(sighting.PersistentId, place.BodyIndex, place.Latitude, place.Longitude, place.Altitude, from, until);
            }
            else
            {
                builder.StateVector(sighting.PersistentId, place.BodyIndex, place.Ut, new Vec3d(place.State6[0], place.State6[1], place.State6[2]), new Vec3d(place.State6[3], place.State6[4], place.State6[5]), from, until);
            }
            builder.Uncertainty(0.0, 0.0, 0.0, 0.0);
        }

        /*
         * A craft the centre has a predicted place for is aimed at the place and radius
         * the centre gives for the instant it last heard the craft, and its record starts
         * there.
         * Any other heard, seen or modelled craft is placed where the game had it when
         * the centre last knew it, and its radius is the whole of the uncertainty at
         * that instant, so it does not grow here. A held craft has nothing to carry it
         * forward, and a craft with no place on record that early, or whose uncertainty
         * cannot be bounded, has nothing to aim at: those list.
         */
        private void Describe(WorldModelBuilder builder, string scope, ScopeCraft craft)
        {
            var sample = craft.Sample;
            var pid = craft.PersistentId;
            if (sample.State != CraftKnowledgeState.Held && sample.UncertaintyM.HasValue && sample.Place != null)
            {
                DescribePredicted(builder, scope, craft, sample.Place, sample.UncertaintyM.Value);
                return;
            }
            if (sample.State == CraftKnowledgeState.Held
                || !sample.LastKnownUt.HasValue
                || !sample.UncertaintyM.HasValue
                || !_places.TryAt(craft.VesselId, sample.LastKnownUt.Value, out var place))
            {
                builder.Listed(pid);
                Log(scope, craft, "listed", null);
                return;
            }
            var from = place.Ut;
            var until = place.Ut + RecordValiditySeconds;
            if (place.OnSurface)
            {
                builder.Surface(pid, place.BodyIndex, place.Latitude, place.Longitude, place.Altitude, from, until);
            }
            else
            {
                builder.StateVector(pid, place.BodyIndex, place.Ut, new Vec3d(place.State6[0], place.State6[1], place.State6[2]), new Vec3d(place.State6[3], place.State6[4], place.State6[5]), from, until);
            }
            var publishedM = Math.Max(EndOfLifeRadius(craft, sample.UncertaintyM.Value), LaunchFramingM(craft, place.OnSurface));
            builder.Uncertainty(publishedM, 0.0, 0.0, 0.0);
            SayExtent(builder, craft);
            LogRecord(scope, craft, from, publishedM, sample.UncertaintyM.Value);
            Log(scope, craft, "positioned", sample.UncertaintyM.Value);
        }

        /*
         * Kerbcast carries a record's craft on from its instant under the body's gravity
         * and nothing else, so for a craft the centre reckons under any other
         * acceleration (drag holding it at terminal speed, an engine) it falls away from
         * the reckoned path as half the difference times the time squared. The velocity
         * is therefore given so that Kerbcast's path and the reckoned one meet at the
         * start of the record and again at the end of the span a record stands for, which
         * leaves a quarter of the error the other way about at most in the middle. The
         * reckoned path is read at the start, half way and the end of the span, so the
         * acceleration it carries is known and not assumed. With no body to take gravity
         * from, or a read missing, the velocity is the place's own motion over the span.
         * When the reckoned acceleration differs from gravity by more than a thrust threshold
         * and this Kerbcast takes a net acceleration (API 1.1), the record instead carries the
         * velocity at its start and the reckoned net acceleration, which Kerbcast holds over
         * the record's life, so there is no gravity residual left to widen the radius by.
         */
        private void DescribePredicted(WorldModelBuilder builder, string scope, ScopeCraft craft, Sitrep.Contract.CraftPlace place, double radiusM)
        {
            var position = place.Position;
            var ahead = craft.Ahead;
            var velocity = ahead == null
                ? new Vec3d(0.0, 0.0, 0.0)
                : new Vec3d(
                    (ahead.Position.X - position.X) / VelocitySpanSeconds,
                    (ahead.Position.Y - position.Y) / VelocitySpanSeconds,
                    (ahead.Position.Z - position.Z) / VelocitySpanSeconds);
            var residualM = 0.0;
            Vec3d? net = null;
            if (ahead != null && craft.MidSample?.Place is { } mid && mid.BodyIndex == place.BodyIndex && _bodyMu?.Invoke(place.BodyIndex) is double mu && mu > 0.0)
            {
                var half = VelocitySpanSeconds / 2.0;
                var r = position.Magnitude();
                var axes = new[] { position.X, position.Y, position.Z };
                var midAxes = new[] { mid.Position.X, mid.Position.Y, mid.Position.Z };
                var endAxes = new[] { ahead.Position.X, ahead.Position.Y, ahead.Position.Z };
                var published = new double[3];
                var v0s = new double[3];
                var nets = new double[3];
                var squared = 0.0;
                for (var i = 0; i < 3; i++)
                {
                    // Position at 0, half and 1 times the span: velocity at the start and the acceleration it carries.
                    var v0 = (-3.0 * axes[i] + 4.0 * midAxes[i] - endAxes[i]) / (2.0 * half);
                    var a = (axes[i] - 2.0 * midAxes[i] + endAxes[i]) / (half * half);
                    var g = -mu * axes[i] / (r * r * r);
                    var gap = g - a;
                    published[i] = v0 - 0.5 * gap * VelocitySpanSeconds;
                    v0s[i] = v0;
                    nets[i] = a;
                    squared += gap * gap;
                }
                velocity = new Vec3d(published[0], published[1], published[2]);
                residualM = Math.Sqrt(squared) * VelocitySpanSeconds * VelocitySpanSeconds / 8.0;
                if (Math.Sqrt(squared) > ThrustThreshold && _supportsAcceleration?.Invoke() == true)
                {
                    velocity = new Vec3d(v0s[0], v0s[1], v0s[2]);
                    net = new Vec3d(nets[0], nets[1], nets[2]);
                    residualM = 0.0;
                }
            }
            var ut = craft.Ut;
            builder.StateVector(craft.PersistentId, place.BodyIndex, ut, new Vec3d(position.X, position.Y, position.Z), velocity, ut, ut + RecordValiditySeconds);
            if (net is { } acceleration)
            {
                KerbcastApiMinor1.Accelerate(builder, acceleration.X, acceleration.Y, acceleration.Z);
            }
            /* The record starts at the instant the craft was last heard and Kerbcast carries it forward, so the radius has to cover how far that has aged by now. */
            var coastedM = Math.Max(EndOfLifeRadius(craft, radiusM), craft.UncertaintyNowM ?? 0.0);
            var publishedM = Math.Max(coastedM + residualM, LaunchFramingM(craft, false));
            builder.Uncertainty(publishedM, 0.0, 0.0, 0.0);
            SayExtent(builder, craft);
            LogRecord(scope, craft, ut, publishedM, radiusM);
            Log(scope, craft, place.Basis.ToString().ToLowerInvariant(), radiusM);
        }

        /* What Kerbcast then says each command feed may watch, once per craft per feed and again only when its eligibility changes; the range is context on that line and never a reason for another. */
        private void LogEligibility(IKerbcast kerbcast)
        {
            if (_log == null || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null)
                {
                    continue;
                }
                foreach (var target in kerbcast.Command.Targets(feed.FlightId))
                {
                    var key = "feed" + feed.FlightId + "|" + target.PersistentId;
                    var eligibility = target.Eligibility?.ToString() ?? "none";
                    if (_logged.TryGetValue(key, out var last) && last == eligibility)
                    {
                        continue;
                    }
                    _logged[key] = eligibility;
                    var range = double.IsNaN(target.RangeM) ? "none" : Math.Round(target.RangeM).ToString(System.Globalization.CultureInfo.InvariantCulture);
                    _log("[Kerbcast][WORLD] feed=" + feed.FlightId + " craft=" + target.PersistentId + " eligibility=" + eligibility + " rangeM=" + range);
                }
            }
        }

        /*
         * Whether a launch-site command feed that is following the active craft reports its
         * view blocked, and how far the craft is from it. Only a launch-site feed counts: a station's feed is blocked by the
         * planet whenever the craft is over the horizon, which says nothing about the pad.
         * The raw reading flickers at an edge; the framing's easing is what smooths it.
         */
        private bool LaunchpadOccluded(IKerbcast kerbcast, out double rangeM)
        {
            rangeM = double.NaN;
            if (_supportsOcclusion?.Invoke() != true || _activeCraft?.Invoke() is not uint active)
            {
                return false;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed != null
                    && feed.SiteKind == SiteKind.LaunchSite
                    && _followed.TryGetValue(feed.FlightId, out var subject)
                    && subject == active
                    && KerbcastApiMinor2.Occluded(kerbcast, feed.FlightId))
                {
                    foreach (var target in kerbcast.Command.Targets(feed.FlightId))
                    {
                        if (target.PersistentId == active)
                        {
                            rangeM = target.RangeM;
                        }
                    }
                    return true;
                }
            }
            return false;
        }

        /*
         * While a countdown to liftoff runs, the active craft is framed wider than its
         * uncertainty by the launch framing's radius, so a camera on the pad has the
         * whole climb in view when the record it holds is still a craft sitting on the
         * ground. Every other craft is framed as its record says.
         */
        private double LaunchFramingM(ScopeCraft craft, bool onGround)
        {
            return _activeCraft?.Invoke() is uint active && active == craft.PersistentId
                ? _framing.RadiusM(_realSeconds, onGround, _occluded, _occludedRangeM)
                : 0.0;
        }

        /*
         * The craft's own size, as the centre last heard it and with the canopy of a
         * parachute that is open, goes in the record's radius; Kerbcast frames that plus
         * the uncertainty and takes a nominal radius for a record that gives none, so a
         * craft whose size was not heard is left to it.
         */
        private static void SayExtent(WorldModelBuilder builder, ScopeCraft craft)
        {
            if (craft.Sample.ExtentM is double extent && extent > 0.0 && !double.IsInfinity(extent))
            {
                builder.Radius(extent);
            }
        }

        /*
         * A record is replaced by the next snapshot, one VelocitySpanSeconds on, and
         * Kerbcast holds its radius until then, so the radius is the bound at the end
         * of that span, read from the same craft a moment later, and never less than
         * the bound now. The bound grows with the age of the capture, and a record
         * made when the capture is already a second old is replaced by one made at the
         * same age, so a radius that grew across each record would widen and fall back
         * once a second; the bound at the end of the span holds the craft from the
         * start of the record to its replacement. A capture that is late is read at its
         * true age each time, so the radius keeps following it.
         */
        private static double EndOfLifeRadius(ScopeCraft craft, double radiusAtUt)
        {
            var later = craft.AheadSample;
            return later.HasValue && later.Value.UncertaintyM.HasValue && later.Value.UncertaintyM.Value > radiusAtUt
                ? later.Value.UncertaintyM.Value
                : radiusAtUt;
        }

        /*
         * What each positioned record says about its uncertainty, for finding where a
         * framing radius steps. Written when the radius moves by more than five percent
         * since the last line for the craft, and whenever the read a moment later came
         * from a different capture than the first, which would put two captures into one
         * record.
         */
        private void LogRecord(string scope, ScopeCraft craft, double validFromUt, double radiusM, double radiusAtUt)
        {
            if (_log == null)
            {
                return;
            }
            var sample = craft.Sample;
            var aheadKnown = craft.AheadSample?.LastKnownUt;
            var mixed = craft.AheadSample.HasValue && aheadKnown != sample.LastKnownUt;
            var key = scope + "|" + craft.PersistentId;
            var moved = !_recordRadius.TryGetValue(key, out var last) || Math.Abs(radiusAtUt - last) > 0.05 * Math.Max(Math.Abs(last), 1.0);
            if (!moved && !mixed)
            {
                return;
            }
            _recordRadius[key] = radiusAtUt;
            _log("[Kerbcast][RECORD] centre=" + scope + " craft=" + craft.PersistentId
                + " ut=" + Num(craft.Ut) + " from=" + Num(validFromUt) + " radiusM=" + Num(radiusM) + " radiusAtUt=" + Num(radiusAtUt) + " extentM=" + Num(craft.Sample.ExtentM)
                + " lastKnownUt=" + Num(sample.LastKnownUt) + " aheadLastKnownUt=" + Num(aheadKnown)
                + " version=" + craft.ReadVersion + " aheadVersion=" + craft.AheadVersion + (mixed ? " mixed=true" : ""));
        }

        private static string Num(double? value) =>
            value.HasValue ? Math.Round(value.Value, 3).ToString(System.Globalization.CultureInfo.InvariantCulture) : "none";

        /* One line per craft per scope, repeated only when what it says changes, so a steady craft does not fill the log every snapshot. */
        private void Log(string scope, ScopeCraft craft, string fix, double? radiusM)
        {
            if (_log == null)
            {
                return;
            }
            var says = fix + " state=" + craft.Sample.State;
            var key = scope + "|" + craft.PersistentId;
            if (_logged.TryGetValue(key, out var last) && last == says)
            {
                return;
            }
            _logged[key] = says;
            var radius = radiusM.HasValue ? " radiusM=" + Math.Round(radiusM.Value).ToString(System.Globalization.CultureInfo.InvariantCulture) : "";
            _log("[Kerbcast][WORLD] scope=" + scope + " craft=" + craft.PersistentId + " " + says + radius);
        }

        /*
         * A relay's picture counts at home only when all of it holds: a signal path home,
         * a clear line to the craft where the craft's light left it, within the sight
         * range, and a place to point at. The relay's observe time is the
         * present, since the screen holds its picture for the way home. A line the camera could not test is
         * unknown and shows nothing. The place comes from the relay's own sight when the
         * game recorded the craft at that moment, or else from what its commanding centre
         * has told it.
         */
        private List<RelaySighting> RelaySights(
            IKerbcast kerbcast,
            IBulkCraftKnowledge knowledge,
            string scope,
            string commander,
            double observeUt,
            double nowUt,
            double realSeconds,
            double? lightSpeed,
            List<ScopeCraft> fromCommander,
            Dictionary<uint, double?> lastHeard)
        {
            var seen = new List<RelaySighting>();
            if (!lightSpeed.HasValue
                || !Guid.TryParse(scope.Substring(VesselCentrePrefix.Length), out var relayId)
                || !kerbcast.Cameras.TryPersistentId(relayId, out var relayPid)
                || !_subjects.TryGetValue(scope, out var subjects))
            {
                return seen;
            }
            var vantage = NetworkVantage.Vessel(relayPid);
            Dictionary<string, double?>? extents = null;
            foreach (var pid in subjects)
            {
                if (pid == relayPid || !kerbcast.Cameras.TryVessel(pid, out var craftId))
                {
                    continue;
                }
                var cacheKey = ReadingKey(scope, pid);
                if (!_relayReadings.TryGetValue(cacheKey, out var reading) || (realSeconds - reading.AtRealSeconds >= SightRefreshSeconds && !_heldFinds.Contains(cacheKey)))
                {
                    extents ??= Extents(knowledge, commander, nowUt);
                    extents.TryGetValue(craftId.ToString(), out var extent);
                    reading = ReadSight(kerbcast, vantage, craftId, observeUt, lightSpeed.Value, realSeconds, extent);
                    _relayReadings[cacheKey] = reading;
                }
                if (reading.Sees && reading.Place is CraftPlace place)
                {
                    seen.Add(new RelaySighting(pid, place));
                    lastHeard[pid] = place.Ut;
                    continue;
                }
                if (reading.NoPlace)
                {
                    CommanderKnows(kerbcast, knowledge, vantage, commander, observeUt, craftId, pid, fromCommander, lastHeard);
                }
            }
            return seen;
        }

        /* A craft's size as its commanding centre last heard it, keyed by craft id; a craft the centre has not heard reads as absent. */
        private Dictionary<string, double?> Extents(IBulkCraftKnowledge knowledge, string commander, double nowUt)
        {
            var extents = new Dictionary<string, double?>(StringComparer.Ordinal);
            var count = Read(knowledge, commander, nowUt, out _);
            for (var i = 0; i < count; i++)
            {
                extents[_buffer[i].VesselId] = _buffer[i].ExtentM;
            }
            return extents;
        }

        private RelayReading ReadSight(IKerbcast kerbcast, NetworkVantage vantage, Guid craftId, double observeUt, double lightSpeed, double realSeconds, double? extentM)
        {
            if (!_places.TryAt(craftId, observeUt, out var atObserve) || atObserve.Position == null)
            {
                return new RelayReading(realSeconds, false, null, noPlace: true);
            }
            var nearest = KerbcastApiMinor5.Sight(kerbcast, vantage, observeUt, atObserve.BodyIndex, atObserve.Position, extentM);
            if (!nearest.Known || double.IsNaN(nearest.RangeM) || double.IsInfinity(nearest.RangeM))
            {
                return new RelayReading(realSeconds, false, null, noPlace: false);
            }
            var emitUt = observeUt - nearest.RangeM / lightSpeed;
            if (!_places.TryAt(craftId, emitUt, out var atEmit) || atEmit.Position == null)
            {
                return new RelayReading(realSeconds, false, null, noPlace: true);
            }
            var line = KerbcastApiMinor5.Sight(kerbcast, vantage, observeUt, atEmit.BodyIndex, atEmit.Position, extentM);
            return new RelayReading(realSeconds, Sees(line, extentM), atEmit, noPlace: false);
        }

        private void CommanderKnows(IKerbcast kerbcast, IBulkCraftKnowledge knowledge, NetworkVantage vantage, string commander, double observeUt, Guid craftId, uint pid, List<ScopeCraft> fromCommander, Dictionary<uint, double?> lastHeard)
        {
            var count = Read(knowledge, commander, observeUt, out var version);
            var idText = craftId.ToString();
            for (var i = 0; i < count; i++)
            {
                var sample = _buffer[i];
                if (sample.VesselId != idText || sample.Place == null || !sample.UncertaintyM.HasValue || sample.State == CraftKnowledgeState.Unknown || sample.State == CraftKnowledgeState.Held)
                {
                    continue;
                }
                var position = sample.Place.Position;
                var line = KerbcastApiMinor5.Sight(kerbcast, vantage, observeUt, sample.Place.BodyIndex, new[] { position.X, position.Y, position.Z }, sample.ExtentM);
                if (Sees(line, sample.ExtentM))
                {
                    fromCommander.Add(new ScopeCraft(pid, craftId, sample, observeUt, null, version, version, null));
                    lastHeard[pid] = sample.LastKnownUt;
                }
                return;
            }
        }

        /*
         * Whether a craft's pictures can reach home, and how long they take. Kerbcast
         * draws a command camera's picture as the light reaches its lens now, whatever
         * instant the model describes, so the screen holds the picture for that delay
         * and the model describes the present for as long as the path stands.
         *
         * The delay is how far the craft's frontier runs behind. The frontier moves in
         * courier ticks, so a reading is up to a tick too long and never too short. It
         * moves only once a whole delay has passed since the path was first seen, since
         * it returned, or since signal delay was switched on, so until then the delay is
         * the length of the route the game has the craft on, or not known with no route to
         * read, when a frontier that stands still says nothing either. With signal delay off, or
         * with nothing governed, there is no frontier to follow and only the route and
         * the game's own word of the link are read.
         *
         * The game saying the link has come or gone is taken at once. The frontier alone
         * says so late: it stands still between two ticks, so nothing is called lost
         * before PathLostSeconds. A paused game moves neither clock.
         */
        private void FollowPath(string scope, double? deliveredUt, double nowUt, double realSeconds, double? lightSpeed)
        {
            var craft = scope.Substring(VesselCentrePrefix.Length);
            /* A route is costly to find, so none is looked for where nobody would see the difference. */
            var asked = _onShow == null || _watchedCraft.Contains(scope);
            var linked = asked ? _linkedHome?.Invoke(craft) : null;
            var known = _sitePaths.TryGetValue(scope, out var path)
                && nowUt >= path.SeenUt && realSeconds - path.SeenRealSeconds <= UnfollowedSeconds;
            var settling = Settling(nowUt, realSeconds);
            var lostInTheSave = linked == false && settling && !(known && path!.Linked == true);
            if (lostInTheSave)
            {
                linked = null;
            }
            var takesTime = lightSpeed.HasValue;
            /* Until the host has taken in a revert its frontier is still the abandoned timeline's, ahead of the present, and says nothing. */
            var frontier = takesTime && deliveredUt <= nowUt ? deliveredUt : null;
            var wayHome = !(lightSpeed is double speed) ? 0.0
                : asked && _routeMetres?.Invoke(craft) is double metres ? metres / speed : (double?)null;
            var route = wayHome is double exact ? SaidDelay(exact) : (double?)null;

            if (!known)
            {
                if (frontier == null && route == null && linked != false)
                {
                    _sitePaths.Remove(scope);
                    return;
                }
                _sitePaths[scope] = path = new SitePath();
            }
            if (!known || path!.TakesTime != takesTime || (path.Unsettled && !settling && linked == false))
            {
                Restart(path!, frontier, route, linked, nowUt, realSeconds, takesTime);
                path!.Unsettled = lostInTheSave;
                return;
            }

            path.Unsettled = lostInTheSave;
            var wasLost = path.Lost;
            var said = path.DelaySeconds;
            /* A route not asked about until now changed when the frontier stopped, and one that is followed changes as it is read. */
            var changedUt = path.Linked == true && linked == true ? nowUt : Math.Min(path.StoodUt, nowUt);
            var paused = nowUt <= path.SeenUt;
            path.SeenUt = nowUt;
            path.SeenRealSeconds = realSeconds;
            if (!(frontier is double delivered))
            {
                path.DeliveredUt = null;
                path.Moved = false;
                path.Lost = linked.HasValue ? linked == false : path.Lost && _linkedHome != null;
                path.StoodUt = nowUt;
                path.StoodRealSeconds = realSeconds;
            }
            else if (path.DeliveredUt == null)
            {
                path.DeliveredUt = delivered;
                path.StoodUt = nowUt + (path.DelaySeconds ?? 0.0);
                path.StoodRealSeconds = realSeconds;
            }
            else if (delivered > path.DeliveredUt)
            {
                path.DeliveredUt = delivered;
                Say(path, SaidDelay(nowUt - delivered), !path.Moved);
                path.Moved = true;
                path.Lost = false;
                path.StoodUt = nowUt;
                path.StoodRealSeconds = realSeconds;
            }
            else if (paused || nowUt < path.StoodUt)
            {
                path.StoodRealSeconds = realSeconds;
            }
            else if (linked != true && path.DelaySeconds.HasValue && realSeconds - path.StoodRealSeconds >= PathLostSeconds)
            {
                /* With a link that stands, the frontier waits only because the route has grown. */
                path.Lost = true;
            }
            if (!path.Moved && route is double way)
            {
                /* The frontier is due to move one delay after it stood, so a delay found or grown since then makes it due later. */
                var before = path.DelaySeconds ?? 0.0;
                Say(path, way, false);
                if (path.DelaySeconds > before)
                {
                    path.StoodUt += path.DelaySeconds.Value - before;
                    path.StoodRealSeconds = realSeconds;
                }
            }
            if (path.Linked == true && linked == false)
            {
                path.Lost = true;
            }
            else if (path.Linked != true && linked == true && (path.Lost || wasLost))
            {
                /* The frontier is not due to move again until what is sent now arrives. */
                path.Lost = false;
                path.StoodUt = nowUt + (path.DelaySeconds ?? 0.0);
                path.StoodRealSeconds = realSeconds;
            }
            if (path.Lost && !wasLost)
            {
                path.LostUt = path.Linked == true && linked == false ? nowUt : path.StoodUt;
                path.ReturnedUt = null;
                path.ReturnSupposed = false;
            }
            else if (wasLost && !path.Lost && path.Linked == null && OnlyGrew(path, said, route, nowUt))
            {
                path.LostUt = null;
                path.ReturnedUt = null;
            }
            else if (wasLost && !path.Lost)
            {
                path.ReturnSupposed = path.Linked == null && linked == true;
                path.ReturnedUt = path.Moved && path.DeliveredUt > path.LostUt ? path.DeliveredUt : nowUt;
                if (!path.Moved)
                {
                    /* Its delay may only now be known, and the news of it is still nothing until one delay from here. */
                    path.LostUt = Math.Min(path.LostUt ?? nowUt, nowUt - (path.DelaySeconds ?? 0.0));
                }
            }
            else if (path.ReturnSupposed && path.Moved && path.StoodUt == nowUt && path.DeliveredUt is double heard)
            {
                path.ReturnedUt = Math.Min(path.ReturnedUt ?? heard, Math.Max(path.LostUt ?? heard, heard));
                path.ReturnSupposed = false;
            }
            path.Linked = linked;
            if (route.HasValue || path.Delays.Count == 0 || path.DelaySeconds != said)
            {
                NoteDelay(path, wayHome ?? path.DelaySeconds, changedUt, nowUt);
            }
        }

        /*
         * Whether a loss taken from a frontier that stood still, with no word of the link, was only a route that grew. A
         * frontier that moves again after a loss has passed the moment of it, and one that waited out a longer route has
         * not. Where it has not moved yet, the route now read says how long it had to wait.
         */
        private static bool OnlyGrew(SitePath path, double? said, double? route, double nowUt) =>
            path.LostUt is double lost
            && (path.Moved && path.StoodUt == nowUt
                ? path.DeliveredUt < lost
                : route is double way && said is double before && nowUt - lost <= way - before);

        /*
         * Pictures sent before a change of route still take as long as the route they left on. A change of route is noted
         * as it is. A delay that grows or shrinks steadily is noted in steps, each at least as long as the delay it stands
         * for, or a craft moving at near the speed of light would add a delay with every reading.
         */
        private void NoteDelay(SitePath path, double? delay, double fromUt, double nowUt)
        {
            if (!(delay is double seconds))
            {
                return;
            }
            var step = path.SteadyStep(seconds, nowUt);
            var said = SaidDelay(seconds);
            var delays = path.Delays;
            if (delays.Count > 0)
            {
                var last = delays[delays.Count - 1];
                if (said <= last.Seconds && said >= path.LongestSinceNoted - Math.Max(DelaySlackSeconds, step))
                {
                    path.LongestSinceNoted = Math.Max(path.LongestSinceNoted, said);
                    return;
                }
                if (fromUt <= last.FromUt)
                {
                    fromUt = last.FromUt;
                    delays.RemoveAt(delays.Count - 1);
                }
                else if (said > last.Seconds)
                {
                    said = SaidDelay(seconds + step);
                }
            }
            delays.Add(new SiteDelay(fromUt, said));
            path.LongestSinceNoted = SaidDelay(seconds);
            while (delays.Count > DelaysAlwaysKept && path.FirstDelayIsOver(nowUt - (delays.Count > DelaysKeptPastHome ? 0.0 : _longestDelayHome)))
            {
                delays.RemoveAt(0);
            }
        }

        /*
         * The game puts its comms network back together over the first frames after a load, and until then no craft
         * has a route. That is not a loss, and said as one it would stay on screen for the craft's whole delay. A craft
         * with no route once this is over has been lost since before the game was saved.
         */
        private bool Settling(double nowUt, double realSeconds)
        {
            if (!(_linksAsked is { } last) || nowUt < last.Ut || realSeconds - last.RealSeconds > UnfollowedSeconds)
            {
                _networkSettles = (nowUt, realSeconds);
            }
            _linksAsked = (nowUt, realSeconds);
            if (_networkSettles is { } since && nowUt - since.Ut >= NetworkSettleSeconds && realSeconds - since.RealSeconds >= NetworkSettleSeconds)
            {
                _networkSettles = null;
            }
            return _networkSettles.HasValue;
        }

        /* A path first seen, or one the switch of signal delay has given another delay. What was lost before is news already shown. */
        private void Restart(SitePath path, double? frontier, double? route, bool? linked, double nowUt, double realSeconds, bool takesTime)
        {
            path.TakesTime = takesTime;
            path.Delays.Clear();
            path.ReadUt = null;
            NoteDelay(path, route, nowUt, nowUt);
            path.ReturnSupposed = false;
            path.DeliveredUt = frontier;
            path.DelaySeconds = route;
            path.Moved = false;
            path.Lost = linked == false || (path.Lost && linked == null);
            path.LostUt = path.Lost ? Math.Min(path.LostUt ?? nowUt, nowUt - (path.DelaySeconds ?? 0.0)) : (double?)null;
            path.ReturnedUt = null;
            path.Linked = linked;
            path.StoodUt = route is double way ? nowUt + way : nowUt;
            path.StoodRealSeconds = realSeconds;
            path.SeenUt = nowUt;
            path.SeenRealSeconds = realSeconds;
        }

        /* Rises at once and falls only past the slack, so a figure that steps does not move the picture with it. */
        private static void Say(SitePath path, double delay, bool replace)
        {
            if (replace || !(path.DelaySeconds is double said) || delay > said || delay < said - DelaySlackSeconds)
            {
                path.DelaySeconds = delay;
            }
        }

        private readonly Dictionary<string, double> _delaysHome = new Dictionary<string, double>(StringComparer.Ordinal);
        private double _longestDelayHome;
        private readonly HashSet<string> _besideHome = new HashSet<string>(StringComparer.Ordinal);
        private (string Home, IReadOnlyList<GroundNode> Nodes)? _besideHomeRead;

        /// <summary>Every ground station in the scene. Unset, none is known but home.</summary>
        public Func<IReadOnlyList<GroundNode>>? GroundNodes { get; set; }

        /// <summary>
        /// How old a site's picture is once it is at home, in game seconds, at the last governed
        /// tick and by the site's own key: one way home by the route the picture left on. A craft
        /// out of contact keeps the delay it had, a ground station on home's own body counts as
        /// none, and it is null for one on another body and for a craft whose delay has never
        /// been known.
        /// </summary>
        public double? DelayHome(string siteKey) => _delaysHome.TryGetValue(siteKey, out var delay) ? delay : (double?)null;

        /// <summary>
        /// The longest of every site's delay to home at the last governed tick, in game seconds,
        /// counting a longer route that no picture has come home by yet.
        /// </summary>
        public double LongestDelayHome => _longestDelayHome;

        /* No capability gives the way from one ground station to another. On one body it is a fraction of a second, too
           short to draw a picture in the past for, and the browser still holds the picture for it. */
        private void ReadDelaysHome(ILensSites? sites, Dictionary<string, string> bindings, string? home, double nowUt)
        {
            _delaysHome.Clear();
            _longestDelayHome = 0.0;
            ReadBesideHome(sites, home);
            foreach (var binding in bindings)
            {
                var path = IsCraft(binding.Value) && _sitePaths.TryGetValue(binding.Value, out var found) ? found : null;
                var delay = IsCraft(binding.Value) ? path?.PictureDelay(nowUt) : _besideHome.Contains(binding.Value) ? 0.0 : (double?)null;
                if (delay.HasValue)
                {
                    _longestDelayHome = Math.Max(_longestDelayHome, Math.Max(delay.Value, path?.Delays[path.Delays.Count - 1].Seconds ?? 0.0));
                    _delaysHome[binding.Key] = delay.Value;
                }
            }
        }

        private void ReadBesideHome(ILensSites? sites, string? home)
        {
            var nodes = GroundNodes?.Invoke() ?? Array.Empty<GroundNode>();
            if (home != null && _besideHomeRead is { } read && read.Home == home && ReferenceEquals(read.Nodes, nodes))
            {
                return;
            }
            _besideHome.Clear();
            _besideHomeRead = null;
            if (sites == null || home == null)
            {
                return;
            }
            _besideHome.Add(home);
            var placed = new List<(string Centre, int BodyIndex)>();
            foreach (var node in nodes)
            {
                if ((sites.GroundStationNamed(node.NodeName) ?? sites.GroundStationNear(node.BodyIndex, node.Latitude, node.Longitude)) is { } centre)
                {
                    placed.Add((centre, node.BodyIndex));
                }
            }
            foreach (var (centre, bodyIndex) in placed)
            {
                if (placed.Exists(other => other.Centre == home && other.BodyIndex == bodyIndex))
                {
                    _besideHome.Add(centre);
                }
            }
            _besideHomeRead = (home, nodes);
        }

        private bool PathStands(string scope) => _sitePaths.TryGetValue(scope, out var path) && !path.Lost;

        /* Rounded up, so the figure said is never shorter than the path. */
        private static double SaidDelay(double seconds) => Math.Ceiling(Math.Max(0.0, seconds) * 10.0 - 1e-6) / 10.0;

        /* Every site a frame can come from, and every craft that could join a network, so its delay is known before its first frame. */
        private List<CameraSiteFact> CameraSites(Dictionary<string, string> bindings)
        {
            var facts = new List<CameraSiteFact>();
            foreach (var binding in bindings)
            {
                facts.Add(SiteFact(binding.Key, binding.Value));
            }
            foreach (var candidate in _candidates)
            {
                var siteKey = VesselSitePrefix + candidate.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
                if (!bindings.ContainsKey(siteKey))
                {
                    facts.Add(SiteFact(siteKey, candidate.Key));
                }
            }
            facts.Sort((a, b) => string.CompareOrdinal(a.SiteKey, b.SiteKey));
            return facts;
        }

        /// <summary>
        /// Every site a command camera stands at or can cut to while Gonogo governs no feed:
        /// each with no delay while signal delay is off, and each craft with the delay of its
        /// route home while it is on and another mod or the player has the lock. A craft the
        /// game says is out of contact is said to be lost either way. The place of each camera's
        /// lens is told too, so a command to one made or moved meanwhile has somewhere to go,
        /// and what each network and its members do now, as a governed tick does.
        /// </summary>
        /// <param name="knowledge">Gonogo's craft knowledge, which says which craft could join a network; null names none.</param>
        /// <param name="lightSpeed">How fast signals travel, in metres per second; null while signal delay is off.</param>
        public IReadOnlyList<CameraSiteFact> UngovernedSites(IKerbcast kerbcast, ILensSites? sites, double nowUt, double realSeconds, double? lightSpeed, IBulkCraftKnowledge? knowledge = null)
        {
            _members.Clear();
            var facts = new SortedDictionary<string, CameraSiteFact>(StringComparer.Ordinal);
            if (!_supports(ApiFeature.CommandFeeds))
            {
                return Array.Empty<CameraSiteFact>();
            }
            ReadWatchedCraft(kerbcast, sites);
            var lenses = new Dictionary<string, string>(StringComparer.Ordinal);
            void Say(string siteKey, SiteKind kind, uint craft, uint feed, bool lens)
            {
                if (string.IsNullOrEmpty(siteKey) || (!lens && facts.ContainsKey(siteKey)))
                {
                    return;
                }
                var centre = CentreAt(kerbcast, sites, siteKey, kind, craft, feed);
                if (lens && centre != null)
                {
                    lenses[KerbcastLensSites.KeyFor(feed)] = centre;
                }
                if (facts.ContainsKey(siteKey))
                {
                    return;
                }
                if (centre != null && IsCraft(centre))
                {
                    FollowPath(centre, null, nowUt, realSeconds, lightSpeed);
                    facts[siteKey] = SiteFact(siteKey, centre);
                    return;
                }
                facts[siteKey] = new CameraSiteFact(siteKey, centre ?? (kind == SiteKind.Vessel ? siteKey : "ground:" + siteKey),
                    lightSpeed.HasValue ? (double?)null : 0.0);
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null)
                {
                    continue;
                }
                Say(feed.SiteKey, feed.SiteKind, feed.VantagePersistentId, feed.FlightId, true);
                if (IsNetwork(feed))
                {
                    foreach (var vantage in KerbcastApiMinor5.Vantages(kerbcast, feed.FlightId))
                    {
                        Say(vantage.SiteKey, vantage.SiteKind, vantage.VantagePersistentId, feed.FlightId, false);
                        if (!string.IsNullOrEmpty(vantage.SiteKey))
                        {
                            _members.Add((feed.FlightId, vantage, CentreAt(kerbcast, sites, vantage.SiteKey, vantage.SiteKind, vantage.VantagePersistentId, feed.FlightId)));
                        }
                    }
                }
            }
            ReadCandidates(kerbcast, knowledge, Home(sites, realSeconds), nowUt, realSeconds);
            foreach (var candidate in _candidates)
            {
                Say(VesselSitePrefix + candidate.Value.ToString(System.Globalization.CultureInfo.InvariantCulture), SiteKind.Vessel, candidate.Value, 0, false);
            }
            _onFeedSites?.Invoke(lenses);
            SayNetworks(nowUt);
            return new List<CameraSiteFact>(facts.Values);
        }

        private void ReadWatchedCraft(IKerbcast kerbcast, ILensSites? sites)
        {
            _watchedCraft.Clear();
            if (_onShow == null || !_supports(ApiFeature.CommandFeeds))
            {
                return;
            }
            void Add(string siteKey, SiteKind kind, uint craft, uint feed)
            {
                if (kind == SiteKind.Vessel && CentreAt(kerbcast, sites, siteKey, kind, craft, feed) is { } centre)
                {
                    _watchedCraft.Add(centre);
                }
            }
            var membersRead = _networksRead?.Invoke() == true;
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null || !(_onShow(feed.FlightId) || (membersRead && IsNetwork(feed))))
                {
                    continue;
                }
                Add(feed.SiteKey, feed.SiteKind, feed.VantagePersistentId, feed.FlightId);
                if (IsNetwork(feed))
                {
                    foreach (var vantage in KerbcastApiMinor5.Vantages(kerbcast, feed.FlightId))
                    {
                        Add(vantage.SiteKey, vantage.SiteKind, vantage.VantagePersistentId, feed.FlightId);
                    }
                }
            }
        }

        private CameraSiteFact SiteFact(string siteKey, string scope) => _sitePaths.TryGetValue(scope, out var path)
            ? new CameraSiteFact(siteKey, scope, path.DelaySeconds, path.LostUt, path.ReturnedUt, path.Delays.ToArray())
            : new CameraSiteFact(siteKey, scope, null);

        private static bool IsCraft(string scope) => scope.StartsWith(VesselCentrePrefix, StringComparison.Ordinal);

        private static string RelaySightKey(Dictionary<string, List<RelaySighting>> ownSight, Dictionary<string, List<ScopeCraft>> listed, HashSet<string> relays)
        {
            var keys = new List<string>();
            foreach (var relay in relays)
            {
                if (ownSight.TryGetValue(relay, out var seen))
                {
                    foreach (var sighting in seen)
                    {
                        keys.Add(relay + ":" + sighting.PersistentId);
                    }
                }
                if (listed.TryGetValue(relay, out var crafts))
                {
                    foreach (var craft in crafts)
                    {
                        keys.Add(relay + "~" + craft.PersistentId);
                    }
                }
            }
            keys.Sort(StringComparer.Ordinal);
            return string.Join("|", keys);
        }

        private readonly struct RelaySighting
        {
            public RelaySighting(uint persistentId, CraftPlace place)
            {
                PersistentId = persistentId;
                Place = place;
            }

            public uint PersistentId { get; }

            public CraftPlace Place { get; }
        }

        /// <summary>What has been seen of the path from home to one craft that carries a camera's lens.</summary>
        private sealed class SitePath
        {
            /// <summary>The newest instant of home's knowledge that has reached the craft; null while nothing tells.</summary>
            public double? DeliveredUt;

            /// <summary>One way home, kept through a loss for what was sent before it; null while nothing gives it.</summary>
            public double? DelaySeconds;

            /// <summary>The delays the path has had, oldest first, each from the game time it began; the first also covers what was sent before it.</summary>
            public readonly List<SiteDelay> Delays = new List<SiteDelay>();

            /// <summary>
            /// How old the newest picture home can show at <paramref name="nowUt"/> is: each picture
            /// takes as long as the route it left on, and those sent before a change play out first.
            /// </summary>
            public double? PictureDelay(double nowUt)
            {
                for (var i = 0; i < Delays.Count; i++)
                {
                    if (i + 1 == Delays.Count)
                    {
                        return Delays[i].Seconds;
                    }
                    var change = Delays[i + 1].FromUt;
                    if (nowUt - Math.Max(Delays[i].Seconds, Delays[i + 1].Seconds) < change)
                    {
                        return Math.Max(Delays[i].Seconds, nowUt - change);
                    }
                }
                return null;
            }

            /// <summary>Whether every picture sent under the first of several delays was home by <paramref name="ut"/>, and the next delay's had begun to arrive.</summary>
            public bool FirstDelayIsOver(double ut) => ut - Math.Max(Delays[0].Seconds, Delays[1].Seconds) >= Delays[1].FromUt;

            /// <summary>The longest the delay has read since the last of <see cref="Delays"/> was noted, which may be a step longer.</summary>
            public double LongestSinceNoted;

            /// <summary>The game time the delay was last read at for <see cref="Delays"/>; null before the first reading.</summary>
            public double? ReadUt;

            private double _readSeconds;
            private double _readRate;

            /// <summary>
            /// Takes a reading of the delay and gives the step to note it in: none for a change of
            /// route, which one reading shows and the one before it does not.
            /// </summary>
            public double SteadyStep(double seconds, double nowUt)
            {
                var change = seconds - _readSeconds;
                var passed = nowUt - ReadUt ?? 0.0;
                var rate = passed > 0.0 ? change / passed : 0.0;
                var steady = rate * _readRate > 0.0 ? Math.Min(Math.Abs(rate), Math.Abs(_readRate)) : 0.0;
                ReadUt = nowUt;
                _readSeconds = seconds;
                _readRate = rate;
                var step = DelayStepShare * Math.Min(1.0, steady) * seconds;
                return Math.Abs(change) > step ? 0.0 : step;
            }

            /// <summary>Whether signal delay was on when the path was last looked at.</summary>
            public bool TakesTime;

            /// <summary>Whether the frontier has been seen to move, before which its age may be left from an earlier bind.</summary>
            public bool Moved;

            public bool Lost;

            /// <summary>Whether the path was lost at game time <paramref name="ut"/>, as far back as the last loss is known.</summary>
            public bool LostAt(double ut) => LostUt is double lost && ut >= lost && !(ReturnedUt is double returned && ut >= returned);

            /// <summary>Whether the craft had no route when last asked, too soon after a load to be called lost.</summary>
            public bool Unsettled;

            /// <summary>The game time the path was last lost at; null when it has not been.</summary>
            public double? LostUt;

            /// <summary>The game time that path came back at; null while it is lost.</summary>
            public double? ReturnedUt;

            /// <summary>Whether <see cref="ReturnedUt"/> is only when the link was found to stand; the frontier moving again tells when it came back.</summary>
            public bool ReturnSupposed;

            /// <summary>What the game last said of the link home; null when it cannot be asked.</summary>
            public bool? Linked;

            /// <summary>The game time the frontier last moved at, or is next due to move at after the link has come back.</summary>
            public double StoodUt;

            public double StoodRealSeconds;

            public double SeenUt;

            public double SeenRealSeconds;
        }

        private readonly struct RelayReading
        {
            public RelayReading(double atRealSeconds, bool sees, CraftPlace? place, bool noPlace)
            {
                AtRealSeconds = atRealSeconds;
                Sees = sees;
                Place = place;
                NoPlace = noPlace;
            }

            public double AtRealSeconds { get; }

            public bool Sees { get; }

            public CraftPlace? Place { get; }

            public bool NoPlace { get; }
        }

        private readonly struct ScopeCraft
        {
            public ScopeCraft(uint persistentId, Guid vesselId, CraftKnowledgeSample sample, double ut, CraftKnowledgeSample? aheadSample, long readVersion, long aheadVersion, CraftKnowledgeSample? midSample, double? uncertaintyNowM = null)
            {
                UncertaintyNowM = uncertaintyNowM;
                MidSample = midSample;
                PersistentId = persistentId;
                VesselId = vesselId;
                Sample = sample;
                Ut = ut;
                AheadSample = aheadSample;
                ReadVersion = readVersion;
                AheadVersion = aheadVersion;
            }

            public uint PersistentId { get; }

            public Guid VesselId { get; }

            /// <summary>The uncertainty at the scope's read instant, which has grown with the age of the capture the record starts from; null where the record starts at the read instant.</summary>
            public double? UncertaintyNowM { get; }

            public CraftKnowledgeSample Sample { get; }

            /// <summary>The instant the record describes: the one the centre last heard the craft at, or the scope's read instant for a craft with no predicted place.</summary>
            public double Ut { get; }

            /// <summary>The craft as the centre reads it a moment after <see cref="Ut"/>, for its velocity and the way its uncertainty is growing; null when that read does not list it.</summary>
            public CraftKnowledgeSample? AheadSample { get; }

            /// <summary>The craft as the centre reads it half the span after <see cref="Ut"/>, which with the two reads either side gives its acceleration; null when that read does not list it.</summary>
            public CraftKnowledgeSample? MidSample { get; }

            /// <summary>The knowledge board version of the read at <see cref="Ut"/>.</summary>
            public long ReadVersion { get; }

            /// <summary>The knowledge board version of the read a moment after <see cref="Ut"/>.</summary>
            public long AheadVersion { get; }

            /// <summary>The craft's predicted place a moment after <see cref="Ut"/>, for its velocity; null when it has none there or was not placed.</summary>
            public Sitrep.Contract.CraftPlace? Ahead =>
                Sample.Place != null && AheadSample?.Place is { } later && later.BodyIndex == Sample.Place.BodyIndex ? later : null;
        }

        /// <summary>Each command feed's site key, and every vantage of a tracking network, mapped to the scope of the centre at that site; unresolved sites are left out.</summary>
        private Dictionary<string, string> Bindings(IKerbcast kerbcast, ILensSites? sites, out Dictionary<string, string> feedSites)
        {
            var bindings = new Dictionary<string, string>(StringComparer.Ordinal);
            feedSites = new Dictionary<string, string>(StringComparer.Ordinal);
            _feedScopes.Clear();
            _members.Clear();
            _craftsOwn.Clear();
            _subjects.Clear();
            _searching.Clear();
            _unnamed.Clear();
            if (!_supports(ApiFeature.CommandFeeds))
            {
                return bindings;
            }
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null)
                {
                    continue;
                }
                if (IsCraftsOwn(feed))
                {
                    _craftsOwn.Add(feed.FlightId);
                }
                if (!string.IsNullOrEmpty(feed.SiteKey))
                {
                    var centre = CentreAt(kerbcast, sites, feed.SiteKey, feed.SiteKind, feed.VantagePersistentId, feed.FlightId);
                    if (centre != null)
                    {
                        feedSites[KerbcastLensSites.KeyFor(feed.FlightId)] = centre;
                        if (!bindings.ContainsKey(feed.SiteKey))
                        {
                            bindings[feed.SiteKey] = centre;
                        }
                        if (IsCraftsOwn(feed))
                        {
                            _feedScopes[feed.FlightId] = new HashSet<string>(StringComparer.Ordinal) { centre };
                        }
                        AddSubject(centre, feed);
                    }
                }
                if (IsNetwork(feed))
                {
                    BindVantages(kerbcast, sites, feed, bindings);
                }
            }
            return bindings;
        }

        /*
         * A network scores every vantage on what that vantage's own site knows, so every
         * one has to be bound and not only the one on air. Binding one at the moment of a
         * cut is too late, since a new binding holds its knowledge for one more delay.
         */
        private void BindVantages(IKerbcast kerbcast, ILensSites? sites, CommandFeed feed, Dictionary<string, string> bindings)
        {
            ReadWatch(feed);
            var scopes = new HashSet<string>(StringComparer.Ordinal);
            _feedScopes[feed.FlightId] = scopes;
            foreach (var vantage in KerbcastApiMinor5.Vantages(kerbcast, feed.FlightId))
            {
                if (string.IsNullOrEmpty(vantage.SiteKey))
                {
                    LogUnbound(feed.FlightId, "(no site key)", vantage.SiteKind);
                    continue;
                }
                var centre = CentreAt(kerbcast, sites, vantage.SiteKey, vantage.SiteKind, vantage.VantagePersistentId, feed.FlightId);
                _members.Add((feed.FlightId, vantage, centre));
                if (centre == null)
                {
                    LogUnbound(feed.FlightId, vantage.SiteKey, vantage.SiteKind);
                    continue;
                }
                scopes.Add(centre);
                if (!bindings.ContainsKey(vantage.SiteKey))
                {
                    bindings[vantage.SiteKey] = centre;
                }
                AddSubject(centre, feed);
            }
        }

        /*
         * What a network was told to watch is remembered, and Kerbcast is asked only for one
         * nothing is remembered of: made in Kerbcast's own window, or from a save made by an
         * older version. Its aim is no answer for any other, since an aim that follows the
         * active craft is brought back in the next scene as if that craft had been chosen.
         */
        private void ReadWatch(CommandFeed feed)
        {
            var id = feed.FlightId;
            _watches.TryGetValue(id, out var watch);
            var aimed = AimedCraft(feed);
            NoteMovedAim(feed, aimed);
            /* A saved network's own aim waits for the scene's craft after the lock is taken, and until then it reads as following. */
            var unaimed = KerbcastApiMinor5.FollowsActive(feed);
            var mayBeAimedYet = unaimed && KerbcastApiMinor5.IsSaved(feed) && !SceneHasSettled;
            if (!_choices.TryGet(id, out var choice))
            {
                if (unaimed && watch?.Kept != true)
                {
                    if (mayBeAimedYet)
                    {
                        return;
                    }
                    if (!_networksSeen.Contains(id))
                    {
                        _choices.Set(id, NetworkChoices.ActiveCraft, KerbcastApiMinor5.IsSaved(feed));
                    }
                }
                else if ((watch?.Kept == true ? watch.Craft : aimed) is var craft && craft != 0u)
                {
                    _choices.Set(id, craft, KerbcastApiMinor5.IsSaved(feed));
                }
                _aimsChecked.Add(id);
                if (_networksSeen.Add(id))
                {
                    LogChoice(id, "read from Kerbcast", aimed);
                }
            }
            else
            {
                if (_networksSeen.Add(id))
                {
                    LogChoice(id, "remembered", aimed);
                }
                if (choice != NetworkChoices.ActiveCraft && watch?.Kept != true && !_aimsChecked.Contains(id) && Deleted?.Invoke(id) != true)
                {
                    if (mayBeAimedYet)
                    {
                        return;
                    }
                    if (aimed != 0u || unaimed)
                    {
                        _aimsChecked.Add(id);
                        if (aimed != 0u && aimed != choice && _craftExists?.Invoke(choice) == false)
                        {
                            /* Kerbcast names the craft the chosen one became part of. */
                            _choices.Set(id, aimed, KerbcastApiMinor5.IsSaved(feed));
                        }
                        else if (aimed != choice)
                        {
                            _watches[id] = new NetworkWatch(choice, true);
                            return;
                        }
                    }
                    else if (watch == null)
                    {
                        _watches[id] = watch = new NetworkWatch(choice, false) { Certain = false };
                    }
                }
            }
            if (_choices.FollowsActive(id))
            {
                _watches.Remove(id);
                return;
            }
            if (watch?.Kept == true)
            {
                return;
            }
            if (aimed != 0u)
            {
                _watches[id] = new NetworkWatch(aimed, false);
                return;
            }
            _unnamed.Add(id);
            if (watch?.Certain != true && !KerbcastApiMinor5.FollowsActive(feed))
            {
                _searching.Add(id);
            }
        }

        /*
         * Kerbcast brings the last aim of the scene before back at a moment of its own, before the
         * lock is taken or after. Such an aim at a craft the network is not to watch is answered
         * with the right one, once for each move. A network on a chosen craft that moves to any
         * other was given its new target in Kerbcast itself.
         */
        private void NoteMovedAim(CommandFeed feed, uint aimed)
        {
            var network = feed.FlightId;
            var moved = _lastAimed.TryGetValue(network, out var before) && before != aimed && aimed != 0u;
            _lastAimed[network] = aimed;
            if (!moved)
            {
                return;
            }
            if (_followed.TryGetValue(network, out var sent) && sent != aimed)
            {
                _followed.Remove(network);
            }
            if (!_choices.TryGet(network, out var choice) || choice == NetworkChoices.ActiveCraft || choice == aimed
                || (_watches.TryGetValue(network, out var watch) && watch.Kept))
            {
                return;
            }
            if (_aimedBefore.TryGetValue(network, out var old) && old == aimed)
            {
                _aimsChecked.Remove(network);
            }
            else if (_aimsChecked.Contains(network))
            {
                _choices.Set(network, aimed, KerbcastApiMinor5.IsSaved(feed));
            }
        }

        private void ForgetAims()
        {
            _aimedBefore.Clear();
            foreach (var entry in _lastAimed)
            {
                _aimedBefore[entry.Key] = entry.Value;
            }
            _lastAimed.Clear();
        }

        /* Said once for each network in each lock tenure and after each load. */
        private void LogChoice(uint network, string source, uint aimed)
        {
            var watches = !_choices.TryGet(network, out var craft) ? "nothing known" : craft == NetworkChoices.ActiveCraft ? "the active craft" : "craft " + craft;
            _log?.Invoke("[Kerbcast][WORLD] network feed=" + network + " watches " + watches + ", " + source + "; Kerbcast has it aimed at " + (aimed == 0u ? "no craft it names" : aimed.ToString(System.Globalization.CultureInfo.InvariantCulture)));
        }

        /* A vantage no command centre stands at is left out of the network's scopes, so the network never hears a craft through it; the line says which one, once. */
        private void LogUnbound(uint feedFlightId, string siteKey, SiteKind kind)
        {
            if (_log == null)
            {
                return;
            }
            var key = "unbound" + feedFlightId + "|" + siteKey;
            if (_logged.ContainsKey(key))
            {
                return;
            }
            _logged[key] = kind.ToString();
            _log("[Kerbcast][WORLD] network feed=" + feedFlightId + " vantage '" + siteKey + "' (" + kind + ") has no command centre to bind to; no craft is heard through it");
        }

        /* The craft a relay's scope has to answer for: what the feed is aimed at or told to watch, and the active craft unless the feed is a network watching a chosen one. */
        private void AddSubject(string centre, CommandFeed feed)
        {
            AddSubject(centre, feed.SubjectPersistentId);
            if (!IsNetwork(feed) || _choices.FollowsActive(feed.FlightId))
            {
                AddSubject(centre, _activeCraft?.Invoke() ?? 0u);
            }
            if (_watches.TryGetValue(feed.FlightId, out var watch))
            {
                AddSubject(centre, watch.Craft);
            }
        }

        private void AddSubject(string centre, uint craft)
        {
            if (craft == 0u)
            {
                return;
            }
            if (!_subjects.TryGetValue(centre, out var crafts))
            {
                _subjects[centre] = crafts = new HashSet<uint>();
            }
            crafts.Add(craft);
        }

        private bool IsSubject(string centre, uint craft) => _subjects.TryGetValue(centre, out var crafts) && crafts.Contains(craft);

        /* The networks with a craft of their own that Kerbcast names none for, and those of them whose craft is not known here either. */
        private readonly HashSet<uint> _unnamed = new HashSet<uint>();
        private readonly HashSet<uint> _searching = new HashSet<uint>();

        private readonly Dictionary<string, HashSet<uint>> _subjects = new Dictionary<string, HashSet<uint>>(StringComparer.Ordinal);

        /*
         * A craft is a command centre only while crewed, and only a centre has knowledge
         * of its own, so a craft site whose board holds nothing is an uncrewed relay.
         */
        private HashSet<string> RelayScopes(IBulkCraftKnowledge? knowledge, Dictionary<string, string> bindings, double nowUt)
        {
            var relays = new HashSet<string>(StringComparer.Ordinal);
            if (knowledge == null)
            {
                return relays;
            }
            foreach (var scope in bindings.Values)
            {
                if (scope.StartsWith(VesselCentrePrefix, StringComparison.Ordinal) && !relays.Contains(scope)
                    && Read(knowledge, scope, nowUt, out _) == 0)
                {
                    relays.Add(scope);
                }
            }
            return relays;
        }

        /*
         * The last answer stands while the game has none, as it does for a moment while a
         * scene loads: letting home go would unbind every craft, and a craft bound again
         * shows nothing until one more delay has passed.
         */
        private string? Home(ILensSites? sites, double realSeconds)
        {
            if (sites == null || _homeStation == null)
            {
                return null;
            }
            if (_home == null || realSeconds - _homeAsked >= HomeRefreshSeconds)
            {
                _homeAsked = realSeconds;
                _home = _homeStation(sites) ?? _home;
            }
            return _home;
        }

        /* Said once per answer, and only while a camera stands on a craft: with no home its picture has no age to be shown at. */
        private void LogHome(string? home, Dictionary<string, string> bindings)
        {
            if (_log == null || (home == null && !new List<string>(bindings.Values).Exists(IsCraft)))
            {
                return;
            }
            var says = home ?? "none";
            if (_logged.TryGetValue("home", out var last) && last == says)
            {
                return;
            }
            _logged["home"] = says;
            _log("[Kerbcast][WORLD] home=" + says + (home == null ? "; no camera on a craft is shown until home is known" : ""));
        }

        /*
         * Every craft home knows of that could become a network's member. A binding
         * delivers nothing for its first delay, so a craft bound only once it has joined
         * would have no picture for that long.
         */
        private void ReadCandidates(IKerbcast kerbcast, IBulkCraftKnowledge? knowledge, string? home, double nowUt, double realSeconds)
        {
            if (home == null || knowledge == null || _supportsNetworks?.Invoke() != true || !_supports(ApiFeature.CraftIdentity))
            {
                _candidates.Clear();
                _candidateCraft.Clear();
                _candidatesRead = null;
                return;
            }
            if (_candidatesRead.HasValue && realSeconds - _candidatesRead.Value < CandidateRefreshSeconds)
            {
                return;
            }
            _candidatesRead = realSeconds;
            _candidates.Clear();
            _candidateCraft.Clear();
            var count = Read(knowledge, home, nowUt, out _);
            foreach (var (_, vesselId, pid) in OnePerCraft(kerbcast, count))
            {
                if (!_labels.TryLabel(pid, out var label) || label.Kind == null || !NeverMembers.Contains(label.Kind))
                {
                    _candidates[VesselCentrePrefix + vesselId] = pid;
                    _candidateCraft.Add(new NetworkCraftFact(pid, vesselId));
                }
            }
        }

        private string? CentreAt(IKerbcast kerbcast, ILensSites? sites, string siteKey, SiteKind kind, uint vantagePersistentId, uint feedFlightId)
        {
            switch (kind)
            {
                case SiteKind.Station:
                    return sites?.GroundStationNamed(siteKey);
                case SiteKind.LaunchSite:
                    return StationNear(sites, siteKey, feedFlightId);
                case SiteKind.Vessel:
                    if (vantagePersistentId == 0 || !_supports(ApiFeature.CraftIdentity)
                        || !kerbcast.Cameras.TryVessel(vantagePersistentId, out var vesselId)
                        || vesselId == Guid.Empty)
                    {
                        return null;
                    }
                    return VesselCentrePrefix + vesselId;
                default:
                    return null;
            }
        }

        /* A launch site is no network node, so it belongs to the ground station nearest it. */
        private string? StationNear(ILensSites? sites, string siteKey, uint feedFlightId)
        {
            if (_launchSite == null)
            {
                return null;
            }
            LaunchSiteReading reading;
            try
            {
                reading = _launchSite(siteKey);
            }
            catch (Exception e)
            {
                reading = new LaunchSiteReading(null, "none: reading the launch site threw " + e.GetType().Name + ": " + e.Message);
            }
            if (!(reading.Place is LaunchSitePlace at))
            {
                LogLaunchSite(feedFlightId, siteKey, reading.Source + " near=none", LogText.WithoutFigures(reading.Source));
                return null;
            }
            var near = sites?.GroundStationNear(at.BodyIndex, at.Latitude, at.Longitude);
            var where = " body=" + at.BodyIndex + " lat=" + Math.Round(at.Latitude, 5).ToString(System.Globalization.CultureInfo.InvariantCulture)
                + " lon=" + Math.Round(at.Longitude, 5).ToString(System.Globalization.CultureInfo.InvariantCulture);
            var nearest = " near=" + (near ?? (sites == null ? "none (no lens sites)" : "none"));
            LogLaunchSite(feedFlightId, siteKey, "source=" + reading.Source + where + nearest, "source=" + reading.Source + " body=" + at.BodyIndex + nearest);
            return near;
        }

        /* A site's position trembles in its last digits with the flown craft far off, so `says` leaves it out. */
        private void LogLaunchSite(uint feedFlightId, string siteKey, string detail, string says)
        {
            if (_log == null)
            {
                return;
            }
            var key = "launchsite" + feedFlightId;
            var said = "site=" + siteKey + " " + says;
            if (_logged.TryGetValue(key, out var last) && last == said)
            {
                return;
            }
            _logged[key] = said;
            _log("[Kerbcast][WORLD] launch-site feed=" + feedFlightId + " site=" + siteKey + " " + detail);
        }

        /*
         * A ground station is commanded by itself, so what it knows reaches its lens at
         * once and the screen holds the picture back. A craft is commanded by home,
         * crewed or not, so its scope runs one path home behind, which is how
         * the delay the screen holds its picture for is measured.
         */
        private void SyncLensSites(ILensSites? sites, Dictionary<string, string> bindings, string? home)
        {
            if (sites == null)
            {
                return;
            }
            var wanted = new HashSet<string>(bindings.Values, StringComparer.Ordinal);
            wanted.UnionWith(_candidates.Keys);
            if (home == null)
            {
                wanted.RemoveWhere(IsCraft);
            }
            foreach (var centre in wanted)
            {
                var commander = IsCraft(centre) ? home! : centre;
                if (!_bound.TryGetValue(centre, out var last) || last != commander)
                {
                    _bound[centre] = commander;
                    sites.Bind(centre, centre, commander);
                }
            }
            foreach (var centre in new List<string>(_bound.Keys))
            {
                if (!wanted.Contains(centre))
                {
                    _bound.Remove(centre);
                    _sitePaths.Remove(centre);
                    sites.Unbind(centre, centre);
                }
            }
        }

        /*
         * A centre can know two vessels under one persistentId: one that is gone, which
         * it still holds, and the one in the game now. Kerbcast keys craft by that id
         * and refuses the whole snapshot when a scope names it twice, so each id gets
         * the sample that knows most: heard, then seen, modelled and held, and the
         * later word between two alike.
         */
        private List<(CraftKnowledgeSample Sample, Guid VesselId, uint PersistentId)> OnePerCraft(IKerbcast kerbcast, int count)
        {
            var crafts = new List<(CraftKnowledgeSample Sample, Guid VesselId, uint PersistentId)>(count);
            var at = new Dictionary<uint, int>();
            for (var i = 0; i < count; i++)
            {
                var sample = _buffer[i];
                if (sample.State == CraftKnowledgeState.Unknown
                    || !Guid.TryParse(sample.VesselId, out var vesselId)
                    || !kerbcast.Cameras.TryPersistentId(vesselId, out var pid))
                {
                    continue;
                }
                if (!at.TryGetValue(pid, out var index))
                {
                    at[pid] = crafts.Count;
                    crafts.Add((sample, vesselId, pid));
                    continue;
                }
                var kept = crafts[index].Sample;
                if (sample.State < kept.State
                    || (sample.State == kept.State && sample.LastKnownUt > (kept.LastKnownUt ?? double.NegativeInfinity)))
                {
                    crafts[index] = (sample, vesselId, pid);
                }
            }
            return crafts;
        }

        private int Read(IBulkCraftKnowledge knowledge, string centre, double ut, out long version) =>
            Read(knowledge, centre, ut, ref _buffer, out version);

        private static int Read(IBulkCraftKnowledge knowledge, string centre, double ut, ref CraftKnowledgeSample[] buffer, out long version)
        {
            var count = knowledge.ReadCentre(centre, ut, buffer, out version);
            if (count > buffer.Length)
            {
                buffer = new CraftKnowledgeSample[count * 2];
                count = knowledge.ReadCentre(centre, ut, buffer, out version);
            }
            return Math.Min(count, buffer.Length);
        }

        /*
         * A predicted record starts at the instant the centre last heard the craft, with
         * the place and radius it had then, as a heard craft's record does. Kerbcast
         * reads a record forward from its start, so a record started at the scope's read
         * instant would count the signal delay a second time. The three reads that give
         * the velocity and acceleration are taken from the heard instant too. Returns
         * false, leaving the prediction at the read instant, when the centre lists the
         * craft there in a different state or without a place and radius.
         */
        private bool TryHeard(
            IBulkCraftKnowledge knowledge,
            string scope,
            CraftKnowledgeSample sample,
            double heardUt,
            out CraftKnowledgeSample heard,
            out CraftKnowledgeSample? ahead,
            out CraftKnowledgeSample? mid,
            out long readVersion,
            out long aheadVersion)
        {
            heard = default;
            ahead = null;
            mid = null;
            aheadVersion = 0;
            var count = Read(knowledge, scope, heardUt, ref _heardBuffer, out readVersion);
            if (AheadOf(sample, count, _heardBuffer) is not { } found
                || found.State != sample.State || found.Place == null || !found.UncertaintyM.HasValue)
            {
                return false;
            }
            heard = found;
            var aheadCount = Read(knowledge, scope, heardUt + VelocitySpanSeconds, ref _heardAhead, out aheadVersion);
            var midCount = Read(knowledge, scope, heardUt + VelocitySpanSeconds / 2.0, ref _heardMid, out _);
            ahead = AheadOf(sample, aheadCount, _heardAhead);
            mid = AheadOf(sample, midCount, _heardMid);
            return true;
        }

        /// <summary>The same craft as the centre reads it <see cref="VelocitySpanSeconds"/> later, or null when that read does not list it.</summary>
        private static CraftKnowledgeSample? AheadOf(CraftKnowledgeSample sample, int count, CraftKnowledgeSample[] buffer)
        {
            for (var i = 0; i < count; i++)
            {
                if (buffer[i].VesselId == sample.VesselId)
                {
                    return buffer[i];
                }
            }
            return null;
        }

        /*
         * A merged craft falls silent at the merge, so the craft it joined is the one
         * whose later word tells a centre of the dock; a split is told by the craft
         * that left. An alias is snapshot-wide, so each change waits for the last scope
         * that lists the craft it concerns to hear of it: until then a scope that
         * already knows keeps the old picture, which tells it less than it knows and
         * never more. Changes apply in the order they happened, so an undock is never
         * taken before the dock it undoes.
         */
        private void ApplyHeardChanges(Dictionary<string, List<ScopeCraft>> listed, Dictionary<string, Dictionary<uint, double?>> heard)
        {
            if (listed.Count == 0)
            {
                return;
            }
            while (_pending.Count > 0)
            {
                var change = _pending[0];
                var concerns = change.Change == IdentityChange.Merge ? change.PersistentId : change.OtherPersistentId;
                var teller = change.Change == IdentityChange.Merge ? change.OtherPersistentId : change.PersistentId;
                foreach (var scope in listed)
                {
                    if (!scope.Value.Exists(c => c.PersistentId == concerns))
                    {
                        continue;
                    }
                    if (!heard[scope.Key].TryGetValue(teller, out var lastHeard)
                        || !lastHeard.HasValue
                        || lastHeard.Value < change.Ut)
                    {
                        return;
                    }
                }
                _pending.RemoveAt(0);
                if (change.Change == IdentityChange.Merge)
                {
                    TryAlias(change.PersistentId, change.OtherPersistentId, change.Ut);
                }
                else if (_aliases.RemoveAll(a => a.From == change.PersistentId) > 0)
                {
                    _aliasVersion++;
                }
            }
        }

        /*
         * Kerbcast refuses the whole snapshot for one alias that names a craft twice or
         * closes a loop, which would fail every feed closed until the lock is released.
         * Such an alias describes an identity history the model cannot hold, so it is
         * left out and the two craft stay apart.
         */
        private bool TryAlias(uint from, uint to, double ut)
        {
            if (from == 0 || to == 0 || from == to)
            {
                return false;
            }
            foreach (var alias in _aliases)
            {
                if (alias.From == from)
                {
                    return false;
                }
            }
            for (var at = to; ;)
            {
                var next = 0u;
                foreach (var alias in _aliases)
                {
                    if (alias.From == at)
                    {
                        next = alias.To;
                        break;
                    }
                }
                if (next == 0)
                {
                    break;
                }
                if (next == from)
                {
                    return false;
                }
                at = next;
            }
            _aliases.Add(new HeardAlias(from, to, ut));
            _aliasVersion++;
            return true;
        }

        private readonly struct HeardAlias
        {
            public HeardAlias(uint from, uint to, double ut)
            {
                From = from;
                To = to;
                Ut = ut;
            }

            public uint From { get; }

            public uint To { get; }

            /// <summary>Game time of the identity change, so a rewind past it drops the alias.</summary>
            public double Ut { get; }
        }

        private static string BindingKey(Dictionary<string, string> bindings)
        {
            var keys = new List<string>(bindings.Count);
            foreach (var binding in bindings)
            {
                keys.Add(binding.Key + "=" + binding.Value);
            }
            keys.Sort(StringComparer.Ordinal);
            return string.Join("|", keys);
        }
    }
}
