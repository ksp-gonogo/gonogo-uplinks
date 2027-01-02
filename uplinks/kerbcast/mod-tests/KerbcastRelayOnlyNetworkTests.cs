using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Kerbcast.Api.Testing;
using Sitrep.Contract;
using CraftPlace = Gonogo.KerbcastUplink.CraftPlace;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// A tracking network whose members are all uncrewed relays. Kerbcast names the
/// craft such a network watches only while the relay on air already knows it, so
/// the model has to remember or find that craft for the relays itself.
/// </summary>
public class KerbcastRelayOnlyNetworkTests
{
    private const string Ksc = "ground:KSC";
    private const double Light = 299792458.0;
    private const uint Network = 7;
    private const uint SavedNetwork = 0xFFFF0003;
    private const uint ProbePid = 101;
    private const uint OtherPid = 303;
    private const uint East = 501;
    private const uint West = 502;
    private static readonly Guid ProbeId = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid OtherId = Guid.Parse("33333333-3333-3333-3333-333333333333");
    private static readonly Guid EastId = Guid.Parse("55555555-5555-5555-5555-555555555501");
    private static readonly Guid WestId = Guid.Parse("55555555-5555-5555-5555-555555555502");
    private static readonly string EastScope = "vessel:" + EastId;
    private static readonly string WestScope = "vessel:" + WestId;

    private readonly TruthfulKerbcast _kc = new TruthfulKerbcast();
    private readonly Sites _sites = new Sites();
    private readonly Board _board = new Board();
    private readonly CraftPlaces _places = new CraftPlaces();
    private readonly KerbcastAuthority _authority;
    private readonly KerbcastWorldModel _model;
    private readonly HashSet<(uint Relay, uint Craft)> _sight = new();
    private readonly Dictionary<double, uint> _craftAt = new();
    private readonly Dictionary<Guid, uint> _standing = new();
    private readonly HashSet<uint> _gone = new();
    private uint? _active;
    private bool _sceneSettled = true;
    private IReadOnlyList<NetworkFact> _said = Array.Empty<NetworkFact>();
    private IReadOnlyList<AwaitingCameraFact> _awaiting = Array.Empty<AwaitingCameraFact>();

    /* The clocks of the last tick, in game and in real seconds. */
    private double _ut = 100.0;
    private double _real;

    public KerbcastRelayOnlyNetworkTests()
    {
        _authority = new KerbcastAuthority(() => _kc, _kc.Supports);
        _model = new KerbcastWorldModel(new CraftLabels(), _kc.Supports, _places, activeCraft: () => _active, supportsNetworks: () => true,
            homeStation: _ => Ksc, sceneSettled: () => _sceneSettled, craftExists: pid => !_gone.Contains(pid),
            onNetworks: (_, networks, awaiting, _) => { _said = networks; _awaiting = awaiting; });
        _kc.Command.RefusesUnknownCraft = true;
        _kc.Command.SightJudge = (vantage, position) =>
            new LineOfSightResult(true, _sight.Contains((vantage.PersistentId, _craftAt[position.X])), null, false, 2000.0, false);
        _kc.Cameras.Learn(East, EastId);
        _kc.Cameras.Learn(West, WestId);
        _sites.Delivered[EastScope] = 99.9;
        _sites.Delivered[WestScope] = 99.9;
        Craft(ProbePid, ProbeId);
        Craft(OtherPid, OtherId);
    }

    /* A craft home has heard from, standing at a place no other craft stands at. */
    private void Craft(uint pid, Guid id)
    {
        _kc.Cameras.Learn(pid, id);
        _board.Heard.Add(id);
        _craftAt[pid] = pid;
        _standing[id] = pid;
        LearnPlaces(_ut);
    }

    private void LearnPlaces(double ut)
    {
        foreach (var craft in _standing)
        {
            _places.Learn(craft.Key, CraftPlace.State(ut, 1, craft.Value, 0.0, 700000.0, 1.0, 0.0, 0.0));
        }
    }

    private bool _follows;

    private void AddNetwork(uint flightId, bool saved = false)
    {
        _kc.Command.AddFeed(new CommandFeed { FlightId = flightId, SiteKey = "East", SiteKind = SiteKind.Vessel, VantagePersistentId = East, Network = true, Saved = saved, FollowsActiveVessel = _follows });
        _kc.Command.SetNetworkStatus(flightId, new[]
        {
            new NetworkVantageStatus { SiteKey = "East", SiteKind = SiteKind.Vessel, VantagePersistentId = East, Active = true, State = "noSubject" },
            new NetworkVantageStatus { SiteKey = "West", SiteKind = SiteKind.Vessel, VantagePersistentId = West, State = "noSubject" },
        });
    }

    private void SavedNetworkWatching(uint craft)
    {
        AddNetwork(SavedNetwork, saved: true);
        _kc.Command.SaveWatch(SavedNetwork, craft);
    }

    private void Tick(double realStep = 1.0)
    {
        _ut += realStep;
        _real += realStep;
        _sites.Delivered[EastScope] = _sites.Delivered[WestScope] = _ut - 0.1;
        LearnPlaces(_ut);
        _authority.Tick(_real, Light);
        _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, _ut, _real, Light);
    }

    private void Ticks(int count)
    {
        for (var i = 0; i < count; i++)
        {
            Tick();
        }
    }

    private uint Awaited(uint network) => _said.Single(n => n.FlightId == network).AwaitedCraftId;

    private uint Named(uint network) => _kc.Command.Feeds().Single(f => f.FlightId == network).SubjectPersistentId;

    private bool Published(string scope, uint craft) => _kc.Command.Published.Last().Find(scope, craft) != null;

    private int SightChecks() => _kc.Calls.Count(c => c.StartsWith("LineOfSight ", StringComparison.Ordinal));

    /* What the Uplink does with a target a player sends. */
    private string Aim(uint network, uint craft)
    {
        var answer = _kc.Command.SetAim(network, Kerbcast.Api.Aim.Vessel(craft, 0.0, false), KerbcastAuthority.Owner);
        if (answer == AimResult.Ok)
        {
            _model.SayViewerAim(network, craft);
            return "Ok";
        }
        return answer == AimResult.UnknownCraft && _model.KeepAim(_kc, network, craft) ? "Ok" : answer.ToString();
    }

    private void LoadGame()
    {
        _model.OnGameLoaded();
        _kc.Command.ChangeScene();
    }

    [Fact]
    public void ASavedNetworkFindsTheCraftItWasToldToWatch()
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));

        Ticks(3);

        Assert.Equal(ProbePid, Named(SavedNetwork));
        Assert.True(Published(WestScope, ProbePid));
        Assert.False(Published(EastScope, ProbePid));
    }

    [Fact]
    public void ANetworkGivenANewTargetFindsIt()
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));
        _sight.Add((East, OtherPid));
        Ticks(3);

        Assert.Equal("Ok", Aim(SavedNetwork, OtherPid));
        Ticks(3);

        Assert.Equal(OtherPid, Named(SavedNetwork));
    }

    [Theory]
    [InlineData(ProbePid)]
    [InlineData(OtherPid)]
    public void ANetworkFindsItsCraftAgainAfterAQuickloadEvenWhenTheSaveHeldAnotherOne(uint savedCraft)
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));
        _sight.Add((West, OtherPid));
        Ticks(3);

        LoadGame();
        _kc.Command.SaveWatch(SavedNetwork, savedCraft);
        Ticks(4);

        Assert.Equal(savedCraft, Named(SavedNetwork));
    }

    [Fact]
    public void ACraftThatComesIntoSightLaterIsFoundThen()
    {
        SavedNetworkWatching(ProbePid);
        Ticks(40);
        Assert.Equal(0u, Named(SavedNetwork));

        _sight.Add((East, ProbePid));
        Ticks(15);

        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Fact]
    public void TheOtherRelaysKeepLookingWhenTheOneOnAirLosesTheCraft()
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));
        Ticks(3);
        Assert.Equal(ProbePid, Named(SavedNetwork));

        _kc.Command.BetweenPasses = true;
        _sight.Clear();
        Ticks(2);
        Assert.Equal(0u, Named(SavedNetwork));
        _sight.Add((East, ProbePid));
        Tick();
        Assert.True(Published(EastScope, ProbePid));

        _kc.Command.BetweenPasses = false;
        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Fact]
    public void ACraftNoRelaySeesIsNeverPublished()
    {
        SavedNetworkWatching(ProbePid);

        Ticks(30);

        Assert.All(_kc.Command.Published, m => Assert.True(m.Find(EastScope, ProbePid) == null && m.Find(WestScope, ProbePid) == null));
    }

    private void Crowd(int craft, bool inSight)
    {
        for (var i = 0u; i < craft; i++)
        {
            Craft(1000 + i, Guid.NewGuid());
            if (inSight)
            {
                _sight.Add((East, 1000 + i));
                _sight.Add((West, 1000 + i));
            }
        }
    }

    [Theory]
    [InlineData(1.0, false)]
    [InlineData(1.0, true)]
    [InlineData(0.1, true)]
    public void FiftyCraftAndTwoNetworksNeverCostMoreSightChecksInATickThanTheLimit(double step, bool inSight)
    {
        Crowd(50, inSight);
        SavedNetworkWatching(ProbePid);
        AddNetwork(SavedNetwork + 1, saved: true);
        _kc.Command.SaveWatch(SavedNetwork + 1, OtherPid);
        var most = 0;

        for (var i = 0; i < 120; i++)
        {
            _kc.ClearCalls();
            Tick(step);
            most = Math.Max(most, SightChecks());
        }

        Assert.InRange(most, 1, KerbcastWorldModel.SearchSightChecksPerTick);
    }

    [Fact]
    public void ASearchThatFindsNothingSlowsDown()
    {
        Crowd(50, inSight: false);
        SavedNetworkWatching(ProbePid);
        var busy = 0;

        for (var i = 0; i < 600; i++)
        {
            _kc.ClearCalls();
            Tick();
            busy += SightChecks() > 0 ? 1 : 0;
        }

        // Every pair of a relay and a craft is looked at again and again, but in no more than about a quarter of the ticks.
        Assert.InRange(busy, 2 * 2 * 52 / (KerbcastWorldModel.SearchSightChecksPerTick / 2), 150);
    }

    [Fact]
    public void TheSearchStopsOnceKerbcastNamesTheCraft()
    {
        Crowd(50, inSight: false);
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));
        Ticks(40);
        Assert.Equal(ProbePid, Named(SavedNetwork));
        _kc.ClearCalls();

        Tick();

        // The two relays each look at the one craft.
        Assert.InRange(SightChecks(), 1, 4);
    }

    [Fact]
    public void ACraftFoundThatIsNotTheOneWatchedIsLetGoAgain()
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, OtherPid));

        Ticks(2);
        Assert.True(Published(WestScope, OtherPid));
        Ticks(3);

        Assert.False(Published(WestScope, OtherPid));
    }

    [Fact]
    public void ANetworkThatFollowsTheActiveCraftNeverSearches()
    {
        Crowd(10, inSight: true);
        AddNetwork(Network);
        _active = null;

        Ticks(20);

        Assert.Equal(0, SightChecks());
    }

    [Fact]
    public void ATargetNoRelaySeesYetIsKeptAndSentOnceOneDoes()
    {
        AddNetwork(Network);
        Ticks(2);

        Assert.Equal("Ok", Aim(Network, ProbePid));
        Ticks(20);
        Assert.Equal(0u, Named(Network));

        _sight.Add((West, ProbePid));
        Ticks(3);

        Assert.Equal(ProbePid, _kc.Command.Aims[Network].SubjectPersistentId);
        Assert.Equal(ProbePid, Named(Network));
    }

    [Fact]
    public void AKeptTargetLooksForThatCraftAndNoOther()
    {
        Crowd(10, inSight: true);
        AddNetwork(Network);
        Ticks(2);
        Aim(Network, ProbePid);

        Ticks(10);

        Assert.Equal(Enumerable.Empty<uint>(), _craftAt.Values.Where(c => Published(EastScope, c) || Published(WestScope, c)));
    }

    [Fact]
    public void AKeptTargetSurvivesAChangeOfSceneAndANetworkWithOneDoesNotFollow()
    {
        AddNetwork(Network);
        Ticks(2);
        Aim(Network, ProbePid);
        Ticks(2);

        LoadGame();
        _active = OtherPid;
        _sight.Add((East, OtherPid));
        Ticks(3);
        Assert.Equal(ProbePid, Awaited(Network));
        Assert.False(_kc.Command.Aims.TryGetValue(Network, out var early) && early.SubjectPersistentId == OtherPid);

        _sight.Add((West, ProbePid));
        Ticks(3);
        Assert.Equal(ProbePid, _kc.Command.Aims[Network].SubjectPersistentId);
    }

    [Theory]
    [InlineData("newer target")]
    [InlineData("follow")]
    [InlineData("deleted")]
    [InlineData("craft gone")]
    public void AKeptTargetIsDroppedBy(string what)
    {
        AddNetwork(Network);
        Ticks(2);
        Aim(Network, ProbePid);
        Ticks(2);

        _sight.Add((East, OtherPid));
        switch (what)
        {
            case "newer target":
                Assert.Equal("Ok", Aim(Network, OtherPid));
                break;
            case "follow":
                _model.SayViewerFollow(Network);
                break;
            case "deleted":
                _kc.Command.RemoveFeed(Network);
                break;
            case "craft gone":
                _gone.Add(ProbePid);
                break;
        }
        Ticks(3);
        if (what == "deleted")
        {
            AddNetwork(Network);
        }
        _kc.ClearCalls();
        _sight.Add((West, ProbePid));
        Ticks(4);

        Assert.DoesNotContain(_kc.Calls, c => c.StartsWith($"SetAim {Network} Vessel({ProbePid})", StringComparison.Ordinal));
    }

    [Fact]
    public void AKeptTargetIsSaidToBeAwaitedUntilAMemberSeesIt()
    {
        AddNetwork(Network);
        Ticks(2);
        Assert.Equal(0u, Awaited(Network));

        Aim(Network, ProbePid);
        Ticks(2);
        Assert.Equal(ProbePid, Awaited(Network));

        _sight.Add((East, ProbePid));
        Ticks(4);
        Assert.Equal(0u, Awaited(Network));
    }

    [Theory]
    [InlineData("newer target")]
    [InlineData("follow")]
    [InlineData("deleted")]
    [InlineData("craft gone")]
    public void ADroppedTargetIsNoLongerSaidToBeAwaited(string what)
    {
        AddNetwork(Network);
        Ticks(2);
        Aim(Network, ProbePid);
        Ticks(2);

        _sight.Add((East, OtherPid));
        switch (what)
        {
            case "newer target":
                Assert.Equal("Ok", Aim(Network, OtherPid));
                break;
            case "follow":
                _model.SayViewerFollow(Network);
                break;
            case "deleted":
                _kc.Command.RemoveFeed(Network);
                Ticks(3);
                AddNetwork(Network);
                break;
            case "craft gone":
                _gone.Add(ProbePid);
                break;
        }
        Ticks(3);

        Assert.NotEqual(ProbePid, Awaited(Network));
    }

    [Fact]
    public void ATargetIsNotKeptForAMissingCameraAGroundStationsCameraOrACraftThatIsGone()
    {
        AddNetwork(Network);
        AddRelayCamera();
        _kc.Command.AddFeed(new CommandFeed { FlightId = 9, SiteKey = "KSC", SiteKind = SiteKind.Station });
        Ticks(2);
        _gone.Add(OtherPid);

        Assert.False(_model.KeepAim(_kc, 999, ProbePid));
        Assert.False(_model.KeepAim(_kc, 9, ProbePid));
        Assert.False(_model.KeepAim(_kc, Network, OtherPid));
        Assert.False(_model.KeepAim(_kc, Network, 4242));
        Assert.False(_model.KeepAim(_kc, RelayCamera, OtherPid));
        Assert.False(_model.KeepAim(_kc, RelayCamera, 4242));
        Assert.True(_model.KeepAim(_kc, Network, ProbePid));
        Assert.True(_model.KeepAim(_kc, RelayCamera, ProbePid));
    }

    private const uint RelayCamera = 8;

    private void AddRelayCamera() =>
        _kc.Command.AddFeed(new CommandFeed { FlightId = RelayCamera, SiteKey = "East", SiteKind = SiteKind.Vessel, VantagePersistentId = East });

    private uint AwaitedByRelayCamera() => _awaiting.SingleOrDefault(c => c.FlightId == RelayCamera)?.AwaitedCraftId ?? 0u;

    [Fact]
    public void ARelaysOwnCameraKeepsATargetItCannotSeeAndTurnsToItOnceItsRelayDoes()
    {
        AddRelayCamera();
        _sight.Add((East, ProbePid));
        _active = ProbePid;
        Ticks(3);
        Assert.Equal(ProbePid, Named(RelayCamera));

        Assert.Equal("Ok", Aim(RelayCamera, OtherPid));
        _sight.Add((West, OtherPid));
        Ticks(5);
        Assert.Equal(ProbePid, Named(RelayCamera));
        Assert.Equal(OtherPid, AwaitedByRelayCamera());

        _sight.Add((East, OtherPid));
        Ticks(3);
        Assert.Equal(OtherPid, Named(RelayCamera));
        Assert.Equal(0u, AwaitedByRelayCamera());

        Ticks(10);
        Assert.Equal(OtherPid, Named(RelayCamera));
    }

    [Theory]
    [InlineData("another target")]
    [InlineData("follow")]
    [InlineData("camera gone")]
    [InlineData("craft gone")]
    [InlineData("quickload")]
    public void ATargetARelaysOwnCameraIsWaitingForIsDroppedBy(string what)
    {
        const uint third = 404;
        Craft(third, Guid.Parse("44444444-4444-4444-4444-444444444444"));
        _model.KeepsOrders = () => true;
        AddRelayCamera();
        _sight.Add((East, third));
        _active = third;
        Ticks(3);
        Assert.Equal("Ok", Aim(RelayCamera, ProbePid));
        Ticks(3);
        Assert.Equal(ProbePid, AwaitedByRelayCamera());

        switch (what)
        {
            case "another target":
                Assert.Equal("Ok", Aim(RelayCamera, third));
                break;
            case "follow":
                _model.SayViewerFollow(RelayCamera);
                break;
            case "camera gone":
                _kc.Command.RemoveFeed(RelayCamera);
                Ticks(3);
                AddRelayCamera();
                break;
            case "craft gone":
                _gone.Add(ProbePid);
                break;
            case "quickload":
                _ut -= 10.0;
                LoadGame();
                break;
        }
        Ticks(3);
        Assert.Equal(0u, AwaitedByRelayCamera());

        _gone.Clear();
        _sight.Add((East, ProbePid));
        Ticks(5);
        Assert.Equal(third, Named(RelayCamera));
    }

    [Fact]
    public void TheLaterOfTwoTargetsARelaysOwnCameraWaitsForIsTheOneItTurnsTo()
    {
        AddRelayCamera();
        Ticks(3);
        Assert.Equal("Ok", Aim(RelayCamera, ProbePid));
        Assert.Equal("Ok", Aim(RelayCamera, OtherPid));
        _sight.Add((East, ProbePid));
        Ticks(3);
        Assert.Equal(OtherPid, AwaitedByRelayCamera());

        _sight.Add((East, OtherPid));
        Ticks(3);
        Assert.Equal(OtherPid, Named(RelayCamera));
    }

    [Fact]
    public void AKeptTargetFollowsTheCraftWhenItIsRenumberedOrDocks()
    {
        AddNetwork(Network);
        Ticks(2);
        Aim(Network, ProbePid);
        Ticks(1);

        _model.OnIdentity(new IdentityEvent(IdentityChange.Merge, _ut, ProbePid, ProbeId, OtherPid, OtherId));
        _gone.Add(ProbePid);
        _sight.Add((West, OtherPid));
        Ticks(4);

        Assert.Equal(OtherPid, _kc.Command.Aims[Network].SubjectPersistentId);
    }

    [Fact]
    public void ASavedNetworkIsNotTakenForAFollowingOneWhileTheSceneStillLoads()
    {
        SavedNetworkWatching(ProbePid);
        _active = OtherPid;
        _sight.Add((East, OtherPid));
        _sight.Add((West, ProbePid));
        _kc.Command.SceneCraftLoaded = _sceneSettled = false;
        _authority.Tick(_real, Light);

        Ticks(5);
        _kc.Command.SceneCraftLoaded = _sceneSettled = true;
        Tick(0.1);
        _kc.Command.ApplySavedWatches();
        Ticks(4);

        Assert.DoesNotContain(_kc.Calls, c => c.StartsWith($"SetAim {SavedNetwork} ", StringComparison.Ordinal));
        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Fact]
    public void ASavedNetworkWithNoCraftOfItsOwnFollowsOnceTheSceneHasLoaded()
    {
        AddNetwork(SavedNetwork, saved: true);
        _active = OtherPid;
        _sight.Add((East, OtherPid));
        _sceneSettled = false;
        Ticks(3);
        Assert.False(_kc.Command.Aims.ContainsKey(SavedNetwork));

        _sceneSettled = true;
        Ticks(4);

        Assert.Equal(OtherPid, _kc.Command.Aims[SavedNetwork].SubjectPersistentId);
    }

    [Fact]
    public void ATargetChangedInKerbcastItselfIsFoundThoughTheOldOneIsInSight()
    {
        SavedNetworkWatching(ProbePid);
        _sight.Add((West, ProbePid));
        Ticks(3);
        _sight.Add((West, OtherPid));
        _kc.Command.RefusesUnknownCraft = false;
        _kc.Command.SetAim(SavedNetwork, Kerbcast.Api.Aim.Vessel(OtherPid), KerbcastAuthority.Owner);

        Ticks(10);

        Assert.Equal(OtherPid, Named(SavedNetwork));
    }

    [Fact]
    public void ACraftJustOrderedIsLookedForWhileThePictureStillShowsTheOneBeforeIt()
    {
        _kc.Command.KeepsAimsByTime = true;
        _model.ChosenCraft = _kc.Command.ChosenCraft;
        _sight.Add((East, ProbePid));
        _sight.Add((East, OtherPid));
        AddNetwork(Network);
        void DrawnSixtySecondsBack()
        {
            _kc.Command.NowUt = _ut + 1.0;
            _kc.Command.SetShownTime(Network, new ShownTime { AtUt = _ut, ShownUt = _ut - 60.0 }, KerbcastAuthority.Owner);
            Tick();
        }
        Aim(Network, ProbePid);
        for (var i = 0; i < 70; i++) DrawnSixtySecondsBack();
        Assert.Equal(ProbePid, Named(Network));

        Assert.Equal("Ok", Aim(Network, OtherPid));
        Assert.Equal(ProbePid, Named(Network));
        for (var i = 0; i < 20; i++)
        {
            DrawnSixtySecondsBack();
            if (i > 1) Assert.True(Published(EastScope, OtherPid), $"not looked for {i} s after the order");
        }
        Assert.Equal(ProbePid, Named(Network));
    }

    [Theory]
    [InlineData("kept")]
    [InlineData("follow")]
    [InlineData("following")]
    public void ADeletedNetworkIsSentNoAim(string what)
    {
        _follows = what == "following";
        AddNetwork(Network);
        Ticks(2);
        if (what == "kept") Aim(Network, ProbePid);
        Ticks(2);
        _model.Deleted = id => id == Network;
        _kc.ClearCalls();

        _active = ProbePid;
        if (what == "follow") _model.SayViewerFollow(Network);
        _sight.Add((West, ProbePid));
        Ticks(5);

        Assert.DoesNotContain(_kc.Calls, c => c.StartsWith("SetAim ", StringComparison.Ordinal));
    }

    /* A Kerbcast that keeps its orders by time, with a saved network both of whose members see both craft. */
    private void OrdersKeptByTime(bool standing = true)
    {
        _kc.Command.KeepsAimsByTime = true;
        _kc.Command.KeepsStandingOrders = standing;
        _model.ChosenCraft = _kc.Command.ChosenCraft;
        _model.KeepsOrders = () => true;
        foreach (var craft in new[] { ProbePid, OtherPid })
        {
            _sight.Add((East, craft));
            _sight.Add((West, craft));
        }
        _kc.Command.NowUt = _ut;
        SavedNetworkWatching(ProbePid);
        Fly(5);
    }

    private void Fly(int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _kc.Command.NowUt = _ut + 1.0;
            Tick();
        }
    }

    /* A scene in which Kerbcast does not run. */
    private void Away(int seconds)
    {
        _ut += seconds;
        _real += seconds;
        _model.NoteTime(_ut);
    }

    private void StartScene()
    {
        _kc.Command.NowUt = _ut;
        _kc.Command.ChangeScene();
    }

    private void Quickload(double ut)
    {
        _ut = ut;
        _model.OnGameLoaded();
        _kc.Command.LoadGame(ut);
    }

    private uint Pictured(double ut) => _kc.Command.AimedAt(SavedNetwork, ut);

    [Theory]
    [InlineData(true, ProbePid)]
    [InlineData(false, OtherPid)]
    public void AnOrderStillOnItsWayAtAChangeOfSceneCountsFromItsArrival(bool standing, uint asTheSceneStarts)
    {
        OrdersKeptByTime(standing);
        _kc.Command.StoreWatch(SavedNetwork, OtherPid);
        Fly(5);

        StartScene();
        var back = _ut;
        Fly(20);
        var arrival = _ut;
        Assert.Equal("Ok", Aim(SavedNetwork, OtherPid));
        Fly(5);

        Assert.Equal(ProbePid, Pictured(back - 1.0));
        Assert.Equal(asTheSceneStarts, Pictured(back + 1.0));
        /* A Kerbcast that keeps no order across scenes is given the craft watched before within a few ticks. */
        Assert.Equal(ProbePid, Pictured(back + 5.0));
        Assert.Equal(ProbePid, Pictured(arrival - 1.0));
        /* The members look for the craft for a tick or two before one of them knows it. */
        Assert.Equal(OtherPid, Pictured(arrival + 3.0));
        Assert.Equal(OtherPid, Named(SavedNetwork));
    }

    [Theory]
    [InlineData(true, ProbePid)]
    [InlineData(false, OtherPid)]
    public void AQuickloadToBeforeAnOrderShowsTheCraftWatchedThenWhereKerbcastKeepsTheStandingOrder(bool standing, uint afterLoad)
    {
        OrdersKeptByTime(standing);
        var saved = _ut;
        Fly(5);
        _kc.Command.StoreWatch(SavedNetwork, OtherPid);
        Aim(SavedNetwork, OtherPid);
        Fly(5);

        Quickload(saved);
        Fly(20);

        Assert.Equal(afterLoad, Pictured(saved + 1.0));
        Assert.Equal(afterLoad, Pictured(_ut));
        Assert.Equal(afterLoad, Named(SavedNetwork));
    }

    [Theory]
    [InlineData(true, ProbePid)]
    [InlineData(false, OtherPid)]
    public void AnOrderWaitingForAMemberToSeeItsCraftIsGoneAfterAQuickloadToBeforeIt(bool keepsOrders, uint watched)
    {
        OrdersKeptByTime();
        _model.KeepsOrders = () => keepsOrders;
        _sight.Remove((East, OtherPid));
        _sight.Remove((West, OtherPid));
        Fly(5);
        var saved = _ut;
        Fly(5);
        Assert.Equal("Ok", Aim(SavedNetwork, OtherPid));
        Fly(5);
        Assert.Equal(OtherPid, Awaited(SavedNetwork));

        Quickload(saved);
        _sight.Add((West, OtherPid));
        Fly(10);

        Assert.Equal(watched, Named(SavedNetwork));
    }

    [Fact]
    public void AnOrderWaitingForAMemberToSeeItsCraftStillWaitsAfterAQuickloadToAfterIt()
    {
        OrdersKeptByTime();
        _sight.Remove((East, OtherPid));
        _sight.Remove((West, OtherPid));
        Fly(5);
        Aim(SavedNetwork, OtherPid);
        Fly(5);
        var saved = _ut;
        Fly(5);

        Quickload(saved);
        Fly(3);
        Assert.Equal(OtherPid, Awaited(SavedNetwork));
        _sight.Add((West, OtherPid));
        Fly(5);

        Assert.Equal(OtherPid, Named(SavedNetwork));
    }

    [Theory]
    [InlineData("target", ProbePid)]
    [InlineData("follow", OtherPid)]
    public void AnOrderDeliveredJustBeforeAQuickloadToBeforeItIsNotCarriedOut(string order, uint active)
    {
        OrdersKeptByTime();
        _active = active;
        var saved = _ut;
        Fly(5);
        if (order == "follow") _model.SayViewerFollow(SavedNetwork);
        else Assert.True(_model.KeepAim(_kc, SavedNetwork, OtherPid));

        Quickload(saved);
        Fly(10);

        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Theory]
    [InlineData("target")]
    [InlineData("follow")]
    public void AnOrderThatArrivesInASceneWithoutKerbcastTakesEffectInTheNext(string order)
    {
        OrdersKeptByTime();
        _active = OtherPid;

        Away(10);
        if (order == "follow") _model.SayViewerFollow(SavedNetwork);
        else Assert.True(_model.KeepAim(null, SavedNetwork, OtherPid));
        Away(10);
        StartScene();
        var back = _ut;
        Fly(5);

        Assert.Equal(ProbePid, Pictured(back - 1.0));
        Assert.Equal(OtherPid, Pictured(_ut));
        Assert.Equal(OtherPid, Named(SavedNetwork));
        Assert.Equal(0u, Awaited(SavedNetwork));
    }

    [Theory]
    [InlineData("target")]
    [InlineData("follow")]
    public void AnOrderThatArrivesBeforeTheSceneHasItsNetworksWaitsForThem(string order)
    {
        OrdersKeptByTime();
        _active = OtherPid;
        StartScene();
        _sceneSettled = false;
        _kc.Command.RemoveFeed(SavedNetwork);
        Fly(1);

        if (order == "follow") _model.SayViewerFollow(SavedNetwork);
        else Assert.True(_model.KeepAim(_kc, SavedNetwork, OtherPid));
        Fly(2);
        AddNetwork(SavedNetwork, saved: true);
        _sceneSettled = true;
        Fly(5);

        Assert.Equal(OtherPid, Named(SavedNetwork));
    }

    [Fact]
    public void TheLastOfTwoOrdersThatArriveWithoutKerbcastStands()
    {
        OrdersKeptByTime();

        Away(10);
        _model.KeepAim(null, SavedNetwork, OtherPid);
        _model.KeepAim(null, SavedNetwork, ProbePid);
        StartScene();
        Fly(5);

        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Fact]
    public void AnOrderThatArrivesWithoutKerbcastIsGoneAfterALoadToBeforeIt()
    {
        OrdersKeptByTime();
        var saved = _ut;
        Away(10);
        _model.KeepAim(null, SavedNetwork, OtherPid);

        Quickload(saved);
        Fly(5);

        Assert.Equal(ProbePid, Named(SavedNetwork));
    }

    [Theory]
    [InlineData("not saved")]
    [InlineData("deleted")]
    [InlineData("orders not kept")]
    public void AnOrderThatArrivesWithoutKerbcastIsRefusedForANetworkTheNextSceneWillNotHave(string what)
    {
        if (what == "orders not kept") SavedNetworkWatching(ProbePid);
        else OrdersKeptByTime();
        AddNetwork(Network);
        if (what == "deleted") _kc.Command.RemoveFeed(SavedNetwork);
        Fly(5);

        Away(10);

        Assert.False(_model.KeepAim(null, what == "not saved" ? Network : SavedNetwork, OtherPid));
    }

    private sealed class Sites : ILensSites
    {
        public readonly Dictionary<string, double> Delivered = new();

        public string ProviderId => "sites";

        public string? GroundStationNamed(string nodeName) => null;

        public string? GroundStationNear(int bodyIndex, double latitude, double longitude) => null;

        public void Bind(string scope, string site, string commandingCentre)
        {
        }

        public void Unbind(string scope, string site)
        {
        }

        public double? KnowledgeUt(string scope) => Delivered.TryGetValue(scope, out var ut) ? ut : null;
    }

    /* Home has heard from every craft; a relay's own board holds nothing. */
    private sealed class Board : IBulkCraftKnowledge
    {
        public readonly List<Guid> Heard = new();

        public string ProviderId => "board";

        public long Version => 1;

        public int ReadCentre(string centreId, double ut, CraftKnowledgeSample[] buffer, out long version)
        {
            version = 1;
            if (centreId != Ksc)
            {
                return 0;
            }
            for (var i = 0; i < Heard.Count && i < buffer.Length; i++)
            {
                buffer[i] = new CraftKnowledgeSample(Heard[i].ToString(), CraftKnowledgeState.Heard, null, ut, null, false, null);
            }
            return Heard.Count;
        }

        public CraftKnowledgeReading KnowledgeAt(string centreId, string vesselId, double ut) => CraftKnowledgeReading.Unknown;
    }
}
