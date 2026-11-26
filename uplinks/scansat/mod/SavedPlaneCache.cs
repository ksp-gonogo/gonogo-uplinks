using System;
using System.Collections.Generic;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// What an editor visit's reads of the save's coverage remember. A plane the save gave (a true zero included) is kept
    /// for as long as the visit and the save are the same ones, since the save does not change while a craft is edited. A read that could
    /// not say, because the scenario is not readable yet, is not kept: it is asked again once a retry interval has
    /// passed, so the first visit after the game boots is not left without a plane for as long as it
    /// stands. Another visit, another save or a timeline reset forgets everything: nothing outside the editor asks,
    /// so what ends a visit is told by the keys the next ask carries and not by an ask made elsewhere. KSP- and SCANsat-type-free: the read itself and the clock are the caller's.
    /// </summary>
    internal sealed class SavedPlaneCache
    {
        private readonly Func<string, short[,]?> _read;
        private readonly Func<double> _now;
        private readonly double _retryAfterSeconds;
        private readonly Dictionary<string, short[,]> _planes = new Dictionary<string, short[,]>();
        private readonly Dictionary<string, double> _retryAt = new Dictionary<string, double>();
        private readonly Action<string>? _onFirstUnknown;
        private readonly HashSet<string> _toldUnknown = new HashSet<string>();
        private object? _visit;
        private object? _save;
        private int _forgetRequested;
        private int _forgotten;

        /// <param name="read">Reads one body's plane from the save, or null where the save cannot say.</param>
        /// <param name="now">Seconds, from any clock that does not run backwards.</param>
        /// <param name="retryAfterSeconds">How long a read that could not say waits before it is asked again.</param>
        /// <param name="onFirstUnknown">Told once for each body in a scene the first time the save could not say, so the log can name it.</param>
        public SavedPlaneCache(Func<string, short[,]?> read, Func<double> now, double retryAfterSeconds, Action<string>? onFirstUnknown = null)
        {
            _onFirstUnknown = onFirstUnknown;
            _read = read;
            _now = now;
            _retryAfterSeconds = retryAfterSeconds;
        }

        /// <summary>Forget every plane before the next answer, from whichever thread asks, as after a quickload.</summary>
        public void RequestForget() => System.Threading.Interlocked.Increment(ref _forgetRequested);

        /// <summary>The body's plane, or null where the save has not been able to say. Never an empty plane for one it could not read.</summary>
        /// <param name="visit">Anything that is a new object on each visit to the editor.</param>
        /// <param name="save">Anything that is a new object on each loaded save.</param>
        public short[,]? Get(string bodyName, object? visit, object? save)
        {
            var requested = System.Threading.Volatile.Read(ref _forgetRequested);
            if (requested != _forgotten || !ReferenceEquals(visit, _visit) || !ReferenceEquals(save, _save))
            {
                _planes.Clear();
                _retryAt.Clear();
                _toldUnknown.Clear();
                _visit = visit;
                _save = save;
                _forgotten = requested;
            }

            if (_planes.TryGetValue(bodyName, out var kept))
            {
                return kept;
            }

            if (_retryAt.TryGetValue(bodyName, out var at) && _now() < at)
            {
                return null;
            }

            var plane = _read(bodyName);
            if (plane == null)
            {
                _retryAt[bodyName] = _now() + _retryAfterSeconds;
                if (_toldUnknown.Add(bodyName)) _onFirstUnknown?.Invoke(bodyName);
                return null;
            }

            _retryAt.Remove(bodyName);
            _planes[bodyName] = plane;
            return plane;
        }
    }
}
