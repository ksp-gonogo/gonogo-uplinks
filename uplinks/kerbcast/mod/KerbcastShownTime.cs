using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// Tells each part camera which game instant to show, so its picture arrives
    /// at the home command centre's delay, and asks Kerbcast to keep enough
    /// history for the longest delay. Runs on the main thread, after the lock is
    /// held, on a Kerbcast that implements <see cref="ApiFeature.ShownTime"/>.
    /// </summary>
    public sealed class KerbcastShownTime
    {
        /// <summary>How often the history length is sent again while it holds steady, in real seconds.</summary>
        public const double HistoryBeatSeconds = 1.0;

        private readonly ShownTimePlanner _planner;
        private readonly List<PlannedCamera> _planned = new List<PlannedCamera>();
        private int _tenure = -1;
        private double _historySent = double.NaN;
        private double? _historyBeat;

        public KerbcastShownTime(ShownTimePlanner? planner = null)
        {
            _planner = planner ?? new ShownTimePlanner();
        }

        /// <summary>The longest delay the history covers, in game seconds, for saving with the game.</summary>
        public double LongestDelay => _planner.LongestDelay;

        /// <summary>
        /// A game was loaded. The next tick asks for history covering the
        /// longest of <paramref name="savedLongestDelay"/> and
        /// <paramref name="knownDelays"/> before any order is sent.
        /// </summary>
        public void OnGameLoaded(double? savedLongestDelay, IEnumerable<double> knownDelays)
        {
            _planner.Forget();
            _planner.OnLoaded(savedLongestDelay, knownDelays);
            _historySent = double.NaN;
            _historyBeat = null;
        }

        /// <param name="kerbcast">Kerbcast in this scene.</param>
        /// <param name="tenure">The lock tenure, which changes each time the lock is taken anew.</param>
        /// <param name="loadedCraft">Every loaded craft, by <c>Vessel.id</c>.</param>
        /// <param name="edgeUt">The newest instant of a craft's telemetry every command centre mission control views from has received, by its <c>Vessel.id</c> string, or null when one has received nothing.</param>
        /// <param name="nowUt">Game time now.</param>
        /// <param name="warp">Game seconds per real second now.</param>
        /// <param name="realSeconds">Real time now, in seconds.</param>
        public void Tick(
            IKerbcast kerbcast,
            int tenure,
            IReadOnlyList<Guid> loadedCraft,
            Func<string, double?> edgeUt,
            double nowUt,
            double warp,
            double realSeconds)
        {
            var command = kerbcast.Command;
            SendHistory(command, realSeconds);

            if (tenure != _tenure)
            {
                _planner.Reissue();
                _tenure = tenure;
            }

            _planned.Clear();
            foreach (var craft in loadedCraft)
                foreach (var view in kerbcast.Cameras.CamerasFor(craft))
                    Add(view);
            foreach (var view in KerbcastApiMinor6.KeptCameras(kerbcast))
                Add(view);

            var orders = _planner.Plan(_planned, edgeUt, nowUt, warp,
                (flightId, ut) => KerbcastApiMinor6.DrawableAt(command, flightId, ut) == UndrawnReason.None);
            foreach (var order in orders)
            {
                if (KerbcastApiMinor6.Send(command, order) != ShownTimeResult.Ok) _planner.Refused(order.FlightId);
            }

            /* The planner may have met a longer delay this tick: ask for it now, not at the next beat. */
            SendHistory(command, realSeconds);
        }

        private void Add(CameraView view)
        {
            if (view == null || view.Kind != CameraKind.Part || view.PartFlightId == 0) return;
            _planned.Add(new PlannedCamera(view.FlightId, view.VesselId.ToString(),
                KerbcastApiMinor6.HasViewers(view), KerbcastApiMinor6.PartEndUt(view)));
        }

        private void SendHistory(ICommand command, double realSeconds)
        {
            var seconds = _planner.HistorySeconds;
            if (seconds == _historySent && _historyBeat.HasValue && realSeconds - _historyBeat.Value < HistoryBeatSeconds) return;
            if (KerbcastApiMinor6.KeepHistory(command, seconds))
            {
                _historySent = seconds;
                _historyBeat = realSeconds;
            }
        }
    }

    /// <summary>The members Kerbcast API 1.6 added, each behind a method of its own so an older Kerbcast.API never has to resolve them.</summary>
    public static class KerbcastApiMinor6
    {
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static IReadOnlyList<CameraView> KeptCameras(IKerbcast kerbcast) =>
            kerbcast.Cameras.KeptCameras() ?? (IReadOnlyList<CameraView>)Array.Empty<CameraView>();

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static bool HasViewers(CameraView view) => view.HasViewers;

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static double PartEndUt(CameraView view) => view.PartEndUt;

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static UndrawnReason DrawableAt(ICommand command, uint flightId, double ut) =>
            command.DrawableAt(flightId, ut);

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static bool KeepHistory(ICommand command, double seconds) =>
            command.KeepHistory(seconds, KerbcastAuthority.Owner);

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static ShownTimeResult Send(ICommand command, ShownTimeOrder order) =>
            command.SetShownTime(order.FlightId, order.Present ? null : new ShownTime
            {
                AtUt = order.AtUt,
                ShownUt = order.ShownUt,
                Rate = order.Rate,
                NotAfterUt = order.NotAfterUt,
                Restart = order.Restart,
            }, KerbcastAuthority.Owner);
    }
}
