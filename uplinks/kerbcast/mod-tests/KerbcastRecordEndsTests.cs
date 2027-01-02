using System;
using System.Collections.Generic;
using Gonogo.KerbcastUplink;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// Which cameras are listed as having nothing newer coming, from the planner's
/// own orders, at a four minute delay.
/// </summary>
public class KerbcastRecordEndsTests
{
    private const double Delay = 240;
    private const double Start = 10000;
    private const uint Camera = 7;

    private sealed class Flight
    {
        private readonly ShownTimePlanner _planner = new ShownTimePlanner();
        private readonly KerbcastRecordEnds _ends = new KerbcastRecordEnds();

        /// <summary>When the craft's antenna went, in game time.</summary>
        public double LostLinkUt = double.PositiveInfinity;
        /// <summary>When the camera's part went.</summary>
        public double PartEndUt = double.NaN;
        public double Now = Start;

        public IReadOnlyList<RecordEnd> Tick(double seconds = 0.5, double warp = 1)
        {
            Now += seconds;
            var there = !(Now >= PartEndUt);
            var cameras = new[]
            {
                new PlannedCamera(Camera, "craft", hasViewers: true, there ? double.NaN : PartEndUt,
                    inContact: there && Now < LostLinkUt),
            };
            /* What has arrived: sent a delay ago, and only while the craft could send. */
            var sent = Math.Min(Now - Delay, Math.Min(LostLinkUt, double.IsNaN(PartEndUt) ? double.MaxValue : PartEndUt - 0.1));
            var orders = _planner.Plan(cameras, _ => sent, Now, warp, (_, _) => true);
            _ends.Note(orders, cameras, Now, warp);
            return _ends.Standing;
        }

        public IReadOnlyList<RecordEnd> RunTo(double ut)
        {
            var last = _ends.Standing;
            while (Now < ut)
            {
                last = Tick();
            }
            return last;
        }

        /// <summary>No tick up to <paramref name="ut"/> lists a camera.</summary>
        public void NothingListedUntil(double ut)
        {
            while (Now + 0.5 < ut) Assert.Empty(Tick());
        }
    }

    [Fact]
    public void A_lost_link_is_listed_only_once_the_news_of_it_has_arrived()
    {
        var flight = new Flight { LostLinkUt = Start + 100 };

        flight.NothingListedUntil(Start + 100 + Delay);

        var end = Assert.Single(flight.RunTo(Start + 100 + Delay + 2));
        Assert.Equal(Camera, end.FlightId);
        Assert.Equal(Start + 100, end.EndUt);
    }

    [Fact]
    public void A_camera_heard_to_its_parts_end_is_never_listed()
    {
        var flight = new Flight { PartEndUt = Start + 100 };

        flight.NothingListedUntil(Start + 100 + Delay + 120);
    }

    [Fact]
    public void An_antenna_lost_before_the_crash_is_listed_at_the_last_instant_heard()
    {
        var flight = new Flight { LostLinkUt = Start + 100, PartEndUt = Start + 130 };

        flight.NothingListedUntil(Start + 100 + Delay);

        Assert.Equal(Start + 100, Assert.Single(flight.RunTo(Start + 130 + Delay + 120)).EndUt);
    }

    [Fact]
    public void A_craft_destroyed_in_full_contact_is_never_listed_though_its_last_telemetry_fell_short()
    {
        var planner = new ShownTimePlanner();
        var ends = new KerbcastRecordEnds();
        const double destroyed = Start + 100;
        for (var now = Start; now < destroyed + Delay + 120; now += 0.5)
        {
            var there = now < destroyed;
            var cameras = new[]
            {
                new PlannedCamera(Camera, "craft", true, there ? double.NaN : destroyed, inContact: there),
            };
            var heard = Math.Min(now - Delay, destroyed - 3);
            ends.Note(planner.Plan(cameras, _ => heard, now, 1, (_, _) => true), cameras, now, 1);
            Assert.Empty(ends.Standing);
        }
    }

    [Fact]
    public void A_pause_changes_nothing()
    {
        var flight = new Flight();
        flight.NothingListedUntil(Start + 60);
        for (var i = 0; i < 100; i++) Assert.Empty(flight.Tick(seconds: 0));

        flight.LostLinkUt = flight.Now;
        var listed = Assert.Single(flight.RunTo(flight.Now + Delay + 2));
        for (var i = 0; i < 100; i++) Assert.Equal(listed.EndUt, Assert.Single(flight.Tick(seconds: 0)).EndUt);
    }

    [Fact]
    public void Telemetry_arriving_in_steps_under_warp_is_not_a_standing_end()
    {
        var ends = new KerbcastRecordEnds();
        var cameras = new[] { new PlannedCamera(Camera, "craft", true, double.NaN) };
        for (var now = Start; now < Start + 600; now += 2)
        {
            var heard = Math.Floor(now / 20) * 20 - Delay;
            ends.Note(new[] { ShownTimeOrder.Past(Camera, now, heard, 1, heard, false) }, cameras, now, warp: 100);
            Assert.Empty(ends.Standing);
        }
    }

    [Fact]
    public void A_screen_opened_after_a_record_ended_is_told_it_ended()
    {
        var host = new HostChannel();
        var feed = new KerbcastRecordEndFeed(host);
        var one = new[] { new RecordEnd(Camera, 100) };
        feed.Offer(one, 1000);

        host.Read = true;
        feed.Offer(one, 1001);

        var entry = Assert.IsType<Dictionary<string, object?>>(Assert.Single(host.Shown!));
        Assert.Equal((long)Camera, entry["flightId"]);
        Assert.Equal(100.0, entry["endUt"]);

        feed.Offer(Array.Empty<RecordEnd>(), 1002);
        Assert.Empty(host.Shown!);
    }
}
