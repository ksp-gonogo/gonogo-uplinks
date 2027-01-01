using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// The instant a camera network is told to draw, against a Kerbcast that puts a
/// member on air by the instant drawn and not by the present, as API 1.8 does, and
/// chooses it afresh when the picture is started again.
/// </summary>
public class KerbcastNetworkTimeTests
{
    private const uint Network = 7;
    private const string Near = "vessel:1";
    private const string Far = "vessel:2";
    private const string Station = "Duna Base";
    private const double NearDelay = 4.0;
    private const double FarDelay = 40.0;

    private readonly TruthfulKerbcast _kc = new TruthfulKerbcast();
    private KerbcastNetworkTime _time;
    private readonly Dictionary<string, double?> _delays = new() { [Near] = NearDelay, [Far] = FarDelay, [Station] = null };
    private readonly CommandFeed _feed = new CommandFeed { FlightId = Network, SiteKey = Near, SiteKind = SiteKind.Vessel, Network = true };

    /* Which member Kerbcast has on air for each instant. */
    private Func<double, string> _onAir = _ => Near;
    private bool _watched = true;
    private double _warp = 1.0;
    private double _tick = 0.25;
    private double _real;
    private readonly List<(double Now, double Shown, string OnAir, double? Delay)> _drawn = new();

    public KerbcastNetworkTimeTests()
    {
        _kc.Command.AddFeed(_feed);
        _kc.Command.TakeLock(KerbcastAuthority.Owner, LockOptions.None);
        _time = new KerbcastNetworkTime(_ => _watched);
    }

    private double ShownNow(double now)
    {
        if (!_kc.Command.CommandClocks.TryGetValue(Network, out var clock) || clock == null)
        {
            return now;
        }
        return Math.Min(Math.Min(now, clock.NotAfterUt), clock.ShownUt + clock.Rate * (now - clock.AtUt));
    }

    private void Run(double from, double to, int tenure = 1)
    {
        for (var now = from; now <= to; now += _tick * _warp, _real += _tick)
        {
            _kc.Command.NowUt = now;
            _feed.SiteKey = OnAirFor(ShownNow(now));
            if (_feed.Network) _feed.SiteKind = _feed.SiteKey == Station ? SiteKind.Station : SiteKind.Vessel;
            if (!_deleted.Contains(Network) || _kc.Command.Feeds().Any()) _kc.Command.AddFeed(_feed);
            _time.Tick(_kc, tenure, site => _delays.TryGetValue(site, out var d) ? d : null, now, _warp, _real);
            var shown = ShownNow(now);
            var onAir = OnAirFor(shown);
            _drawn.Add((now, shown, onAir, _delays[onAir]));
        }
    }

    /* As Kerbcast chooses: the member a clock names, until the instant shown reaches the time named or that member can not see the craft, and the usual one otherwise. */
    private string OnAirFor(double shown)
    {
        var clock = _kc.Command.CommandClocks.TryGetValue(Network, out var told) ? told : null;
        if (clock?.Restart == true && !ReferenceEquals(clock, _siteFrom))
        {
            _siteFrom = clock;
            _siteOver = false;
        }
        if (_kc.Command.SiteOf(clock) is not { } site || _siteOver || shown >= site.UntilUt || !_sees(site.Key, shown))
        {
            _siteOver = true;
            return _onAir(shown);
        }
        return site.Key;
    }

    private ShownTime? _siteFrom;
    private bool _siteOver;
    private Func<string, double, bool> _sees = (_, _) => true;
    private readonly HashSet<uint> _deleted = new();

    private double Lag => _drawn[^1].Now - _drawn[^1].Shown;

    private static void About(double expected, double actual) => Assert.InRange(actual, expected, expected + 0.5);

    /* Nothing drawn has yet to arrive, once a tick has had the chance to step back from a member just seen on air. */
    private void NothingIsEarlyForLongerThanATick()
    {
        for (var i = 1; i < _drawn.Count; i++)
        {
            var (now, shown, onAir, delay) = _drawn[i];
            if (_drawn[i - 1].OnAir == onAir) Assert.True(now - shown >= delay - 1e-6, $"at {now} drew {shown} from {onAir}");
        }
    }

    [Fact]
    public void A_network_is_drawn_one_delay_old_from_the_first_tick()
    {
        Run(1000, 1010);

        Assert.All(_drawn, d => About(NearDelay, d.Now - d.Shown));
        Assert.Single(_kc.Command.Restarts);
    }

    [Fact]
    public void A_cut_to_a_farther_member_stands_on_the_last_moment_of_the_nearer_until_it_is_in_and_shows_nothing_twice()
    {
        const double cut = 1100;
        _onAir = ut => ut < cut ? Near : Far;

        Run(1000, 1300);

        Assert.Single(_kc.Command.Restarts);
        Assert.All(_drawn.Zip(_drawn.Skip(1)), p => Assert.True(p.Second.Shown >= p.First.Shown));
        var standing = _drawn.Where(d => d.Now > cut + NearDelay + 1 && d.Now < cut + FarDelay - 1).ToList();
        Assert.Single(standing.Select(d => d.Shown).Distinct());
        Assert.InRange(standing[0].Shown, cut, cut + 0.5);
        Assert.All(_drawn.Where(d => d.Now > cut + FarDelay + 1), d => About(FarDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_network_opened_on_the_moment_its_member_changed_steps_back_at_once_as_nothing_has_been_shown()
    {
        /* The near one is on air at the present and the far one is chosen for the earlier instant. */
        var chosen = false;
        _onAir = _ => chosen ? Far : Near;
        Run(1000, 1000);
        chosen = true;

        Run(1000.25, 1030);

        Assert.Equal(2, _kc.Command.Restarts.Count);
        Assert.All(_drawn.Skip(2), d => About(FarDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_screen_that_opens_a_network_another_already_shows_changes_nothing_of_its_clock()
    {
        Run(1000, 1100);
        var clock = _kc.Command.CommandClocks[Network]!;
        var behind = Lag;

        /* The mod is told only whether anybody watches, so the second screen takes up the frames of the first. */
        Run(1100.25, 1200);

        Assert.Single(_kc.Command.Restarts);
        Assert.Equal(behind, Lag, 3);
        Assert.Equal(clock.Rate, _kc.Command.CommandClocks[Network]!.Rate);
        Assert.All(_drawn, d => About(NearDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_network_closed_and_opened_again_after_a_cut_to_a_farther_member_is_one_delay_old_at_once()
    {
        _onAir = ut => ut < 1050 ? Near : Far;
        Run(1000, 1020);
        _watched = false;
        Run(1020.25, 1100);
        Assert.Equal(0.0, Lag);
        Assert.Equal(0.0, _time.BehindSeconds(Network));
        _watched = true;

        Run(1100.25, 1130);

        Assert.All(_drawn.Where(d => d.Now > 1100.25), d => About(FarDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_path_that_grows_by_more_than_a_step_stands_the_clock_until_its_light_is_in()
    {
        Run(1000, 1050);
        _delays[Near] = 20.0;

        Run(1050.25, 1100);

        Assert.Single(_kc.Command.Restarts);
        About(20.0, Lag);
        Assert.All(_drawn.Zip(_drawn.Skip(1)), p => Assert.True(p.Second.Shown >= p.First.Shown));
    }

    [Fact]
    public void A_cut_to_a_nearer_member_steps_forward_once_and_skips_nothing_twice()
    {
        const double cut = 1100;
        _onAir = ut => ut < cut ? Far : Near;

        Run(1000, 1300);

        var forward = _kc.Command.Restarts.Single(r => r.AtUt > 1000);
        Assert.InRange(forward.AtUt, cut + FarDelay, cut + FarDelay + KerbcastNetworkTime.SettleSeconds + 1);
        About(NearDelay, Lag);
        Assert.All(_drawn.Zip(_drawn.Skip(1)), p => Assert.True(p.Second.Shown > p.First.Shown));
        NothingIsEarlyForLongerThanATick();
    }

    [Theory]
    [InlineData(1.0)]
    [InlineData(4.0)]
    [InlineData(50.0)]
    public void Members_taking_turns_start_the_picture_at_most_once_for_each_cut_and_show_nothing_twice(double warp)
    {
        _warp = warp;
        _onAir = ut => ((int)Math.Floor(ut / 600.0)) % 2 == 0 ? Near : Far;

        Run(1300, 1200 + 6 * 600);

        /* Under warp a tick may carry the clock well past the end of a wait, and it then steps forward once. */
        Assert.InRange(_kc.Command.Restarts.Count, 1, 7);
        Assert.All(_drawn.Zip(_drawn.Skip(1)), p => Assert.True(p.Second.Shown >= p.First.Shown));
    }

    [Fact]
    public void A_member_whose_delay_is_no_longer_known_leaves_the_clock_running_at_the_delay_it_had()
    {
        Run(1000, 1050);
        _delays[Near] = null;

        Run(1050.25, 1100);

        About(NearDelay, Lag);
        Assert.Single(_kc.Command.Restarts);
    }

    [Fact]
    public void A_member_with_no_delay_known_is_left_at_the_present_for_the_browser_to_hold()
    {
        _delays[Near] = null;

        Run(1000, 1010);

        Assert.Empty(_kc.Command.Restarts);
        Assert.Equal(0.0, Lag);
        Assert.Equal(0.0, _time.BehindSeconds(Network));
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(0.9)]
    public void A_ground_station_next_to_home_is_drawn_at_the_present(double delay)
    {
        _delays[Near] = delay;

        Run(1000, 1010);

        Assert.Empty(_kc.Command.Restarts);
        Assert.Equal(0.0, Lag);
    }

    [Fact]
    public void A_cut_from_a_far_craft_to_a_station_at_home_goes_to_the_present()
    {
        _delays[Near] = 0.0;
        _onAir = ut => ut < 1100 ? Far : Near;

        Run(1000, 1300);

        Assert.Equal(0.0, Lag);
        Assert.Null(_kc.Command.CommandClocks[Network]);
        NothingIsEarlyForLongerThanATick();
    }

    [Fact]
    public void A_cut_to_a_station_whose_delay_is_not_known_goes_to_the_present()
    {
        _onAir = ut => ut < 1100 ? Far : Station;

        Run(1000, 1300);

        Assert.Equal(0.0, Lag);
    }

    [Fact]
    public void A_command_camera_on_the_ground_that_is_no_network_is_told_nothing()
    {
        _feed.Network = false;
        _feed.SiteKind = SiteKind.Station;

        Run(1000, 1010);

        Assert.Empty(_kc.Command.CommandClocks);
    }

    [Fact]
    public void A_camera_nobody_watches_is_told_nothing_and_is_one_delay_old_again_when_somebody_does()
    {
        _watched = false;
        Run(1000, 1010);
        Assert.Empty(_kc.Command.CommandClocks);

        _watched = true;
        Run(1010.25, 1010.25);

        About(NearDelay, Lag);
    }

    [Theory]
    [InlineData(1.0)]
    [InlineData(100.0)]
    [InlineData(10000.0)]
    public void A_delay_that_drifts_is_followed_without_starting_again_or_drawing_too_early(double warp)
    {
        _warp = warp;
        for (var i = 0; i < 200; i++)
        {
            _delays[Near] = Math.Ceiling((NearDelay + 0.004 * i) * 10.0) / 10.0;
            Run(1000 + i * warp * _tick, 1000 + i * warp * _tick);
        }
        NothingIsEarlyForLongerThanATick();
        Assert.Single(_kc.Command.Restarts);
        for (var i = 200; i < 400; i++)
        {
            _delays[Near] = Math.Ceiling((NearDelay + 0.004 * (400 - i)) * 10.0) / 10.0;
            Run(1000 + i * warp * _tick, 1000 + i * warp * _tick);
        }
        NothingIsEarlyForLongerThanATick();
        Assert.Single(_kc.Command.Restarts);
        Assert.InRange(Lag, NearDelay, NearDelay + 1.0);
    }

    [Fact]
    public void An_instant_kerbcast_has_no_record_of_leaves_the_present_until_it_has()
    {
        _kc.Command.CommandDrawable = ut => ut >= 1000;

        Run(1000, 1003);
        Assert.Empty(_kc.Command.Restarts);
        Assert.Equal(0.0, Lag);

        Run(1003.25, 1006);
        Assert.Single(_kc.Command.Restarts);
        About(NearDelay, Lag);
    }

    [Fact]
    public void A_record_lost_under_the_picture_goes_back_to_the_present_and_a_gap_of_a_moment_does_not()
    {
        Run(1000, 1050);
        _kc.Command.CommandDrawable = ut => ut is < 1050 or > 1051;
        Run(1050.25, 1070);
        Assert.Single(_kc.Command.Restarts);
        About(NearDelay, Lag);

        _kc.Command.CommandDrawable = _ => false;
        Run(1070.25, 1075);

        Assert.Equal(0.0, Lag);
    }

    [Fact]
    public void A_new_lock_tenure_and_a_game_gone_back_each_start_the_picture_again()
    {
        Run(1000, 1050);
        Run(1050.25, 1060, tenure: 2);
        Assert.Equal(2, _kc.Command.Restarts.Count);

        Run(900, 910, tenure: 2);

        Assert.Equal(3, _kc.Command.Restarts.Count);
        About(NearDelay, Lag);
    }

    [Fact]
    public void What_kerbcast_says_is_never_dated_older_than_it_is()
    {
        _onAir = ut => ut < 1100 ? Near : Far;
        for (var now = 1000.0; now <= 1300.0; now += 0.25)
        {
            var before = Lagged(now);
            Run(now, now);
            Assert.True(_time.BehindSeconds(Network) <= Lag + 1e-6);
            /* The state Kerbcast gives for a moment after a start is still that of the instant before it. */
            Assert.True(Math.Abs(before - Lag) < 1.0 || _time.BehindSeconds(Network) <= before + 1e-6);
        }
        Assert.InRange(_time.BehindSeconds(Network), FarDelay, FarDelay + 0.5);
    }

    /* A Kerbcast whose clocks can name the member to start from. */
    private void TakesASite() => _time = new KerbcastNetworkTime(_ => _watched, null, (shown, site, untilUt) => _kc.Command.SetSite((ShownTime)shown, site, untilUt), _deleted.Contains);

    [Fact]
    public void A_cut_to_a_farther_member_shows_its_view_one_delay_old_at_once_where_a_clock_can_name_it()
    {
        TakesASite();
        const double cut = 1100;
        _onAir = ut => ut < cut ? Near : Far;

        Run(1000, 1300);

        Assert.Equal(2, _kc.Command.Restarts.Count);
        var after = _drawn.SkipWhile(d => d.OnAir == Near).Skip(1).ToList();
        Assert.All(after, d => Assert.Equal(Far, d.OnAir));
        Assert.All(after, d => About(FarDelay, d.Now - d.Shown));
        Assert.InRange(after[0].Now, cut + NearDelay, cut + NearDelay + 1);
    }

    [Fact]
    public void The_farther_member_is_named_with_every_clock_and_only_until_the_picture_is_past_the_cut()
    {
        TakesASite();
        const double cut = 1100;
        _onAir = ut => ut < cut ? Near : Far;
        Run(1000, 1105);

        var asked = _kc.Command.SiteOf(_kc.Command.CommandClocks[Network]);
        Assert.Equal(Far, asked?.Key);
        Assert.InRange(asked!.Value.UntilUt, cut, cut + 1);
        Run(1105.25, 1130);
        Assert.Equal(asked, _kc.Command.SiteOf(_kc.Command.CommandClocks[Network]));
        Assert.False(_kc.Command.CommandClocks[Network]!.Restart);

        Run(1130.25, 1150);
        Assert.Null(_kc.Command.SiteOf(_kc.Command.CommandClocks[Network]));
    }

    [Fact]
    public void A_farther_member_that_could_not_see_the_craft_before_the_cut_repeats_no_more_than_a_moment_of_the_nearer()
    {
        TakesASite();
        const double cut = 1100;
        _onAir = ut => ut < cut ? Near : Far;
        _sees = (site, ut) => site == Near || ut >= cut;

        Run(1000, 1300);

        var again = _drawn.Where(d => d.Now > cut + NearDelay + 1 && d.OnAir == Near).ToList();
        Assert.InRange(again.Count, 0, 6);
        Assert.InRange(_kc.Command.Restarts.Count, 1, 3);
        Assert.All(_drawn.Where(d => d.Now > cut + FarDelay + 2), d => About(FarDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_path_that_grows_by_more_than_a_step_repeats_nothing_where_a_clock_can_name_a_member()
    {
        TakesASite();
        Run(1000, 1050);
        _delays[Near] = 20.0;

        Run(1050.25, 1100);

        Assert.Single(_kc.Command.Restarts);
        Assert.All(_drawn.Zip(_drawn.Skip(1)), p => Assert.True(p.Second.Shown >= p.First.Shown));
    }

    [Fact]
    public void A_network_opened_soon_after_a_cut_starts_from_the_member_on_air_now()
    {
        TakesASite();
        _watched = false;
        _onAir = ut => ut < 1090 ? Near : Far;
        Run(1000, 1100);
        _watched = true;

        Run(1100.25, 1160);

        Assert.Single(_kc.Command.Restarts);
        Assert.All(_drawn.Where(d => d.Now > 1100), d => Assert.Equal(Far, d.OnAir));
        Assert.All(_drawn.Where(d => d.Now > 1100), d => About(FarDelay, d.Now - d.Shown));
    }

    [Fact]
    public void A_camera_on_a_craft_that_is_no_network_is_named_no_member()
    {
        TakesASite();
        _feed.Network = false;

        Run(1000, 1010);

        Assert.Null(_kc.Command.SiteOf(_kc.Command.CommandClocks[Network]));
    }

    [Theory]
    [InlineData("watched")]
    [InlineData("nobody watches")]
    [InlineData("no record")]
    [InlineData("delay not known")]
    [InlineData("cut to home")]
    [InlineData("cut to a nearer member")]
    public void A_deleted_network_plays_on_to_its_deletion_and_its_clock_is_never_taken_away(string then)
    {
        TakesASite();
        _feed.Saved = true;
        _onAir = _ => Far;
        Run(1000, 1100);
        _kc.Command.DeleteNetwork(Network);
        _deleted.Add(Network);
        switch (then)
        {
            case "nobody watches": _watched = false; break;
            case "no record": _kc.Command.CommandDrawable = _ => false; break;
            case "delay not known": _delays[Far] = null; break;
            case "cut to home": _onAir = ut => ut < 1070 ? Far : Station; _delays[Station] = 0.0; break;
            case "cut to a nearer member": _onAir = ut => ut < 1070 ? Far : Near; break;
        }

        for (var now = 1100.25; now < 1100 + FarDelay; now += 0.25)
        {
            Run(now, now);
            Assert.Single(_kc.Command.Feeds());
            Assert.NotNull(_kc.Command.CommandClocks[Network]);
            Assert.True(Lag >= FarDelay - 1e-6, $"at {now} showed {Lag} s ago");
        }
        Assert.Single(_kc.Command.Restarts);

        _kc.Command.NowUt = 1100 + FarDelay + 2;
        Assert.Empty(_kc.Command.Feeds());
    }

    [Fact]
    public void A_deleted_network_at_the_present_is_told_nothing()
    {
        _delays[Near] = null;
        TakesASite();
        Run(1000, 1010);
        _deleted.Add(Network);
        _delays[Near] = NearDelay;

        Run(1010.25, 1020);

        Assert.Empty(_kc.Command.Restarts);
    }

    private double Lagged(double now) => now - ShownNow(now);
}
