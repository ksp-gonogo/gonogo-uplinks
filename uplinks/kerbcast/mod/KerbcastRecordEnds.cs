using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>A camera whose record stands, and the instant it stands at.</summary>
    public readonly struct RecordEnd
    {
        public RecordEnd(uint flightId, double endUt)
        {
            FlightId = flightId;
            EndUt = endUt;
        }

        public uint FlightId { get; }
        public double EndUt { get; }
    }

    /// <summary>
    /// Which cameras' record ends have stopped moving short of their part's end,
    /// read from the orders sent to Kerbcast. The end is the newest instant the
    /// command centres looked from have heard, so it stops moving only when news
    /// of a lost link reaches them. Kept apart from Kerbcast so it tests headless.
    /// </summary>
    public sealed class KerbcastRecordEnds
    {
        /// <summary>Game seconds an end has to stand before it counts, at warp 1: twice the step telemetry can arrive in, which warp lengthens.</summary>
        public const double StandsAfterSeconds = 2.0;

        private readonly struct Mark
        {
            public Mark(double endUt, double movedUt)
            {
                EndUt = endUt;
                MovedUt = movedUt;
            }

            public double EndUt { get; }
            public double MovedUt { get; }
        }

        private Dictionary<uint, Mark> _marks = new Dictionary<uint, Mark>();
        private readonly List<RecordEnd> _standing = new List<RecordEnd>();

        public IReadOnlyList<RecordEnd> Standing => _standing;

        /// <summary>Takes one tick's orders. A camera with no order this tick is forgotten.</summary>
        public void Note(IReadOnlyList<ShownTimeOrder> orders, IReadOnlyList<PlannedCamera> cameras, double nowUt, double warp)
        {
            var next = new Dictionary<uint, Mark>(orders.Count);
            _standing.Clear();
            var after = StandsAfterSeconds * Math.Max(1.0, warp);
            foreach (var order in orders)
            {
                /* The present, and an ease back to it, have no end in the record. */
                if (order.Present || double.IsInfinity(order.EdgeUt)) continue;
                var moved = !_marks.TryGetValue(order.FlightId, out var mark) || mark.EndUt != order.EdgeUt;
                if (moved) mark = new Mark(order.EdgeUt, nowUt);
                next[order.FlightId] = mark;
                if (nowUt - mark.MovedUt >= after && !HeardToItsEnd(cameras, order))
                    _standing.Add(new RecordEnd(order.FlightId, order.EdgeUt));
            }
            _marks = next;
            _standing.Sort((a, b) => a.FlightId.CompareTo(b.FlightId));
        }

        public void Forget()
        {
            _marks.Clear();
            _standing.Clear();
        }

        /* A part that has not gone has a NaN end, which nothing is at or past. */
        private static bool HeardToItsEnd(IReadOnlyList<PlannedCamera> cameras, ShownTimeOrder order)
        {
            foreach (var camera in cameras)
                if (camera.FlightId == order.FlightId) return order.EdgeUt >= camera.PartEndUt;
            return false;
        }
    }

    /// <summary>What <see cref="KerbcastUplink"/> publishes on <c>kerbcast.recordEnds</c>.</summary>
    public sealed class KerbcastRecordEndFeed
    {
        private readonly IChannelPublisher _publisher;

        public KerbcastRecordEndFeed(IChannelPublisher publisher) => _publisher = publisher;

        /// <summary>Offers a tick's standing <paramref name="ends"/>, changed or not, as <see cref="KerbcastCameraSitesFeed.Offer"/> does.</summary>
        public void Offer(IReadOnlyList<RecordEnd> ends, double ut)
        {
            var entries = new List<object>(ends.Count);
            foreach (var end in ends)
            {
                entries.Add(new Dictionary<string, object?>
                {
                    ["flightId"] = (long)end.FlightId,
                    ["endUt"] = end.EndUt,
                });
            }
            _publisher.Publish(entries, ut);
        }
    }
}
