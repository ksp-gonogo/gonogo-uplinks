using System.Collections.Generic;
using System;
using System.Linq;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Kerbcast.Api.Testing;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// Kerbcast API 1.6 driven from the planner: the lock withholds a camera not
/// told its time, each camera on a loaded craft is told one, and the history
/// asked for covers the longest delay from the first tick after a load.
/// </summary>
public class KerbcastShownTimeTests
{
    private const double Light = 299792458.0;
    private static readonly Guid Craft = Guid.NewGuid();

    private static RecordingKerbcast WithCamera(uint flightId = 7, bool viewers = true)
    {
        var kc = new RecordingKerbcast();
        kc.Cameras.Add(new CameraView
        {
            FlightId = flightId, Kind = CameraKind.Part, VesselId = Craft, VesselPersistentId = 99,
            PartFlightId = 500 + flightId, HasViewers = viewers,
        });
        return kc;
    }

    private static void Govern(RecordingKerbcast kc, KerbcastAuthority authority, double real) =>
        Assert.Equal(AuthorityState.Governing, authority.Tick(real, Light));

    [Fact]
    public void The_lock_withholds_an_unordered_camera_only_while_shown_time_is_driven()
    {
        var kc = new RecordingKerbcast();
        var driven = false;
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => driven);

        Govern(kc, authority, 0);
        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);

        driven = true;
        Govern(kc, authority, 2);
        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    [Fact]
    public void A_camera_far_behind_is_told_a_past_instant_with_a_restart_and_the_history_covers_its_delay()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200, 10000, 1, 0);

        var clock = kc.Command.ShownTimes[7];
        Assert.NotNull(clock);
        Assert.Equal(10000 - 1200, clock!.ShownUt);
        Assert.True(clock.Restart);
        Assert.Equal(1800 + ShownTimePlanner.AfterEndSeconds, kc.Command.KeptHistoryS);
    }

    [Fact]
    public void A_clock_is_logged_when_it_changes_and_not_on_every_tick()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var lines = new List<string>();
        var shown = new KerbcastShownTime(log: lines.Add);

        for (var i = 0; i < 100; i++)
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200 + i * 0.02, 10000 + i * 0.02, 1, i * 0.02);
        var following = lines.Count;
        for (var i = 100; i < 300; i++)
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200 + 2, 10000 + i * 0.02, 1, i * 0.02);

        Assert.Equal(1, following);
        Assert.Equal(2, lines.Count);
        Assert.Contains("camera 7 clock: record", lines[0]);
        Assert.EndsWith("standing", lines[1]);
    }

    [Fact]
    public void A_camera_on_a_craft_never_heard_from_is_told_nothing_and_stays_withheld()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);

        new KerbcastShownTime().Tick(kc, authority.Tenure, new[] { Craft }, _ => null, 10000, 1, 0);

        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
    }

    [Fact]
    public void After_a_load_the_first_tick_asks_for_the_saved_longest_delay_before_any_craft_is_heard()
    {
        var kc = new RecordingKerbcast();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(KeptHistoryRecord.Read(KeptHistoryRecord.Write(2400)), Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, Array.Empty<Guid>(), _ => null, 10000, 1, 0);

        Assert.Equal(2400 * (1 + ShownTimePlanner.HistoryMargin) + ShownTimePlanner.AfterEndSeconds, kc.Command.KeptHistoryS);
        Assert.Equal(2400, shown.LongestDelay);
    }

    /* Deck numbers at 60 s: a load with the clock not moved, and one with the clock four hours on. */
    [Theory]
    [InlineData(261103, 260447)]
    [InlineData(243400, 229000)]
    public void No_camera_is_given_an_instant_before_the_load_until_the_first_signal_since(double loadUt, double savedEdgeUt)
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        for (var second = 0; second <= 60; second++)
        {
            var now = loadUt + second;
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => savedEdgeUt, now, 1, second);
            Assert.False(kc.Command.ShownTimes.ContainsKey(7), "ordered at second " + second);
        }

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt + 1, loadUt + 61, 1, 61);

        var clock = kc.Command.ShownTimes[7];
        Assert.NotNull(clock);
        Assert.Equal(loadUt + 1, clock!.ShownUt);
        Assert.True(clock.Restart);
    }

    /* Straight after a load the edge is the instant of the state just loaded, given with no delay. */
    [Fact]
    public void The_state_a_load_starts_from_is_not_shown_until_its_own_signal_could_have_arrived()
    {
        const double loadUt = 350002884.4377632;
        const double delay = 176;
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        for (var second = 0; second <= delay; second++)
        {
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt, loadUt + second, 1, second);
            Assert.False(kc.Command.ShownTimes.ContainsKey(7), "ordered at second " + second);
        }

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt + 1, loadUt + delay + 1, 1, delay + 1);

        Assert.Equal(loadUt + 1, kc.Command.ShownTimes[7]!.ShownUt);
    }

    [Fact]
    public void A_load_with_next_to_no_delay_streams_the_present_within_a_second()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261103 - 0.01, 261103, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261104 - 0.01, 261104, 1, 1);

        Assert.True(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Null(kc.Command.ShownTimes[7]);
    }

    /* A craft switch reloads the scene without starting the timeline again: the edge goes on rising from before it. */
    [Fact]
    public void Footage_still_on_its_way_across_a_craft_switch_is_shown()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200, 10000, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10001 - 1200, 10001, 1, 1);

        Assert.Equal(10001 - 1200, kc.Command.ShownTimes[7]!.ShownUt);
    }

    /* With an edge one delay behind the clock from the load on, the record a save kept is drawn from the load on. */
    [Theory]
    [InlineData(176)]
    [InlineData(1200)]
    public void A_load_whose_record_reaches_back_shows_the_instants_before_it_from_the_second_tick(double delay)
    {
        const double loadUt = 350002884;
        var kc = WithCamera();
        kc.Command.DrawableJudge = (_, ut) => ut >= loadUt - 2 * delay ? UndrawnReason.None : UndrawnReason.NoRecord;
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt - delay, loadUt, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt + 1 - delay, loadUt + 1, 1, 1);

        var clock = kc.Command.ShownTimes[7];
        Assert.NotNull(clock);
        Assert.Equal(loadUt + 1 - delay, clock!.ShownUt);
        Assert.True(clock.Restart);
    }

    [Theory]
    [InlineData(176)]
    [InlineData(1200)]
    public void A_load_with_no_record_from_before_it_waits_until_the_instant_shown_is_one_since_the_load(double delay)
    {
        const double loadUt = 350002884;
        var kc = WithCamera();
        kc.Command.DrawableJudge = (_, ut) => ut >= loadUt ? UndrawnReason.None : UndrawnReason.NoRecord;
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        for (var second = 0; second < delay; second++)
        {
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt + second - delay, loadUt + second, 1, second);
            Assert.False(kc.Command.ShownTimes.ContainsKey(7), "ordered at second " + second);
        }

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => loadUt, loadUt + delay, 1, delay);

        Assert.Equal(loadUt, kc.Command.ShownTimes[7]!.ShownUt);
    }

    [Fact]
    public void An_edge_left_over_from_ahead_of_the_clock_is_not_a_signal_since_the_load()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261500, 261103, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261501, 261104, 1, 1);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 260447, 261105, 1, 2);

        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
    }

    /* The lock can be taken some seconds after the load, and the record starts no earlier than that. */
    [Fact]
    public void A_first_signal_from_before_the_record_began_waits_for_one_the_record_can_draw()
    {
        var kc = WithCamera();
        kc.Command.DrawableJudge = (_, ut) => ut >= 261108 ? UndrawnReason.None : UndrawnReason.NoRecord;
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 260447, 261108, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261103, 261163, 1, 55);
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 261108, 261168, 1, 60);

        Assert.Equal(261108, kc.Command.ShownTimes[7]!.ShownUt);
    }

    [Fact]
    public void A_new_lock_tenure_sends_a_restart_again_to_a_camera_shown_from_the_record()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200, 10000, 1, 0);
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10001 - 1200, 10001, 1, 1);
        Assert.False(kc.Command.ShownTimes[7]!.Restart);

        shown.Tick(kc, authority.Tenure + 1, new[] { Craft }, _ => 10002 - 1200, 10002, 1, 2);

        Assert.True(kc.Command.ShownTimes[7]!.Restart);
    }

    [Fact]
    public void A_kept_camera_whose_part_is_gone_is_still_told_its_time()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200, 10000, 1, 0);

        var gone = kc.Cameras.Peek(7)!;
        kc.Cameras.Remove(7);
        gone.PartEndUt = 10000.5;
        kc.Cameras.Add(gone);
        shown.Tick(kc, authority.Tenure, Array.Empty<Guid>(), _ => null, 10001, 1, 1);

        Assert.Contains(kc.Calls, c => c == "KeptCameras");
        Assert.Equal(10001 - 1200, kc.Command.ShownTimes[7]!.NotAfterUt, 6);
    }

    [Fact]
    public void A_reserved_scene_starts_withholding_from_the_first_tick_not_the_next_heartbeat()
    {
        var kc = new RecordingKerbcast();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);

        Govern(kc, authority, 0);
        Assert.Equal(KerbcastAuthority.Owner, kc.Command.ReservedOwner);
        Assert.True(kc.Command.ReservedWithholds);

        kc.Command.ChangeScene();
        Assert.Equal(KerbcastAuthority.Owner, kc.Command.LockOwner);
        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    [Fact]
    public void A_new_scene_tells_a_kept_camera_its_time_again_with_a_restart_and_the_light_speed()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 1200, 10000, 1, 0);
        var gone = kc.Cameras.Peek(7)!;
        kc.Cameras.Remove(7);
        gone.PartEndUt = 10000.5;
        kc.Cameras.Add(gone);
        shown.Tick(kc, authority.Tenure, Array.Empty<Guid>(), _ => null, 10001, 1, 1);
        Assert.False(kc.Command.ShownTimes[7]!.Restart);
        var tenure = authority.Tenure;

        kc.Command.ChangeScene();
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Null(kc.Command.LightSpeed);
        Govern(kc, authority, 2);
        Assert.NotEqual(tenure, authority.Tenure);
        shown.Tick(kc, authority.Tenure, Array.Empty<Guid>(), _ => null, 10002, 1, 2);

        Assert.Equal(Light, kc.Command.LightSpeed);
        Assert.True(kc.Command.ShownTimes[7]!.Restart);
        Assert.Equal(10002 - 1200, kc.Command.ShownTimes[7]!.NotAfterUt, 6);
    }

    /* The order a restarted game gives: the new process loads the save, the page is already watching the same camera,
       the first edge is the capture time of the craft state the save kept, and only then does the route stand. */
    private static RecordingKerbcast Relaunched(double loadUt, double savedEdgeUt, double delay, double recordFromUt)
    {
        var kc = WithCamera();
        kc.Command.DrawableJudge = (_, ut) => ut >= recordFromUt ? UndrawnReason.None : UndrawnReason.NoRecord;
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => savedEdgeUt, loadUt, 1, 0);
        for (var second = 1; second <= 120; second++)
        {
            var now = loadUt + second;
            var edge = second > delay ? now - delay : savedEdgeUt;
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => edge, now, 1, second);
        }

        return kc;
    }

    [Fact]
    public void After_a_restart_with_the_clock_hours_on_the_camera_goes_to_the_present()
    {
        var kc = Relaunched(loadUt: 243400, savedEdgeUt: 229000, delay: 0.01, recordFromUt: 243400);

        Assert.True(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Null(kc.Command.ShownTimes[7]);
    }

    [Fact]
    public void After_a_restart_a_saved_state_minutes_old_is_not_replayed_to_the_present()
    {
        var kc = Relaunched(loadUt: 243534, savedEdgeUt: 243401, delay: 0.01, recordFromUt: 0);

        Assert.True(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Null(kc.Command.ShownTimes[7]);
    }

    [Fact]
    public void After_a_restart_a_delayed_camera_starts_a_new_picture_at_the_first_instant_since_the_load()
    {
        var kc = Relaunched(loadUt: 243400, savedEdgeUt: 229000, delay: 30, recordFromUt: 243400);

        var clock = kc.Command.ShownTimes[7];
        if (clock != null) Assert.True(clock.ShownUt >= 243400, "shows " + clock.ShownUt);
    }

    [Fact]
    public void The_saved_state_a_restart_starts_from_is_not_counted_as_a_delay()
    {
        var kc = Relaunched(loadUt: 243400, savedEdgeUt: 229000, delay: 0.01, recordFromUt: 243400);

        Assert.Equal(ShownTimePlanner.HistoryFloorSeconds + ShownTimePlanner.AfterEndSeconds, kc.Command.KeptHistoryS);
    }

    [Fact]
    public void A_delay_longer_than_the_history_floor_is_covered_before_the_record_since_the_load_is_dropped()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var shown = new KerbcastShownTime();
        shown.OnGameLoaded(null, Array.Empty<double>());

        for (var second = 0; second <= ShownTimePlanner.HistoryFloorSeconds; second += 10)
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 - 3600, 10000 + second, 1, second);

        Assert.True(shown.LongestDelay >= 3600, "covers " + shown.LongestDelay);
    }

    /* One camera 30 s behind, streaming the present, that `screens` have on show. */
    private sealed class WatchedFeed
    {
        public const double Delay = 30;
        private readonly RecordingKerbcast _kc = WithCamera();
        private readonly KerbcastAuthority _authority;
        private readonly KerbcastShownTime _shown;
        private double _seconds;

        public int Screens = 1;

        public WatchedFeed()
        {
            _authority = new KerbcastAuthority(() => _kc, _kc.Supports, () => true);
            Govern(_kc, _authority, 0);
            _shown = new KerbcastShownTime(onShow: id => id == 7 && Screens > 0);
            Run(90);
            Assert.Null(_kc.Command.ShownTimes[7]);
        }

        public double Edge => 10000 + _seconds - Delay;
        public ShownTime? Order => _kc.Command.ShownTimes[7];

        /* Ticks through `seconds`, and gives how many restarts were ordered. */
        public int Run(double seconds)
        {
            var restarts = 0;
            for (var tick = 0; tick < seconds * 10; tick++)
            {
                _seconds += 0.1;
                _shown.Tick(_kc, _authority.Tenure, new[] { Craft }, _ => Edge, 10000 + _seconds, 1, _seconds);
                if (Order?.Restart == true) restarts++;
            }
            return restarts;
        }
    }

    [Fact]
    public void The_only_screen_reloading_starts_the_picture_again_one_delay_old()
    {
        var feed = new WatchedFeed();

        feed.Screens = 0;
        Assert.Equal(0, feed.Run(1));
        feed.Screens = 1;
        Assert.Equal(1, feed.Run(0.1));

        Assert.Equal(feed.Edge, feed.Order!.ShownUt, 6);
        Assert.Equal(0, feed.Run(5));
    }

    /* Four minutes behind, past footage is ordered all along rather than the present, and the restart is the same. */
    [Fact]
    public void The_only_screen_reloading_four_minutes_behind_starts_the_picture_again_at_once()
    {
        const double delay = 240;
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var onShow = true;
        var shown = new KerbcastShownTime(onShow: _ => onShow);
        var tick = 0;
        System.Collections.Generic.List<ShownTime> Run(double seconds)
        {
            var restarts = new System.Collections.Generic.List<ShownTime>();
            for (var end = tick + (int)(seconds * 10); tick < end;)
            {
                tick++;
                var second = tick / 10.0;
                shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 10000 + second - delay, 10000 + second, 1, second);
                if (kc.Command.ShownTimes[7] is { Restart: true } order) restarts.Add(order);
            }
            return restarts;
        }
        Run(600);

        onShow = false;
        Assert.Empty(Run(1));
        onShow = true;
        var restart = Assert.Single(Run(5));

        Assert.InRange(restart.ShownUt, 10601 - delay, 10601.2 - delay);
        Assert.InRange(kc.Command.ShownTimes[7]!.ShownUt, 10605.9 - delay, 10606.1 - delay);
    }

    [Fact]
    public void One_of_two_screens_reloading_does_not_pull_the_other_back()
    {
        var feed = new WatchedFeed { Screens = 2 };
        feed.Run(1);

        feed.Screens = 1;
        Assert.Equal(0, feed.Run(1));
        feed.Screens = 2;
        Assert.Equal(0, feed.Run(5));

        Assert.Null(feed.Order);
    }

    [Fact]
    public void A_second_screen_joining_does_not_pull_the_first_back()
    {
        var feed = new WatchedFeed { Screens = 2 };

        Assert.Equal(0, feed.Run(5));

        Assert.Null(feed.Order);
    }

    /* A screen that subscribes again on the same connection is off the list for a moment without having gone. */
    [Fact]
    public void A_screen_missing_for_a_moment_is_not_taken_for_a_reload()
    {
        var feed = new WatchedFeed { Screens = 0 };
        feed.Run(0.1);
        feed.Screens = 1;

        Assert.Equal(0, feed.Run(5));
    }

    /* Kerbcast's own page, or a feed whose subscription comes after its video, has no reload to tell. */
    [Fact]
    public void A_viewer_no_screen_of_ours_accounts_for_is_left_alone_when_the_first_screen_opens()
    {
        var kc = WithCamera();
        var authority = new KerbcastAuthority(() => kc, kc.Supports, () => true);
        Govern(kc, authority, 0);
        var onShow = false;
        var shown = new KerbcastShownTime(onShow: _ => onShow);
        var restarts = 0;
        for (var tick = 1; tick <= 1000; tick++)
        {
            onShow = tick > 900;
            var second = tick / 10.0;
            shown.Tick(kc, authority.Tenure, new[] { Craft }, _ => 9970 + second, 10000 + second, 1, second);
            if (tick > 900 && kc.Command.ShownTimes[7]?.Restart == true) restarts++;
        }

        Assert.Equal(0, restarts);
    }
}
