using System;
using System.Collections.Generic;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One loaded part camera as the main thread read it this tick.</summary>
    public readonly struct PlannedCamera
    {
        public PlannedCamera(uint flightId, string vesselId, bool hasViewers, double partEndUt)
        {
            FlightId = flightId;
            VesselId = vesselId;
            HasViewers = hasViewers;
            PartEndUt = partEndUt;
        }

        /// <summary>The camera's own id, Kerbcast's <c>CameraView.FlightId</c>, not its part's flightID.</summary>
        public uint FlightId { get; }

        /// <summary>The craft the camera is on, in the <c>vessel.id.ToString()</c> form craft knowledge keys on.</summary>
        public string VesselId { get; }

        /// <summary>Whether the sidecar is asking for the camera's frames.</summary>
        public bool HasViewers { get; }

        /// <summary>The instant the camera's part went, or NaN while it is there.</summary>
        public double PartEndUt { get; }
    }

    /// <summary>
    /// One instruction for Kerbcast's <c>SetShownTime</c>. <see cref="Present"/>
    /// is the <c>null</c> instruction; otherwise the instant shown at game time
    /// <c>now</c> is <c>min(ShownUt + Rate * (now - AtUt), NotAfterUt, now)</c>.
    /// </summary>
    public readonly struct ShownTimeOrder
    {
        private ShownTimeOrder(uint flightId, bool present, double atUt, double shownUt, double rate,
            double notAfterUt, bool restart)
        {
            FlightId = flightId;
            Present = present;
            AtUt = atUt;
            ShownUt = shownUt;
            Rate = rate;
            NotAfterUt = notAfterUt;
            Restart = restart;
        }

        public static ShownTimeOrder Live(uint flightId) =>
            new ShownTimeOrder(flightId, true, 0, 0, 0, 0, false);

        public static ShownTimeOrder Past(uint flightId, double atUt, double shownUt, double rate,
            double notAfterUt, bool restart) =>
            new ShownTimeOrder(flightId, false, atUt, shownUt, rate, notAfterUt, restart);

        public uint FlightId { get; }
        public bool Present { get; }
        public double AtUt { get; }
        public double ShownUt { get; }
        public double Rate { get; }
        public double NotAfterUt { get; }
        public bool Restart { get; }
    }

    /// <summary>How a camera is being shown.</summary>
    public enum ShownMode
    {
        /// <summary>No instruction: the craft has never been heard from, so the camera is withheld.</summary>
        None,

        /// <summary>The camera streams the present and the browser holds it back by the delay.</summary>
        Live,

        /// <summary>The camera is drawn from Kerbcast's record, never past the edge.</summary>
        Past,

        /// <summary>The drawn instant runs ahead of game time until it reaches the present.</summary>
        Easing,
    }

    /// <summary>
    /// Which instant each loaded part camera shows, so a picture never reaches
    /// the command centre before the telemetry of the same instant could. A
    /// craft's edge is the newest instant the home command centre knows of it,
    /// and its delay is now minus the edge.
    /// <para>
    /// While the delay, in real seconds at the current warp, is within the
    /// browser's reach, the camera streams the present and the browser holds
    /// the video back by the delay. Beyond the reach the camera is drawn at the
    /// edge from Kerbcast's record, and it eases back to the present once the
    /// delay is below two thirds of the reach. A camera first planned, or one
    /// that gains a viewer while it streams the present, has no held video, so
    /// it starts at the edge and eases, where the record can draw the edge. A
    /// drop out of high warp leaves too few frames held per game second, so it
    /// is redrawn the same way. A camera whose part has gone is always drawn
    /// from the record. A camera on a craft the centre has never heard from is
    /// sent nothing, and Kerbcast withholds it while the lock asks for unordered
    /// cameras to be withheld.
    /// </para>
    /// </summary>
    public sealed class ShownTimePlanner
    {
        /// <summary>
        /// Real seconds of delay the browser can hold, for every camera: the
        /// encoded hold's 256 MiB at an assumed 570 KB a second is about 470 s,
        /// rounded down because the bitrate has not been measured.
        /// </summary>
        public const double DefaultReachRealSeconds = 400.0;

        /// <summary>The share of the reach the delay must fall below before a camera drawn from the record goes back to the present.</summary>
        public const double LiveBelowShareOfReach = 2.0 / 3.0;

        /// <summary>Game seconds shown per game second while the drawn instant catches up.</summary>
        public const double EaseRate = 1.5;

        /// <summary>The least delay, in game seconds, worth starting a camera at the edge for.</summary>
        public const double StartPastAboveSeconds = 1.0;

        /// <summary>The warp above which the browser holds fewer than ten frames per game second at 30 frames a second.</summary>
        public const double ThinHoldAboveWarp = 3.0;

        /// <summary>The least history kept, in game seconds, before any long delay has been seen.</summary>
        public const double HistoryFloorSeconds = 1800.0;

        /// <summary>How long a departed part's camera stays drawable after its part went, in game seconds.</summary>
        public const double AfterEndSeconds = 300.0;

        /// <summary>History kept beyond the longest delay seen, as a share of it.</summary>
        public const double HistoryMargin = 0.25;

        private sealed class Camera
        {
            public ShownMode Mode = ShownMode.None;
            public double Drawn = double.NegativeInfinity;
            public double LastUt = double.NaN;
            public bool HadViewers;
            public bool RestartPending;
        }

        private readonly Dictionary<uint, Camera> _cameras = new Dictionary<uint, Camera>();
        private readonly Dictionary<string, double> _lastDelay = new Dictionary<string, double>();
        private readonly List<KeyValuePair<double, double>> _warps = new List<KeyValuePair<double, double>>();
        private readonly double _reachRealSeconds;
        private double _longestDelay;
        private double _lastWarp = 1.0;

        public ShownTimePlanner(double reachRealSeconds = DefaultReachRealSeconds)
        {
            _reachRealSeconds = reachRealSeconds;
        }

        /// <summary>
        /// The game seconds of history Kerbcast should keep: the longest delay
        /// seen, with a margin and the time a departed camera stays drawable,
        /// never below <see cref="HistoryFloorSeconds"/>.
        /// </summary>
        public double HistorySeconds =>
            Math.Max(HistoryFloorSeconds, _longestDelay * (1 + HistoryMargin)) + AfterEndSeconds;

        /// <summary>The longest delay the history covers, in game seconds, for saving with the game.</summary>
        public double LongestDelay => _longestDelay;

        /// <summary>
        /// A game was loaded. The history covers at once the longest delay
        /// already known for it, so a save made before any craft is flown
        /// keeps enough: a save keeps only the history in force when it is
        /// made, and what it drops cannot be recovered.
        /// </summary>
        /// <param name="savedLongestDelay">The figure stored with the save, or null for a save that has none.</param>
        /// <param name="knownDelays">The current delay to each craft the home command centre has heard of, in game seconds.</param>
        public void OnLoaded(double? savedLongestDelay, IEnumerable<double> knownDelays)
        {
            _longestDelay = 0;
            if (savedLongestDelay.HasValue && IsDelay(savedLongestDelay.Value)) _longestDelay = savedLongestDelay.Value;
            foreach (var delay in knownDelays)
                if (IsDelay(delay) && delay > _longestDelay) _longestDelay = delay;
        }

        private static bool IsDelay(double seconds) => !double.IsNaN(seconds) && !double.IsInfinity(seconds) && seconds > 0;

        /// <summary>The mode a camera is in, <see cref="ShownMode.None"/> for one never planned.</summary>
        public ShownMode ModeOf(uint flightId) =>
            _cameras.TryGetValue(flightId, out var c) ? c.Mode : ShownMode.None;

        /// <summary>Forgets every camera and craft, for a different game, whose cameras are not this game's.</summary>
        public void Forget()
        {
            _cameras.Clear();
            _lastDelay.Clear();
        }

        /// <summary>
        /// Sends every camera's order again, with a restart where it is drawn
        /// from the record, keeping the instant each one has reached. For a new
        /// lock tenure, such as after a scene change, in which Kerbcast holds no
        /// instructions but keeps the cameras with the same ids.
        /// </summary>
        public void Reissue()
        {
            foreach (var c in _cameras.Values)
                if (c.Mode == ShownMode.Past || c.Mode == ShownMode.Easing) c.RestartPending = true;
        }

        /// <summary>
        /// Records that Kerbcast did not take a camera's order. A restart in it
        /// is sent again with the next order, since Kerbcast acts on a restart
        /// only in a call it accepts.
        /// </summary>
        public void Refused(uint flightId)
        {
            if (_cameras.TryGetValue(flightId, out var c) && c.Mode != ShownMode.Live) c.RestartPending = true;
        }

        /// <param name="cameras">Every loaded part camera this tick. Command feeds and crew cameras are left out by the caller.</param>
        /// <param name="edgeUt">The newest instant the home command centre knows of a craft, by its vessel id, or null when it knows nothing.</param>
        /// <param name="nowUt">Game time now.</param>
        /// <param name="warp">Game seconds per real second now.</param>
        /// <param name="drawable">Whether Kerbcast's record can draw a camera at an instant, from <c>DrawableAt</c>.</param>
        /// <returns>One instruction per camera to send this tick. A camera on a craft never heard from gets none.</returns>
        public IReadOnlyList<ShownTimeOrder> Plan(
            IReadOnlyList<PlannedCamera> cameras,
            Func<string, double?> edgeUt,
            double nowUt,
            double warp,
            Func<uint, double, bool> drawable)
        {
            warp = Math.Max(warp, 1e-6);
            var warpDropped = warp < _lastWarp;
            _lastWarp = warp;
            NoteWarp(nowUt, warp);

            var orders = new List<ShownTimeOrder>(cameras.Count);
            var seen = new HashSet<uint>();
            foreach (var cam in cameras)
            {
                seen.Add(cam.FlightId);
                if (!_cameras.TryGetValue(cam.FlightId, out var state))
                {
                    state = new Camera();
                    _cameras[cam.FlightId] = state;
                }

                var viewerArrived = cam.HasViewers && !state.HadViewers;
                state.HadViewers = cam.HasViewers;

                var edge = edgeUt(cam.VesselId);
                /* A kept camera whose craft is gone is drawn at the delay its
                   craft last had, which is how far home is behind the wreck. */
                if ((edge == null || double.IsNaN(edge.Value)) && !double.IsNaN(cam.PartEndUt)
                    && _lastDelay.TryGetValue(cam.VesselId, out var lastDelay))
                    edge = nowUt - lastDelay;
                if (edge == null || double.IsNaN(edge.Value))
                {
                    state.Mode = ShownMode.None;
                    state.LastUt = nowUt;
                    continue;
                }

                var knownUt = Math.Min(edge.Value, nowUt);
                var delay = nowUt - knownUt;
                _lastDelay[cam.VesselId] = delay;
                /* Core keeps a destroyed craft's last edge for the session, so its delay grows without end.
                   Once the edge has passed the part's end nothing later is drawn, so it no longer counts. */
                var needsHistory = double.IsNaN(cam.PartEndUt) || knownUt < cam.PartEndUt;
                if (needsHistory && delay > _longestDelay) _longestDelay = delay;
                var dt = double.IsNaN(state.LastUt) ? 0 : Math.Max(0, nowUt - state.LastUt);
                state.LastUt = nowUt;

                var next = NextMode(state.Mode, cam, delay / warp, delay, knownUt, viewerArrived, warpDropped,
                    drawable);
                /* Kerbcast never moves a shown instant back without a restart,
                   so every move from the present to the record carries one, and
                   so does a newly watched camera, which starts a new picture. */
                var restart = (state.RestartPending && next != ShownMode.Live)
                    || (next != ShownMode.Live && (state.Mode == ShownMode.Live || state.Mode == ShownMode.None))
                    || (next == ShownMode.Past && viewerArrived);
                state.RestartPending = false;

                if (next == ShownMode.Easing)
                {
                    var drawn = restart || double.IsNegativeInfinity(state.Drawn)
                        ? knownUt
                        : state.Drawn + EaseRate * dt;
                    if (drawn < nowUt)
                    {
                        state.Mode = ShownMode.Easing;
                        state.Drawn = drawn;
                        orders.Add(ShownTimeOrder.Past(cam.FlightId, nowUt, drawn, EaseRate,
                            double.PositiveInfinity, restart));
                        continue;
                    }

                    next = ShownMode.Live;
                }

                if (next == ShownMode.Live)
                {
                    state.Mode = ShownMode.Live;
                    state.Drawn = nowUt;
                    orders.Add(ShownTimeOrder.Live(cam.FlightId));
                    continue;
                }

                /* A forward jump of the edge is caught up at the easing rate, so
                   no instant is skipped. A backward move is sent as the edge
                   without a restart, and Kerbcast holds the picture until the
                   edge passes what it showed. */
                var target = restart || double.IsNegativeInfinity(state.Drawn)
                    ? knownUt
                    : Math.Min(knownUt, state.Drawn + EaseRate * dt);
                state.Mode = ShownMode.Past;
                state.Drawn = restart ? target : Math.Max(target, state.Drawn);
                orders.Add(ShownTimeOrder.Past(cam.FlightId, nowUt, target,
                    target < knownUt ? EaseRate : 1.0, knownUt, restart));
            }

            /* A camera not loaded this tick keeps its state: switching to another
               craft and back brings the same ids back. It counts as unwatched
               while away, so it starts a new picture when it is watched again. */
            foreach (var pair in _cameras)
                if (!seen.Contains(pair.Key)) pair.Value.HadViewers = false;

            return orders;
        }

        private ShownMode NextMode(ShownMode mode, PlannedCamera cam, double realDelay, double delay,
            double knownUt, bool viewerArrived, bool warpDropped, Func<uint, double, bool> drawable)
        {
            if (!double.IsNaN(cam.PartEndUt)) return ShownMode.Past;
            if (realDelay > _reachRealSeconds) return ShownMode.Past;

            switch (mode)
            {
                case ShownMode.Past:
                    return realDelay >= _reachRealSeconds * LiveBelowShareOfReach ? ShownMode.Past : ShownMode.Easing;

                case ShownMode.Easing:
                    return ShownMode.Easing;

                default:
                    /* A camera with nothing held, or a hold thinned by high warp,
                       is redrawn from the edge where the record can draw it, and
                       otherwise waits on live video. */
                    var noHold = (viewerArrived || mode == ShownMode.None) && delay >= StartPastAboveSeconds;
                    var thinHold = warpDropped && HeldThinly(knownUt);
                    if ((noHold || thinHold) && drawable(cam.FlightId, knownUt)) return ShownMode.Easing;
                    return ShownMode.Live;
            }
        }

        private void NoteWarp(double nowUt, double warp)
        {
            _warps.Add(new KeyValuePair<double, double>(nowUt, warp));
            var keepFrom = nowUt - Math.Max(_longestDelay, 1.0);
            var drop = 0;
            while (drop < _warps.Count - 1 && _warps[drop + 1].Key <= keepFrom) drop++;
            if (drop > 0) _warps.RemoveRange(0, drop);
        }

        /* Whether any of the game time from the edge to now ran above the
           thin-hold warp. Each sample's warp holds until the next sample. */
        private bool HeldThinly(double fromUt)
        {
            for (var i = 0; i < _warps.Count; i++)
            {
                var until = i + 1 < _warps.Count ? _warps[i + 1].Key : double.PositiveInfinity;
                if (until > fromUt && _warps[i].Value > ThinHoldAboveWarp) return true;
            }

            return false;
        }
    }
}
