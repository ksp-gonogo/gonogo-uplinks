using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;
using Kerbcast.Api;
using Kerbcast.Api.Testing;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// A <see cref="RecordingKerbcast"/> that names a feed's craft as Kerbcast does: a
/// feed's <c>SubjectPersistentId</c> is its aim's craft only while the place on air
/// knows that craft from the last accepted world model, and 0 otherwise. A network
/// whose place on air does not know the craft cuts to the first member that does.
/// </summary>
public sealed class TruthfulKerbcast : IKerbcast
{
    public TruthfulKerbcast()
    {
        Inner = new RecordingKerbcast();
        Command = new TruthfulCommand(Inner);
    }

    public RecordingKerbcast Inner { get; }

    public RecordingCameras Cameras => Inner.Cameras;

    public TruthfulCommand Command { get; }

    ICameras IKerbcast.Cameras => Inner.Cameras;

    ICommand IKerbcast.Command => Command;

    public bool SidecarAlive => Inner.SidecarAlive;

    public string BindAddress => Inner.BindAddress;

    public int Port => Inner.Port;

    public bool BindIsLoopback => Inner.BindIsLoopback;

    public IReadOnlyList<string> Calls => Inner.Calls;

    public void ClearCalls() => Inner.ClearCalls();

    public bool Supports(ApiFeature feature) => Inner.Supports(feature);

    public void SetSupported(Func<ApiFeature, bool> features) => Inner.SetSupported(features);
}

/// <summary>The command half of <see cref="TruthfulKerbcast"/>; every member not described here is the recorder's own.</summary>
public sealed class TruthfulCommand : ICommand
{
    private readonly RecordingKerbcast _kc;
    private readonly RecordingCommand _inner;
    private readonly Dictionary<uint, uint> _savedWatches = new();
    private readonly Dictionary<uint, uint> _watchesApplied = new();
    private readonly Dictionary<uint, string> _onAir = new();
    private readonly HashSet<uint> _removed = new();
    private int _publishedBefore;
    private readonly Dictionary<uint, List<NetworkVantageStatus>> _members = new();

    internal TruthfulCommand(RecordingKerbcast kc)
    {
        _kc = kc;
        _inner = kc.Command;
    }

    /// <summary>Whether the game's craft are in place. While false a saved network's watch waits after a lock is taken, and the network reads as following the active craft.</summary>
    public bool SceneCraftLoaded { get; set; } = true;

    /// <summary>While true no network looks for a better member, as between two of Kerbcast's scoring passes.</summary>
    public bool BetweenPasses { get; set; }

    /// <summary>Whether an aim at a craft no place of the feed knows is refused with <see cref="AimResult.UnknownCraft"/>, unless <see cref="AimJudge"/> is set.</summary>
    public bool RefusesUnknownCraft { get; set; }

    /// <summary>What a line of sight from a vantage to a position answers; null leaves it to <see cref="SetLineOfSight"/>.</summary>
    public Func<NetworkVantage, Vec3d, LineOfSightResult>? SightJudge { get; set; }

    /// <summary>Gives a saved network the craft a player chose for it, which Kerbcast aims it at each time the lock is taken.</summary>
    public void SaveWatch(uint flightId, uint craft)
    {
        _savedWatches[flightId] = craft;
        _watchesApplied.Remove(flightId);
        ApplySavedWatches();
    }

    /// <summary>Kerbcast's next frame: a saved watch that was waiting for the scene's craft is aimed, unless the network was given an aim meanwhile.</summary>
    public void ApplySavedWatches()
    {
        if (!SceneCraftLoaded)
        {
            return;
        }
        foreach (var saved in _savedWatches)
        {
            if (_inner.Aims.ContainsKey(saved.Key) || _watchesApplied.ContainsKey(saved.Key))
            {
                continue;
            }
            var craft = _startsOnStandingOrders && StandingOrder(saved.Key) is { } standing ? standing : saved.Value;
            if (craft == 0)
            {
                continue;
            }
            _watchesApplied[saved.Key] = craft;
            Note(saved.Key, craft);
        }
        if (!_startsOnStandingOrders)
        {
            return;
        }
        /* One saved to watch the active craft is given the last aim as well, whoever sent it. */
        foreach (var feed in _inner.Feeds())
        {
            if (feed.Network && feed.Saved && !_savedWatches.ContainsKey(feed.FlightId) && !_inner.Aims.ContainsKey(feed.FlightId)
                && !_watchesApplied.ContainsKey(feed.FlightId) && StandingOrder(feed.FlightId) is { } standing && standing != 0)
            {
                _watchesApplied[feed.FlightId] = standing;
            }
        }
    }

    /// <summary>Aims a feed without the lock's owner having asked, as when the aim of the scene before comes back late.</summary>
    public void BringBackAim(uint flightId, uint craft)
    {
        _inner.SetAim(flightId, Aim.Vessel(craft, 0.0, false), _inner.LockOwner!);
        _watchesApplied.Remove(flightId);
        Note(flightId, craft);
    }

    /// <summary>The game is closed and started again: no order is remembered, only what each network was saved to watch.</summary>
    public void RestartGame()
    {
        _aimsByTime.Clear();
        ChangeScene();
    }

    /* A lock taken or released within a scene drops every aim, and each network goes back to what it was saved to watch. */
    private void ResetAims()
    {
        foreach (var feed in _aimsByTime.Select(a => a.Feed).Distinct().ToList())
        {
            Note(feed, 0);
        }
        _watchesApplied.Clear();
        _startsOnStandingOrders = false;
        ApplySavedWatches();
    }

    /// <summary>Changes the craft a saved network is to watch without aiming it, as saving its form does while the lock is held.</summary>
    public void StoreWatch(uint flightId, uint craft) => _savedWatches[flightId] = craft;

    /// <summary>
    /// Whether a saved network starts a scene on the order that stood, as long as the lock was held
    /// from the scene's start. Off, it starts on its saved watch, given as a new order.
    /// </summary>
    public bool KeepsStandingOrders { get; set; }

    private bool _startsOnStandingOrders;

    private uint? StandingOrder(uint flightId)
    {
        var last = _aimsByTime.FindLastIndex(a => a.Feed == flightId && a.Ut <= NowUt);
        return last < 0 ? null : _aimsByTime[last].Craft;
    }

    /* An order at the time of the last one replaces it, and one equal to the last adds nothing. */
    private void Note(uint flightId, uint craft)
    {
        _aimsByTime.RemoveAll(a => a.Feed == flightId && a.Ut == NowUt);
        var last = _aimsByTime.FindLastIndex(a => a.Feed == flightId);
        if (last < 0 || _aimsByTime[last].Craft != craft)
        {
            _aimsByTime.Add((flightId, NowUt, craft));
        }
    }

    /// <summary>The game loads a save made at <paramref name="ut"/>: the scene starts again and every order given later is gone.</summary>
    public void LoadGame(double ut)
    {
        NowUt = ut;
        _aimsByTime.RemoveAll(a => a.Ut > ut);
        ChangeScene();
    }

    private readonly Dictionary<uint, double> _deletedAt = new();
    private readonly ConditionalWeakTable<ShownTime, Tuple<string, double>> _sites = new();

    /// <summary>
    /// Deletes a saved network at <see cref="NowUt"/>. One whose clock is on an earlier instant stays a feed,
    /// no longer saved and taking no aim, until its clock reaches the deletion; any other goes at once.
    /// </summary>
    public void DeleteNetwork(uint flightId) => _deletedAt[flightId] = NowUt;

    private bool PlayedOut(uint flightId) => _deletedAt.TryGetValue(flightId, out var deletedUt) && ShownUt(flightId) >= deletedUt;

    /// <summary>The instant a command feed draws at <see cref="NowUt"/>.</summary>
    public double ShownUt(uint flightId) =>
        _commandClocks.TryGetValue(flightId, out var clock) && clock != null
            ? Math.Min(Math.Min(NowUt, clock.NotAfterUt), clock.ShownUt + clock.Rate * (NowUt - clock.AtUt))
            : NowUt;

    /// <summary>Gives a clock the member it starts from, as API 1.8's two properties do.</summary>
    public void SetSite(ShownTime shown, string siteKey, double untilUt) => _sites.Add(shown, Tuple.Create(siteKey, untilUt));

    /// <summary>The member a clock starts from and the instant it is held until, or null for none.</summary>
    public (string Key, double UntilUt)? SiteOf(ShownTime? shown) =>
        shown != null && _sites.TryGetValue(shown, out var site) ? (site.Item1, site.Item2) : null;

    /// <summary>The craft the last aim of a feed names, as API 1.7's <c>ChosenPersistentId</c> does.</summary>
    public uint ChosenCraft(CommandFeed feed) => AimedAt(feed.FlightId);

    /// <summary>Whether a feed on an earlier instant names the craft it was aimed at then, as Kerbcast does once it keeps its aims by time.</summary>
    public bool KeepsAimsByTime { get; set; }

    /// <summary>Deletes a feed.</summary>
    public void RemoveFeed(uint flightId) => _removed.Add(flightId);

    public void AddFeed(CommandFeed feed)
    {
        _removed.Remove(feed.FlightId);
        _inner.AddFeed(feed);
    }

    public void SetNetworkStatus(uint flightId, IEnumerable<NetworkVantageStatus> status)
    {
        _members[flightId] = status.ToList();
        _onAir.Remove(flightId);
        _inner.SetNetworkStatus(flightId, _members[flightId]);
    }

    private uint AimedAt(uint flightId) =>
        _inner.Aims.TryGetValue(flightId, out var aim) ? aim.SubjectPersistentId
        : _watchesApplied.TryGetValue(flightId, out var watched) ? watched
        : 0u;

    private bool Knows(string? siteKey, uint craft)
    {
        if (_inner.LockOwner == null)
        {
            return true;
        }
        var model = _inner.Published.LastOrDefault();
        /* A tenure that has accepted nothing yet has no bindings, whatever the last one published. */
        return model != null && _inner.Published.Count > _publishedBefore && siteKey != null
            && model.SiteBindings.TryGetValue(siteKey, out var scope)
            && model.Find(scope, craft) is { } record && record.State != CraftFixState.Unknown;
    }

    public IReadOnlyList<CommandFeed> Feeds()
    {
        foreach (var ended in _deletedAt.Keys.Where(PlayedOut).ToList())
        {
            _removed.Add(ended);
        }
        var feeds = _inner.Feeds().Where(f => !_removed.Contains(f.FlightId)).ToList();
        foreach (var feed in feeds)
        {
            var craft = KeepsAimsByTime ? AimedAt(feed.FlightId, ShownUt(feed.FlightId)) : AimedAt(feed.FlightId);
            if (_deletedAt.ContainsKey(feed.FlightId))
            {
                feed.Saved = false;
            }
            if (_watchesApplied.ContainsKey(feed.FlightId))
            {
                feed.FollowsActiveVessel = false;
            }
            if (feed.Network && _members.TryGetValue(feed.FlightId, out var members))
            {
                PutOnAir(feed, members, craft);
            }
            feed.SubjectPersistentId = craft != 0 && Knows(feed.SiteKey, craft) ? craft : 0u;
        }
        return feeds;
    }

    private void PutOnAir(CommandFeed feed, List<NetworkVantageStatus> members, uint craft)
    {
        if (!BetweenPasses && craft != 0 && !Knows(_onAir.TryGetValue(feed.FlightId, out var now) ? now : feed.SiteKey, craft)
            && members.Find(m => Knows(m.SiteKey, craft)) is { } better)
        {
            _onAir[feed.FlightId] = better.SiteKey;
        }
        if (!_onAir.TryGetValue(feed.FlightId, out var key))
        {
            return;
        }
        var site = members.First(m => m.SiteKey == key);
        feed.SiteKey = site.SiteKey;
        feed.SiteKind = site.SiteKind;
        feed.VantagePersistentId = site.VantagePersistentId;
        foreach (var member in members)
        {
            member.Active = member.SiteKey == key;
        }
        _inner.SetNetworkStatus(feed.FlightId, members);
    }

    /// <summary>How many aims were sent to a feed that is gone or deleted.</summary>
    public int RefusedAims { get; private set; }

    public AimResult SetAim(uint flightId, Aim aim, string owner)
    {
        if (_removed.Contains(flightId) || _deletedAt.ContainsKey(flightId))
        {
            RefusedAims++;
            return AimResult.NotCommandFeed;
        }
        var judge = _inner.AimJudge;
        if (judge == null && RefusesUnknownCraft)
        {
            _inner.AimJudge = (id, wanted) => Places(id).Any(site => Knows(site, wanted.SubjectPersistentId)) ? AimResult.Ok : AimResult.UnknownCraft;
        }
        try
        {
            var result = _inner.SetAim(flightId, aim, owner);
            if (result == AimResult.Ok)
            {
                _watchesApplied.Remove(flightId);
                Note(flightId, aim?.SubjectPersistentId ?? 0u);
            }
            return result;
        }
        finally
        {
            _inner.AimJudge = judge;
        }
    }

    private IEnumerable<string> Places(uint flightId) =>
        _members.TryGetValue(flightId, out var members)
            ? members.Select(m => m.SiteKey)
            : _inner.Feeds().Where(f => f.FlightId == flightId).Select(f => f.SiteKey);

    public LockResult TakeLock(string owner, LockOptions options, string silentText = null!)
    {
        var result = _inner.TakeLock(owner, options, silentText);
        if (result == LockResult.Taken)
        {
            _publishedBefore = _inner.Published.Count;
            ResetAims();
        }
        return result;
    }

    public void ChangeScene()
    {
        _inner.ChangeScene();
        _publishedBefore = _inner.Published.Count;
        _watchesApplied.Clear();
        _onAir.Clear();
        _commandClocks.Clear();
        _startsOnStandingOrders = KeepsStandingOrders && _inner.LockOwner != null;
        if (_inner.LockOwner != null)
        {
            ApplySavedWatches();
        }
    }

    public LineOfSightResult LineOfSight(NetworkVantage vantage, double ut, int bodyIndex, Vec3d position, double radiusM = double.NaN)
    {
        if (SightJudge != null)
        {
            _inner.SetLineOfSight(SightJudge(vantage, position));
        }
        return _inner.LineOfSight(vantage, ut, bodyIndex, position, radiusM);
    }

    public Func<uint, Aim, AimResult>? AimJudge
    {
        get => _inner.AimJudge;
        set => _inner.AimJudge = value;
    }

    public Func<uint, double, UndrawnReason>? DrawableJudge
    {
        get => _inner.DrawableJudge;
        set => _inner.DrawableJudge = value;
    }

    public IReadOnlyDictionary<uint, Aim> Aims => _inner.Aims;
    public IReadOnlyList<PublishedSnapshot> Published => _inner.Published;
    public IReadOnlyDictionary<uint, ShownTime> ShownTimes => _inner.ShownTimes;
    public double KeptHistoryS => _inner.KeptHistoryS;
    public double? LightSpeed => _inner.LightSpeed;
    public LockOptions LockOptions => _inner.LockOptions;
    public string LockOwner => _inner.LockOwner;
    public string ReservedOwner => _inner.ReservedOwner;
    public string ReservedAssembly => _inner.ReservedAssembly;
    public bool ReservedWithholds => _inner.ReservedWithholds;

    public void SetLineOfSight(LineOfSightResult answer) => _inner.SetLineOfSight(answer);
    public void SetTargets(uint flightId, IEnumerable<CommandTarget> list) => _inner.SetTargets(flightId, list);
    public void ReleaseByPlayer()
    {
        var held = _inner.LockOwner != null;
        _inner.ReleaseByPlayer();
        if (held)
        {
            ResetAims();
        }
    }

    public void ReleaseLock(string owner)
    {
        var held = _inner.LockOwner != null && _inner.LockOwner == owner;
        _inner.ReleaseLock(owner);
        if (held)
        {
            ResetAims();
        }
    }
    public void Reserve(string owner, string ownerAssembly) => _inner.Reserve(owner, ownerAssembly);
    public void ClearReservation(string owner) => _inner.ClearReservation(owner);
    public bool SetLightSpeed(string owner, double? metresPerSecond) => _inner.SetLightSpeed(owner, metresPerSecond);
    public OpticsResult SetOptics(uint flightId, OpticsSettings optics, string owner) => _inner.SetOptics(flightId, optics, owner);
    public NetworkResult CreateNetworkCamera(IReadOnlyList<NetworkVantage> vantages, string name, Aim aim, NetworkOptions options, string owner, out uint flightId) =>
        _inner.CreateNetworkCamera(vantages, name, aim, options, owner, out flightId);
    public NetworkResult SetNetworkVantages(uint flightId, IReadOnlyList<NetworkVantage> vantages, NetworkOptions options, string owner) =>
        _inner.SetNetworkVantages(flightId, vantages, options, owner);
    public NetworkResult DestroyNetworkCamera(uint flightId, string owner) => _inner.DestroyNetworkCamera(flightId, owner);
    public IReadOnlyList<NetworkVantageStatus> NetworkStatus(uint flightId) => _inner.NetworkStatus(flightId);
    public IReadOnlyList<GroundStationInfo> GroundStations() => _inner.GroundStations();
    public VantageResolution VantageResolution(NetworkVantage vantage) => _inner.VantageResolution(vantage);

    /// <summary>The game time an aim is noted at, for a Kerbcast that keeps its aims by time.</summary>
    public double NowUt { get; set; }

    private readonly List<(uint Feed, double Ut, uint Craft)> _aimsByTime = new();

    /// <summary>The craft a command feed's picture of instant <paramref name="ut"/> is turned to, 0 for none. An instant before the first order is turned to where that order points.</summary>
    public uint AimedAt(uint flightId, double ut)
    {
        var last = _aimsByTime.FindLastIndex(a => a.Feed == flightId && a.Ut <= ut);
        return last >= 0 ? _aimsByTime[last].Craft : _aimsByTime.Find(a => a.Feed == flightId).Craft;
    }

    /// <summary>The clock each command feed was last told, null for the present; a feed told nothing is not in it.</summary>
    public IReadOnlyDictionary<uint, ShownTime?> CommandClocks => _commandClocks;

    /// <summary>Every time a command feed's picture was started again, with the instant it was started at.</summary>
    public List<(double AtUt, double ShownUt)> Restarts { get; } = new();

    /// <summary>Whether Kerbcast can draw a command feed at an instant; null means it always can.</summary>
    public Func<double, bool>? CommandDrawable { get; set; }

    private readonly Dictionary<uint, ShownTime?> _commandClocks = new();

    private bool IsCommandFeed(uint flightId) => _inner.Feeds().Any(f => f.FlightId == flightId) && !_removed.Contains(flightId);

    public ShownTimeResult SetShownTime(uint flightId, ShownTime shown, string owner)
    {
        if (!IsCommandFeed(flightId))
        {
            return _inner.SetShownTime(flightId, shown, owner);
        }
        if (_inner.LockOwner != owner)
        {
            return ShownTimeResult.NotLockHolder;
        }
        _commandClocks[flightId] = shown;
        if (shown?.Restart == true)
        {
            Restarts.Add((shown.AtUt, shown.ShownUt));
        }
        return ShownTimeResult.Ok;
    }

    public UndrawnReason DrawableAt(uint flightId, double ut) =>
        !IsCommandFeed(flightId) ? _inner.DrawableAt(flightId, ut)
        : CommandDrawable?.Invoke(ut) == false ? UndrawnReason.NoRecord
        : UndrawnReason.None;

    public bool KeepHistory(double seconds, string owner) => _inner.KeepHistory(seconds, owner);
    public IReadOnlyList<CommandTarget> Targets(uint flightId) => _inner.Targets(flightId);
    public IWorldModelPublisher AttachWorldModel(string owner) => _inner.AttachWorldModel(owner);
}
