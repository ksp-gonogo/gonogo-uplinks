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
}
