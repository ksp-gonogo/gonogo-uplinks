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
            One(planner, now, now - delay, drawable: false);
            Assert.Equal(ShownMode.Live, planner.ModeOf(7));
            return planner;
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

            // 450 game seconds behind, catching up 0.5 s per s, is there after 900 s.
            var during = One(planner, now: 10001 + 890, edge: 10001 + 890 - 100);
            var after = One(planner, now: 10001 + 910, edge: 10001 + 910 - 100);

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
            Assert.Equal(4410, order.NotAfterUt);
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

        [Fact]
        public void A_camera_first_watched_while_live_starts_at_the_edge_and_eases()
        {
            var planner = Live(now: 1000, delay: 30);
            One(planner, now: 1001, edge: 971, cam: Cam(viewers: false));

            var opened = One(planner, now: 1002, edge: 972, cam: Cam(viewers: true));
            var after = One(planner, now: 1003, edge: 973, cam: Cam(viewers: true));

            Assert.True(opened.Restart);
            Assert.Equal(972, opened.ShownUt);
            Assert.Equal(ShownTimePlanner.EaseRate, opened.Rate);
            Assert.False(after.Restart);
            Assert.Equal(972 + ShownTimePlanner.EaseRate, after.ShownUt);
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
        public void A_camera_first_watched_while_past_restarts_at_the_edge()
        {
            var planner = new ShownTimePlanner();
            One(planner, now: 5000, edge: 3800, cam: Cam(viewers: false));

            var opened = One(planner, now: 5100, edge: 3900, cam: Cam(viewers: true));
            var after = One(planner, now: 5101, edge: 3901, cam: Cam(viewers: true));

            Assert.True(opened.Restart);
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
}
}
