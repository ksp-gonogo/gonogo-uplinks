using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading;
using GonogoKerbcastUplink;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The GonogoKerbcastUplink: kerbcast's control plane as a first-class
    /// Uplink, discovered by the same <c>[SitrepUplink]</c> assembly scan as
    /// every other.
    ///
    /// <para><b>What this owns:</b> the camera inventory
    /// (<c>kerbcast.cameras</c>: identity, capabilities, and the derived
    /// docking-port association), the presence gate
    /// (<c>kerbcast.available</c>), the aim/zoom commands
    /// (<c>kerbcast.setFieldOfView</c>/<c>kerbcast.setPan</c>), and (the point
    /// of the exercise) a real, contract-reported health state that lands in
    /// <c>system.uplinks</c> alongside every other Uplink's.</para>
    ///
    /// <para><b>What this does not own: the video.</b> kerbcast's H.264 stream
    /// runs sidecar -> browser over WebRTC and stays there. A UT-indexed,
    /// keyframed telemetry channel is the wrong shape for encoded media, and
    /// the WebRTC path already works. The client's delay authority
    /// (<c>useViewClock()</c>) is what keeps that media aligned with telemetry;
    /// this uplink deliberately does not disturb that seam. Control rides
    /// Sitrep, media rides WebRTC: and because the control plane is Delayed
    /// like everything else, the two agree.</para>
    ///
    /// <para><b>Health is why this exists.</b> Before this uplink, "is my
    /// camera feed healthy" could only be answered by reading the browser's
    /// own <c>KerbcastDataSource.status</c>: a client-side read of a separate
    /// WebRTC connection, bypassing the mod contract entirely. That row was
    /// deleted in <c>45111e44</c> precisely because the Uplinks list is
    /// contract-only. Implementing <see cref="ISitrepUplink.Health"/> here is
    /// what earns the row back honestly: the mod itself reports whether
    /// kerbcast is installed, running, and seeing cameras, over the one Sitrep
    /// connection, exactly like every other Uplink. This is the first real
    /// <see cref="ISitrepUplink.Health"/> implementation in the repo.</para>
    ///
    /// <para>kerbcast is reached through Kerbcast.API: cameras through
    /// <see cref="IKerbcastApi"/> (<see cref="KerbcastApiAdapter"/>), and the
    /// command lock and world model through <see cref="IKerbcastGovernor"/>
    /// (<see cref="KerbcastGovernor"/>). Both are constructed only once the
    /// assembly is known to be loaded. Compile surface is <c>Sitrep.Contract</c>,
    /// stock KSP and Kerbcast.API.</para>
    /// </summary>
    [SitrepUplink("kerbcast")]
    public sealed class KerbcastUplink : ISitrepUplink, IUplinkSettingsDeclarer, IModSettingsSource, IModSettingsWriter, IUplinkTimelineListener
    {
        public const string AvailableTopic = KerbcastManifest.AvailableTopic;
        public const string CamerasTopic = KerbcastManifest.CamerasTopic;
        public const string CraftKnowledgeTopic = KerbcastManifest.CraftKnowledgeTopic;
        public const string FlownCraftTopic = KerbcastManifest.FlownCraftTopic;
        public const string CameraSitesTopic = KerbcastManifest.CameraSitesTopic;
        public const string RecordEndsTopic = KerbcastManifest.RecordEndsTopic;
        public const string SetFieldOfViewCommand = KerbcastManifest.SetFieldOfViewCommand;
        public const string SetPanCommand = KerbcastManifest.SetPanCommand;

        public const string SetCommandAimCommand = KerbcastManifest.SetCommandAimCommand;
        public const string LaunchCountdownCommand = KerbcastManifest.LaunchCountdownCommand;

        /// <summary>Real seconds between reads of the game's craft list into <see cref="_craftLabels"/>.</summary>
        private const double CraftLabelSeconds = 2.0;

        private IKerbcastApi? _kerbcast;
        private IKerbcastGovernor? _governor;

        /// <summary>Samples per game second asked of the host while a command feed follows a craft.</summary>
        internal const double FollowSamplesPerSecond = 4.0;

        private static readonly IDisposable NoRate = new NoRateRelease();
        private IDisposable? _followRate;
        private IUplinkHost? _host;
        private readonly CraftLabels _craftLabels = new CraftLabels();
        private readonly CraftPlaces _craftPlaces = new CraftPlaces();
        private double? _craftLabelsRead;
        private readonly KerbcastLensSites _lensSites = new KerbcastLensSites();
        private IDynamicChannelSource? _lensSource;
        private IChannelPublisher? _cameras;
        private IChannelPublisher? _craftKnowledge;
        private IChannelPublisher? _networks;
        private IChannelPublisher? _flownCraft;
        private KerbcastCameraSitesFeed? _cameraSites;
        private IChannelPublisher? _recordEnds;
        private readonly KerbcastRecordEndFeed _recordEndFeed = new KerbcastRecordEndFeed();
        private readonly KerbcastCraftKnowledgeFeed _craftKnowledgeFeed = new KerbcastCraftKnowledgeFeed();
        private readonly KerbcastModSettings _modSettings;

        // Health state, written by the MAIN-THREAD capture and read by Health()
        // on the Courier thread. Volatile int/string rather than touching KSP:
        // Health() is polled on EVERY system.uplinks sample and must be cheap
        // and non-blocking, and it must never touch a live Unity object off the
        // main thread (a Unity null-check off-thread is not safe).
        private volatile string? _unavailableReason;
        private volatile bool _coreActive;
        // Health() never reads the raw per-tick SidecarAlive() reading: it reads
        // the DEBOUNCED _sidecarConfirmedDead, kerbcast's own auto-restart (up
        // to 5 attempts, ~5s apart) makes a single false tick a transient, not
        // a fault. _sidecarDebouncer (main-thread-only, never touched off it) is
        // the state machine; _sidecarConfirmedDead is its published, volatile
        // Courier-thread-readable output. See SidecarDeathDebouncer's own doc.
        private volatile bool _sidecarConfirmedDead;
        private readonly SidecarDeathDebouncer _sidecarDebouncer = new SidecarDeathDebouncer();
        private volatile bool _inFlight;
        private volatile bool _coreMissingSettled;
        private readonly FlightCoreWatch _coreWatch = new FlightCoreWatch();
        private int _cameraCount = -1;
        private volatile KerbcastReach _reach = KerbcastReach.Unknown;

        public UplinkManifest Manifest { get; } = KerbcastManifest.Build();

        public KerbcastUplink()
        {
            _modSettings = new KerbcastModSettings(
                ThrottleUnavailable,
                () => _kerbcast?.ReadThrottle(),
                on => _kerbcast != null && _kerbcast.WriteThrottle(on));
        }

        /// <summary>Declares the setting that has Kerbcast follow Gonogo's address, when Kerbcast is installed to follow it.</summary>
        public void DeclareSettings(IUplinkSettings settings)
        {
            if (!KerbcastBinding.IsKerbcastLoaded())
            {
                return;
            }

            new KerbcastFollowGonogoSetting(
                new KerbcastBindAddress(KerbcastSettingsPath(false), KerbcastSettingsPath(true)),
                message => Log(UplinkLogLevel.Warn, "[Gonogo.KerbcastUplink] " + message)).Declare(settings);
        }

        /// <summary>Kerbcast's shipped settings, or the player's override beside them that its updates leave alone.</summary>
        private static string KerbcastSettingsPath(bool playerOverride) =>
            playerOverride
                ? Path.Combine(KSPUtil.ApplicationRootPath, "GameData", "Kerbcast", "PluginData", "settings.cfg")
                : Path.Combine(KSPUtil.ApplicationRootPath, "GameData", "Kerbcast", "settings.cfg");

        /**
         * Writes a line to KSP.log through the host, which is safe from any thread. The host
         * is held once Register has bound Kerbcast, so a line written before then, or by an
         * Uplink that went inert, goes nowhere.
         */
        private void Log(UplinkLogLevel level, string message) => _host?.Log(level, "kerbcast", message);

        public IReadOnlyList<ModSetting> ListModSettings() => _modSettings.ListModSettings();

        public ModSettingValue ReadModSetting(string id) => _modSettings.ReadModSetting(id);

        public CommandResult WriteModSetting(string id, ModSettingValue value) => _modSettings.WriteModSetting(id, value);

        /// <summary>Why the throttle cannot be reached: Kerbcast absent, a Kerbcast without it, or no save to hold it.</summary>
        private string? ThrottleUnavailable()
        {
            var kerbcast = _kerbcast;
            return kerbcast == null
                ? _unavailableReason ?? "Kerbcast is not loaded"
                : kerbcast.ThrottleUnavailable();
        }

        public void Register(IUplinkHost host)
        {
            _lensSource = RegisterLensNamespace(host);

            var binding = KerbcastBinding.Bind(
                KerbcastBinding.IsKerbcastLoaded(), ReadApiMinor, () => new KerbcastApiAdapter());
            if (binding.Api == null)
            {
                GoInert(host, binding.Reason ?? "kerbcast unavailable");
                return;
            }
            _kerbcast = binding.Api;
            _host = host;
            _governor = NewGovernor(message => Log(UplinkLogLevel.Info, message), _craftLabels, _craftPlaces, () => host.Kernel, _lensSites.ReplaceCommandFeeds, HoldFollowRate, PublishCraftKnowledge,
                cameraId => host.IsAnyTopicSubscribed(KerbcastLensSites.Prefix + KerbcastLensSites.KeyFor(cameraId)), () => host.IsAnyTopicSubscribed(KerbcastManifest.NetworksTopic), PublishRecordEnds, PublishCameraSites, PublishNetworks);
            GameEvents.onGameStateLoad.Add(OnGameStateLoad);
            GameEvents.onGameStatePostLoad.Add(OnGameStatePostLoad);
            GameEvents.onGameStateSave.Add(OnGameStateSave);

            host.AddChannelSource(AvailableTopic, _ => true);
            _cameras = host.Publisher(CamerasTopic);
            _craftKnowledge = host.Publisher(CraftKnowledgeTopic);
            _networks = host.Publisher(KerbcastManifest.NetworksTopic);
            _flownCraft = host.Publisher(FlownCraftTopic);
            _cameraSites = new KerbcastCameraSitesFeed(host.Publisher(CameraSitesTopic));
            _recordEnds = host.Publisher(RecordEndsTopic);

            // The UNGATED AddSampledSource overload, deliberately. The gated
            // overload skips the capture when nobody is subscribed to the
            // topic, which would make Health() report a stale camera count
            // (or none at all) whenever no camera widget happens to be on the
            // dashboard. The whole point of a MANDATORY healthcheck is that it
            // answers even when nothing is watching, so this capture runs every
            // tick. It stays cheap: kerbcast's camera list is a handful of
            // entries and the docking read is a short module scan per camera.
            host.AddSampledSource(CaptureOnMain, HandleOnCourier);

            host.AddCommandHandler<KerbcastSetFieldOfViewArgs, CommandResult>(
                SetFieldOfViewCommand, HandleSetFieldOfView);
            host.AddCommandHandler<KerbcastSetPanArgs, CommandResult>(
                SetPanCommand, HandleSetPan);
            host.AddCommandHandler<KerbcastSetCommandAimArgs, CommandResult>(
                SetCommandAimCommand, HandleSetCommandAim);
            host.AddCommandHandler<KerbcastLaunchCountdownArgs, CommandResult>(
                LaunchCountdownCommand, HandleLaunchCountdown);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int ReadApiMinor() => Kerbcast.Api.KerbcastApi.ApiMinor;

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static IKerbcastGovernor NewGovernor(Action<string> log, CraftLabels labels, CraftPlaces places, Func<Kernel?> kernel, Action<IReadOnlyDictionary<string, string>> onFeedSites, Action<bool> onFollowing, Action<IReadOnlyList<CraftKnowledgeFact>, double> onKnowledge, Func<uint, bool> onShow, Func<bool> networksRead, Action<IReadOnlyList<RecordEnd>, double> onRecordEnds, Action<IReadOnlyList<CameraSiteFact>, double> onCameraSites, Action<IReadOnlyList<NetworkCraftFact>, IReadOnlyList<NetworkFact>, double> onNetworks) =>
            new KerbcastGovernor(
                () => Kerbcast.Api.KerbcastApi.Instance,
                Kerbcast.Api.KerbcastApi.Supports,
                labels,
                kernel,
                places,
                log,
                onFeedSites,
                ReadLaunchSite,
                ReadActiveCraft,
                ReadBodyMu,
                KerbcastApiMinor1.Supported,
                onFollowing,
                KerbcastApiMinor2.Supported,
                onKnowledge,
                loadedCraft: ReadLoadedCraft,
                warp: ReadWarp,
                crewAboard: ReadCrewAboard,
                onShow: onShow,
                networksRead: networksRead,
                inContact: ReadInContact,
                onRecordEnds: onRecordEnds,
                groundNodes: ReadGroundNodes,
                linkedHome: craft => ReadLinkedHome(craft, kernel),
                onCameraSites: onCameraSites,
                routeMetres: craft => ReadRouteMetres(craft, kernel),
                onNetworks: onNetworks,
                sceneSettled: ReadSceneSettled,
                craftExists: ReadCraftExists);

        private const float GroundNodesSeconds = 5f;
        private static IReadOnlyList<GroundNode> _groundNodes = Array.Empty<GroundNode>();
        private static float _groundNodesRead = float.NegativeInfinity;

        /* A search of the whole scene, so its answer is kept a few seconds; an empty one is not, since the stations of a scene still loading appear a moment later. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static IReadOnlyList<GroundNode> ReadGroundNodes()
        {
            var now = UnityEngine.Time.realtimeSinceStartup;
            if (_groundNodes.Count > 0 && now - _groundNodesRead < GroundNodesSeconds)
            {
                return _groundNodes;
            }
            _groundNodesRead = now;
            var nodes = new List<GroundNode>();
            foreach (var home in UnityEngine.Object.FindObjectsOfType<CommNet.CommNetHome>())
            {
                if (home == null || string.IsNullOrEmpty(home.nodeName)
                    || !(HomeBody?.GetValue(home) is CelestialBody body)
                    || !(HomeLatitude?.GetValue(home) is double latitude)
                    || !(HomeLongitude?.GetValue(home) is double longitude))
                {
                    continue;
                }
                nodes.Add(new GroundNode(home.nodeName, body.flightGlobalsIndex, latitude, longitude));
            }
            _groundNodes = nodes;
            return nodes;
        }

        private static readonly FieldInfo? HomeBody = HomeField("body");
        private static readonly FieldInfo? HomeLatitude = HomeField("lat");
        private static readonly FieldInfo? HomeLongitude = HomeField("lon");

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static FieldInfo? HomeField(string name) =>
            typeof(CommNet.CommNetHome).GetField(name, BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance);

        /* With no comms network a vessel has no connection to ask, and everything it sends arrives. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static bool ReadInContact(string vesselId)
        {
            var loaded = FlightGlobals.VesselsLoaded;
            if (loaded == null || !Guid.TryParse(vesselId, out var id)) return false;
            foreach (var vessel in loaded)
                if (vessel != null && vessel.id == id)
                    return vessel.Connection == null || vessel.Connection.IsConnected;
            return false;
        }

        /* Any craft, loaded or not. With no comms network everything a craft sends arrives. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static bool? ReadLinkedHome(string vesselId, Func<Kernel?> kernel)
        {
            var vessel = Guid.TryParse(vesselId, out var id) ? FlightGlobals.FindVessel(id) : null;
            return CraftLinkHome.Stands(
                HighLogic.CurrentGame?.Parameters?.Difficulty?.EnableCommNet,
                vessel != null,
                vessel?.loaded == true,
                vessel?.Connection == null ? (bool?)null : vessel.Connection.IsConnectedHome,
                () => ReadRouteHome(vessel!, kernel).Stands);
        }

        private static readonly HomeRoutes _homeRoutes = new HomeRoutes();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static CraftRouteHome ReadRouteHome(Vessel vessel, Func<Kernel?> kernel)
        {
            try
            {
                var craft = CommsNodeHandle.Of(vessel.Connection?.Comm);
                var backend = kernel()?.Query<ICommsBackend>("comms");
                return craft == null || backend == null
                    ? default
                    : _homeRoutes.Read(vessel.id, UnityEngine.Time.realtimeSinceStartup, ReadHomeNodes, home => backend.RouteBetween(craft, home));
            }
            catch (Exception)
            {
                /* No comms mod elected yet, or a network being torn down: nothing can be said of the craft. */
                return default;
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static IReadOnlyList<CommsNodeHandle> ReadHomeNodes()
        {
            var homes = new List<CommsNodeHandle>();
            var network = CommNet.CommNetNetwork.Instance?.CommNet;
            for (var i = 0; network != null && i < network.Count; i++)
            {
                if (network[i]?.isHome == true && CommsNodeHandle.Of(network[i]) is { } home) homes.Add(home);
            }
            return homes;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static double? ReadRouteMetres(string vesselId, Func<Kernel?> kernel)
        {
            if (ReadLinkedHome(vesselId, kernel) != true) return null;
            var vessel = FlightGlobals.FindVessel(new Guid(vesselId));
            if (!vessel.loaded) return ReadRouteHome(vessel, kernel).Metres;
            var route = vessel.Connection?.ControlPath;
            if (route == null) return null;
            var metres = 0.0;
            var hops = 0;
            foreach (var hop in route)
            {
                if (hop?.a == null || hop.b == null) continue;
                metres += (hop.a.precisePosition - hop.b.precisePosition).magnitude;
                hops++;
            }
            return hops == 0 ? (double?)null : metres;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static IReadOnlyList<Guid> ReadLoadedCraft()
        {
            var loaded = FlightGlobals.VesselsLoaded;
            if (loaded == null) return Array.Empty<Guid>();
            var ids = new List<Guid>(loaded.Count);
            foreach (var vessel in loaded)
                if (vessel != null) ids.Add(vessel.id);
            return ids;
        }

        /* Keyed as Kerbcast names a kerbal camera: the display name, or the roster name where there is none. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static IReadOnlyDictionary<string, CrewPlace> ReadCrewAboard()
        {
            var aboard = new Dictionary<string, CrewPlace>();
            var loaded = FlightGlobals.VesselsLoaded;
            if (loaded == null) return aboard;
            foreach (var vessel in loaded)
            {
                if (vessel == null) continue;
                foreach (var kerbal in vessel.GetVesselCrew())
                {
                    if (kerbal == null) continue;
                    var name = string.IsNullOrEmpty(kerbal.displayName) ? kerbal.name : kerbal.displayName;
                    if (!string.IsNullOrEmpty(name) && !aboard.ContainsKey(name))
                        aboard[name] = new CrewPlace(vessel.id, vessel.isEVA);
                }
            }
            return aboard;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static double ReadWarp() => TimeWarp.CurrentRate;

        /**
         * A command feed that follows a craft aims at the place the host's craft knowledge
         * gives it, which is only as fresh as the sample behind it. Four samples a game
         * second keeps that place within a fraction of a metre of a craft under thrust
         * and leaves a little of the old steps, where one a second let it drift metres
         * off between samples. The rate is asked for only while a feed follows.
         */
        private void HoldFollowRate(bool following)
        {
            if (following == (_followRate != null) || _host == null)
            {
                return;
            }
            if (!following)
            {
                _followRate!.Dispose();
                _followRate = null;
                return;
            }
            try
            {
                _followRate = _host.HoldRate(CamerasTopic, FollowSamplesPerSecond);
            }
            catch (Exception ex)
            {
                // Without the faster rate the feeds still follow, one sample a second.
                Log(UplinkLogLevel.Warn, "[Kerbcast] could not hold the follow sample rate: " + ex.Message);
                _followRate = NoRate;
            }
        }

        /* Sent only when it differs from what was last sent: the channel is lossy-latest, so a repeat carries nothing a screen has not got. */
        private void PublishCraftKnowledge(IReadOnlyList<CraftKnowledgeFact> facts, double ut)
        {
            var entries = _craftKnowledgeFeed.Next(facts);
            if (entries != null)
            {
                _craftKnowledge?.Publish(entries, ut);
            }
        }

        private void PublishCameraSites(IReadOnlyList<CameraSiteFact> sites, double ut) => _cameraSites?.Offer(sites, ut);

        private void PublishNetworks(IReadOnlyList<NetworkCraftFact> craft, IReadOnlyList<NetworkFact> networks, double ut) =>
            _networks?.Publish(KerbcastNetworksFeed.Value(craft, networks), ut);

        private void PublishRecordEnds(IReadOnlyList<RecordEnd> ends, double ut)
        {
            var entries = _recordEndFeed.Next(ends);
            if (entries != null)
            {
                _recordEnds?.Publish(entries, ut);
            }
        }

        /* The body's gravitational parameter, which Kerbcast moves a record's craft by between snapshots. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static double? ReadBodyMu(int bodyIndex)
        {
            var bodies = FlightGlobals.Bodies;
            return bodies != null && bodyIndex >= 0 && bodyIndex < bodies.Count && bodies[bodyIndex] != null
                ? bodies[bodyIndex].gravParameter
                : (double?)null;
        }

        /*
         * The site is looked up the way it is named to the player rather than through
         * PSystemSetup.GetLaunchSite, which also filters on a content bundle and refuses
         * a site that is listed. The place the game builds it on is configuration, so
         * it reads in every scene. A spawn point's own coordinates are only filled
         * once the game has measured them from a transform in the scene, so they come
         * last, and the pad's building is the fallback for a site no launch site names.
         */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static LaunchSiteReading ReadLaunchSite(string name)
        {
            var setup = PSystemSetup.Instance;
            if (setup == null)
            {
                return new LaunchSiteReading(null, "none: PSystemSetup is not up");
            }
            var site = FindLaunchSite(setup, name);
            if (site != null)
            {
                return ReadSite(site);
            }
            var facility = FindFacility(setup, name);
            return facility != null ? ReadFacility(facility) : new LaunchSiteReading(null, "none: no launch site or facility matches; " + Roster(setup));
        }

        private static bool Names(string key, string? candidate) =>
            !string.IsNullOrEmpty(candidate) && string.Equals(candidate, key, StringComparison.OrdinalIgnoreCase);

        private static LaunchSite? FindLaunchSite(PSystemSetup setup, string key)
        {
            var sites = setup.LaunchSites;
            for (var i = 0; sites != null && i < sites.Count; i++)
            {
                var site = sites[i];
                if (site != null && (Names(key, site.name) || Names(key, site.launchSiteName) || NamesSpawnPoint(site.spawnPoints, key)))
                {
                    return site;
                }
            }
            return null;
        }

        private static bool NamesSpawnPoint(LaunchSite.SpawnPoint[]? points, string key)
        {
            for (var i = 0; points != null && i < points.Length; i++)
            {
                if (Names(key, points[i].name))
                {
                    return true;
                }
            }
            return false;
        }

        private static PSystemSetup.SpaceCenterFacility? FindFacility(PSystemSetup setup, string key)
        {
            var facilities = setup.SpaceCenterFacilities;
            for (var i = 0; facilities != null && i < facilities.Length; i++)
            {
                var facility = facilities[i];
                if (facility != null && (Names(key, facility.name) || Names(key, facility.facilityName)))
                {
                    return facility;
                }
            }
            return null;
        }

        private static LaunchSiteReading ReadSite(LaunchSite site)
        {
            var body = site.Body;
            if (body == null)
            {
                return new LaunchSiteReading(null, "none: the launch site has no body");
            }
            var index = FlightGlobals.Bodies == null ? -1 : FlightGlobals.Bodies.IndexOf(body);
            if (index < 0)
            {
                return new LaunchSiteReading(null, "none: its body " + body.name + " is not in the body list");
            }
            var points = site.spawnPoints;
            var spawn = points != null && points.Length > 0 && points[0].latlonaltSet
                ? (ValueTuple<double, double>?)(points[0].latitude, points[0].longitude)
                : null;
            return LaunchSiteReading.FromFirst(
                index,
                ("PQSCity", site.pqsCity != null ? (ValueTuple<double, double>?)(site.pqsCity.lat, site.pqsCity.lon) : null),
                ("PQSCity2", site.pqsCity2 != null ? (ValueTuple<double, double>?)(site.pqsCity2.lat, site.pqsCity2.lon) : null),
                ("spawn point", spawn));
        }

        private static LaunchSiteReading ReadFacility(PSystemSetup.SpaceCenterFacility facility)
        {
            var body = facility.hostBody;
            if (body == null)
            {
                return new LaunchSiteReading(null, "none: the facility has no body");
            }
            var index = FlightGlobals.Bodies == null ? -1 : FlightGlobals.Bodies.IndexOf(body);
            if (index < 0)
            {
                return new LaunchSiteReading(null, "none: its body " + body.name + " is not in the body list");
            }
            var points = facility.spawnPoints;
            var spawn = points != null && points.Length > 0 && points[0].latlonaltSet
                ? (ValueTuple<double, double>?)(points[0].latitude, points[0].longitude)
                : null;
            ValueTuple<double, double>? building = null;
            if (facility.facilityTransform != null)
            {
                body.GetLatLonAlt(facility.facilityTransform.position, out var latitude, out var longitude, out _);
                building = (latitude, longitude);
            }
            var reading = LaunchSiteReading.FromFirst(index, ("facility spawn point", spawn), ("facility building", building));
            return reading.Place == null ? reading : new LaunchSiteReading(reading.Place, "facility " + facility.facilityName + " " + reading.Source);
        }

        /* What the game has by those names, so a lookup that finds nothing says what it looked in. */
        private static string Roster(PSystemSetup setup)
        {
            var text = new System.Text.StringBuilder("launch sites:");
            var sites = setup.LaunchSites;
            for (var i = 0; sites != null && i < sites.Count; i++)
            {
                text.Append(' ').Append(sites[i].name).Append('/').Append(sites[i].launchSiteName);
            }
            text.Append(" facilities:");
            var facilities = setup.SpaceCenterFacilities;
            for (var i = 0; facilities != null && i < facilities.Length; i++)
            {
                text.Append(' ').Append(facilities[i].name).Append('/').Append(facilities[i].facilityName);
            }
            return text.ToString();
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static uint? ReadActiveCraft()
        {
            var vessel = FlightGlobals.ActiveVessel;
            return vessel == null ? (uint?)null : vessel.persistentId;
        }

        /* Outside flight the game has every craft as soon as the scene is there. */
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static bool ReadSceneSettled() => !HighLogic.LoadedSceneIsFlight || FlightGlobals.ready;

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static bool ReadCraftExists(uint persistentId) =>
            FlightGlobals.FindVessel(persistentId, out var vessel) && vessel != null && vessel.state != Vessel.State.DEAD;

        /// <summary>Forgets the craft knowledge, networks and record ends already sent, so the next tick publishes them again.</summary>
        public void OnTimelineReset(bool saveChanged)
        {
            _craftKnowledgeFeed.Reset();
            _recordEndFeed.Reset();
        }

        /* The camera history a save keeps is only what was asked for when it was made, so the
           longest delay rides in the save and is asked for again before the next save. */
        private void OnGameStateLoad(ConfigNode node)
        {
            var saved = node?.GetNode(KeptHistoryRecord.NodeName);
            _governor?.OnGameStateLoad(
                KeptHistoryRecord.Read(saved?.GetValue(KeptHistoryRecord.LongestDelayKey)),
                KeptHistoryRecord.ReadCameras(saved?.GetValues(KeptHistoryRecord.CameraKey)));
        }

        private void OnGameStatePostLoad(ConfigNode node) => _governor?.OnGameStatePostLoad();

        private void OnGameStateSave(ConfigNode node)
        {
            if (_governor == null || node == null) return;
            node.RemoveNodes(KeptHistoryRecord.NodeName);
            var saved = node.AddNode(KeptHistoryRecord.NodeName);
            saved.AddValue(KeptHistoryRecord.LongestDelayKey, KeptHistoryRecord.Write(_governor.LongestDelay));
            foreach (var camera in _governor.CameraDelays)
                saved.AddValue(KeptHistoryRecord.CameraKey, KeptHistoryRecord.WriteCamera(camera.Key, camera.Value));
        }

        /// <summary>
        /// Declares the namespace the lens commands name as Subject, which also
        /// carries the reading of each watched camera off the craft being flown, at
        /// the delay to the place that camera stands. Registered even when kerbcast
        /// is absent, since a command whose Subject resolves to nothing takes the
        /// whole Uplink offline.
        /// </summary>
        private IDynamicChannelSource RegisterLensNamespace(IUplinkHost host)
        {
            return host.RegisterDynamicNamespace(KerbcastLensSites.Prefix, new ChannelDeclaration
            {
                Kind = SampleKind.Continuous,
                Delivery = Delivery.LossyLatest,
                Delay = DelayRole.Delayed,
                Emission = new EmissionPolicy(keyframeIntervalUt: 1, quantum: EmissionQuantum.Absolute(0)),
                PerLensNode = true,
                LensSiteForKey = _lensSites.SiteFor,
            });
        }

        /// <summary>
        /// kerbcast absent or unreadable: report why, and register inert sources
        /// so <c>kerbcast.available:false</c> still reaches the client. That
        /// false is load-bearing, it is what lets a client augment gated on
        /// <c>requires: "kerbcast"</c> compose its slot without kerbcast rather
        /// than waiting forever on a topic that never arrives. (A sibling Uplink
        /// with no presence gate to feed registers nothing here instead.)
        /// </summary>
        private void GoInert(IUplinkHost host, string reason)
        {
            _unavailableReason = reason;
            host.SetAvailability(Availability.Unavailable(reason));
            host.AddChannelSource(AvailableTopic, _ => false);
            host.AddChannelSource(CamerasTopic, _ => new List<object>());
            host.AddChannelSource(CraftKnowledgeTopic, _ => new List<object>());
            host.AddChannelSource(FlownCraftTopic, _ => FlownCraft(null, new List<object?>()));
            host.AddChannelSource(RecordEndsTopic, _ => new List<object>());
            host.AddChannelSource(CameraSitesTopic, _ => new List<object>());
            host.AddChannelSource(KerbcastManifest.NetworksTopic, _ => KerbcastNetworksFeed.Empty());
        }

        /* The wire shape of KerbcastFlownCraft. */
        private Dictionary<string, object?> FlownCraft(string? vesselId, List<object?> cameraIds, double? delaySeconds = null) =>
            new Dictionary<string, object?> { ["vesselId"] = vesselId, ["cameraIds"] = cameraIds, ["delaySeconds"] = delaySeconds, ["loadCount"] = _governor?.LoadCount ?? 0 };

        /// <summary>
        /// MAIN-THREAD capture: reads kerbcast's live camera views and the stock
        /// KSP parts behind them. Returns plain data only, no live Part or
        /// kerbcast handle escapes to the Courier thread.
        /// </summary>
        internal object? CaptureOnMain(KspSnapshot? snapshot)
        {
            // No snapshot, no UT. The publish UT is what the reveal buffer gates
            // on, so a sample stamped 0 is older than every edge and goes straight
            // past the signal delay: live data on a delayed link, with nothing
            // saying so. A tick we cannot date is skipped, the same fail-soft this
            // method already uses when kerbcast is absent.
            if (snapshot == null)
            {
                return null;
            }

            var kerbcast = _kerbcast;
            if (kerbcast == null)
            {
                return null;
            }

            var capture = new CameraCapture { Ut = snapshot.Ut };

            var coreActive = kerbcast.IsActive();
            _coreActive = coreActive;
            _reach = kerbcast.Reach();

            // Read here on the main thread; Health() only sees the cached flags.
            var inFlight = HighLogic.LoadedSceneIsFlight;
            _inFlight = inFlight;
            _coreWatch.Observe(inFlight, coreActive, UnityEngine.Time.realtimeSinceStartup);
            _coreMissingSettled = _coreWatch.Settled;

            // Only an active flight says anything about the sidecar: outside one
            // it is legitimately absent, and a streak of those reads must not
            // carry into the next flight.
            if (inFlight && coreActive)
            {
                _sidecarDebouncer.Observe(kerbcast.SidecarAlive());
            }
            else
            {
                _sidecarDebouncer.Reset();
            }
            _sidecarConfirmedDead = _sidecarDebouncer.ConfirmedDead;

            var now = UnityEngine.Time.realtimeSinceStartup;
            if (coreActive)
            {
                LearnCraftLabels(now);
                LearnCraftPlaces(snapshot.Ut);
                _governor?.Tick(snapshot.Ut, now);
            }

            var reported = ActiveVesselId();
            if (!coreActive || reported == null)
            {
                _lensSites.Clear();
                // Definitive empty rather than "no value": kerbcast.cameras is
                // LossyLatest, so publishing nothing would leave the previous
                // vessel's camera list stale on the wire after a scene change,
                // the same trap RaLinkDown documents for comms.
                Volatile.Write(ref _cameraCount, 0);
                capture.Entries = new List<object?>();
                capture.FlownCraft = FlownCraft(null, new List<object?>());
                return capture;
            }

            var loaded = new List<KeyValuePair<string, IReadOnlyList<KerbcastView>>>();
            foreach (var craft in FlightGlobals.VesselsLoaded)
            {
                loaded.Add(new KeyValuePair<string, IReadOnlyList<KerbcastView>>(
                    "vessel:" + craft.id, kerbcast.CamerasFor(craft.id)));
            }
            _lensSites.Replace(loaded);

            var vesselId = "vessel:" + reported.Value;
            capture.Lens = ReadWatchedLenses(loaded);
            var views = kerbcast.CamerasFor(reported.Value);
            var entries = new List<object?>(views.Count);

            foreach (var view in views)
            {
                var docking = DockingCameraFacts.FromView(view);
                entries.Add(KerbcastCameraEntryBuilder.Build(view, docking, vesselId));
            }

            Volatile.Write(ref _cameraCount, entries.Count);
            capture.Entries = entries;
            capture.FlownCraft = FlownCraft(vesselId, views.Where(v => v.FlightId.HasValue).Select(v => (object?)(long)v.FlightId!.Value).ToList(), _governor?.DelayOf(reported.Value));
            return capture;
        }

        /// <summary>
        /// The reading of every camera on a loaded craft that a client
        /// watches, keyed by its lens key. Cameras nobody watches are not built.
        /// </summary>
        private List<KeyValuePair<string, Dictionary<string, object?>>> ReadWatchedLenses(
            IEnumerable<KeyValuePair<string, IReadOnlyList<KerbcastView>>> loaded)
        {
            var lenses = new List<KeyValuePair<string, Dictionary<string, object?>>>();
            var host = _host;
            if (host == null)
            {
                return lenses;
            }
            foreach (var (key, craftId, view) in KerbcastLensSites.Watched(
                loaded, key => host.IsAnyTopicSubscribed(KerbcastLensSites.Prefix + key)))
            {
                lenses.Add(new KeyValuePair<string, Dictionary<string, object?>>(
                    key, KerbcastCameraEntryBuilder.Build(view, DockingCameraFacts.FromView(view), craftId)));
            }
            return lenses;
        }

        /// <summary>The craft every active-vessel channel reports, the one a kerbal on EVA left; null with no flight.</summary>
        private Guid? ActiveVesselId()
        {
            string? id;
            try
            {
                id = _host?.Kernel?.Query<IActiveVessel>(ActiveVesselCapability.Id).ReportedId;
            }
            catch (Exception)
            {
                return null;
            }
            return Guid.TryParse(id, out var guid) && guid != Guid.Empty ? guid : (Guid?)null;
        }

        /* Names and types only, never position, so a craft the game has since lost still lists under its name. */
        private void LearnCraftLabels(double now)
        {
            if (_craftLabelsRead.HasValue && now - _craftLabelsRead.Value < CraftLabelSeconds)
            {
                return;
            }
            _craftLabelsRead = now;
            var saved = HighLogic.CurrentGame?.flightState?.protoVessels;
            if (saved != null)
            {
                foreach (var proto in saved)
                {
                    if (proto != null)
                    {
                        _craftLabels.Learn(proto.persistentId, new CraftLabel(proto.GetDisplayName(), proto.vesselType.ToString()));
                    }
                }
            }
            var live = FlightGlobals.Vessels;
            if (live != null)
            {
                foreach (var vessel in live)
                {
                    if (vessel != null)
                    {
                        _craftLabels.Learn(vessel.persistentId, new CraftLabel(vessel.GetDisplayName(), vessel.vesselType.ToString()));
                    }
                }
            }
        }

        /// <summary>Reads each craft's place into <see cref="_craftPlaces"/> where it is not already kept for this instant.</summary>
        private void LearnCraftPlaces(double ut)
        {
            var live = FlightGlobals.Vessels;
            if (live == null)
            {
                return;
            }
            foreach (var vessel in live)
            {
                if (vessel == null || vessel.mainBody == null || !_craftPlaces.Wants(vessel.id, ut))
                {
                    continue;
                }
                var body = vessel.mainBody.flightGlobalsIndex;
                switch (vessel.situation)
                {
                    case Vessel.Situations.LANDED:
                    case Vessel.Situations.SPLASHED:
                    case Vessel.Situations.PRELAUNCH:
                        _craftPlaces.Learn(vessel.id, CraftPlace.Surface(ut, body, vessel.latitude, vessel.longitude, vessel.altitude, CarriedPosition(vessel, ut)));
                        break;
                    default:
                        var orbit = vessel.orbit;
                        if (orbit == null)
                        {
                            break;
                        }
                        var position = Planetarium.Zup.LocalToWorld(orbit.getRelativePositionAtUT(ut));
                        var velocity = Planetarium.Zup.LocalToWorld(orbit.getOrbitalVelocityAtUT(ut));
                        _craftPlaces.Learn(vessel.id, CraftPlace.State(
                            ut, body, position.x, position.y, position.z, velocity.x, velocity.y, velocity.z));
                        break;
                }
            }
        }

        /* A craft on the ground has a place for a camera to point at only as a body-relative position, for the line of sight a relay tests. */
        private static double[]? CarriedPosition(Vessel vessel, double ut)
        {
            if (vessel.orbit == null)
            {
                return null;
            }
            var position = Planetarium.Zup.LocalToWorld(vessel.orbit.getRelativePositionAtUT(ut));
            return new[] { position.x, position.y, position.z };
        }

        /// <summary>COURIER-THREAD handle: publish the captured inventory.</summary>
        internal void HandleOnCourier(object? captured)
        {
            if (captured is not CameraCapture capture || capture.Entries == null)
            {
                return;
            }
            _cameras?.Publish(capture.Entries, capture.Ut);
            _flownCraft?.Publish(capture.FlownCraft, capture.Ut);

            if (capture.Lens == null || _lensSource == null)
            {
                return;
            }
            foreach (var lens in capture.Lens)
            {
                _lensSource.Publisher(lens.Key).Publish(lens.Value, capture.Ut);
            }
        }

        /// <summary>
        /// The mandatory healthcheck: polled on the Courier thread every
        /// <c>system.uplinks</c> sample, so it only ever reads cached volatile
        /// state written by the main-thread capture. Never touches KSP or
        /// kerbcast directly.
        ///
        /// <para>The states are meaningfully different, which is the point:
        /// "not installed" is an install problem, "idle" is the normal state
        /// outside a flight, "core not running" in a flight means kerbcast
        /// refused to start, "sidecar not alive" is a
        /// process problem (the video sidecar died: see
        /// <see cref="SidecarDeathDebouncer"/>), and "no cameras" is an idle
        /// craft, not a fault. An operator staring at a black feed can tell
        /// those apart at a glance.</para>
        /// </summary>
        public UplinkHealth Health() => KerbcastHealth.Evaluate(
            _unavailableReason, _inFlight, _coreActive, _coreMissingSettled, !_sidecarConfirmedDead, Volatile.Read(ref _cameraCount), _reach);

        /// <summary>
        /// MAIN-THREAD command: zoom a camera. Runs on the actuator thread the
        /// engine dispatches commands on, after the Courier's delay. Every zoom goes
        /// through kerbcast's camera interface.
        /// </summary>
        internal CommandResult HandleSetFieldOfView(KerbcastSetFieldOfViewArgs? args)
        {
            var kerbcast = _kerbcast;
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            if (kerbcast == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
            }
            if (!TryCameraId(args.CameraId, out var cameraId) || !KerbcastLensSites.Agrees(args.LensKey, args.CameraId))
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            return KerbcastZoom.Apply(kerbcast, cameraId, args.FieldOfView);
        }

        /// <summary>MAIN-THREAD command: aim a camera (absolute degrees).</summary>
        internal CommandResult HandleSetPan(KerbcastSetPanArgs? args)
        {
            var kerbcast = _kerbcast;
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            if (kerbcast == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
            }
            if (!TryCameraId(args.CameraId, out var cameraId) || !KerbcastLensSites.Agrees(args.LensKey, args.CameraId))
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            return KerbcastAimOutcome.For(kerbcast.SetPan(cameraId, (float)args.Yaw, (float)args.Pitch));
        }

        /// <summary>MAIN-THREAD command: point a command camera at a craft, or set a network back to following the active one.</summary>
        internal CommandResult HandleSetCommandAim(KerbcastSetCommandAimArgs? args)
        {
            var kerbcast = _kerbcast;
            if (args == null)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            if (kerbcast == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
            }
            if (!TryCameraId(args.CameraId, out var cameraId)
                || !KerbcastLensSites.Agrees(args.LensKey, args.CameraId))
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            if (!args.SubjectPersistentId.HasValue)
            {
                _governor?.SayViewerFollow(cameraId);
                return CommandResult.Ok();
            }
            if (!TryCameraId(args.SubjectPersistentId.Value, out var subject) || subject == 0)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            var answer = kerbcast.SetCommandAim(cameraId, subject);
            if (answer == "Ok")
            {
                _governor?.SayViewerAim(cameraId, subject);
            }
            /* No answer, or no such feed, is a scene Kerbcast does not run in or has not finished loading. */
            else if ((answer == null || answer == "UnknownCraft" || answer == "NotCommandFeed") && _governor?.KeepAim(cameraId, subject) == true)
            {
                return CommandResult.Ok();
            }
            return KerbcastAimOutcome.ForCommandAim(answer);
        }

        /// <summary>Any thread: a countdown to liftoff started or was called off, which the launchpad cameras frame wider for.</summary>
        internal CommandResult HandleLaunchCountdown(KerbcastLaunchCountdownArgs? args)
        {
            var governor = _governor;
            if (args == null || double.IsNaN(args.RemainingSeconds) || double.IsNaN(args.LengthSeconds) || args.RemainingSeconds < 0.0 || args.LengthSeconds < 0.0)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            if (governor == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
            }
            if (args.Running)
            {
                governor.SayLaunchCountdown(args.RemainingSeconds, args.LengthSeconds);
            }
            else
            {
                governor.CancelLaunchCountdown();
            }
            return CommandResult.Ok();
        }

        // The wire carries cameraId as a JSON number (long on the contract);
        // kerbcast's handle is a uint. Reject anything that isn't representable
        // rather than wrapping it into a different camera's id.
        private static bool TryCameraId(long value, out uint cameraId)
        {
            if (value < 0 || value > uint.MaxValue)
            {
                cameraId = 0;
                return false;
            }
            cameraId = (uint)value;
            return true;
        }

        private sealed class CameraCapture
        {
            public double Ut;
            public List<object?>? Entries;
            public Dictionary<string, object?>? FlownCraft;
            public List<KeyValuePair<string, Dictionary<string, object?>>>? Lens;
        }

        private sealed class NoRateRelease : IDisposable
        {
            public void Dispose()
            {
            }
        }
    }
}
