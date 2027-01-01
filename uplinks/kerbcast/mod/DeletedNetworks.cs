using System.Collections.Generic;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The camera networks that have been deleted and whose picture still plays, by
    /// <c>FlightId</c>. Kerbcast keeps the feed of one whose clock is on an earlier
    /// instant until the clock reaches the deletion, and takes no orders for it. Used
    /// only on a Kerbcast that passes <see cref="KerbcastApiMinor8.DrawsNetworksInThePast"/>.
    /// <internal>
    /// Kerbcast names no such state. What it does say is that the feed is no longer a
    /// saved network, which a running one never stops being otherwise.
    /// </internal>
    /// </summary>
    public sealed class DeletedNetworks
    {
        private readonly HashSet<uint> _saved = new HashSet<uint>();
        private readonly HashSet<uint> _deleted = new HashSet<uint>();
        private readonly HashSet<uint> _present = new HashSet<uint>();
        private int _tenure = -1;

        /// <summary>Main thread: reads the command feeds, before anything else does on a tick.</summary>
        /// <param name="kerbcast">Kerbcast in this scene.</param>
        /// <param name="tenure">The lock tenure; a new one starts every clock again, so nothing deleted before it still plays.</param>
        public void Read(IKerbcast kerbcast, int tenure)
        {
            if (tenure != _tenure)
            {
                Forget();
                _tenure = tenure;
            }
            _present.Clear();
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null || !KerbcastApiMinor5.IsNetwork(feed))
                {
                    continue;
                }
                _present.Add(feed.FlightId);
                if (KerbcastApiMinor5.IsSaved(feed))
                {
                    _saved.Add(feed.FlightId);
                    _deleted.Remove(feed.FlightId);
                }
                else if (_saved.Contains(feed.FlightId))
                {
                    _deleted.Add(feed.FlightId);
                }
            }
            _saved.IntersectWith(_present);
            _deleted.IntersectWith(_present);
        }

        /// <summary>A game was loaded, or nothing is telling cameras a time.</summary>
        public void Forget()
        {
            _saved.Clear();
            _deleted.Clear();
        }

        public bool Has(uint flightId) => _deleted.Contains(flightId);
    }
}
