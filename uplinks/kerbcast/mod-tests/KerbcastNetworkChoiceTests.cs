using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Kerbcast.Api.Testing;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// What a camera network was told to watch stands until the operator changes it. Kerbcast
/// starts each scene on the last aim it was given, which for a network that follows the
/// active craft is the one Gonogo sent, so nothing here may take that aim for a choice.
/// </summary>
[Collection(LockLostEventCollection.Name)]
public class KerbcastNetworkChoiceTests : IDisposable
{
    private const string Ksc = "ground:KSC";
    private const uint Network = 0xFFFF0000;
    private const uint Old = 101;
    private const uint New = 202;
    private const uint Chosen = 303;

    private sealed class Speed : ISignalSpeed
    {
        public double? MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        public string ProviderId => "speed";
        public SignalSpeedReading Current => new SignalSpeedReading(MetresPerSecond);
        public event Action<SignalSpeedReading>? Changed { add { } remove { } }
    }

    private sealed class Sites : ILensSites
    {
        public string ProviderId => "sites";
        public double Ut;
        public string? GroundStationNamed(string nodeName) => Ksc;
        public string? GroundStationNear(int bodyIndex, double latitude, double longitude) => null;
        public void Bind(string scope, string site, string commandingCentre) { }
        public void Unbind(string scope, string site) { }
        public double? KnowledgeUt(string scope) => Ut;
    }

    private sealed class Board : IBulkCraftKnowledge
    {
        public readonly List<Guid> Heard = new();
        public string ProviderId => "board";
        public long Version => Heard.Count;

        public int ReadCentre(string centreId, double ut, CraftKnowledgeSample[] buffer, out long version)
        {
            version = Version;
            for (var i = 0; i < Heard.Count; i++)
            {
                buffer[i] = new CraftKnowledgeSample(Heard[i].ToString(), CraftKnowledgeState.Heard, null, ut, null, false, null);
            }
            return Heard.Count;
        }

        public CraftKnowledgeReading KnowledgeAt(string centreId, string vesselId, double ut) => CraftKnowledgeReading.Unknown;
    }

    private sealed class Home : IHomeCommandProvider
    {
        public string ProviderId => "home";
        public HomeCommand Identify(IReadOnlyList<ICommandCentre> centres) => HomeCommand.Identified(Ksc);
    }

    private readonly TruthfulKerbcast _kc = new();
    private readonly Speed _speed = new();
    private readonly Sites _sites = new();
    private readonly Board _board = new();
    private readonly Kernel _kernel = new();
    private readonly List<string> _log = new();
    private readonly HashSet<uint> _gone = new();
    private KerbcastGovernor _governor;
    private IReadOnlyList<NetworkFact> _said = Array.Empty<NetworkFact>();
    private uint? _active = Old;
    private string _game = "career";
    private bool _kerbcastRuns = true;
    private double _ut = 1000.0;
    private double _real;

    public KerbcastNetworkChoiceTests()
    {
        foreach (var (id, provider) in new (string, object)[]
        {
            (HomeCommandCapability.Id, new Home()), (CraftKnowledgeCapability.Id, _board),
            (LensSitesCapability.Id, _sites), (SignalSpeedCapability.Id, _speed),
        })
        {
            _kernel.RegisterCapability(new CapabilityDescriptor { Id = id });
            _kernel.RegisterProvider(new ProviderRegistration { Capability = id, Id = "test", Factory = _ => provider });
        }
        _kernel.Resolve(new ResolveOptions { KernelVersion = "2.2.0" });
        foreach (var craft in new[] { Old, New, Chosen })
        {
            var id = Guid.NewGuid();
            _kc.Cameras.Learn(craft, id);
            _board.Heard.Add(id);
        }
        _kc.Command.KeepsStandingOrders = true;
        _kc.Command.RefusesUnknownCraft = true;
        _governor = NewGovernor();
    }

    public void Dispose() => _governor.Dispose();

    private KerbcastGovernor NewGovernor() => new(() => _kerbcastRuns ? _kc : null, _kc.Supports, new CraftLabels(), () => _kernel, log: _log.Add,
        activeCraft: () => _active, groundNodes: () => new[] { new GroundNode("KSC", 1, 0.0, 0.0) },
        onNetworks: (_, networks, _, _) => _said = networks, craftExists: craft => !_gone.Contains(craft), game: () => _game);

    private void Fly(int seconds = 5)
    {
        for (var i = 0; i < seconds; i++)
        {
            _ut += 1.0;
            _real += 1.0;
            _sites.Ut = _ut;
            _kc.Command.NowUt = _ut;
            _kc.Command.ApplySavedWatches();
            _governor.Tick(_ut, _real);
        }
    }

    /// <summary>A network made in Kerbcast, watching the active craft, or a chosen one.</summary>
    private void Make(uint watch = 0, uint network = Network, bool saved = true)
    {
        _kc.Command.AddFeed(new CommandFeed { FlightId = network, SiteKey = "KSC", SiteKind = SiteKind.Station, Network = true, Saved = saved });
        _kc.Command.SetNetworkStatus(network, new[] { new NetworkVantageStatus { SiteKey = "KSC", SiteKind = SiteKind.Station, Active = true, State = "ok" } });
        if (watch != 0)
        {
            _kc.Command.SaveWatch(network, watch);
        }
    }

    /// <summary>What the networks dialog does on a save: Kerbcast is told what to keep, and the order is sent.</summary>
    private void Choose(uint craft)
    {
        _kc.Command.StoreWatch(Network, craft);
        if (craft == 0)
        {
            Assert.Equal("Ok", _governor.SayViewerFollow(Network));
            return;
        }
        Assert.Equal(AimResult.Ok, _kc.Command.SetAim(Network, Aim.Vessel(craft, 0.0, false), KerbcastAuthority.Owner));
        _governor.SayViewerAim(Network, craft);
    }

    private void ChangeScene(uint? active)
    {
        _kc.Command.NowUt = _ut;
        _kc.Command.ChangeScene();
        _active = active;
    }

    private (double Ut, IReadOnlyList<string> Choices) Save() =>
        (_ut, _governor.NetworkChoices.Select(c => NetworkChoices.Write(c.Key, c.Value)).ToList());

    private void Load((double Ut, IReadOnlyList<string> Choices) save, uint active)
    {
        _ut = save.Ut;
        _kc.Command.LoadGame(save.Ut);
        _active = active;
        _governor.OnGameStateLoad(null, null, NetworkChoices.Read(save.Choices));
        _governor.OnGameStatePostLoad();
    }

    private void Restart((double Ut, IReadOnlyList<string> Choices) save, uint active)
    {
        _governor.Dispose();
        _governor = NewGovernor();
        _kc.Command.RestartGame();
        Load(save, active);
    }

    private uint Pictured => _kc.Command.Feeds().Single(f => f.FlightId == Network).SubjectPersistentId;

    private uint? SaidToWatch => _said.Single(n => n.FlightId == Network).Watches;

    /* The picture and the words, for a network that follows, here and after another craft becomes active. */
    private void AssertFollows(uint active)
    {
        Assert.Equal(0u, SaidToWatch);
        Assert.Equal(active, Pictured);
        _active = active == Old ? New : Old;
        Fly();
        Assert.Equal(_active, Pictured);
        Assert.Equal(0u, SaidToWatch);
    }

    private void AssertStaysOn(uint craft)
    {
        foreach (var active in new[] { Old, New, craft, Old })
        {
            _active = active;
            Fly();
            Assert.Equal(craft, Pictured);
            Assert.Equal(craft, SaidToWatch);
        }
    }

    public enum Event
    {
        SpaceCenterAndLaunch,
        SwitchFarAway,
        QuickloadToAfterTheChoice,
        MainMenuAndBack,
        Restart,
        DelayOffAndOn,
        ReleasedAndTakenAgain,
        LockLostAndTakenAgain,
    }

    public static IEnumerable<object[]> Events => Enum.GetValues(typeof(Event)).Cast<Event>().Select(e => new object[] { e });

    private void Happens(Event what, uint active)
    {
        switch (what)
        {
            case Event.SpaceCenterAndLaunch:
                ChangeScene(null);
                Fly();
                ChangeScene(active);
                break;
            case Event.SwitchFarAway:
                ChangeScene(active);
                _governor.OnGameStateLoad(null, null, NetworkChoices.Read(Save().Choices));
                break;
            case Event.QuickloadToAfterTheChoice:
                var quick = Save();
                Fly();
                Load(quick, active);
                break;
            case Event.MainMenuAndBack:
                var left = Save();
                _kerbcastRuns = false;
                _governor.Tick(_ut, _real += 1.0);
                _kerbcastRuns = true;
                Load(left, active);
                break;
            case Event.Restart:
                Restart(Save(), active);
                break;
            case Event.DelayOffAndOn:
                _speed.MetresPerSecond = null;
                Fly();
                Assert.Equal(AuthorityState.DelayOff, _governor.State);
                _speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
                _active = active;
                break;
            case Event.ReleasedAndTakenAgain:
                _kc.Command.ReleaseByPlayer();
                Fly();
                Assert.Equal(AuthorityState.ReleasedByPlayer, _governor.State);
                _speed.MetresPerSecond = null;
                Fly(1);
                _speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
                _active = active;
                break;
            case Event.LockLostAndTakenAgain:
                _kc.Command.ReleaseLock(KerbcastAuthority.Owner);
                _active = active;
                break;
        }
        Fly();
        Assert.Equal(AuthorityState.Governing, _governor.State);
    }

    [Theory]
    [MemberData(nameof(Events))]
    public void ANetworkThatFollowsTheActiveCraftGoesOnFollowingIt(Event what)
    {
        Make();
        Fly();
        Assert.Equal(Old, Pictured);

        Happens(what, New);

        AssertFollows(New);
    }

    [Theory]
    [MemberData(nameof(Events))]
    public void ANetworkSetBackToTheActiveCraftGoesOnFollowingIt(Event what)
    {
        Make(Chosen);
        Fly();
        Choose(0);
        Fly();

        Happens(what, New);

        AssertFollows(New);
    }

    [Theory]
    [MemberData(nameof(Events))]
    public void ANetworkAimedAtAChosenCraftNeverStartsFollowing(Event what)
    {
        Make();
        Fly();
        Choose(Chosen);
        Fly();

        Happens(what, New);

        AssertStaysOn(Chosen);
    }

    [Theory]
    [MemberData(nameof(Events))]
    public void ANetworkAimedAtTheCraftThatHappensToBeActiveNeverStartsFollowing(Event what)
    {
        Make();
        Fly();
        Choose(Old);
        Fly();

        Happens(what, Old);
        Assert.Equal(Old, SaidToWatch);
        Happens(what, New);

        AssertStaysOn(Old);
    }

    public enum AimComesBack
    {
        BeforeGonogoTakesTheLock,
        AfterGonogoTakesTheLock,
        AfterGonogoHasAimedTheNetwork,
    }

    public static IEnumerable<object[]> Orders =>
        from order in Enum.GetValues(typeof(AimComesBack)).Cast<AimComesBack>()
        from load in new[] { false, true }
        from watch in new[] { 0u, Chosen }
        select new object[] { order, load, watch };

    /* A change of scene, or a quickload, with the aim of the scene before restored at each moment Kerbcast may restore it. */
    [Theory]
    [MemberData(nameof(Orders))]
    public void TheChoiceStandsWheneverKerbcastBringsTheLastAimBack(AimComesBack order, bool load, uint watch)
    {
        Make();
        Fly();
        if (watch != 0) Choose(watch);
        Fly();
        var flown = _board.Heard[1];
        var aimedLast = Pictured;
        _kc.Command.SceneCraftLoaded = order == AimComesBack.BeforeGonogoTakesTheLock;
        if (order == AimComesBack.AfterGonogoTakesTheLock) _board.Heard.Remove(flown);

        if (load) Load(Save(), New);
        else ChangeScene(New);
        Fly(2);
        Assert.Equal(AuthorityState.Governing, _governor.State);
        _kc.Command.SceneCraftLoaded = true;
        if (order == AimComesBack.AfterGonogoHasAimedTheNetwork) _kc.Command.BringBackAim(Network, aimedLast);
        Fly(2);
        if (!_board.Heard.Contains(flown)) _board.Heard.Add(flown);
        Fly();

        if (watch == 0) AssertFollows(New);
        else AssertStaysOn(watch);
    }

    [Fact]
    public void AChosenTargetChangedInKerbcastItselfUnderTheLockIsTheChoiceFromThenOn()
    {
        Make();
        Fly();
        Choose(Chosen);
        Fly();

        _kc.Command.BringBackAim(Network, Old);
        Fly();
        Happens(Event.SpaceCenterAndLaunch, New);

        AssertStaysOn(Old);
    }

    /* The craft next door, with no change of scene: after each other event the switch is still followed. */
    [Theory]
    [MemberData(nameof(Events))]
    public void ASwitchNextDoorAfterAnyOfTheseIsFollowed(Event what)
    {
        Make();
        Fly();
        Happens(what, Old);
        Assert.Equal(Old, Pictured);

        _active = New;
        Fly(3);

        AssertFollows(New);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AQuickloadToBeforeTheChoiceBringsBackWhatWasWatchedThen(bool restarted)
    {
        Make();
        Fly();
        var following = Save();
        Fly();
        Choose(Chosen);
        Fly();
        var chosen = Save();
        Fly();
        Choose(0);
        Fly();

        void LoadTo((double, IReadOnlyList<string>) save)
        {
            if (restarted) Restart(save, New);
            else Load(save, New);
            Fly();
        }

        LoadTo(chosen);
        AssertStaysOn(Chosen);

        LoadTo(following);
        AssertFollows(New);
    }

    [Fact]
    public void AnOrderNotYetCarriedOutIsSavedWithTheGame()
    {
        Make();
        Fly();
        Choose(Chosen);

        Restart(Save(), New);
        Fly();

        AssertStaysOn(Chosen);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ANetworkMadeInKerbcastsOwnWindowIsReadRightWithTheLockHeldOrNot(bool delay)
    {
        const uint other = Network + 1;
        _speed.MetresPerSecond = delay ? SignalSpeedCapability.LightSpeedMetresPerSecond : null;
        Fly();
        Make();
        Make(Chosen, other);
        Fly();
        Assert.Equal(0u, SaidToWatch);
        Assert.Equal(Chosen, _said.Single(n => n.FlightId == other).Watches);

        _speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        Happens(Event.SpaceCenterAndLaunch, New);

        Assert.Equal(Chosen, _said.Single(n => n.FlightId == other).Watches);
        AssertFollows(New);
    }

    [Fact]
    public void WhatAPlayerChangesInKerbcastWhileNoLockIsHeldIsTheChoiceFromThenOn()
    {
        Make();
        Fly();
        _speed.MetresPerSecond = null;
        Fly();
        _kc.Command.SaveWatch(Network, Chosen);
        Fly();
        Assert.Equal(Chosen, SaidToWatch);

        _speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        Fly();

        AssertStaysOn(Chosen);
    }

    [Theory]
    [InlineData(0u)]
    [InlineData(Chosen)]
    public void ASaveMadeBeforeChoicesWereKeptIsReadFromWhatKerbcastKeeps(uint watch)
    {
        Make(watch);
        Fly();

        Restart((_ut, Array.Empty<string>()), New);
        Fly();

        if (watch == 0) AssertFollows(New);
        else AssertStaysOn(watch);
    }

    [Fact]
    public void AnOlderSaveLoadedWhileANetworkFollowsDoesNotTurnGonogosOwnAimIntoAChoice()
    {
        Make();
        Fly();

        Load((_ut + 100.0, Array.Empty<string>()), New);
        Fly();

        AssertFollows(New);
    }

    [Fact]
    public void AnotherGamesNetworkOfTheSameNumberIsNotTakenForThisOne()
    {
        Make();
        Fly();

        _game = "sandbox";
        _kc.Command.SaveWatch(Network, Chosen);
        Restart((_ut, Array.Empty<string>()), New);
        Fly();
        AssertStaysOn(Chosen);

        _game = "career";
        _governor.OnGameStateLoad(null);

        Assert.Empty(_governor.NetworkChoices);
    }

    [Fact]
    public void AnotherModsNetworkIsReadAgainInEachSceneAndNotSavedWithTheGame()
    {
        Make(saved: false);
        Fly();
        Assert.Equal(0u, SaidToWatch);

        Assert.Empty(_governor.NetworkChoices);
    }

    [Fact]
    public void ADeletedNetworksChoiceIsForgotten()
    {
        Make();
        Fly();
        Assert.Single(_governor.NetworkChoices);

        _kc.Command.RemoveFeed(Network);
        Fly(1);

        Assert.Empty(_governor.NetworkChoices);
    }

    [Fact]
    public void ANetworkWhoseChosenCraftIsGoneDoesNotStartFollowing()
    {
        Make(Chosen);
        Fly();
        _gone.Add(Chosen);
        _kc.Command.StoreWatch(Network, 0);

        Happens(Event.Restart, New);

        Assert.Equal(Chosen, SaidToWatch);
        Assert.NotEqual(New, Pictured);
    }

    [Fact]
    public void AChoiceFollowsItsCraftIntoTheOneItDocksWith()
    {
        var choices = new NetworkChoices();
        choices.Set(Network, Chosen, saved: true);
        choices.Set(Network + 1, NetworkChoices.ActiveCraft, saved: true);

        choices.Renumber(Chosen, New);

        Assert.Equal(New, choices.ToSave()[Network]);
        Assert.True(choices.FollowsActive(Network + 1));
    }

    [Fact]
    public void AnEntryThatDoesNotReadIsLeftOut()
    {
        var read = NetworkChoices.Read(new[] { "7 active", "8 303", "9 0", "ten 303", "11", "12 nobody" });

        Assert.Equal(new Dictionary<uint, uint> { [7] = 0u, [8] = 303u }, read);
    }

    [Fact]
    public void TheLogSaysOnceInEachSceneWhatANetworkWatches()
    {
        Make();
        Fly();
        _log.Clear();

        Happens(Event.SwitchFarAway, New);

        Assert.Single(_log, l => l.Contains("network feed=" + Network + " watches the active craft, remembered; Kerbcast has it aimed at "));
        Assert.Contains(_log, l => l.Contains("follow feed=" + Network + " subject=" + New + " result=Ok"));
    }
}
