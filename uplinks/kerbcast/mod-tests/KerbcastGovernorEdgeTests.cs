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
/// The governor asks Gonogo's <c>craftEdges</c> for each craft's edge on each
/// tick and tells each camera on a loaded craft that time. Without the
/// capability, or with a Kerbcast that cannot be told a time, nothing is told
/// and the lock does not withhold, so every camera shows the present.
/// </summary>
public class KerbcastGovernorEdgeTests
{
    private static readonly Guid Craft = Guid.NewGuid();

    private sealed class Speed : ISignalSpeed
    {
        public double? MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        public string ProviderId => "test-speed";
        public SignalSpeedReading Current => new SignalSpeedReading(MetresPerSecond);
        public event Action<SignalSpeedReading>? Changed { add { } remove { } }
    }

    private sealed class Edges : ICraftEdges
    {
        public double? Edge;
        public string? AskedFor;
        public string ProviderId => "test-edges";
        public double? EdgeOf(string vesselId)
        {
            AskedFor = vesselId;
            return Edge;
        }
        public double? EdgeAt(string centreId, string vesselId) => EdgeOf(vesselId);
    }

    private const string Ksc = "ksc";

    private sealed class Sites : ILensSites
    {
        public double DeliveredUt;
        public string ProviderId => "test-sites";
        public string? GroundStationNamed(string nodeName) => Ksc;
        public string? GroundStationNear(int bodyIndex, double latitude, double longitude) => null;
        public void Bind(string scope, string site, string commandingCentre) { }
        public void Unbind(string scope, string site) { }
        public double? KnowledgeUt(string scope) => DeliveredUt;
    }

    /// <summary>One craft, heard under power on its way down to the Mun, as home reads it.</summary>
    private sealed class Board : IBulkCraftKnowledge
    {
        public double HeardUt;
        public double? UncertaintyM;
        public Exception? Throws;
        public string ProviderId => "test-board";
        public long Version => 1;

        public int ReadCentre(string centreId, double ut, CraftKnowledgeSample[] buffer, out long version)
        {
            version = 1;
            if (Throws != null) throw Throws;
            buffer[0] = new CraftKnowledgeSample(Craft.ToString(), CraftKnowledgeState.Modelled, null, HeardUt, UncertaintyM, false,
                new Sitrep.Contract.CraftPlace(2, new Vector3d(210000.0 - 500.0 * (ut - HeardUt), 0.0, 0.0), Sitrep.Contract.CraftPlaceBasis.Burning));
            return 1;
        }

        public CraftKnowledgeReading KnowledgeAt(string centreId, string vesselId, double ut) => CraftKnowledgeReading.Unknown;
    }

    private static void Provide(Kernel kernel, string capability, string id, object provider)
    {
        kernel.RegisterCapability(new CapabilityDescriptor { Id = capability });
        kernel.RegisterProvider(new ProviderRegistration { Capability = capability, Id = id, Factory = _ => provider });
    }

    private sealed class Home : IHomeCommandProvider
    {
        public string ProviderId => "test-home";
        public HomeCommand Identify(IReadOnlyList<ICommandCentre> centres) => HomeCommand.Identified(Ksc);
    }

    private static Kernel KernelWith(Edges? edges, Board? board = null, Sites? sites = null, Speed? speed = null, bool home = false)
    {
        var kernel = new Kernel();
        if (home) Provide(kernel, HomeCommandCapability.Id, "test-home", new Home());
        if (board != null) Provide(kernel, CraftKnowledgeCapability.Id, board.ProviderId, board);
        if (sites != null) Provide(kernel, LensSitesCapability.Id, sites.ProviderId, sites);
        kernel.RegisterCapability(new CapabilityDescriptor { Id = SignalSpeedCapability.Id });
        kernel.RegisterProvider(new ProviderRegistration { Capability = SignalSpeedCapability.Id, Id = "test-speed", Factory = _ => speed ?? new Speed() });
        if (edges != null)
        {
            kernel.RegisterCapability(new CapabilityDescriptor { Id = CraftEdgesCapability.Id });
            kernel.RegisterProvider(new ProviderRegistration { Capability = CraftEdgesCapability.Id, Id = edges.ProviderId, Factory = _ => edges });
        }
        kernel.Resolve(new ResolveOptions { KernelVersion = "2.2.0" });
        return kernel;
    }

    private static TruthfulKerbcast WithCamera()
    {
        var kc = new TruthfulKerbcast();
        kc.Cameras.Add(new CameraView
        {
            FlightId = 7, Kind = CameraKind.Part, VesselId = Craft, VesselPersistentId = 99,
            PartFlightId = 507, HasViewers = true,
        });
        return kc;
    }

    /// <summary>As <see cref="WithCamera"/>, with a station's command feed so craft knowledge is read.</summary>
    private static TruthfulKerbcast WithCameraAndFeed()
    {
        var kc = WithCamera();
        kc.Cameras.Learn(99, Craft);
        kc.Command.AddFeed(new CommandFeed { FlightId = 1, SiteKey = "KSC", SiteKind = SiteKind.Station });
        return kc;
    }

    private static KerbcastGovernor Governor(TruthfulKerbcast kc, Kernel kernel, Func<IReadOnlyList<Guid>>? loaded = null, Action<string>? log = null) =>
        new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, log: log, loadedCraft: loaded ?? (() => new[] { Craft }));

    private const uint NetworkId = 3;

    private static TruthfulKerbcast WithNetworkOnACraft()
    {
        var kc = WithCamera();
        kc.Cameras.Learn(99, Craft);
        kc.Cameras.Learn(55, Guid.NewGuid());
        kc.Command.AddFeed(new CommandFeed { FlightId = NetworkId, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99, Network = true });
        kc.Command.SetNetworkStatus(NetworkId, new[]
        {
            new NetworkVantageStatus { SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99, Active = true, State = "ok" },
        });
        return kc;
    }

    [Theory]
    [InlineData(true, true)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public void A_network_is_drawn_one_delay_old_only_by_a_kerbcast_that_keeps_its_orders_by_time_and_only_with_signal_delay_on(bool shownTime, bool dated)
    {
        var can = shownTime && dated;
        const double delay = 900.0;
        var kc = WithNetworkOnACraft();
        kc.SetSupported(feature => feature == KerbcastApiMinor8.CommandShownTime ? shownTime : feature != KerbcastApiMinor8.CommandOrders || dated);
        var speed = new Speed();
        var kernel = KernelWith(new Edges { Edge = 9999 }, sites: new Sites { DeliveredUt = 1.0 }, home: true, speed: speed);
        IReadOnlyList<NetworkFact> said = Array.Empty<NetworkFact>();
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, loadedCraft: () => new[] { Craft },
            groundNodes: () => new[] { new GroundNode("KSC", 1, 0.0, 0.0) }, linkedHome: _ => true, routeMetres: _ => delay * SignalSpeedCapability.LightSpeedMetresPerSecond, onNetworks: (_, networks, _, _) => said = networks);

        governor.Tick(10000, 0);
        governor.Tick(10001, 2);
        governor.Tick(10001.5, 3);

        Assert.Equal(can, kc.Command.CommandClocks.ContainsKey(NetworkId));
        Assert.Equal(can ? delay : 0.0, said.Single().BehindSeconds, 0);
        Assert.Equal(can, governor.LongestDelay >= delay);
        if (!can)
        {
            return;
        }
        Assert.Equal(delay, 10000 - kc.Command.Restarts.Single().ShownUt, 0);

        speed.MetresPerSecond = null;
        governor.Tick(10002, 4);
        Assert.Equal(0.0, said.Single().BehindSeconds);

        speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        governor.Tick(10003, 6);
        Assert.Equal(2, kc.Command.Restarts.Count);
        governor.OnGameStateLoad(null);
        governor.OnGameStatePostLoad();
        governor.Tick(10004, 8);
        Assert.Equal(3, kc.Command.Restarts.Count);
    }

    private KerbcastGovernor GovernorOfAFarNetwork(TruthfulKerbcast kc, List<string>? log = null, Func<uint, bool>? onShow = null) =>
        new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => KernelWith(new Edges { Edge = 9999 }, sites: new Sites { DeliveredUt = 1.0 }, home: true), loadedCraft: () => new[] { Craft },
            log: log == null ? null : log.Add, onShow: onShow, groundNodes: () => new[] { new GroundNode("KSC", 1, 0.0, 0.0) }, linkedHome: _ => true, routeMetres: _ => 60.0 * SignalSpeedCapability.LightSpeedMetresPerSecond);

    [Theory]
    [InlineData(17, true)]
    [InlineData(16, false)]
    [InlineData(15, false)]
    [InlineData(10, false)]
    public void A_network_is_drawn_in_the_past_from_the_kerbcast_whose_features_go_up_to_command_orders(int newest, bool drawn)
    {
        var kc = WithNetworkOnACraft();
        kc.SetSupported(feature => (int)feature <= newest);
        using var governor = GovernorOfAFarNetwork(kc);

        for (var i = 0; i < 10; i++) governor.Tick(10000 + i, i);

        Assert.Equal(drawn, kc.Command.CommandClocks.ContainsKey(NetworkId));
    }

    [Fact]
    public void A_deleted_network_is_given_no_aim_and_no_present_and_its_end_is_no_fault()
    {
        var kc = WithNetworkOnACraft();
        kc.Command.AddFeed(new CommandFeed { FlightId = NetworkId, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99, Network = true, Saved = true });
        var log = new List<string>();
        var watched = true;
        using var governor = GovernorOfAFarNetwork(kc, log, _ => watched);
        void Fly(double from, double to)
        {
            for (var ut = from; ut <= to; ut += 1.0)
            {
                kc.Command.NowUt = ut;
                governor.Tick(ut, ut);
            }
        }
        Fly(10000, 10100);
        kc.Command.DeleteNetwork(NetworkId);
        watched = false;
        log.Clear();

        governor.SayViewerFollow(NetworkId);
        Fly(10101, 10155);

        Assert.Equal(NetworkId, kc.Command.Feeds().Single().FlightId);
        Assert.NotNull(kc.Command.CommandClocks[NetworkId]);
        Fly(10156, 10170);
        Assert.Empty(kc.Command.Feeds());
        Assert.Equal(0, kc.Command.RefusedAims);
        Assert.Empty(log);
        Assert.Equal(KerbcastAuthority.Owner, kc.Command.LockOwner);
    }

    [Fact]
    public void The_history_kept_grows_with_the_longest_delay_of_a_network_member()
    {
        const double delay = 2400.0;
        var kc = WithNetworkOnACraft();
        var kernel = KernelWith(new Edges { Edge = 9999 }, sites: new Sites { DeliveredUt = 1.0 }, home: true);
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, loadedCraft: () => new[] { Craft },
            groundNodes: () => new[] { new GroundNode("KSC", 1, 0.0, 0.0) }, linkedHome: _ => true, routeMetres: _ => delay * SignalSpeedCapability.LightSpeedMetresPerSecond);

        governor.Tick(10000, 0);

        Assert.Equal(delay * 1.25 + ShownTimePlanner.AfterEndSeconds, kc.Command.KeptHistoryS, 0);
    }

    [Theory]
    [InlineData(17, true)]
    [InlineData(16, false)]
    public void A_target_that_arrives_in_a_scene_without_kerbcast_waits_for_the_next_where_orders_are_kept_by_time(int newest, bool kept)
    {
        var kc = WithNetworkOnACraft();
        kc.Command.AddFeed(new CommandFeed { FlightId = NetworkId, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99, Network = true, Saved = true });
        kc.SetSupported(feature => (int)feature <= newest);
        var runs = true;
        using var governor = new KerbcastGovernor(() => runs ? kc : null, kc.Supports, new CraftLabels(), () => KernelWith(new Edges { Edge = 9999 }, sites: new Sites { DeliveredUt = 1.0 }, home: true));
        for (var i = 0; i < 5; i++) governor.Tick(10000 + i, i);

        runs = false;
        Assert.Equal(kept, governor.KeepAim(NetworkId, 55));
        governor.Tick(10010, 10);
        Assert.Equal(AuthorityState.Absent, governor.State);

        Assert.Equal(kept, governor.KeepAim(NetworkId, 55));
        Assert.False(governor.KeepAim(4, 55));
    }

    [Fact]
    public void A_target_not_known_yet_is_kept_only_while_gonogo_controls_the_command_cameras()
    {
        var kc = WithCameraAndFeed();
        kc.Cameras.Learn(55, Craft);
        kc.Command.AddFeed(new CommandFeed { FlightId = 2, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99 });
        kc.Command.AddFeed(new CommandFeed { FlightId = 3, SiteKey = "KSC", SiteKind = SiteKind.Station, Network = true });
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => KernelWith(null), networksRead: () => true);

        Assert.False(governor.KeepAim(3, 55));
        Assert.False(governor.KeepAim(2, 55));
        governor.Tick(10000, 0);
        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.False(governor.KeepAim(4, 55));
        Assert.True(governor.KeepAim(3, 55));
        Assert.True(governor.KeepAim(2, 55));
    }

    [Fact]
    public void With_signal_delay_off_a_network_set_back_to_the_active_craft_turns_at_once_and_is_not_turned_again_later()
    {
        var kc = WithNetworkOnACraft();
        var speed = new Speed { MetresPerSecond = null };
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => KernelWith(null, speed: speed));
        governor.Tick(10000, 0);
        kc.Command.SetAim(NetworkId, Aim.Vessel(55, 0.0, false), KerbcastAuthority.Owner);
        governor.SayViewerAim(NetworkId, 55);

        Assert.Equal("Ok", governor.SayViewerFollow(NetworkId));

        Assert.Equal(0u, Aimed(kc));
        kc.Command.SetAim(NetworkId, Aim.Vessel(55, 0.0, false), KerbcastAuthority.Owner);
        var turns = Turns(kc);
        speed.MetresPerSecond = SignalSpeedCapability.LightSpeedMetresPerSecond;
        governor.Tick(10001, 1);
        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.Equal(turns, Turns(kc));
    }

    [Fact]
    public void A_network_is_not_said_to_be_back_on_the_active_craft_while_another_mod_holds_the_lock()
    {
        var kc = WithNetworkOnACraft();
        kc.Command.TakeLock("someone-else", LockOptions.None);
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => KernelWith(null));
        governor.Tick(10000, 0);
        Assert.Equal(AuthorityState.HeldByOther, governor.State);

        Assert.Equal("NotLockHolder", governor.SayViewerFollow(NetworkId));
    }

    [Theory]
    [InlineData(0u)]
    [InlineData(55u)]
    public void An_order_kept_for_the_next_scene_reaches_kerbcast_there_with_signal_delay_off(uint craft)
    {
        var kc = WithNetworkOnACraft();
        kc.Command.AddFeed(new CommandFeed { FlightId = NetworkId, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99, Network = true, Saved = true });
        var runs = true;
        var speed = new Speed();
        using var governor = new KerbcastGovernor(() => runs ? kc : null, kc.Supports, new CraftLabels(), () => KernelWith(null, sites: new Sites { DeliveredUt = 1.0 }, home: true, speed: speed));
        for (var i = 0; i < 5; i++) governor.Tick(10000 + i, i);
        runs = false;
        governor.Tick(10010, 10);
        if (craft == 0u) Assert.Equal("Ok", governor.SayViewerFollow(NetworkId));
        else Assert.True(governor.KeepAim(NetworkId, craft));

        runs = true;
        speed.MetresPerSecond = null;
        kc.Command.SetAim(NetworkId, Aim.Vessel(66, 0.0, false), KerbcastAuthority.Owner);
        governor.Tick(10020, 20);
        var turns = Turns(kc);
        governor.Tick(10021, 21);

        Assert.Equal(AuthorityState.DelayOff, governor.State);
        Assert.Equal(craft, Aimed(kc));
        Assert.Equal(turns, Turns(kc));
    }

    private static int Turns(TruthfulKerbcast kc) => kc.Calls.Count(c => c.StartsWith("SetAim", StringComparison.Ordinal));

    private static uint Aimed(TruthfulKerbcast kc) =>
        kc.Command.Aims.TryGetValue(NetworkId, out var aim) && aim != null ? aim.SubjectPersistentId : 0u;

    [Fact]
    public void With_signal_delay_off_every_site_on_a_command_camera_is_said_to_have_none()
    {
        var kc = WithCameraAndFeed();
        kc.Command.AddFeed(new CommandFeed { FlightId = 2, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99 });
        kc.Command.AddFeed(new CommandFeed { FlightId = 3, SiteKey = "KSC", SiteKind = SiteKind.Station, Network = true });
        kc.Command.SetNetworkStatus(3, new[]
        {
            new NetworkVantageStatus { SiteKey = "KSC", SiteKind = SiteKind.Station },
            new NetworkVantageStatus { SiteKey = "vessel:55", SiteKind = SiteKind.Vessel, VantagePersistentId = 55 },
        });
        var speed = new Speed();
        var sites = new Sites { DeliveredUt = 9960.0 };
        IReadOnlyList<CameraSiteFact> said = Array.Empty<CameraSiteFact>();
        var kernel = KernelWith(null, sites: sites, speed: speed);
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, onCameraSites: (facts, _) => said = facts);
        governor.Tick(10000, 0);

        speed.MetresPerSecond = null;
        governor.Tick(10001, 1);

        Assert.Equal(new[] { "KSC", "vessel:55", "vessel:99" }, said.Select(s => s.SiteKey));
        Assert.All(said, s => Assert.Equal(0.0, s.DelaySeconds));
        Assert.All(said, s => Assert.Null(s.LostUt));
        Assert.Equal("vessel:" + Craft, said.Single(s => s.SiteKey == "vessel:99").Centre);
    }

    [Fact]
    public void With_signal_delay_off_a_craft_the_game_says_is_out_of_contact_is_said_to_be_lost_until_it_is_back()
    {
        var kc = WithCameraAndFeed();
        kc.Command.AddFeed(new CommandFeed { FlightId = 2, SiteKey = "vessel:99", SiteKind = SiteKind.Vessel, VantagePersistentId = 99 });
        var linked = true;
        var real = 0.0;
        IReadOnlyList<CameraSiteFact> said = Array.Empty<CameraSiteFact>();
        var kernel = KernelWith(null, sites: new Sites(), speed: new Speed { MetresPerSecond = null });
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, linkedHome: _ => linked, onCameraSites: (facts, _) => said = facts);
        CameraSiteFact At(double ut)
        {
            governor.Tick(ut, real += 1.0);
            return said.Single(s => s.SiteKey == "vessel:99");
        }

        Assert.Null(At(10000.0).LostUt);
        linked = false;
        Assert.Equal(10001.0, At(10001.0).LostUt);
        Assert.Equal(10001.0, At(10500.0).LostUt);
        Assert.Null(At(10500.0).ReturnedUt);
        linked = true;
        Assert.Equal(10501.0, At(10501.0).ReturnedUt);
        Assert.Equal(0.0, At(10502.0).DelaySeconds);
    }

    [Theory]
    [InlineData(false, true, false, true)]
    [InlineData(false, true, null, true)]
    [InlineData(true, true, false, false)]
    [InlineData(true, true, true, true)]
    [InlineData(null, true, false, false)]
    [InlineData(null, true, null, true)]
    [InlineData(true, false, null, false)]
    public void A_craft_is_never_out_of_contact_in_a_save_with_no_comms_network(bool? networkInSave, bool craftFound, bool? connectedHome, bool stands) =>
        Assert.Equal(stands, CraftLinkHome.Stands(networkInSave, craftFound, true, connectedHome, () => null));

    [Theory]
    [InlineData(false, true, true)]
    [InlineData(true, false, false)]
    [InlineData(false, false, false)]
    [InlineData(false, null, null)]
    public void A_craft_that_is_not_loaded_is_in_contact_by_the_route_it_has_now_whatever_it_last_read(bool lastRead, bool? routeHome, bool? stands)
    {
        Assert.Equal(stands, CraftLinkHome.Stands(true, true, false, lastRead, () => routeHome));
        Assert.True(CraftLinkHome.Stands(false, true, false, lastRead, () => routeHome));
        Assert.Equal(lastRead, CraftLinkHome.Stands(true, true, true, lastRead, () => routeHome));
    }

    [Fact]
    public void Each_load_or_revert_is_counted_and_a_save_file_being_read_is_not()
    {
        var kc = WithCamera();
        using var governor = Governor(kc, KernelWith(null));
        Assert.Equal(0, governor.LoadCount);

        governor.OnGameStateLoad(null);
        Assert.Equal(0, governor.LoadCount);

        governor.OnGameStatePostLoad();
        governor.OnGameStatePostLoad();
        Assert.Equal(2, governor.LoadCount);
    }

    [Fact]
    public void A_camera_on_a_loaded_craft_is_told_the_edge_gonogo_gives_for_that_craft()
    {
        var kc = WithCamera();
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));

        governor.Tick(10000, 0);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.Equal(Craft.ToString(), edges.AskedFor);
        Assert.Equal(10000 - 1200, kc.Command.ShownTimes[7]!.ShownUt);
        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Crew_cameras_are_told_a_time_only_by_a_kerbcast_that_has_crew_stills(bool crewStill)
    {
        var kc = WithCamera();
        kc.SetSupported(f => crewStill || f != ApiFeature.CrewStill);
        kc.Cameras.Add(new CameraView { FlightId = 8, Kind = CameraKind.Kerbal, Name = "Valentina Kerman", HasViewers = true });
        var aboard = new Dictionary<string, CrewPlace> { ["Valentina Kerman"] = new CrewPlace(Craft, onEva: false) };
        var kernel = KernelWith(new Edges { Edge = 10000 - 1200 });
        using var governor = new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel,
            loadedCraft: () => new[] { Craft }, crewAboard: () => aboard);

        governor.Tick(10000, 0);

        Assert.Equal(crewStill, kc.Command.ShownTimes.ContainsKey(8));
        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    private static KerbcastGovernor WithCrewStills(TruthfulKerbcast kc, Kernel kernel, Func<IKerbcast, IReadOnlyList<CameraView>?>? crewCameras) =>
        new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, loadedCraft: () => new[] { Craft }, crewCameras: crewCameras);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Crew_stills_with_no_list_of_crew_cameras_withhold_nothing_so_no_face_is_black(bool callIsMissing)
    {
        var kc = WithCamera();
        using var governor = WithCrewStills(kc, KernelWith(new Edges { Edge = 10000 - 1200 }),
            _ => callIsMissing ? throw new MissingMethodException("CrewCameras") : null);

        governor.Tick(10000, 0);

        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);
        Assert.Equal(10000 - 1200, kc.Command.ShownTimes[7]!.ShownUt);
    }

    [Fact]
    public void A_craft_with_no_crew_cameras_still_has_its_part_cameras_withheld_until_told_a_time()
    {
        var kc = WithCamera();
        using var governor = WithCrewStills(kc, KernelWith(new Edges { Edge = 10000 - 1200 }), _ => Array.Empty<CameraView>());

        governor.Tick(10000, 0);

        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    [Fact]
    public void A_gonogo_without_craft_edges_tells_no_camera_a_time_and_withholds_nothing()
    {
        var kc = WithCamera();
        using var governor = Governor(kc, KernelWith(null));

        governor.Tick(10000, 0);
        governor.Tick(10001, 1);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);
    }

    [Fact]
    public void A_kerbcast_that_cannot_be_told_a_time_is_told_none_and_withholds_nothing()
    {
        var kc = WithCamera();
        kc.SetSupported(f => f != ApiFeature.ShownTime);
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));

        governor.Tick(10000, 0);
        governor.Tick(10001, 1);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);
    }

    [Fact]
    public void A_craft_knowledge_read_that_fails_still_leaves_every_camera_told_its_time_and_is_logged_once()
    {
        var kc = WithCameraAndFeed();
        var board = new Board { Throws = new ArgumentException("no such height") };
        var log = new List<string>();
        using var governor = Governor(kc, KernelWith(new Edges { Edge = 8800 }, board, new Sites { DeliveredUt = 8800 }), log: log.Add);

        governor.Tick(10000, 0);
        governor.Tick(10001, 1);

        Assert.Equal(8800, kc.Command.ShownTimes[7]!.ShownUt);
        Assert.Single(log, line => line.Contains("no such height"));
    }

    [Theory]
    [InlineData(2000.0)]
    [InlineData(1e30)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NaN)]
    public void A_craft_falling_onto_the_mun_last_heard_under_power_has_its_camera_shown_at_the_delayed_instant(double uncertaintyM)
    {
        var kc = WithCameraAndFeed();
        var board = new Board { HeardUt = 8790, UncertaintyM = uncertaintyM };
        using var governor = Governor(kc, KernelWith(new Edges { Edge = 8800 }, board, new Sites { DeliveredUt = 8800 }));

        governor.Tick(10000, 0);

        Assert.Equal(8800, kc.Command.ShownTimes[7]!.ShownUt);
        Assert.True(kc.Command.ShownTimes[7]!.Restart);
    }

    [Fact]
    public void A_camera_first_watched_after_its_craft_crashed_is_shown_the_fall_at_the_delayed_instant_up_to_the_crash()
    {
        const double delay = 1200;
        const double crashUt = 10010;
        var kc = WithCamera();
        var camera = kc.Cameras.Peek(7)!;
        camera.HasViewers = false;
        kc.Cameras.Add(camera);
        var edges = new Edges();
        var loaded = new[] { Craft };
        using var governor = Governor(kc, KernelWith(edges), () => loaded);
        void Tick(double ut)
        {
            /* Gonogo stops giving an edge once the craft's last signal has arrived. */
            edges.Edge = ut - delay <= crashUt ? ut - delay : null;
            governor.Tick(ut, ut);
        }
        Tick(10000);

        loaded = Array.Empty<Guid>();
        kc.Cameras.Remove(7);
        camera.PartEndUt = crashUt;
        kc.Cameras.Add(camera);
        Tick(10020);
        camera.HasViewers = true;
        kc.Cameras.Add(camera);
        Tick(10021);

        Assert.Equal(10021 - delay, kc.Command.ShownTimes[7]!.ShownUt);

        Tick(crashUt + delay);
        Tick(crashUt + delay + 1);

        Assert.True(kc.Command.ShownTimes[7]!.ShownUt >= crashUt);
        Assert.True(kc.Command.ShownTimes[7]!.ShownUt <= crashUt + 2);
    }

    [Fact]
    public void Reading_a_game_state_as_a_craft_switch_does_keeps_showing_what_is_on_its_way()
    {
        var kc = WithCamera();
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));
        governor.Tick(10000, 0);
        var told = kc.Calls.Count(c => c.StartsWith("SetShownTime"));

        governor.OnGameStateLoad(null);
        governor.Tick(10001, 2);

        Assert.Equal(told + 1, kc.Calls.Count(c => c.StartsWith("SetShownTime")));
    }

    [Fact]
    public void After_a_load_no_camera_is_told_a_time_until_something_has_arrived()
    {
        var kc = WithCamera();
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));
        governor.Tick(10000, 0);
        var told = kc.Calls.Count(c => c.StartsWith("SetShownTime"));

        governor.OnGameStateLoad(null);
        governor.OnGameStatePostLoad();
        governor.Tick(10001, 2);

        Assert.Equal(told, kc.Calls.Count(c => c.StartsWith("SetShownTime")));
    }
}
