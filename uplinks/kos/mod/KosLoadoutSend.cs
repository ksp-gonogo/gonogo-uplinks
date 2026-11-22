// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

namespace Gonogo.KosUplink
{
    /// <summary>
    /// When the craft's CPU list is sent on <c>kos.loadout</c>: when it changes,
    /// at once when a screen subscribes where none was, and again every few
    /// seconds while any screen is subscribed. A channel that is sent only on
    /// change leaves a screen opened after the last change with nothing, so a
    /// screen that subscribes beside another still has the list within the
    /// refresh.
    /// </summary>
    public sealed class KosLoadoutSend
    {
        /// <summary>Seconds between sends of an unchanged list while a screen is subscribed.</summary>
        public const double RefreshSeconds = 5;

        private string? _sent;
        private bool _wanted;
        private double _since;

        /// <summary>
        /// Whether the list with <paramref name="key"/> is to be sent now,
        /// <paramref name="seconds"/> after the last ask, with
        /// <paramref name="wanted"/> saying whether any screen is subscribed.
        /// </summary>
        public bool Due(string key, bool wanted, double seconds)
        {
            _since += seconds;
            var arrived = wanted && !_wanted;
            _wanted = wanted;
            if (key == _sent && !arrived && !(wanted && _since >= RefreshSeconds))
            {
                return false;
            }
            _sent = key;
            _since = 0;
            return true;
        }
    }
}
