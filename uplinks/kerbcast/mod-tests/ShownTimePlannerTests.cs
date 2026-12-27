using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Xunit;

namespace GonogoKerbcastUplink.Tests
{
    public sealed class ShownTimePlannerTests
    {
        private const string Craft = "craft-a";
        private const double Reach = ShownTimePlanner.DefaultReachRealSeconds;

        private static PlannedCamera Cam(uint id = 7, bool viewers = true, double partEnd = double.NaN,
            string craft = Craft) =>
            new PlannedCamera(id, craft, viewers, partEnd);

        private static ShownTimeOrder One(ShownTimePlanner planner, double now, double? edge,
            PlannedCamera? cam = null, double warp = 1, bool drawable = true) =>
            planner.Plan(new[] { cam ?? Cam() }, _ => edge, now, warp, (_, _) => drawable).Single();

        /* A planner whose camera is already streaming the present with a viewer. */
        private static ShownTimePlanner Live(double now, double delay)
        {
            var planner = new ShownTimePlanner();
            One(planner, now - delay, now - 2 * delay, drawable: false);
            One(planner, now, now - delay, drawable: false);
            Assert.Equal(ShownMode.Live, planner.ModeOf(7));
            return planner;
        }

        [Fact]
        public void The_delay_a_craft_is_drawn_at_is_said_once_there_is_something_to_draw()
        {
            var planner = new ShownTimePlanner();
            Assert.Null(planner.DelayOf(Craft));

            One(planner, now: 5000, edge: 5000 - 240);
            Assert.Equal(240.0, planner.DelayOf(Craft));

            planner.Plan(new[] { Cam() }, _ => null, 5001, 1, (_, _) => true);
            Assert.Null(planner.DelayOf(Craft));
        }

        [Fact]
        public void No_delay_is_said_for_a_craft_the_record_has_not_reached()
        {
            var planner = new ShownTimePlanner();

            planner.Plan(new[] { Cam() }, _ => 4760.0, 5000, 1, (_, _) => false, (_, _) => true);

            Assert.Null(planner.DelayOf(Craft));
        }

        [Fact]
        public void No_delay_is_said_after_a_load_until_the_craft_is_heard_from_again()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 5000 - 240);

            planner.Forget();
            planner.OnLoaded(null, new double[0]);
            planner.Plan(new[] { Cam() }, _ => 2760.0, 3000, 1, (_, _) => true);

            Assert.Null(planner.DelayOf(Craft));
        }

        [Fact]
        public void A_delay_within_the_reach_streams_the_present_once_the_camera_has_a_hold()
        {
            var planner = Live(now: 1000, delay: 30);

            Assert.True(One(planner, now: 1001, edge: 971).Present);
        }

        [Fact]
        public void A_delay_beyond_the_reach_is_drawn_at_the_edge_and_never_past_it()
        {
            var order = One(new ShownTimePlanner(), now: 5000, edge: 5000 - 1200);

            Assert.False(order.Present);
            Assert.Equal(3800, order.ShownUt);
            Assert.Equal(3800, order.NotAfterUt);
            Assert.Equal(5000, order.AtUt);
            Assert.Equal(1.0, order.Rate);
        }

        [Fact]
        public void The_reach_is_compared_in_real_seconds_at_the_current_warp()
        {
            var planner = Live(now: 1000, delay: 100);

            // 100 game seconds at 2x warp is 50 real seconds; at 0.2x it is 500.
            Assert.True(One(planner, now: 1001, edge: 901, warp: 2).Present);
            Assert.False(One(planner, now: 1002, edge: 902, warp: 0.2).Present);
        }

        [Fact]
        public void The_reach_moves_a_camera_to_the_record_past_200_s_and_back_below_about_133_s()
        {
            Assert.Equal(200.0, Reach);
            var planner = Live(now: 1000, delay: 30);

            Assert.True(One(planner, now: 1001, edge: 1001 - 199).Present);
            Assert.False(One(planner, now: 1002, edge: 1002 - 201).Present);
            Assert.Equal(ShownMode.Past, planner.ModeOf(7));

            One(planner, now: 1003, edge: 1003 - 135);
            Assert.Equal(ShownMode.Past, planner.ModeOf(7));
            One(planner, now: 1004, edge: 1004 - 131);
            Assert.Equal(ShownMode.Easing, planner.ModeOf(7));
        }

        [Fact]
        public void Moving_from_the_present_to_the_record_restarts_the_picture()
        {
            var planner = Live(now: 1000, delay: 30);

            var order = One(planner, now: 1001, edge: 1001 - 1200);

            Assert.True(order.Restart);
            Assert.Equal(1001 - 1200, order.ShownUt);
        }

        [Fact]
        public void Going_back_to_the_present_waits_for_two_thirds_of_the_reach_and_then_eases()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 10000, edge: 10000 - (Reach + 50));

            var stillPast = One(planner, now: 10001, edge: 10001 - (Reach * 0.7));
            Assert.Equal(ShownMode.Past, planner.ModeOf(7));
            var easing = One(planner, now: 10002, edge: 10002 - (Reach * 0.6));

            Assert.False(stillPast.Present);
            Assert.False(easing.Present);
            Assert.Equal(ShownTimePlanner.EaseRate, easing.Rate);
            Assert.True(double.IsPositiveInfinity(easing.NotAfterUt));
            Assert.False(easing.Restart);
        }

        [Fact]
        public void Easing_reaches_the_present_and_then_sends_the_present()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 10000, edge: 10000 - (Reach + 50));
            One(planner, now: 10001, edge: 10001 - 100);
            Assert.Equal(ShownMode.Easing, planner.ModeOf(7));

            // Reach + 50 game seconds behind the present, catching up 0.5 s per s.
            var catchUp = (Reach + 50) / (ShownTimePlanner.EaseRate - 1);
            var during = One(planner, now: 10001 + catchUp - 10, edge: 10001 + catchUp - 10 - 100);
            var after = One(planner, now: 10001 + catchUp + 10, edge: 10001 + catchUp + 10 - 100);

            Assert.False(during.Present);
            Assert.True(after.Present);
        }

        [Fact]
        public void A_forward_jump_of_the_edge_is_caught_up_at_the_easing_rate()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);

            // A nearer relay: the centre suddenly knows the craft up to 600 s later.
            var order = One(planner, now: 5010, edge: 4410);

            Assert.Equal(3800 + ShownTimePlanner.EaseRate * 10, order.ShownUt);
            Assert.Equal(ShownTimePlanner.EaseRate, order.Rate);
            Assert.Equal(4410, order.EdgeUt);
            Assert.False(order.Restart);
        }

        [Fact]
        public void A_backward_move_of_the_edge_is_sent_as_the_edge_and_not_a_restart()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);

            var order = One(planner, now: 5001, edge: 3700);

            Assert.Equal(3700, order.ShownUt);
            Assert.False(order.Restart);
            var next = One(planner, now: 5002, edge: 3702);
            Assert.Equal(3702, next.ShownUt);
            Assert.Equal(1.0, next.Rate);
        }

        /* Kerbcast numbers a camera's run by the restarts it has been sent, and
           stamps every frame with that number. A viewer's first frame can be
           drawn before the planner has seen the viewer, so no restart may follow
           it: the browser would drop what it had just been sent. */
        [Fact]
        public void A_viewer_who_arrives_gets_one_run_from_the_first_frame()
        {
            var planner = new ShownTimePlanner();
            var first = One(planner, now: 5000, edge: 4940, cam: Cam(viewers: false));
            var held = One(planner, now: 5001, edge: 4941, cam: Cam(viewers: false));

            var seen = One(planner, now: 5002, edge: 4942);
            var after = One(planner, now: 5003, edge: 4943);

            Assert.True(first.Restart);
            Assert.False(held.Restart);
            Assert.False(seen.Restart);
            Assert.False(after.Restart);
            Assert.Equal(4942, seen.ShownUt);
            Assert.Equal(4942 + ShownTimePlanner.EaseRate, after.ShownUt);
        }

        [Fact]
        public void A_camera_nobody_watches_waits_on_the_edge()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4940, cam: Cam(viewers: false));

            var later = One(planner, now: 5200, edge: 5140, cam: Cam(viewers: false));

            Assert.False(later.Present);
            Assert.Equal(5140, later.ShownUt);
            Assert.Equal(5140, later.EdgeUt);
            Assert.Equal(1.0, later.Rate);
        }

        /* A craft switched away from and back: its cameras load before anything
           asks for their frames. */
        [Fact]
        public void A_camera_switched_back_to_is_on_the_record_before_anyone_watches_it()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4940);
            One(planner, now: 5001, edge: 4941);
            planner.Plan(new PlannedCamera[0], _ => null, 5002, 1, (_, _) => true);

            var loaded = One(planner, now: 5100, edge: 5040, cam: Cam(viewers: false));
            var seen = One(planner, now: 5101, edge: 5041);

            Assert.False(loaded.Present);
            Assert.True(loaded.Restart);
            Assert.Equal(5040, loaded.ShownUt);
            Assert.False(seen.Restart);
            Assert.Equal(5041, seen.ShownUt);
        }

        [Fact]
        public void A_viewer_who_leaves_ends_the_run()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4940);
            One(planner, now: 5001, edge: 4941);

            var left = One(planner, now: 5002, edge: 4942, cam: Cam(viewers: false));
            var back = One(planner, now: 5003, edge: 4943);

            Assert.True(left.Restart);
            Assert.Equal(4942, left.ShownUt);
            Assert.False(back.Restart);
            Assert.Equal(4943, back.ShownUt);
        }

        [Fact]
        public void A_camera_first_watched_while_live_starts_at_the_edge_and_eases()
        {
            var planner = Live(now: 1000, delay: 30);
            var left = One(planner, now: 1001, edge: 971, cam: Cam(viewers: false));

            var opened = One(planner, now: 1002, edge: 972, cam: Cam(viewers: true));
            var after = One(planner, now: 1003, edge: 973, cam: Cam(viewers: true));

            Assert.True(left.Restart);
            Assert.False(opened.Restart);
            Assert.Equal(972, opened.ShownUt);
            Assert.Equal(ShownTimePlanner.EaseRate, opened.Rate);
            Assert.False(after.Restart);
            Assert.Equal(972 + ShownTimePlanner.EaseRate, after.ShownUt);
        }

        /* A camera planned with no viewer at a delay beyond the reach, whose
           delay then dropped to `delay`, still unwatched 100 s later. */
        private static ShownTimePlanner UnwatchedAfterALongDelay(double delay)
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4700, cam: Cam(viewers: false));
            One(planner, now: 5001, edge: 5001 - delay, cam: Cam(viewers: false));
            One(planner, now: 5100, edge: 5100 - delay, cam: Cam(viewers: false));
            return planner;
        }

        [Fact]
        public void A_camera_first_watched_with_almost_no_delay_after_a_long_one_starts_live()
        {
            var planner = UnwatchedAfterALongDelay(delay: 0.01);

            var opened = One(planner, now: 5101, edge: 5100.99, cam: Cam(viewers: true));

            Assert.True(opened.Present);
        }

        [Fact]
        public void A_camera_first_watched_on_the_tick_a_long_delay_ends_starts_live()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4700, cam: Cam(viewers: false));

            var opened = One(planner, now: 5001, edge: 5000.99, cam: Cam(viewers: true));

            Assert.True(opened.Present);
        }

        [Fact]
        public void A_camera_first_watched_after_a_long_delay_ended_unwatched_starts_at_the_edge()
        {
            var planner = UnwatchedAfterALongDelay(delay: 30);

            var opened = One(planner, now: 5101, edge: 5071, cam: Cam(viewers: true));
            var after = One(planner, now: 5102, edge: 5072, cam: Cam(viewers: true));

            Assert.False(opened.Restart);
            Assert.Equal(5071, opened.ShownUt);
            Assert.False(after.Restart);
            Assert.Equal(5071 + ShownTimePlanner.EaseRate, after.ShownUt);
        }

        [Fact]
        public void A_watched_camera_whose_long_delay_drops_to_almost_none_eases_without_a_restart()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4700);

            var dropped = One(planner, now: 5001, edge: 5000.99);

            Assert.False(dropped.Present);
            Assert.False(dropped.Restart);
            Assert.Equal(4700 + ShownTimePlanner.EaseRate, dropped.ShownUt);
        }

        [Fact]
        public void A_camera_first_watched_where_the_record_cannot_draw_waits_on_live_video()
        {
            var planner = Live(now: 1000, delay: 30);
            One(planner, now: 1001, edge: 971, cam: Cam(viewers: false));

            var opened = One(planner, now: 1002, edge: 972, cam: Cam(viewers: true), drawable: false);

            Assert.True(opened.Present);
        }

        [Fact]
        public void A_camera_first_watched_while_past_starts_at_the_edge()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800, cam: Cam(viewers: false));

            var opened = One(planner, now: 5100, edge: 3900, cam: Cam(viewers: true));
            var after = One(planner, now: 5101, edge: 3901, cam: Cam(viewers: true));

            Assert.False(opened.Restart);
            Assert.Equal(3900, opened.ShownUt);
            Assert.False(after.Restart);
        }

        [Fact]
        public void A_drop_out_of_high_warp_redraws_the_thin_hold_from_the_record()
        {
            var planner = Live(now: 1000, delay: 30);
            One(planner, now: 1010, edge: 980, warp: 4);

            var order = One(planner, now: 1020, edge: 990, warp: 1);

            Assert.False(order.Present);
            Assert.True(order.Restart);
            Assert.Equal(990, order.ShownUt);
        }

        [Fact]
        public void A_drop_from_low_warp_keeps_the_present()
        {
            var planner = Live(now: 1000, delay: 30);
            One(planner, now: 1010, edge: 980, warp: 2);

            Assert.True(One(planner, now: 1020, edge: 990, warp: 1).Present);
        }

        [Fact]
        public void A_camera_whose_part_has_gone_is_drawn_from_the_record_even_at_a_short_delay()
        {
            var planner = Live(now: 1000, delay: 10);

            var order = One(planner, now: 1001, edge: 991, cam: Cam(partEnd: 995));

            Assert.False(order.Present);
            Assert.True(order.Restart);
            Assert.Equal(991, order.NotAfterUt);
        }

        [Fact]
        public void A_craft_the_centre_has_never_heard_from_gets_no_instruction()
        {
            var orders = new ShownTimePlanner().Plan(new[] { Cam() }, _ => null, 1000, 1, (_, _) => true);

            Assert.Empty(orders);
        }

        [Fact]
        public void An_edge_reported_ahead_of_the_present_is_held_to_the_present()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 1000, edge: 1000 - 1200);

            var order = One(planner, now: 1001, edge: 1005);

            Assert.True(order.Present || order.ShownUt <= 1001);
        }

        [Fact]
        public void A_refused_restart_is_sent_again()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);
            planner.Refused(7);

            Assert.True(One(planner, now: 5001, edge: 3801).Restart);
            Assert.False(One(planner, now: 5002, edge: 3802).Restart);
        }

        [Fact]
        public void A_save_made_after_a_load_before_any_craft_flies_keeps_the_longest_delay_in_that_save()
        {
            var flown = new ShownTimePlanner();
            One(flown, now: 10000, edge: 10000 - 2400);
            var saved = KeptHistoryRecord.Write(flown.LongestDelay);

            var loaded = new ShownTimePlanner();
            loaded.OnLoaded(KeptHistoryRecord.Read(saved), new double[0]);

            Assert.Equal(2400, KeptHistoryRecord.Read(KeptHistoryRecord.Write(loaded.LongestDelay)));
            Assert.True(loaded.HistorySeconds >= 2400 * (1 + ShownTimePlanner.HistoryMargin) + ShownTimePlanner.AfterEndSeconds);
        }

        [Fact]
        public void A_load_takes_the_longest_of_the_saved_figure_and_the_delays_already_known()
        {
            var planner = new ShownTimePlanner();
            planner.OnLoaded(1200, new[] { 600.0, 3000.0, double.NaN });
            Assert.Equal(3000, planner.LongestDelay);

            planner.OnLoaded(null, new double[0]);
            Assert.Equal(ShownTimePlanner.HistoryFloorSeconds + ShownTimePlanner.AfterEndSeconds, planner.HistorySeconds);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("x")]
        [InlineData("-5")]
        [InlineData("NaN")]
        public void A_missing_or_unreadable_saved_figure_reads_as_none(string? value) =>
            Assert.Null(KeptHistoryRecord.Read(value));

        [Fact]
        public void History_covers_the_longest_delay_seen_and_the_time_after_a_part_goes()
        {
            var planner = new ShownTimePlanner();
            Assert.Equal(ShownTimePlanner.HistoryFloorSeconds + ShownTimePlanner.AfterEndSeconds, planner.HistorySeconds);

            One(planner, now: 10000, edge: 10000 - 2400);

            Assert.Equal(2400 * (1 + ShownTimePlanner.HistoryMargin) + ShownTimePlanner.AfterEndSeconds,
                planner.HistorySeconds);
        }

        [Fact]
        public void Each_camera_is_planned_on_its_own_craft_edge()
        {
            var planner = new ShownTimePlanner();
            var edges = new Dictionary<string, double?> { ["near"] = 10000 - 10, ["far"] = 10000 - 1200 };
            var cams = new[] { Cam(1, craft: "near"), Cam(2, craft: "far") };
            planner.Plan(cams, id => edges[id], 9999, 1, (_, _) => false);

            var orders = planner.Plan(cams, id => edges[id], 10000, 1, (_, _) => false);

            Assert.True(orders.Single(o => o.FlightId == 1).Present);
            Assert.False(orders.Single(o => o.FlightId == 2).Present);
        }

        [Fact]
        public void A_craft_switched_to_has_its_new_cameras_ordered_on_the_first_tick()
        {
            var planner = new ShownTimePlanner();
            var edges = new Dictionary<string, double?> { ["a"] = 5000 - 1200, ["b"] = 5000 - 1210 };
            planner.Plan(new[] { Cam(1, craft: "a") }, id => edges[id], 5000, 1, (_, _) => true);

            var order = planner.Plan(new[] { Cam(2, craft: "b") }, id => edges[id], 5001, 1, (_, _) => true)
                .Single();

            Assert.Equal(2u, order.FlightId);
            Assert.False(order.Present);
            Assert.True(order.Restart);
            Assert.Equal(5000 - 1210, order.ShownUt);
        }

        [Fact]
        public void Switching_back_restarts_a_camera_at_its_craft_edge()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);
            planner.Plan(new PlannedCamera[0], _ => null, 5050, 1, (_, _) => true);

            var back = One(planner, now: 5100, edge: 3750);

            Assert.True(back.Restart);
            Assert.Equal(3750, back.ShownUt);
            Assert.Equal(3750, back.NotAfterUt);
        }

        [Fact]
        public void A_new_lock_tenure_resends_each_camera_with_a_restart_at_the_instant_it_reached()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);
            planner.Reissue();

            var order = One(planner, now: 5001, edge: 3801);

            Assert.True(order.Restart);
            Assert.Equal(3801, order.ShownUt);
            Assert.False(One(planner, now: 5002, edge: 3802).Restart);
        }

        [Fact]
        public void A_kept_camera_whose_craft_is_gone_is_drawn_at_the_delay_its_craft_last_had()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800);

            // At the Space Center: the craft has no edge, its camera is kept with its part gone at 4900.
            var order = One(planner, now: 5100, edge: null, cam: Cam(partEnd: 4900));

            Assert.False(order.Present);
            Assert.Equal(3900, order.NotAfterUt);
        }
    
        [Fact]
        public void A_part_that_broke_off_onto_a_craft_with_no_edge_is_drawn_to_its_end_at_the_delay_it_had()
        {
            var planner = new ShownTimePlanner();
            IReadOnlyList<ShownTimeOrder> Plan(double now, PlannedCamera cam) => planner.Plan(new[] { cam },
                craft => craft == Craft ? now - 149 : (double?)null, now, 1, (_, _) => true);
            Plan(5000, Cam());
            Plan(5001, Cam(craft: "debris"));

            var order = Plan(5030, Cam(craft: "debris", partEnd: 5020)).Single();

            Assert.False(order.Present);
            Assert.True(order.Restart);
            Assert.Equal(4881, order.ShownUt);
            Assert.Equal(4881, order.NotAfterUt);
        }

        [Fact]
        public void The_delay_a_camera_had_is_carried_through_the_save_to_a_load_that_leaves_its_craft_unheard()
        {
            var before = new ShownTimePlanner();
            before.Plan(new[] { Cam() }, _ => 4851.0, 5000, 1, (_, _) => true);
            var saved = KeptHistoryRecord.ReadCameras(
                before.CameraDelays.Select(c => KeptHistoryRecord.WriteCamera(c.Key, c.Value)));
            var after = new ShownTimePlanner();
            after.Forget();
            after.OnLoaded(before.LongestDelay, new double[0], saved);

            var order = after.Plan(new[] { Cam(craft: "debris", partEnd: 5020) }, _ => null, 5100, 1, (_, _) => true)
                .Single();

            Assert.True(order.Restart);
            Assert.Equal(4951, order.NotAfterUt);
        }

        /* A craft destroyed in contact: the edge stops at the last sample before the end, 0.2 s short of it. */
        private const double Crash = 1177708.94;
        private const double LastSample = 1177708.74;
        private const double CrashDelay = 56;

        /* The game reads no link once the part is gone, whatever it read before. */
        private static ShownTimeOrder CrashAt(ShownTimePlanner planner, double now, double lastSample = LastSample,
            bool inContact = true) =>
            One(planner, now, System.Math.Min(now - CrashDelay, lastSample), now >= Crash
                ? new PlannedCamera(7, "v", true, Crash)
                : new PlannedCamera(7, "v", true, double.NaN, inContact: inContact));

        private static double Shown(ShownTimeOrder order) => System.Math.Min(order.ShownUt, order.NotAfterUt);

        [Theory]
        [InlineData(0.2)] // 1x
        [InlineData(3.0)] // a 3 s frame at the impact
        [InlineData(4.0)] // 4x physics warp
        [InlineData(5.0)] // the slowest Data rate
        [InlineData(20.0)] // both
        public void A_craft_destroyed_in_contact_is_shown_past_its_end_one_delay_later(double shortOfTheEnd)
        {
            var planner = new ShownTimePlanner();
            var last = 0.0;
            for (var now = Crash - 5; now <= Crash + CrashDelay + 3; now += 0.1)
            {
                var order = CrashAt(planner, now, Crash - shortOfTheEnd);
                /* A camera catching up after a restart has no bound. */
                if (order.Present || double.IsPositiveInfinity(order.NotAfterUt)) continue;
                last = order.NotAfterUt;
                Assert.True(order.NotAfterUt <= now - CrashDelay + 0.201, $"ahead of the delay at {now}");
            }

            Assert.True(last > Crash, $"stopped at {last}");
        }

        [Theory]
        [InlineData(0.3)]
        [InlineData(20.0)]
        public void A_craft_with_no_link_when_its_part_was_last_there_keeps_its_last_instant(double before)
        {
            var planner = new ShownTimePlanner();
            var lost = Crash - before;
            var order = ShownTimeOrder.Live(7);
            for (var now = Crash - 25; now <= Crash + CrashDelay + 30; now += 0.1)
                order = CrashAt(planner, now, lost, inContact: now < lost);

            Assert.Equal(lost, order.NotAfterUt);
        }

        [Fact]
        public void A_paused_game_keeps_the_instant_it_shows_of_a_crashed_craft()
        {
            var planner = new ShownTimePlanner();
            var paused = Crash + 30;
            for (var now = Crash - 5; now < paused; now += 0.1) CrashAt(planner, now);
            var first = CrashAt(planner, paused);
            var again = CrashAt(planner, paused);

            Assert.Equal(first.NotAfterUt, again.NotAfterUt);
            Assert.True(Shown(again) < Crash);
        }

        [Fact]
        public void A_wreck_is_drawn_at_the_delay_its_craft_had_not_at_the_age_of_an_edge_that_stood_still()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4851);
            One(planner, now: 5001, edge: 4852);
            for (var now = 5002; now <= 5060; now++)
                One(planner, now, edge: 4852);

            var order = One(planner, now: 5061, edge: null, cam: Cam(partEnd: 5055));

            Assert.Equal(5061 - 149, order.NotAfterUt);
        }

        [Fact]
        public void A_camera_delay_older_than_the_history_is_not_saved()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4851);

            planner.Plan(new PlannedCamera[0], _ => null, 5000 + planner.HistorySeconds + 1, 1, (_, _) => true);

            Assert.Empty(planner.CameraDelays);
        }

        [Fact]
        public void A_wreck_whose_edge_has_passed_its_part_end_stops_growing_the_history()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 10000, edge: 10000 - 1200);
            Assert.Equal(1200, planner.LongestDelay);

            /* The craft is destroyed at 10000; core keeps its edge where it last heard it, for the session. */
            var wreck = Cam(partEnd: 10000);
            One(planner, now: 11300, edge: 10100, cam: wreck);
            One(planner, now: 50000, edge: 10100, cam: wreck);

            Assert.Equal(1200, planner.LongestDelay);
        }

        [Fact]
        public void A_wreck_still_before_its_part_end_counts_its_delay()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 10000, edge: 10000 - 1200);

            One(planner, now: 11000, edge: 9500, cam: Cam(partEnd: 10000));

            Assert.Equal(1500, planner.LongestDelay);
        }

        [Fact]
        public void A_camera_whose_record_has_not_reached_the_edge_is_withheld_until_it_does()
        {
            var planner = new ShownTimePlanner();
            IReadOnlyList<ShownTimeOrder> Plan(double now, bool recorded) => planner.Plan(new[] { Cam() },
                _ => now - 30, now, 1, (_, _) => recorded, (_, _) => !recorded);

            Assert.Empty(Plan(1000, recorded: false));
            Assert.Empty(Plan(1001, recorded: false));

            var order = Plan(1030, recorded: true).Single();
            Assert.False(order.Present);
            Assert.Equal(1000, order.ShownUt);
        }

        /* A crew face's still is taken a moment after the load, and the first instant heard of is the load itself. */
        [Fact]
        public void A_camera_whose_first_picture_is_just_after_the_edge_shows_it_once_the_edge_gets_there()
        {
            const double load = 1000, stillTaken = load + 0.3, delay = 176;
            var planner = new ShownTimePlanner();
            planner.Forget();
            planner.OnLoaded(null, new double[0]);
            ShownTimeOrder? At(double sinceSignal) => planner.Plan(new[] { Cam(viewers: sinceSignal >= 0) },
                    _ => sinceSignal < 0 ? (double?)null : load + sinceSignal, load + delay + sinceSignal, 1,
                    (_, ut) => ut >= stillTaken)
                .Select(o => (ShownTimeOrder?)o).SingleOrDefault();
            At(-delay);
            At(0);
            At(0.1);

            var order = At(0.4);

            Assert.NotNull(order);
            Assert.False(order!.Value.Present);
            Assert.True(order.Value.Restart);
            Assert.Equal(load + 0.4, order.Value.ShownUt, 6);
        }

        [Fact]
        public void A_camera_whose_live_video_is_due_is_not_taken_back_to_the_record()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 1000, edge: 970, drawable: false);
            One(planner, now: 1029, edge: 999, drawable: false);

            Assert.True(One(planner, now: 1031, edge: 1001).Present);
        }

        [Fact]
        public void A_watched_camera_whose_live_video_is_not_due_moves_to_the_record_once_it_can_draw_the_edge()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 1000, edge: 970, drawable: false);

            var order = One(planner, now: 1005, edge: 975);

            Assert.False(order.Present);
            Assert.True(order.Restart);
            Assert.Equal(975.0, order.ShownUt);
        }

        [Fact]
        public void A_camera_the_record_cannot_draw_for_another_reason_still_streams_the_present()
        {
            var planner = new ShownTimePlanner();

            var order = planner.Plan(new[] { Cam() }, _ => 970, 1000, 1, (_, _) => false, (_, _) => false).Single();

            Assert.True(order.Present);
        }

        /* What Kerbcast draws from the orders it is given: its shown-time formula, held rather than taken back. */
        private sealed class Picture
        {
            private ShownTimeOrder _order;
            public double Drawn { get; private set; } = double.NegativeInfinity;

            public void Take(ShownTimeOrder order)
            {
                Assert.False(order.Present);
                if (order.Restart) Drawn = double.NegativeInfinity;
                _order = order;
            }

            public double At(double now)
            {
                var shown = System.Math.Min(System.Math.Min(
                    _order.ShownUt + _order.Rate * (now - _order.AtUt), _order.NotAfterUt), now);
                if (shown > Drawn) Drawn = shown;
                return Drawn;
            }
        }

        private const double PastDelay = 1200;
        private const double Frame = 0.035;
        private const double Interval = 0.26;

        /* A watched camera drawn from the record, whose edge rises with each order. */
        private sealed class Run
        {
            private readonly ShownTimePlanner _planner = new ShownTimePlanner();
            public readonly Picture Picture = new Picture();
            public readonly List<double> Steps = new List<double>();
            public double Now = 5000;
            public double Edge = 5000 - PastDelay;
            public ShownTimeOrder Order;
            private double _frame = 5000;
            private double _shown = double.NaN;

            public Run() => Take(Cam());

            private void Take(PlannedCamera cam)
            {
                var first = double.IsNegativeInfinity(Picture.Drawn);
                Order = One(_planner, Now, Edge, cam);
                if (!first) Assert.False(Order.Restart, $"restart at {Now}");
                Picture.Take(Order);
                Picture.At(Now);
            }

            /* One order `interval` real seconds after the last, its frames drawn up to it. */
            public void Step(double warp = 1, double interval = Interval, bool heard = true,
                PlannedCamera? cam = null)
            {
                var next = Now + interval * warp;
                while (_frame + Frame * warp <= next)
                {
                    _frame += Frame * warp;
                    var after = Picture.At(_frame);
                    if (!double.IsNaN(_shown)) Steps.Add((after - _shown) / warp);
                    _shown = after;
                }

                if (heard) Edge += next - Now;
                Now = next;
                var drawn = Picture.Drawn;
                var one = One(_planner, Now, Edge, cam ?? Cam(), warp);
                Assert.False(one.Restart, $"restart at {Now}");
                Order = one;
                Picture.Take(one);
                Assert.True(Picture.At(Now) >= drawn, $"back at {Now}");
            }
        }

        [Theory]
        [InlineData(1.0)]
        [InlineData(4.0)]
        public void The_shown_instant_moves_evenly_between_orders(double warp)
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step(warp);
            run.Steps.Clear();

            for (var i = 0; i < 20; i++)
            {
                run.Step(warp);
                Assert.True(run.Picture.Drawn <= run.Edge + 1e-9, $"past the edge at its order, {run.Now}");
                Assert.InRange(run.Order.NotAfterUt - run.Edge, Interval * warp, System.Math.Max(1, warp));
            }

            Assert.All(run.Steps, step => Assert.InRange(step, Frame * 0.8, Frame * 1.2));
        }

        [Theory]
        [InlineData(1.0)]
        [InlineData(4.0)]
        public void Once_the_edge_stops_the_order_ends_at_it_and_the_picture_holds(double warp)
        {
            var run = new Run();
            for (var i = 0; i < 6; i++) run.Step(warp);
            var lost = run.Edge;

            run.Step(warp, heard: false);
            var lead = run.Order.NotAfterUt - lost;
            run.Step(warp, heard: false);
            var held = run.Picture.Drawn;
            for (var i = 0; i < 6; i++)
            {
                run.Step(warp, heard: false);
                Assert.Equal(lost, run.Order.NotAfterUt);
                Assert.Equal(lost, run.Order.ShownUt);
            }

            Assert.Equal(held, run.Picture.Drawn);
            Assert.True(held <= lost + lead + 1e-9, $"{held - lost} past the lost edge");

            /* Heard again: it moves on from what it showed. */
            run.Step(warp);
            run.Step(warp);
            Assert.True(run.Picture.Drawn >= held);
        }

        [Fact]
        public void A_late_order_neither_takes_the_picture_back_nor_lets_it_past_the_lead()
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step();
            var bound = run.Order.NotAfterUt;

            run.Step(interval: 3 * Interval);

            Assert.True(run.Picture.Drawn >= bound && run.Picture.Drawn <= run.Edge);
            run.Steps.Clear();
            run.Step();
            run.Step();
            /* The first step takes up what the edge moved while no order came. */
            Assert.All(run.Steps.Skip(1), step => Assert.InRange(step, Frame * 0.8, Frame * 1.2));
        }

        [Fact]
        public void Dropping_out_of_warp_neither_takes_the_picture_back_nor_stalls_it()
        {
            var run = new Run();
            for (var i = 0; i < 6; i++) run.Step(4);
            run.Steps.Clear();

            for (var i = 0; i < 6; i++) run.Step(1);

            Assert.True(run.Order.NotAfterUt - run.Edge <= 1);
            Assert.All(run.Steps.Skip(4), step => Assert.InRange(step, Frame * 0.8, Frame * 1.2));
        }

        /* The edge is moved on another thread, so one order can find it where the last one did. */
        [Fact]
        public void One_order_that_finds_the_edge_unmoved_does_not_take_the_lead_away()
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step();

            run.Step(heard: false);

            Assert.True(run.Order.NotAfterUt > run.Edge);
            Assert.True(run.Picture.Drawn <= run.Order.NotAfterUt);
        }

        [Fact]
        public void A_part_that_has_ended_is_not_given_a_lead()
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step();

            run.Step(cam: Cam(partEnd: 5000));

            Assert.Equal(run.Edge, run.Order.NotAfterUt);
        }

        private const double LossDelay = 250;
        private const double Lost = 60;

        /* A camera watched from the record through a loss of signal: the edge stands at `cut` and then is one delay
           old again. Every instant Kerbcast's formula gives, and the order that ends the loss. */
        private static (List<double> Drawn, ShownTimeOrder First, double Back) ThroughALoss(double cut, double lost)
        {
            var planner = new ShownTimePlanner();
            var picture = new Picture();
            var drawn = new List<double>();
            var held = cut - LossDelay;
            ShownTimeOrder? first = null;
            double now = cut - 5, frame = now, back = double.NaN;
            while (now < cut + lost + 5)
            {
                var heard = now < cut || now >= cut + lost;
                if (now < cut) held = now - LossDelay;
                var edge = heard ? now - LossDelay : held;
                var order = One(planner, now, edge);
                if (heard && now >= cut + lost && first == null)
                {
                    first = order;
                    back = edge;
                }
                picture.Take(order);
                drawn.Add(picture.At(now));
                for (; frame + Frame <= now + Interval; frame += Frame)
                    if (frame >= now) drawn.Add(picture.At(frame));
                now += Interval;
            }

            return (drawn, first!.Value, back);
        }

        [Fact]
        public void An_edge_heard_again_after_a_loss_starts_the_picture_afresh_at_it()
        {
            var (drawn, first, back) = ThroughALoss(cut: 5000, lost: Lost);
            var cutEdge = 5000 - LossDelay;

            Assert.True(first.Restart);
            Assert.Equal(back, first.ShownUt);
            Assert.DoesNotContain(drawn, ut => ut > cutEdge + ShownTimePlanner.LeadCapSeconds && ut < back);
        }

        [Fact]
        public void A_loss_while_easing_holds_at_the_edge_and_starts_afresh_after_it()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 4750);
            One(planner, now: 5001, edge: 4751);
            Assert.False(One(planner, now: 5002, edge: 4902).Restart);
            One(planner, now: 5003, edge: 4903);
            Assert.Equal(ShownMode.Easing, planner.ModeOf(7));

            One(planner, now: 5004, edge: 4903);
            var held = One(planner, now: 5005, edge: 4903);
            for (var now = 5006; now < 5033; now++) held = One(planner, now, edge: 4903);
            var back = One(planner, now: 5033, edge: 4933);

            Assert.Equal(4903, held.NotAfterUt);
            Assert.True(back.Restart);
            Assert.Equal(4933, back.ShownUt);
        }

        /* A loss longer than the reach takes a camera that was live to the record, and back to a short delay after. */
        [Fact]
        public void A_loss_that_took_a_live_camera_to_the_record_eases_from_where_the_edge_comes_back()
        {
            var planner = Live(now: 1000, delay: 30);
            for (var now = 1001; now < 1300; now++) One(planner, now, edge: 970);
            Assert.Equal(ShownMode.Past, planner.ModeOf(7));

            var back = One(planner, now: 1300, edge: 1270);

            Assert.False(back.Present);
            Assert.True(back.Restart);
            Assert.Equal(1270, back.ShownUt);
        }

        [Fact]
        public void A_paused_game_is_not_a_loss()
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step();

            for (var i = 0; i < 10; i++) run.Step(interval: 0, heard: false);
            run.Step();

            Assert.False(run.Order.Restart);
        }

        [Fact]
        public void A_stall_of_one_plan_and_then_a_late_order_is_not_a_loss()
        {
            var run = new Run();
            for (var i = 0; i < 4; i++) run.Step();

            run.Step(heard: false);
            run.Step(interval: 8 * Interval);

            Assert.False(run.Order.Restart);
        }
    }
}
