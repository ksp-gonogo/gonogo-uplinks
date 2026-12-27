using System;
using System.Collections.Generic;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Kerbcast.Api.Testing;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// Kerbal cameras told their shown time as part cameras are, from the list of
/// crew cameras Kerbcast gives, and only on a Kerbcast that has crew stills.
/// </summary>
public class KerbcastCrewStillTests
{
    /* An edge that is moving, one plan a second, is run past by the longest lead there is at 1x. */
    private const double Lead = ShownTimePlanner.LeadCapSeconds;

    private const double Light = 299792458.0;
    private const uint Jeb = 0x80000007;
    private static readonly Guid CraftA = Guid.NewGuid();
    private static readonly Guid CraftB = Guid.NewGuid();

    /// <summary>
    /// Kerbcast, the crew the game has and the edges Gonogo gives. As
    /// Kerbcast's, a kerbal camera names no craft while it is withheld, the
    /// kerbal's craft now while it shows the present, and under a clock the
    /// craft the kerbal was in at the instant shown.
    /// </summary>
    private sealed class Rig
    {
        public readonly RecordingKerbcast Kc = new RecordingKerbcast();
        public readonly Dictionary<Guid, double?> Edges = new Dictionary<Guid, double?>();
        public readonly KerbcastAuthority Authority;
        public readonly KerbcastShownTime Shown;
        public IReadOnlyList<Guid> Loaded = Array.Empty<Guid>();
        private readonly Dictionary<string, CrewPlace> _aboard = new Dictionary<string, CrewPlace>();
        private readonly Dictionary<uint, List<KeyValuePair<double, Guid>>> _seats = new Dictionary<uint, List<KeyValuePair<double, Guid>>>();
        private double _now = 9999;

        public Rig(bool crewStill = true)
        {
            Authority = new KerbcastAuthority(() => Kc, Kc.Supports, () => true);
            Assert.Equal(AuthorityState.Governing, Authority.Tick(0, Light));
            Shown = new KerbcastShownTime(crewStill: () => crewStill, crewAboard: () => _aboard);
        }

        private static string NameOf(uint id) => "Kerbal " + id;

        /// <summary>The kerbal is in the craft from the last tick on, and in no craft in the scene once <paramref name="endUt"/> is given.</summary>
        public void Kerbal(uint id, Guid craft, bool viewers = true, double endUt = double.NaN, bool onEva = false)
        {
            var kept = !double.IsNaN(endUt);
            if (kept || craft == Guid.Empty) _aboard.Remove(NameOf(id));
            else _aboard[NameOf(id)] = new CrewPlace(craft, onEva);
            if (!_seats.TryGetValue(id, out var seats)) _seats[id] = seats = new List<KeyValuePair<double, Guid>>();
            if (craft != Guid.Empty) seats.Add(new KeyValuePair<double, Guid>(seats.Count == 0 ? 0 : _now, craft));
            Kc.Cameras.Add(new CameraView
            {
                FlightId = id, Kind = CameraKind.Kerbal, Name = NameOf(id), HasViewers = viewers, PartEndUt = endUt,
            });
        }

        public void Gone(uint id)
        {
            Kc.Cameras.Remove(id);
            _aboard.Remove(NameOf(id));
        }

        /// <summary>As a new lock tenure leaves it: no camera has an order.</summary>
        public void Withhold(uint id) => _withheld.Add(id);
        private readonly HashSet<uint> _withheld = new HashSet<uint>();

        public Guid ShownCraft(uint id) => Kc.Cameras.Peek(id)!.VesselId;

        public void Tick(double now)
        {
            _now = now;
            NameCrafts(now);
            Shown.Tick(Kc, Authority.Tenure, Loaded,
                id => Guid.TryParse(id, out var craft) && Edges.TryGetValue(craft, out var edge) ? edge : null, now, 1, now);
            _withheld.Clear();
            NameCrafts(now);
        }

        private void NameCrafts(double now)
        {
            foreach (var id in _seats.Keys)
            {
                var view = Kc.Cameras.Peek(id);
                if (view == null) continue;
                view.VesselId = Guid.Empty;
                if (!_withheld.Contains(id) && Kc.Command.ShownTimes.TryGetValue(id, out var clock))
                {
                    var at = clock == null ? now : Math.Min(Math.Min(clock.ShownUt + clock.Rate * (now - clock.AtUt), clock.NotAfterUt), now);
                    foreach (var seat in _seats[id])
                        if (seat.Key <= at) view.VesselId = seat.Value;
                }
                Kc.Cameras.Add(view);
            }
        }

        public bool Told(uint id) => Kc.Command.ShownTimes.ContainsKey(id);
        public ShownTime? Clock(uint id) => Kc.Command.ShownTimes[id];
    }

    /* The camera is withheld, so it names no craft, and nothing of the kerbal has been shown before. */
    [Theory]
    [InlineData(1200.0)]
    [InlineData(60.0)]
    [InlineData(0.0)]
    public void A_withheld_kerbal_camera_that_names_no_craft_is_told_a_time_from_the_craft_the_game_has_the_kerbal_in(double delay)
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - delay;
        Assert.Equal(Guid.Empty, rig.ShownCraft(Jeb));

        rig.Tick(10000);

        Assert.True(rig.Told(Jeb));
        Assert.Equal(delay > 0 ? 10000 - delay : (double?)null, rig.Clock(Jeb)?.ShownUt);
        Assert.Equal(CraftA, rig.ShownCraft(Jeb));
    }

    [Fact]
    public void A_kerbal_whose_craft_docked_into_another_goes_on_with_the_craft_it_became()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;
        rig.Edges[CraftB] = 10000 - 1200;
        rig.Tick(10000);

        rig.Kerbal(Jeb, CraftB);
        for (var second = 1; second <= 2000; second++)
        {
            rig.Edges[CraftA] = Math.Min(10000 + second - 1200, 10000);
            rig.Edges[CraftB] = 10000 + second - 1200;
            rig.Tick(10000 + second);
        }

        Assert.Equal(12000 - 1200 + Lead, rig.Clock(Jeb)!.NotAfterUt);
    }

    /* A suit's own antenna may never reach home, or reach it and lose it again while the craft beside it is still heard. */
    [Theory]
    [InlineData(null)]
    [InlineData(10050.0)]
    public void A_kerbal_on_EVA_goes_on_at_the_delay_of_the_craft_they_left_while_that_is_the_newer(double? suitLastHeardUt)
    {
        var rig = new Rig { Loaded = new[] { CraftA, CraftB } };
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 600;
        rig.Tick(10000);

        rig.Kerbal(Jeb, CraftB, onEva: true);
        for (var second = 1; second <= 1500; second++)
        {
            rig.Edges[CraftA] = 10000 + second - 600;
            if (second > 600) rig.Edges[CraftB] = suitLastHeardUt is { } last ? Math.Min(10000 + second - 600, last) : null;
            rig.Tick(10000 + second);
            Assert.Equal(10000 + second - 600 + Lead, rig.Clock(Jeb)!.NotAfterUt);
            Assert.False(rig.Clock(Jeb)!.Restart);
        }
    }

    [Fact]
    public void A_kerbal_already_on_EVA_whose_suit_was_never_heard_takes_the_delay_of_the_loaded_craft_beside_them()
    {
        var rig = new Rig { Loaded = new[] { CraftB, CraftA } };
        rig.Kerbal(Jeb, CraftB, onEva: true);
        rig.Edges[CraftA] = 10000 - 600;

        rig.Tick(10000);

        Assert.Equal(10000 - 600, rig.Clock(Jeb)!.ShownUt);
    }

    [Fact]
    public void A_kerbal_aboard_a_craft_never_heard_from_is_not_shown_at_the_delay_of_a_craft_beside_it()
    {
        var rig = new Rig { Loaded = new[] { CraftB, CraftA } };
        rig.Kerbal(Jeb, CraftB);
        rig.Edges[CraftA] = 10000 - 600;

        rig.Tick(10000);

        Assert.False(rig.Told(Jeb));
    }

    [Fact]
    public void A_kerbal_in_an_undocked_craft_never_heard_from_is_not_shown_past_the_undocking()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 600;
        rig.Tick(10000);

        rig.Kerbal(Jeb, CraftB);
        for (var second = 1; second <= 1500; second++)
        {
            rig.Edges[CraftA] = 10000 + second - 600;
            rig.Tick(10000 + second);
        }

        Assert.InRange(rig.Clock(Jeb)!.NotAfterUt, 10000, 10005 + Lead);
    }

    /* Out on EVA and back in, then left behind by a craft switch, all within one delay. */
    [Fact]
    public void A_kept_kerbal_who_had_been_outside_and_back_is_shown_to_the_end()
    {
        var rig = new Rig();
        var eva = Guid.NewGuid();
        rig.Kerbal(Jeb, CraftA);
        for (var second = 0; second <= 1500; second++)
        {
            if (second == 100) rig.Kerbal(Jeb, eva, onEva: true);
            if (second == 200) rig.Kerbal(Jeb, CraftA);
            if (second == 300) rig.Kerbal(Jeb, Guid.Empty, endUt: 10299);
            rig.Edges[CraftA] = 10000 + second - 600;
            if (second >= 700) rig.Edges[eva] = Math.Min(10000 + second - 600, 10199);
            rig.Tick(10000 + second);
        }

        Assert.True(rig.Clock(Jeb)!.NotAfterUt >= 10299);
    }

    [Fact]
    public void A_kerbal_withheld_again_by_a_new_scene_is_told_its_time_at_once()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;
        rig.Tick(10000);

        rig.Withhold(Jeb);
        rig.Edges[CraftA] = 10001 - 1200;
        rig.Tick(10001);

        Assert.Equal(10001 - 1200, rig.Clock(Jeb)!.ShownUt);
    }

    [Fact]
    public void A_kerbal_camera_beyond_the_reach_is_told_the_delayed_instant()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;

        rig.Tick(10000);

        Assert.Equal(10000 - 1200, rig.Clock(Jeb)!.ShownUt);
        Assert.Equal(10000 - 1200, rig.Clock(Jeb)!.NotAfterUt);
        Assert.True(rig.Clock(Jeb)!.Restart);
    }

    [Fact]
    public void Without_crew_stills_the_list_is_never_read_and_no_kerbal_camera_is_told_a_time()
    {
        var rig = new Rig(crewStill: false);
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;

        rig.Tick(10000);

        Assert.DoesNotContain("CrewCameras", rig.Kc.Calls);
        Assert.False(rig.Told(Jeb));
    }

    [Fact]
    public void With_next_to_no_delay_a_kerbal_camera_is_told_to_show_the_present_on_the_first_tick()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 0.01;

        rig.Tick(10000);

        Assert.True(rig.Told(Jeb));
        Assert.Null(rig.Clock(Jeb));
    }

    [Fact]
    public void A_new_viewer_within_the_reach_starts_on_the_still_and_reaches_the_present()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 60;
        rig.Tick(10000);
        Assert.Equal(10000 - 60, rig.Clock(Jeb)!.ShownUt);

        for (var second = 1; second <= 125; second++)
        {
            rig.Edges[CraftA] = 10000 + second - 60;
            rig.Tick(10000 + second);
        }

        Assert.Null(rig.Clock(Jeb));
    }

    [Fact]
    public void Reasons_that_change_beyond_the_reach_never_bring_the_present()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        var reasons = new[]
        {
            UndrawnReason.None, UndrawnReason.NotSeated, UndrawnReason.None, UndrawnReason.NoStill, UndrawnReason.NoRecord,
            UndrawnReason.None, UndrawnReason.NoLightSpeed, UndrawnReason.NotSeated,
        };

        for (var second = 0; second < reasons.Length; second++)
        {
            var reason = reasons[second];
            rig.Kc.Command.DrawableJudge = (_, _) => reason;
            rig.Edges[CraftA] = 10000 + second - 1200;
            rig.Tick(10000 + second);
            Assert.Equal(10000 + second - 1200, rig.Clock(Jeb)!.ShownUt);
        }
    }

    [Fact]
    public void A_craft_switch_shows_the_new_crafts_crew_one_delay_old_at_once()
    {
        const uint val = 0x80000009;
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;
        rig.Edges[CraftB] = 10001 - 900;
        rig.Tick(10000);

        rig.Gone(Jeb);
        rig.Kerbal(val, CraftB);
        rig.Tick(10001);

        Assert.Equal(10001 - 900, rig.Clock(val)!.ShownUt);
        Assert.True(rig.Clock(val)!.Restart);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_kept_kerbal_in_no_craft_goes_on_at_the_delay_of_the_craft_it_was_in(bool craftGoesOn)
    {
        const uint val = 0x80000009;
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Kerbal(val, CraftB);
        rig.Edges[CraftA] = 10000 - 1200;
        rig.Edges[CraftB] = 10000 - 600;
        rig.Tick(10000);

        rig.Kerbal(Jeb, Guid.Empty, endUt: 10000.5);
        rig.Kerbal(val, Guid.Empty, endUt: 10000.5);
        for (var second = 1; second <= 1300; second++)
        {
            rig.Edges[CraftA] = craftGoesOn ? 10000 + second - 1200 : null;
            rig.Edges[CraftB] = craftGoesOn ? 10000 + second - 600 : null;
            rig.Tick(10000 + second);
        }

        Assert.Equal(11300 - 1200, rig.Clock(Jeb)!.NotAfterUt);
        Assert.Equal(11300 - 600, rig.Clock(val)!.NotAfterUt);
    }

    [Fact]
    public void Kept_kerbals_in_no_craft_after_a_load_each_take_their_own_saved_delay()
    {
        const uint val = 0x80000009;
        var rig = new Rig();
        rig.Shown.OnGameLoaded(null, Array.Empty<double>(), new Dictionary<uint, CameraDelay>
        {
            [Jeb] = new CameraDelay(1200, 9990),
            [val] = new CameraDelay(600, 9990),
        });
        rig.Kerbal(Jeb, Guid.Empty, endUt: 9000);
        rig.Kerbal(val, Guid.Empty, endUt: 9000);

        rig.Tick(10000);

        Assert.Equal(10000 - 1200, rig.Clock(Jeb)!.NotAfterUt);
        Assert.Equal(10000 - 600, rig.Clock(val)!.NotAfterUt);
    }

    /* A kerbal who goes on EVA is a craft of their own, not heard from until one delay later. */
    [Fact]
    public void A_kerbal_going_on_EVA_beyond_the_reach_goes_on_at_the_delay_of_the_craft_they_left()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 10000 - 1200;
        rig.Tick(10000);

        rig.Kerbal(Jeb, CraftB, onEva: true);
        for (var second = 1; second <= 1300; second++)
        {
            rig.Edges[CraftA] = 10000 + second - 1200;
            if (second > 1200) rig.Edges[CraftB] = 10000 + second - 1200;
            rig.Tick(10000 + second);
            Assert.Equal(10000 + second - 1200 + Lead, rig.Clock(Jeb)!.NotAfterUt);
            Assert.False(rig.Clock(Jeb)!.Restart);
        }
    }

    [Fact]
    public void A_watched_kerbal_going_on_EVA_within_the_reach_keeps_its_video()
    {
        var rig = new Rig();
        rig.Kc.Command.DrawableJudge = (_, _) => UndrawnReason.NoStill;
        rig.Kerbal(Jeb, CraftA);
        foreach (var now in new[] { 9940, 10000 })
        {
            rig.Edges[CraftA] = now - 60;
            rig.Tick(now);
            Assert.Null(rig.Clock(Jeb));
        }

        rig.Kc.Command.DrawableJudge = (_, _) => UndrawnReason.None;
        rig.Kerbal(Jeb, CraftB, onEva: true);
        for (var second = 1; second <= 70; second++)
        {
            rig.Edges[CraftA] = 10000 + second - 60;
            if (second > 60) rig.Edges[CraftB] = 10000 + second - 60;
            rig.Tick(10000 + second);
            Assert.Null(rig.Clock(Jeb));
        }
    }

    [Fact]
    public void A_kerbal_first_seen_in_a_craft_never_heard_from_is_told_nothing_and_stays_withheld()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);

        rig.Tick(10000);

        Assert.False(rig.Told(Jeb));
    }

    [Fact]
    public void After_a_load_no_kerbal_camera_is_told_a_time_until_something_has_arrived()
    {
        var rig = new Rig();
        rig.Shown.OnGameLoaded(null, Array.Empty<double>());
        rig.Kerbal(Jeb, CraftA);
        rig.Edges[CraftA] = 9400;
        for (var second = 0; second <= 60; second++)
        {
            rig.Tick(10000 + second);
            Assert.False(rig.Told(Jeb));
        }

        rig.Edges[CraftA] = 10001;
        rig.Tick(10061);

        Assert.Equal(10001, rig.Clock(Jeb)!.ShownUt);
    }

    /* The first portrait was taken 30 seconds after the instant shown first. */
    [Theory]
    [InlineData(600.0)]
    [InlineData(60.0)]
    public void After_a_load_a_face_with_no_portrait_yet_gets_its_picture_once_the_first_is_due(double delay)
    {
        var rig = new Rig();
        rig.Shown.OnGameLoaded(null, Array.Empty<double>());
        rig.Kerbal(Jeb, CraftA);
        var firstPortrait = 10000 - delay + 30;
        rig.Kc.Command.DrawableJudge = (_, ut) => ut < firstPortrait ? UndrawnReason.NoStill : UndrawnReason.None;

        for (var second = 0; second < 30; second++)
        {
            rig.Edges[CraftA] = 10000 + second - delay;
            rig.Tick(10000 + second);
            Assert.False(rig.Told(Jeb));
        }

        rig.Edges[CraftA] = firstPortrait;
        rig.Tick(10030);
        Assert.Equal(firstPortrait, rig.Clock(Jeb)!.ShownUt);
    }

    [Fact]
    public void Beyond_the_reach_the_time_told_moves_on_through_the_instants_with_no_portrait()
    {
        var rig = new Rig();
        rig.Kerbal(Jeb, CraftA);
        rig.Kc.Command.DrawableJudge = (_, ut) => ut < 8830 ? UndrawnReason.NoStill : UndrawnReason.None;

        for (var second = 0; second <= 40; second++)
        {
            rig.Edges[CraftA] = 8800 + second;
            rig.Tick(10000 + second);
            Assert.Equal(8800 + second, rig.Clock(Jeb)!.ShownUt);
            Assert.Equal(second == 0, rig.Clock(Jeb)!.Restart);
        }
    }
}
