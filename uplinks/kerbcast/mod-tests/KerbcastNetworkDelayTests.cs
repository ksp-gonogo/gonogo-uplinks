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
/// What a camera network is told to draw when a craft gives its picture, and the
/// delay screens are told to hold that picture for, with a lens site provider that
/// ages each scope by the path from its commanding centre as Gonogo's own does.
/// </summary>
public class KerbcastNetworkDelayTests
{
    private const string Ksc = "ground:KSC";
    private const double Light = 299792458.0;
    private const double PathSeconds = 60.0;
    private const uint Network = 7;
    private const uint ProbePid = 101;
    private const uint MemberPid = 202;
    private const uint CandidatePid = 303;
    private static readonly Guid ProbeId = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid MemberId = Guid.Parse("22222222-2222-2222-2222-222222222222");
    private static readonly Guid CandidateId = Guid.Parse("33333333-3333-3333-3333-333333333333");
    private static readonly string MemberScope = "vessel:" + MemberId;
    private static readonly string CandidateScope = "vessel:" + CandidateId;

    private readonly TruthfulKerbcast _kc = new TruthfulKerbcast();
    private readonly PathSites _sites = new PathSites();
    private readonly Board _board = new Board();
    private readonly CraftLabels _labels = new CraftLabels();
    private readonly CraftPlaces _places = new CraftPlaces();
    private readonly Claimant _home = new Claimant();
    private readonly KerbcastAuthority _authority;
    private readonly KerbcastWorldModel _model;
    private IReadOnlyList<CameraSiteFact> _said = Array.Empty<CameraSiteFact>();
    private IReadOnlyDictionary<string, string> _lenses = new Dictionary<string, string>();
    /* The game cannot be asked of a link or a route, so only the knowledge that arrives can tell. */
    private bool _frontierOnly;
    private double _pathSeconds = PathSeconds;
    private uint _activePid = ProbePid;
    /* What a craft that is not loaded last read of its own link, which the game leaves as it was. */
    private bool? _lastRead;
    private bool _onShow = true;
    /* The game has not yet put the network back together, as for a moment after a load: no craft has a route. */
    private bool _unbuilt;
    private bool _feedOpen;
    /* Whether a craft reaches home, where a test finds that by solving routes. */
    private Func<string, bool?>? _routed;
    private readonly List<string> _askedOf = new List<string>();

    public KerbcastNetworkDelayTests()
    {
        _authority = new KerbcastAuthority(() => _kc, _kc.Supports);
        _model = new KerbcastWorldModel(_labels, _kc.Supports, _places, activeCraft: () => _activePid, supportsNetworks: () => true,
            homeStation: sites => HomeStation.Find(sites, _home, new[] { new GroundNode(_sites.Stations.Keys.First(), 1, -0.1, -74.6) }),
            onShow: feed => _onShow && feed == Network, networksRead: () => _feedOpen, linkedHome: craft => Ask(craft) && _routed != null ? _routed(craft) : _frontierOnly ? null : _lastRead is bool read ? CraftLinkHome.Stands(true, true, false, read, () => !_unbuilt && !_sites.Lost) : !_unbuilt && !_sites.Lost, onCameraSites: (sites, _) => _said = sites, onFeedSites: lenses => _lenses = lenses,
            routeMetres: _ => _frontierOnly || _unbuilt || _sites.Lost ? null : _pathSeconds * Light,
            onNetworks: (craft, networks, _, _) => { _known = craft.ToArray(); _networks = networks; });
        _kc.Cameras.Learn(ProbePid, ProbeId);
        _kc.Cameras.Learn(MemberPid, MemberId);
        _kc.Cameras.Learn(CandidatePid, CandidateId);
        _sites.Stations["KSC"] = Ksc;
        _board.Hear(Ksc, ProbeId, PathSeconds);
        _board.Hear(Ksc, CandidateId, PathSeconds);
        _kc.Command.AddFeed(new CommandFeed { FlightId = Network, SiteKey = "KSC", SiteKind = SiteKind.Station, Network = true });
        _kc.Command.SetLineOfSight(new LineOfSightResult(true, true, null, false, 2000.0, false));
        Members(MemberPid);
    }

    private bool Ask(string craft)
    {
        _askedOf.Add(craft);
        return true;
    }

    private void Members(params uint[] craft) => _kc.Command.SetNetworkStatus(Network, new[]
    {
        new NetworkVantageStatus { SiteKey = "KSC", SiteKind = SiteKind.Station, Active = true, State = "ok" },
    }.Concat(craft.Select(pid => new NetworkVantageStatus { SiteKey = "vessel:" + pid, SiteKind = SiteKind.Vessel, VantagePersistentId = pid, State = "ok" })));

    private NetworkCraftFact[] _known = Array.Empty<NetworkCraftFact>();
    private IReadOnlyList<NetworkFact> _networks = Array.Empty<NetworkFact>();

    private NetworkMemberFact Said(uint pid) => _networks.Single().Members.Single(m => m.CraftId == pid);

    private void MemberSees(string state, string? occluder = null, bool onAir = false) => _kc.Command.SetNetworkStatus(Network, new[]
    {
        new NetworkVantageStatus { SiteKey = "KSC", SiteKind = SiteKind.Station, Active = !onAir, State = "belowHorizon" },
        new NetworkVantageStatus { SiteKey = "vessel:" + MemberPid, SiteKind = SiteKind.Vessel, VantagePersistentId = MemberPid, Active = onAir, State = state, Occluder = occluder },
    });

    private void MemberIsCrewed() => _board.Hear(MemberScope, ProbeId, 0.0);

    /* One tick a second, as the courier and the capture run at 1x. */
    private void Fly(double from, double to)
    {
        for (var ut = from; ut <= to; ut += 1.0)
        {
            _places.Learn(ProbeId, CraftPlace.State(ut, 1, 1000.0 + ut, 0.0, 700000.0, 1.0, 0.0, 0.0));
            _sites.Advance(ut, _pathSeconds);
            _authority.Tick(ut, Light);
            _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, ut, ut, Light);
        }
    }

    private void FlyWithDelayOff(double from, double to)
    {
        for (var ut = from; ut <= to; ut += 1.0)
        {
            _places.Learn(ProbeId, CraftPlace.State(ut, 1, 1000.0 + ut, 0.0, 700000.0, 1.0, 0.0, 0.0));
            _sites.Advance(ut, 0.0);
            _authority.Tick(ut, null);
            _said = _model.UngovernedSites(_kc, _sites, ut, ut, null, _board);
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ACraftOutOfContactWhenTheDelayIsSwitchedOnIsLostUntilOneDelayAfterItsReturn(bool lostBefore)
    {
        if (lostBefore)
        {
            Fly(1000.0, 1200.0);
        }
        _sites.Lost = true;
        FlyWithDelayOff(1201.0, 1300.0);

        for (var ut = 1301.0; ut <= 1320.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.NotNull(SiteOf(MemberPid).LostUt);
            Assert.Null(SiteOf(MemberPid).ReturnedUt);
            Assert.Null(Shown(MemberScope));
        }
        _sites.Lost = false;
        Fly(1321.0, 1400.0);

        Assert.Equal(PathSeconds, DelayOf(MemberPid));
        Assert.InRange(SiteOf(MemberPid).LostUt!.Value, 0.0, 1321.0 - PathSeconds);
        Assert.Equal(1321.0, SiteOf(MemberPid).ReturnedUt);
    }

    [Fact]
    public void ACraftIsHeldForItsRouteWhileAnotherModHasTheLock()
    {
        _said = _model.UngovernedSites(_kc, _sites, 1000.0, 0.0, Light);
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
        Assert.Null(_said.Single(s => s.SiteKey == "KSC").DelaySeconds);
        _sites.Lost = true;

        _said = _model.UngovernedSites(_kc, _sites, 1001.0, 1.0, Light);

        Assert.Equal(PathSeconds, DelayOf(MemberPid));
        Assert.Equal(1001.0, SiteOf(MemberPid).LostUt);
    }

    private CameraSiteFact SiteOf(uint craft) => _said.Single(s => s.SiteKey == "vessel:" + craft);

    private double? DelayOf(uint craft) => SiteOf(craft).DelaySeconds;

    private PublishedRecord? Shown(string scope) => _kc.Command.Published.Last().Find(scope, ProbePid);

    [Fact]
    public void WhatEachMemberSeesIsSaidAsItIsNow()
    {
        MemberSees("ok");
        Fly(1000.0, 1200.0);
        MemberSees("occluded", "Mun", onAir: true);

        Fly(1201.0, 1201.0);

        Assert.Equal("belowHorizon", Said(0).State);
        Assert.Equal("occluded", Said(MemberPid).State);
        Assert.Equal("Mun", Said(MemberPid).Occluder);
        Assert.True(Said(MemberPid).OnAir);
        Assert.False(Said(0).OnAir);
    }

    [Fact]
    public void AMemberWhoseLinkHomeIsLostIsSaidToHaveNoPath()
    {
        Fly(1000.0, 1200.0);
        _sites.Lost = true;

        Fly(1201.0, 1201.0);

        Assert.Equal("noPath", Said(MemberPid).State);
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    /* The network's picture is drawn one path back, as the clock it is told has it. */
    private void DrawnOnePathBack(double nowUt)
    {
        _kc.Command.NowUt = nowUt;
        _model.BehindSeconds = feed => feed == Network ? PathSeconds : 0.0;
    }

    private void FlyDrawnInThePast(double from, double to)
    {
        for (var ut = from; ut <= to; ut += 1.0)
        {
            DrawnOnePathBack(ut);
            Fly(ut, ut);
        }
    }

    [Fact]
    public void ALossIsSaidOfAPictureDrawnInThePastOnlyOnceThePictureReachesIt()
    {
        FlyDrawnInThePast(1000.0, 1200.0);
        Assert.Equal(PathSeconds, _networks.Single().BehindSeconds);
        _sites.Lost = true;

        FlyDrawnInThePast(1201.0, 1200.0 + PathSeconds);
        Assert.Equal("ok", Said(MemberPid).State);

        FlyDrawnInThePast(1201.0 + PathSeconds, 1202.0 + PathSeconds);
        Assert.Equal("noPath", Said(MemberPid).State);
        _sites.Lost = false;
        FlyDrawnInThePast(1203.0 + PathSeconds, 1202.0 + 2 * PathSeconds);
        Assert.Equal("noPath", Said(MemberPid).State);

        FlyDrawnInThePast(1203.0 + 2 * PathSeconds, 1204.0 + 2 * PathSeconds);
        Assert.Equal("ok", Said(MemberPid).State);
    }

    [Fact]
    public void AnAimIsGivenTheMomentItReachesTheMemberAndTurnsThePictureOneDelayLater()
    {
        FlyDrawnInThePast(1000.0, 1200.0);
        Assert.Equal(ProbePid, _kc.Command.Aims[Network].SubjectPersistentId);

        _activePid = CandidatePid;
        FlyDrawnInThePast(1201.0, 1201.0);
        Assert.Equal(CandidatePid, _kc.Command.Aims[Network].SubjectPersistentId);

        uint Shown(double now) => _kc.Command.AimedAt(Network, now - PathSeconds);
        Assert.Equal(ProbePid, Shown(1200.0 + PathSeconds));
        Assert.Equal(CandidatePid, Shown(1201.0 + PathSeconds));
    }

    [Fact]
    public void AnOrderNoMemberCanSeeYetIsAwaitedFromTheMomentThePictureReachesItUntilThePictureHasIt()
    {
        _kc.Command.RefusesUnknownCraft = true;
        FlyDrawnInThePast(1000.0, 1200.0);
        Assert.True(_model.KeepAim(_kc, Network, MemberPid));

        FlyDrawnInThePast(1201.0, 1200.0 + PathSeconds);
        Assert.Equal(0u, _networks.Single().AwaitedCraftId);
        FlyDrawnInThePast(1201.0 + PathSeconds, 1210.0 + PathSeconds);
        Assert.Equal(MemberPid, _networks.Single().AwaitedCraftId);

        _model.SayViewerFollow(Network);
        FlyDrawnInThePast(1211.0 + PathSeconds, 1210.0 + 2 * PathSeconds);
        Assert.Equal(MemberPid, _networks.Single().AwaitedCraftId);
        FlyDrawnInThePast(1211.0 + 2 * PathSeconds, 1212.0 + 2 * PathSeconds);
        Assert.Equal(0u, _networks.Single().AwaitedCraftId);
    }

    [Fact]
    public void AnOrderStillAwaitedAfterALoadIsSaidAtOnce()
    {
        _kc.Command.RefusesUnknownCraft = true;
        FlyDrawnInThePast(1000.0, 1200.0);
        Assert.True(_model.KeepAim(_kc, Network, MemberPid));
        FlyDrawnInThePast(1201.0, 1300.0);

        _model.OnGameLoaded();
        FlyDrawnInThePast(1301.0, 1301.0);

        Assert.Equal(MemberPid, _networks.Single().AwaitedCraftId);
    }

    [Fact]
    public void TheWayHomeIsNothingOnHomesOwnBodyNotKnownOnAnotherAndACraftsOwnLostOrNot()
    {
        _sites.Stations["Baikerbanur"] = "ground:Baikerbanur";
        _sites.Stations["Duna Base"] = "ground:Duna Base";
        _model.GroundNodes = () => new[] { new GroundNode("KSC", 1, -0.1, -74.6), new GroundNode("Baikerbanur", 1, 20.0, -146.0), new GroundNode("Duna Base", 6, 0.0, 0.0) };
        NetworkVantageStatus Station(string name, bool active = false) => new NetworkVantageStatus { SiteKey = name, SiteKind = SiteKind.Station, Active = active, State = "ok" };
        _kc.Command.SetNetworkStatus(Network, new[]
        {
            Station("KSC", true), Station("Baikerbanur"), Station("Duna Base"),
            new NetworkVantageStatus { SiteKey = "vessel:" + MemberPid, SiteKind = SiteKind.Vessel, VantagePersistentId = MemberPid, State = "ok" },
        });

        Fly(1000.0, 1200.0);
        Assert.Equal(0.0, _model.DelayHome("KSC"));
        Assert.Equal(0.0, _model.DelayHome("Baikerbanur"));
        Assert.Null(_model.DelayHome("Duna Base"));
        Assert.Equal(PathSeconds, _model.DelayHome("vessel:" + MemberPid));
        Assert.Equal(PathSeconds, _model.LongestDelayHome);

        _sites.Lost = true;
        Fly(1201.0, 1300.0);
        Assert.Equal(PathSeconds, _model.DelayHome("vessel:" + MemberPid));
    }

    [Fact]
    public void AMemberDestroyedIsSaidToHaveNoPathAndNeverToBeGone()
    {
        Fly(1000.0, 1200.0);
        _kc.Command.SetNetworkStatus(Network, new[]
        {
            new NetworkVantageStatus { SiteKey = "vessel:" + MemberPid, SiteKind = SiteKind.Vessel, VantagePersistentId = 0, State = "gone" },
        });

        Fly(1201.0, 1201.0);

        Assert.Equal("noPath", _networks.Single().Members.Single().State);
    }

    [Fact]
    public void OnlyCraftHomeKnowsOfAreListed()
    {
        Fly(1000.0, 1200.0);

        Assert.Equal(new[] { ProbePid, CandidatePid }, _known.Select(c => c.PersistentId).OrderBy(p => p));
    }

    [Fact]
    public void ACraftAddedAsAMemberShowsAtOnce()
    {
        Fly(1000.0, 1200.0);
        Members(MemberPid, CandidatePid);

        Fly(1201.0, 1204.0);

        Assert.NotNull(Shown(CandidateScope));
    }

    [Fact]
    public void ANetworkOfRelaysAloneIsAgedForHomeWhateverHomesStationIsNamed()
    {
        _sites.Stations.Clear();
        _sites.Stations["Mission Control"] = Ksc;

        Fly(1000.0, 1200.0);

        Assert.NotNull(Shown(MemberScope));
    }

    [Fact]
    public void NoCraftIsShownWhileTheGameCannotSayWhichStationIsHome()
    {
        _home.Answer = HomeCommand.NotIdentified;
        MemberIsCrewed();

        Fly(1000.0, 1200.0);

        Assert.Null(Shown(MemberScope));
    }

    [Fact]
    public void AMomentWithNoAnswerForHomeDoesNotTakeThePictureAway()
    {
        Fly(1000.0, 1200.0);
        _home.Answer = HomeCommand.NotIdentified;

        Fly(1201.0, 1210.0);

        Assert.InRange(Shown(MemberScope)!.ValidFromUt, 1200.0, 1210.0);
    }

    [Fact]
    public void ThePilotsOwnCameraIsLiveWhileTheirCraftIsAMemberOfTheNetwork()
    {
        MemberIsCrewed();
        var shown = new KerbcastShownTime();
        var own = new CameraView { FlightId = 70, Kind = CameraKind.Part, VesselId = MemberId, VesselPersistentId = MemberPid, PartFlightId = 700, HasViewers = true };
        _kc.Cameras.Add(own);

        Fly(1000.0, 1200.0);
        shown.Tick(_kc, _authority.Tenure, new[] { MemberId }, _ => 1200.0, 1200.0, 1.0, 200.0);

        Assert.Equal(PathSeconds, DelayOf(MemberPid));
        var told = _kc.Command.ShownTimes[own.FlightId];
        Assert.True(told == null || told.ShownUt >= 1200.0 - 0.1);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AMemberIsDrawnFromTheCraftAsItIsNowBecauseTheScreenHoldsThePicture(bool crewed)
    {
        if (crewed)
        {
            MemberIsCrewed();
        }

        Fly(1000.0, 1200.0);

        Assert.InRange(Shown(MemberScope)!.ValidFromUt, 1190.0, 1200.0);
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ALossStopsThePictureAtOnceAndTheDelayStandsForWhatIsStillOnItsWay(bool crewed)
    {
        if (crewed)
        {
            MemberIsCrewed();
        }
        Fly(1000.0, 1200.0);
        _sites.Lost = true;

        Fly(1201.0, 1201.0);

        Assert.Null(Shown(MemberScope));
        Fly(1202.0, 1300.0);
        Assert.Null(Shown(MemberScope));
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AScreenIsToldWhenTheCraftLostItsPathAndWhenItCameBack(bool frontierOnly)
    {
        _frontierOnly = frontierOnly;
        Fly(1000.0, 1200.0);
        Assert.Null(SiteOf(MemberPid).LostUt);
        _sites.Lost = true;

        Fly(1201.0, 1400.0);

        Assert.InRange(SiteOf(MemberPid).LostUt!.Value, 1200.0, 1201.0);
        Assert.Null(SiteOf(MemberPid).ReturnedUt);
        _sites.Lost = false;

        Fly(1401.0, 1500.0);

        Assert.InRange(SiteOf(MemberPid).LostUt!.Value, 1200.0, 1201.0);
        Assert.InRange(SiteOf(MemberPid).ReturnedUt!.Value, 1400.0, 1402.0);
    }

    [Theory]
    [InlineData(PathSeconds, true)]
    [InlineData(PathSeconds, false)]
    [InlineData(2.0, true)]
    [InlineData(2.0, false)]
    public void SignalDelaySwitchedOffAndOnIsFollowedEverySecond(double pathSeconds, bool onFirst)
    {
        _pathSeconds = pathSeconds;
        var ut = 1000.0;
        void Every(int seconds, bool on)
        {
            for (var i = 0; i < seconds; i++, ut += 1.0)
            {
                if (on)
                {
                    Fly(ut, ut);
                    if (ut > 1002.0 && Shown(MemberScope) == null) throw new Exception("no picture at " + ut);
                }
                else
                {
                    FlyWithDelayOff(ut, ut);
                }
                var site = SiteOf(MemberPid);
                Assert.Equal((ut, on ? pathSeconds : 0.0, (double?)null), (ut, site.DelaySeconds, site.LostUt));
            }
        }

        if (onFirst)
        {
            Every(60, true);
        }
        Every(60, false);
        Every(120, true);
        Every(60, false);
        Every(120, true);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ARevertLeavesTheDelayAsItWasThoughTheKnowledgeDeliveredIsStillFromLater(bool frontierOnly)
    {
        _frontierOnly = frontierOnly;
        Fly(1000.0, 1500.0);

        for (var ut = 1200.0; ut <= 1600.0; ut += 1.0)
        {
            Fly(ut, ut);
            var site = SiteOf(MemberPid);
            Assert.Equal((ut, (double?)null), (ut, site.LostUt));
            if (frontierOnly && site.DelaySeconds == null) continue;
            Assert.Equal((ut, PathSeconds), (ut, site.DelaySeconds));
        }
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    /* A relay behind the Mun for 1000 s and out again, whose own reading stays as it was throughout. */
    [Theory]
    [InlineData(true, true, true, false)]
    [InlineData(true, true, true, true)]
    [InlineData(false, false, false, false)]
    [InlineData(false, false, false, true)]
    [InlineData(true, false, false, false)]
    [InlineData(true, false, false, true)]
    [InlineData(false, true, true, false)]
    [InlineData(false, true, true, true)]
    [InlineData(true, false, true, false)]
    [InlineData(true, false, true, true)]
    public void ARelayIsLostAndComesBackByTheRouteItHasWhateverItLastRead(bool delayBefore, bool delayWhileLost, bool delayAfter, bool lastRead)
    {
        _lastRead = lastRead;
        void Goes(bool delay, double from, double to)
        {
            if (delay) Fly(from, to);
            else FlyWithDelayOff(from, to);
        }
        Goes(delayBefore, 1000.0, 1200.0);
        Assert.Null(SiteOf(MemberPid).LostUt);

        _sites.Lost = true;
        Goes(delayBefore, 1201.0, 1210.0);
        Assert.Equal(1201.0, SiteOf(MemberPid).LostUt);
        Goes(delayWhileLost, 1211.0, 2200.0);
        Assert.NotNull(SiteOf(MemberPid).LostUt);
        Assert.Null(SiteOf(MemberPid).ReturnedUt);

        _sites.Lost = false;
        Goes(delayWhileLost, 2201.0, 2210.0);
        Assert.Equal(2201.0, SiteOf(MemberPid).ReturnedUt);
        Goes(delayAfter, 2211.0, 2400.0);
        Assert.True(SiteOf(MemberPid).LostUt == null || SiteOf(MemberPid).ReturnedUt == 2201.0);
        Assert.Equal(delayAfter ? PathSeconds : 0.0, DelayOf(MemberPid));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ARouteIsLookedForOnlyForTheCraftOfACameraSomeoneIsWatching(bool delay)
    {
        _onShow = false;
        if (delay) Fly(1000.0, 1200.0);
        else FlyWithDelayOff(1000.0, 1200.0);
        Assert.Empty(_askedOf);
        if (delay) Assert.Equal(PathSeconds, DelayOf(MemberPid));

        _onShow = true;
        if (delay) Fly(1201.0, 1210.0);
        else FlyWithDelayOff(1201.0, 1210.0);
        Assert.Equal(new[] { MemberId.ToString() }, _askedOf.Distinct());
        Assert.Equal(10, _askedOf.Count);
    }

    /* The length of the route is not known while nobody watches, and what was sent when the delay came on is due only one length later. */
    [Theory]
    [InlineData(3.0)]
    [InlineData(17.0)]
    [InlineData(59.0)]
    public void ACameraOpenedSoonAfterTheDelayIsSwitchedOnIsNotSaidToHaveLostItsPath(double openedAfter)
    {
        Fly(800.0, 999.0);
        FlyWithDelayOff(1000.0, 1060.0);
        _onShow = false;
        Fly(1061.0, 1060.0 + openedAfter);
        Assert.Null(DelayOf(MemberPid));

        _onShow = true;
        for (var ut = 1061.0 + openedAfter; ut <= 1300.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.Equal((ut, PathSeconds, (double?)null), (ut, SiteOf(MemberPid).DelaySeconds, SiteOf(MemberPid).LostUt));
        }

        _sites.Lost = true;
        Fly(1301.0, 1301.0);
        Assert.Equal(1301.0, SiteOf(MemberPid).LostUt);
    }

    [Fact]
    public void ARouteThatGrowsBeforeAnythingHasArrivedByItIsNotALoss()
    {
        Fly(800.0, 999.0);
        FlyWithDelayOff(1000.0, 1060.0);
        Fly(1061.0, 1090.0);
        _pathSeconds = PathSeconds + 6.0;
        for (var ut = 1091.0; ut <= 1300.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.Equal((ut, _pathSeconds, (double?)null), (ut, SiteOf(MemberPid).DelaySeconds, SiteOf(MemberPid).LostUt));
        }
    }

    [Theory]
    [InlineData(20.0)]
    [InlineData(100.0)]
    public void APictureSentBeforeTheRouteGrewArrivesByTheRouteItLeftOnAndNothingIsSaidToBeLost(double added)
    {
        Fly(1000.0, 1200.0);
        _pathSeconds = PathSeconds + added;

        for (var ut = 1201.0; ut <= 1500.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.Null(SiteOf(MemberPid).LostUt);
            Assert.NotNull(Shown(MemberScope));
            Assert.Equal(new[] { PathSeconds, _pathSeconds }, SiteOf(MemberPid).Delays.Select(d => d.Seconds));
            Assert.Equal(1201.0, SiteOf(MemberPid).Delays[1].FromUt);
            var behind = Math.Max(PathSeconds, Math.Min(_pathSeconds, ut - 1201.0));
            Assert.Equal((ut, behind), (ut, _model.DelayHome("vessel:" + MemberPid)));
            Assert.Equal(_pathSeconds, _model.LongestDelayHome);
        }
        Assert.Equal(_pathSeconds, DelayOf(MemberPid));
    }

    [Fact]
    public void PicturesSentBeforeTheRouteGotShorterPlayOutBeforeTheNextAreShown()
    {
        Fly(1000.0, 1200.0);
        _pathSeconds = 20.0;

        for (var ut = 1201.0; ut <= 1300.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.Equal((ut, ut < 1201.0 + PathSeconds ? PathSeconds : 20.0), (ut, _model.DelayHome("vessel:" + MemberPid)));
            Assert.Null(SiteOf(MemberPid).LostUt);
        }
        Assert.Equal(20.0, DelayOf(MemberPid));
    }

    /* A craft leaving at 2 km/s with light at 3 km/s, read twenty times a second as the game draws. */
    [Fact]
    public void EveryPictureOfACraftRecedingAtMostOfTheSpeedOfLightIsShownOnceInOrderAndOnTime()
    {
        const double light = 3000.0, speed = 2000.0, tick = 0.05, start = 1200.0;
        double WayAt(double ut) => 1.0 + Math.Max(0.0, ut - start) * speed / light;
        _pathSeconds = 1.0;
        Fly(1000.0, start);
        var arrivals = new Queue<(double Sent, double DueBy)>();
        var shown = start - 1.0;
        var lists = new List<int>();
        for (var i = 1; i <= 60 / tick; i++)
        {
            var ut = start + i * tick;
            _pathSeconds = WayAt(ut);
            Fly(ut, ut);
            var delays = SiteOf(MemberPid).Delays;
            lists.Add(delays.Count);
            arrivals.Enqueue((ut, ut + _pathSeconds * 1.05 + 0.1));

            var newest = ut - _model.DelayHome("vessel:" + MemberPid)!.Value;
            Assert.InRange(newest - shown, -1e-6, tick + 1e-6);
            shown = newest;
            /* At a step the picture on screen is the last one sent before it. */
            Assert.True(newest - tick + WayAt(newest - tick) <= ut + 1e-6, $"at {ut} a picture sent at {newest} is shown before it can have arrived");
            while (arrivals.Count > 0 && arrivals.Peek().DueBy < ut - tick)
            {
                Assert.True(arrivals.Peek().Sent <= newest + 1e-6, $"at {ut} the picture sent at {arrivals.Peek().Sent} is not shown yet");
                arrivals.Dequeue();
            }
            Assert.True(delays.Last().Seconds >= _pathSeconds - 1e-6);
            Assert.True(delays[0].FromUt + delays[0].Seconds <= ut || delays[0].FromUt <= start, $"at {ut} pictures from before {delays[0].FromUt} are still on their way");
        }
        Assert.InRange(lists.Max(), 2, 64);
        Assert.InRange(SiteOf(MemberPid).Delays.Count(d => d.FromUt > start + 50.0), 1, 8);

        /* Another route is taken at its own length from its own moment, however fast the delay was growing. */
        _pathSeconds = 70.0;
        Fly(1261.0, 1261.0);
        Assert.Equal((1261.0, 70.0), (SiteOf(MemberPid).Delays.Last().FromUt, SiteOf(MemberPid).Delays.Last().Seconds));
    }

    [Fact]
    public void TheDelaysOfACraftComingBackAtMostOfTheSpeedOfLightStayFewAndNothingGoesBack()
    {
        const double tick = 0.05;
        _pathSeconds = 400.0;
        Fly(1.0, 1200.0);
        var shown = 800.0;
        var most = 0;
        for (var i = 1; i <= 590 / tick; i++)
        {
            var ut = 1200.0 + i * tick;
            _pathSeconds = 400.0 - i * tick * 2.0 / 3.0;
            Fly(ut, ut);
            most = Math.Max(most, SiteOf(MemberPid).Delays.Count);
            var newest = ut - _model.DelayHome("vessel:" + MemberPid)!.Value;
            Assert.True(newest >= shown - 1e-6);
            shown = newest;
        }
        Assert.InRange(most, 2, 64);
        Assert.InRange(SiteOf(MemberPid).Delays.Last().Seconds, _pathSeconds, _pathSeconds * 1.06 + 0.6);
    }

    [Theory]
    [InlineData(1210.0)]
    [InlineData(1300.0)]
    public void ARouteThatGrewWhileNobodyWatchedIsNotSaidToHaveBeenLost(double openedUt)
    {
        _onShow = false;
        Fly(1000.0, 1200.0);
        _pathSeconds = PathSeconds + 20.0;
        Fly(1201.0, openedUt - 1.0);
        _onShow = true;

        for (var ut = openedUt; ut <= 1400.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.Equal((ut, (double?)null), (ut, SiteOf(MemberPid).LostUt));
            Assert.InRange(SiteOf(MemberPid).Delays[1].FromUt, 1200.0, 1201.0);
        }
    }

    [Fact]
    public void ALossWhileNobodyWatchedIsOverOnceTheLinkIsSeenToStandAndEndsWhenTheCraftCameBack()
    {
        _onShow = false;
        Fly(1000.0, 1200.0);
        _sites.Lost = true;
        Fly(1201.0, 1300.0);
        Assert.Null(SiteOf(MemberPid).ReturnedUt);
        _sites.Lost = false;
        Fly(1301.0, 1320.0);
        _onShow = true;

        Fly(1321.0, 1321.0);
        Assert.Equal(1321.0, SiteOf(MemberPid).ReturnedUt);
        Assert.NotNull(Shown(MemberScope));

        Fly(1322.0, 1400.0);
        Assert.Equal(1301.0, SiteOf(MemberPid).ReturnedUt);
        Assert.Equal(1200.0, SiteOf(MemberPid).LostUt);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void WhileACameraFeedIsOpenALostMemberOfANetworkNobodyWatchesReadsNoPath(bool delay)
    {
        _onShow = false;
        _feedOpen = true;
        if (delay) Fly(1000.0, 1200.0);
        else FlyWithDelayOff(1000.0, 1200.0);
        Assert.Equal("ok", Said(MemberPid).State);
        _sites.Lost = true;

        if (delay) Fly(1201.0, 1201.0);
        else FlyWithDelayOff(1201.0, 1201.0);

        Assert.Equal(NetworkMemberFact.NoPath, Said(MemberPid).State);
        Assert.Equal(new[] { MemberId.ToString() }, _askedOf.Distinct());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ManyLostMembersStayWithinTheAllowanceWhileACameraFeedIsOpenAndCostNothingOnceNoneIs(bool delay)
    {
        const int homes = 40;
        var craft = Enumerable.Range(0, 12).Select(i => (Pid: (uint)(5000 + i), Id: Guid.NewGuid())).ToArray();
        foreach (var (pid, id) in craft) _kc.Cameras.Learn(pid, id);
        Members(craft.Select(c => c.Pid).ToArray());
        var nodes = Enumerable.Range(0, homes).Select(_ => CommsNodeHandle.Of(new object())!).ToArray();
        var routes = new HomeRoutes();
        var solves = 0;
        var now = 0.0;
        _sites.Lost = true;
        _routed = id => routes.Read(Guid.Parse(id), now, () => nodes, _ => { solves++; return null; }).Stands;
        _onShow = false;
        _feedOpen = true;

        for (now = 1000.0; now <= 1100.0; now += 1.0)
        {
            var before = solves;
            if (delay) Fly(now, now);
            else FlyWithDelayOff(now, now);
            Assert.InRange(solves - before, 1, HomeRoutes.SolvesPerCheck);
        }
        Assert.All(craft, c => Assert.Equal(NetworkMemberFact.NoPath, Said(c.Pid).State));

        _feedOpen = false;
        solves = 0;
        for (now = 1101.0; now <= 1200.0; now += 1.0)
        {
            if (delay) Fly(now, now);
            else FlyWithDelayOff(now, now);
        }
        Assert.Equal(0, solves);
    }

    [Fact]
    public void ACommandCameraMadeOrMovedWithSignalDelayOffHasItsPlaceToldSoItCanBeAimed()
    {
        const uint made = Network + 1;
        FlyWithDelayOff(1000.0, 1001.0);
        Assert.Equal(Ksc, _lenses[KerbcastLensSites.KeyFor(Network)]);
        Assert.False(_lenses.ContainsKey(KerbcastLensSites.KeyFor(made)));

        _kc.Command.AddFeed(new CommandFeed { FlightId = made, SiteKey = "vessel:" + MemberPid, SiteKind = SiteKind.Vessel, VantagePersistentId = MemberPid, Network = true });
        FlyWithDelayOff(1002.0, 1003.0);
        Assert.Equal(MemberScope, _lenses[KerbcastLensSites.KeyFor(made)]);
        Assert.Equal(Ksc, _lenses[KerbcastLensSites.KeyFor(Network)]);
    }

    /* Real seconds pass slowly for the first frames after a load, while the game's own clock hardly moves. */
    private void Load(double ut, double real, double builtAfterUt)
    {
        _model.OnGameLoaded();
        for (var i = 0; i <= 200; i++)
        {
            var now = i < 5 ? ut + i * 0.1 : ut + i - 4.5;
            _unbuilt = now < ut + builtAfterUt;
            _places.Learn(ProbeId, CraftPlace.State(now, 1, 1000.0 + now, 0.0, 700000.0, 1.0, 0.0, 0.0));
            _sites.Advance(now, _pathSeconds);
            _authority.Tick(real + i, Light);
            _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, now, real + i, Light);
            _afterLoad?.Invoke(now - ut);
        }
    }

    private Action<double>? _afterLoad;

    [Theory]
    [InlineData(1400.0, 0.0, false)]
    [InlineData(1400.0, 0.4, false)]
    [InlineData(1400.0, 0.4, null)]
    [InlineData(1400.0, 1.5, null)]
    [InlineData(1010.0, 0.0, false)]
    [InlineData(1010.0, 0.4, false)]
    [InlineData(1010.0, 0.4, null)]
    [InlineData(1500.0, 0.4, null)]
    public void ARelayInContactThroughAQuickloadOrARevertIsNeverSaidToHaveLostItsPath(double loadedUt, double builtAfterUt, bool? lastRead)
    {
        Fly(1000.0, 1500.0);
        _lastRead = lastRead;
        _afterLoad = since =>
        {
            Assert.All(_said.Where(s => s.SiteKey == "vessel:" + MemberPid), s => Assert.Equal((since, (double?)null), (since, s.LostUt)));
            if (since > builtAfterUt) Assert.Equal((since, PathSeconds), (since, DelayOf(MemberPid)));
        };

        Load(loadedUt, 1510.0, builtAfterUt);
    }

    [Theory]
    [InlineData(1400.0, true)]
    [InlineData(1400.0, false)]
    [InlineData(1010.0, true)]
    [InlineData(1010.0, false)]
    public void ALossThatStandsInTheGameLoadedIsSaidSoonAfterTheLoadAndUntilTheReturn(double loadedUt, bool lastRead)
    {
        Fly(1000.0, 1500.0);
        _sites.Lost = true;
        _lastRead = lastRead;
        _afterLoad = since =>
        {
            if (since < 4.0) return;
            var site = SiteOf(MemberPid);
            Assert.True(site.LostUt <= loadedUt + 4.0, $"not lost {since} s after the load");
            Assert.Null(site.ReturnedUt);
            Assert.Null(Shown(MemberScope));
        };
        Load(loadedUt, 1510.0, 0.4);
        _sites.Lost = false;

        _afterLoad = null;
        var back = loadedUt + 196.0;
        for (var ut = back; ut <= back + 100.0; ut += 1.0)
        {
            _sites.Advance(ut, _pathSeconds);
            _authority.Tick(1711.0 + ut - back, Light);
            _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, ut, 1711.0 + ut - back, Light);
        }

        Assert.Equal(back, SiteOf(MemberPid).ReturnedUt);
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    /* A quickload goes back in time, a scene change goes on from about where it was; both may leave the model unread for a while. */
    [Theory]
    [InlineData(1400.0, 1.0, false)]
    [InlineData(1400.0, 1.0, true)]
    [InlineData(1400.0, 60.0, false)]
    [InlineData(1400.0, 60.0, true)]
    [InlineData(1501.0, 60.0, false)]
    [InlineData(1501.0, 60.0, true)]
    [InlineData(1560.0, 60.0, false)]
    [InlineData(1560.0, 60.0, true)]
    public void AfterAQuickloadOrASceneChangeTheDelayIsItsLengthOrUnknownAndNeverNought(double resumesUt, double unreadSeconds, bool frontierOnly)
    {
        _frontierOnly = frontierOnly;
        Fly(1000.0, 1500.0);

        for (var i = 0; i <= 200; i++)
        {
            var ut = resumesUt + i;
            var real = 1500.0 + unreadSeconds + i;
            _places.Learn(ProbeId, CraftPlace.State(ut, 1, 1000.0 + ut, 0.0, 700000.0, 1.0, 0.0, 0.0));
            _sites.Advance(ut, _pathSeconds);
            _authority.Tick(real, Light);
            _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, ut, real, Light);
            var site = _said.SingleOrDefault(s => s.SiteKey == "vessel:" + MemberPid);
            if (site.DelaySeconds is double said) Assert.True(said >= PathSeconds, $"{said} s at {ut}");
            else Assert.True(frontierOnly, $"not known at {ut} with a route to read");
            Assert.Null(site.LostUt);
        }
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    [Fact]
    public void ALossAndItsReturnInsideOneStepLeaveNothingLost()
    {
        Fly(1000.0, 1200.0);
        _sites.Lost = true;
        _sites.Advance(1210.0, PathSeconds);
        _sites.Lost = false;

        for (var ut = 1250.0; ut <= 1400.0; ut += 1.0)
        {
            Fly(ut, ut);
            var site = SiteOf(MemberPid);
            Assert.True(site.LostUt == null || site.ReturnedUt != null || ut < 1250.0 + 2 * PathSeconds, $"still lost at {ut}");
        }
        Assert.Equal(PathSeconds, DelayOf(MemberPid));
    }

    [Fact]
    public void WithSignalDelayOffTheNetworksAndTheCraftThatCouldJoinAreStillSaid()
    {
        Members(MemberPid);
        FlyWithDelayOff(1000.0, 1010.0);

        Assert.Contains(_known, c => c.PersistentId == CandidatePid);
        var members = Assert.Single(_networks).Members;
        Assert.Equal(new[] { "KSC", "vessel:" + MemberPid }, members.Select(m => m.SiteKey));
        Assert.All(members, m => Assert.Equal("ok", m.State));
        Assert.Equal(0.0, DelayOf(CandidatePid));
        _sites.Lost = true;

        FlyWithDelayOff(1011.0, 1012.0);

        Assert.Equal(NetworkMemberFact.NoPath, _networks[0].Members[1].State);
    }

    [Theory]
    [InlineData(5.0)]
    [InlineData(100.0)]
    public void WarpNeverShortensTheDelayAndItIsExactAgainOnceTheWarpEnds(double rate)
    {
        Fly(1000.0, 1200.0);
        var ut = 1200.0;
        for (var real = 1201.0; real <= 1260.0; real += 1.0)
        {
            /* The courier is one tick behind the capture, which at a high rate is many seconds of game time. */
            _sites.Advance(ut, PathSeconds);
            ut += rate;
            _places.Learn(ProbeId, CraftPlace.State(ut, 1, 1000.0 + ut, 0.0, 700000.0, 1.0, 0.0, 0.0));
            _authority.Tick(real, Light);
            _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, ut, real, Light);
            Assert.InRange(DelayOf(MemberPid)!.Value, PathSeconds, PathSeconds + rate);
            Assert.Null(SiteOf(MemberPid).LostUt);
        }

        _sites.Advance(ut + 1.0, PathSeconds);
        _authority.Tick(1261.0, Light);
        _model.Publish(_kc, _authority.Publisher!, _authority.Tenure, _sites, _board, ut + 1.0, 1261.0, Light);

        Assert.Equal(PathSeconds, DelayOf(MemberPid));
        Assert.Null(SiteOf(MemberPid).LostUt);
    }

    [Fact]
    public void ALinkThatReturnsIsDrawnFromThatMomentSoHomeSeesItOneDelayLater()
    {
        Fly(1000.0, 1200.0);
        _sites.Lost = true;
        Fly(1201.0, 1400.0);
        _sites.Lost = false;

        for (var ut = 1401.0; ut <= 1500.0; ut += 1.0)
        {
            Fly(ut, ut);
            Assert.NotNull(Shown(MemberScope));
            Assert.Equal(PathSeconds, DelayOf(MemberPid));
        }
    }

    [Fact]
    public void WithoutWordOfTheLinkALossIsFoundFromTheKnowledgeThatStopsArriving()
    {
        _frontierOnly = true;
        Fly(1000.0, 1200.0);
        Assert.NotNull(Shown(MemberScope));
        _sites.Lost = true;

        Fly(1201.0, 1203.0);
        Assert.Null(Shown(MemberScope));
        _sites.Lost = false;

        Fly(1204.0, 1270.0);
        Assert.NotNull(Shown(MemberScope));
    }

    [Fact]
    public void ACraftThatCouldJoinHasItsDelayKnownBeforeItDoes()
    {
        Fly(1000.0, 1200.0);

        Assert.Equal(PathSeconds, DelayOf(CandidatePid));
        Members(MemberPid, CandidatePid);
        Fly(1201.0, 1201.0);
        Assert.Equal(PathSeconds, DelayOf(CandidatePid));
    }

    [Fact]
    public void AGroundMemberIsNamedByItsCentreWithNoDelayOfItsOwn()
    {
        Fly(1000.0, 1010.0);

        var station = _said.Single(s => s.SiteKey == "KSC");
        Assert.Equal(Ksc, station.Centre);
        Assert.Null(station.DelaySeconds);
    }

    [Theory]
    [InlineData(0.0, null)]
    [InlineData(2.4, 1200.0)]
    public void AScreenOpenedWhileNothingChangesIsToldOfTheSites(double delaySeconds, double? lostUt)
    {
        var host = new HostChannel();
        var feed = new KerbcastCameraSitesFeed(host);
        var sites = new[] { new CameraSiteFact("vessel:202", MemberScope, delaySeconds, lostUt, delays: new[] { new SiteDelay(1100.0, delaySeconds) }) };
        feed.Offer(sites, 1300.0);
        feed.Offer(sites, 1301.0);
        Assert.Null(host.Shown);

        host.Read = true;
        feed.Offer(sites, 1302.0);

        var entry = Assert.IsType<Dictionary<string, object?>>(Assert.Single(host.Shown!));
        Assert.Equal("vessel:202", entry["siteKey"]);
        Assert.Equal(MemberScope, entry["centre"]);
        Assert.Equal(delaySeconds, entry["delaySeconds"]);
        Assert.Equal(lostUt, entry["lostUt"]);
        Assert.Null(entry["returnedUt"]);
        var delay = Assert.IsType<Dictionary<string, object?>>(Assert.Single(Assert.IsType<List<object>>(entry["delays"])));
        Assert.Equal(1100.0, delay["fromUt"]);
        Assert.Equal(delaySeconds, delay["seconds"]);
    }

    [Fact]
    public void AGroundMemberIsNotAgedByTheMod()
    {
        Fly(1000.0, 1200.0);

        Assert.Contains((Ksc, Ksc), _sites.Bindings);
    }

    [Fact]
    public void DebrisIsNotBoundAsAPossibleMember()
    {
        _labels.Learn(CandidatePid, new CraftLabel("Stage", "Debris"));

        Fly(1000.0, 1010.0);

        Assert.DoesNotContain(_sites.Bindings, b => b.Scope == CandidateScope);
        Assert.Contains((MemberScope, Ksc), _sites.Bindings);
    }

    /* Names the first station it is offered, as the elected claimant names one core minted. */
    private sealed class Claimant : IHomeCommandProvider
    {
        public HomeCommand? Answer;

        public string ProviderId => "claimant";

        public HomeCommand Identify(IReadOnlyList<ICommandCentre> activeCentres) => Answer ?? HomeCommand.Identified(activeCentres[0].Id);
    }

    private sealed class PathSites : ILensSites
    {
        private readonly Dictionary<string, (string Commander, double SeenUt)> _bound = new();
        private readonly Dictionary<string, double> _delivered = new();

        public readonly Dictionary<string, string> Stations = new();
        public bool Lost;

        public IEnumerable<(string Scope, string Commander)> Bindings => _bound.Select(b => (b.Key, b.Value.Commander));

        public string ProviderId => "path-sites";

        public string? GroundStationNamed(string nodeName) => Stations.TryGetValue(nodeName, out var id) ? id : null;

        public string? GroundStationNear(int bodyIndex, double latitude, double longitude) => null;

        public void Bind(string scope, string site, string commandingCentre) => _bound[scope] = (commandingCentre, double.NaN);

        public void Unbind(string scope, string site) => _bound.Remove(scope);

        public double? KnowledgeUt(string scope) => _delivered.TryGetValue(scope, out var ut) ? ut : null;

        /* Nothing sent before the first tick that saw the path counts as reached. */
        public void Advance(double nowUt, double pathSeconds = PathSeconds)
        {
            foreach (var scope in _bound.Keys.ToList())
            {
                var (commander, seen) = _bound[scope];
                var path = commander == scope ? 0.0 : pathSeconds;
                if (commander != scope && Lost)
                {
                    _bound[scope] = (commander, double.NaN);
                    continue;
                }
                if (double.IsNaN(seen))
                {
                    seen = nowUt;
                    _bound[scope] = (commander, seen);
                }
                if (nowUt - path >= seen)
                {
                    _delivered[scope] = Math.Max(nowUt - path, _delivered.TryGetValue(scope, out var had) ? had : double.NegativeInfinity);
                }
            }
        }
    }

    /* A centre that hears a craft knows it as it was one path before the instant read. */
    private sealed class Board : IBulkCraftKnowledge
    {
        private readonly Dictionary<string, List<(Guid Craft, double PathSeconds)>> _heard = new();

        public string ProviderId => "board";

        public long Version => 1;

        public void Hear(string centre, Guid craft, double pathSeconds)
        {
            if (!_heard.TryGetValue(centre, out var list))
            {
                _heard[centre] = list = new List<(Guid, double)>();
            }
            list.Add((craft, pathSeconds));
        }

        public int ReadCentre(string centreId, double ut, CraftKnowledgeSample[] buffer, out long version)
        {
            version = Version;
            if (!_heard.TryGetValue(centreId, out var list))
            {
                return 0;
            }
            for (var i = 0; i < list.Count; i++)
            {
                buffer[i] = new CraftKnowledgeSample(list[i].Craft.ToString(), CraftKnowledgeState.Heard, null, ut - list[i].PathSeconds, 0.0, false, null);
            }
            return list.Count;
        }

        public CraftKnowledgeReading KnowledgeAt(string centreId, string vesselId, double ut) => CraftKnowledgeReading.Unknown;
    }
}
