using System;
using System.Collections.Generic;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One part or kerbal camera as the main thread read it this tick.</summary>
    public readonly struct PlannedCamera
    {
        public PlannedCamera(uint flightId, string vesselId, bool hasViewers, double partEndUt,
            bool viewersReplaced = false, bool inContact = false)
        {
            FlightId = flightId;
            VesselId = vesselId;
            HasViewers = hasViewers;
            PartEndUt = partEndUt;
            ViewersReplaced = viewersReplaced;
            InContact = inContact;
        }

        /// <summary>The camera's own id, Kerbcast's <c>CameraView.FlightId</c>, not its part's flightID.</summary>
        public uint FlightId { get; }

        /// <summary>The craft the camera is on, in the <c>vessel.id.ToString()</c> form craft knowledge keys on.</summary>
        public string VesselId { get; }

        /// <summary>Whether the sidecar is asking for the camera's frames.</summary>
        public bool HasViewers { get; }

        /// <summary>The instant the camera's part went, or NaN while it is there.</summary>
        public double PartEndUt { get; }

        /// <summary>Whether everyone who was watching has gone and someone new watches, with <see cref="HasViewers"/> true throughout.</summary>
        public bool ViewersReplaced { get; }

        /// <summary>Whether the craft has a link home now.</summary>
        public bool InContact { get; }
    }

    /// <summary>
    /// One instruction for Kerbcast's <c>SetShownTime</c>. <see cref="Present"/>
    /// is the <c>null</c> instruction; otherwise the instant shown at game time
    /// <c>now</c> is <c>min(ShownUt + Rate * (now - AtUt), NotAfterUt, now)</c>.
    /// </summary>
    public readonly struct ShownTimeOrder
    {
        private ShownTimeOrder(uint flightId, bool present, double atUt, double shownUt, double rate,
            double notAfterUt, bool restart, double edgeUt, string? siteKey = null, double siteUntilUt = double.NaN)
        {
            FlightId = flightId;
            Present = present;
            AtUt = atUt;
            ShownUt = shownUt;
            Rate = rate;
            NotAfterUt = notAfterUt;
            Restart = restart;
            EdgeUt = edgeUt;
            SiteKey = siteKey;
            SiteUntilUt = siteUntilUt;
        }

        public static ShownTimeOrder Live(uint flightId) =>
            new ShownTimeOrder(flightId, true, 0, 0, 0, 0, false, 0);

        public static ShownTimeOrder Past(uint flightId, double atUt, double shownUt, double rate,
            double notAfterUt, bool restart, double? edgeUt = null) =>
            new ShownTimeOrder(flightId, false, atUt, shownUt, rate, notAfterUt, restart, edgeUt ?? notAfterUt);

        /// <summary>This order, showing a network from member <paramref name="siteKey"/> until the instant shown reaches <paramref name="untilUt"/>.</summary>
        public ShownTimeOrder From(string siteKey, double untilUt) =>
            new ShownTimeOrder(FlightId, Present, AtUt, ShownUt, Rate, NotAfterUt, Restart, EdgeUt, siteKey, untilUt);

        public uint FlightId { get; }
        public bool Present { get; }
        public double AtUt { get; }
        public double ShownUt { get; }
        public double Rate { get; }
        public double NotAfterUt { get; }
        public bool Restart { get; }

        /* The newest instant of the record this order was planned from, which NotAfterUt may run a lead past. */
        public double EdgeUt { get; }

        /// <summary>The member a network is shown from, or null for the one Kerbcast chooses.</summary>
        public string? SiteKey { get; }

        /// <summary>The instant at which Kerbcast chooses the member again; not a number with no <see cref="SiteKey"/>.</summary>
        public double SiteUntilUt { get; }
    }

    /// <summary>How a camera is being shown.</summary>
    public enum ShownMode
    {
        /// <summary>No instruction: nothing has arrived from the craft, ever or since a load, so the camera is withheld.</summary>
        None,

        /// <summary>The camera streams the present and the browser holds it back by the delay.</summary>
        Live,

        /// <summary>The camera is drawn from Kerbcast's record, never past the edge.</summary>
        Past,

        /// <summary>The drawn instant runs ahead of game time until it reaches the present.</summary>
        Easing,
    }

    /// <summary>The delay a camera was last shown at, in game seconds, and the game time it was.</summary>
    public readonly struct CameraDelay
    {
        public CameraDelay(double seconds, double atUt)
        {
            Seconds = seconds;
            AtUt = atUt;
        }

        public double Seconds { get; }
        public double AtUt { get; }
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
    /// delay is below two thirds of the reach. A camera nobody watches has no
    /// held video, so within the reach it waits on the edge, where the record can
    /// draw the edge, and otherwise streams the present; a viewer who arrives is
    /// shown the edge, and the camera eases from there. Where the record cannot
    /// draw the edge as they arrive, it is tried again until the edge reaches
    /// the first live picture they were sent. A new picture is started
    /// when a viewer leaves, never once the next one has arrived, so the first
    /// frame they are sent belongs to the same picture as those after it. One the
    /// record has not yet reached the edge of is sent nothing until it has. A
    /// drop out of high warp leaves too few frames held per game second, so it
    /// is redrawn the same way. A camera whose part has gone is always drawn
    /// from the record, and where its craft had a link while the part was last
    /// there, so the end was heard, it is drawn on past the end at the delay the
    /// craft had, wherever the edge stops. A camera on a craft the centre has never heard from is
    /// sent nothing, and Kerbcast withholds it while the lock asks for unordered
    /// cameras to be withheld.
    /// </para>
    /// <para>
    /// Straight after a load a craft's edge is the time of the state the save
    /// kept, which can be far behind the game clock. Until something from the
    /// craft has arrived since the load, shown by its edge rising,
    /// its cameras are sent nothing and Kerbcast
    /// withholds them. A craft switch is not a load: cameras are ordered from
    /// the edge at once.
    /// When the edge first reaches an instant since the load, a camera drawn
    /// from the record that is behind it starts a new picture there, and nothing
    /// between is caught up.
    /// </para>
    /// </summary>
    public sealed class ShownTimePlanner
    {
        /// <summary>
        /// Real seconds of delay the browser can hold, for every camera: the
        /// encoded hold's 256 MiB at the busiest stream measured on the Deck, an
        /// Hd ascent averaging about 1.2 MB a second, is about 225 s, rounded
        /// down. A quieter stream holds more (Sd in orbit about 530 s), and a
        /// delay between this and what it holds is drawn from the record.
        /// </summary>
        public const double DefaultReachRealSeconds = 200.0;

        /// <summary>The share of the reach the delay must fall below before a camera drawn from the record goes back to the present.</summary>
        public const double LiveBelowShareOfReach = 2.0 / 3.0;

        /// <summary>Game seconds shown per game second while the drawn instant catches up.</summary>
        public const double EaseRate = 1.5;

        /* The longest a shown instant is allowed to run ahead of the edge, in seconds of play; above 1x warp it is
           that many times the warp in game time. */
        public const double LeadCapSeconds = 1.0;

        /* How much longer than the recent interval between plans the lead is, so an order a little late still finds
           the picture moving. */
        public const double LeadMargin = 1.25;

        /// <summary>The least delay, in game seconds, worth starting a camera at the edge for.</summary>
        public const double StartPastAboveSeconds = 1.0;

        /// <summary>The warp above which the browser holds fewer than ten frames per game second at 30 frames a second.</summary>
        public const double ThinHoldAboveWarp = 3.0;

        /// <summary>The least history kept, in game seconds, before any long delay has been seen.</summary>
        public const double HistoryFloorSeconds = 1800.0;

        /// <summary>How long a departed part's camera stays drawable after its part went, in game seconds.</summary>
        public const double AfterEndSeconds = 300.0;

        /// <summary>How far past its part's end, in game seconds, a camera whose end was heard is shown, so Kerbcast calls it ended.</summary>
        public const double PastEndSeconds = 1.0;

        /// <summary>History kept beyond the longest delay seen, as a share of it.</summary>
        public const double HistoryMargin = 0.25;

        private sealed class Camera
        {
            public ShownMode Mode = ShownMode.None;
            public double Drawn = double.NegativeInfinity;
            public double LastUt = double.NaN;
            public bool HadViewers;
            /* Whether anyone has watched since the last restart. */
            public bool Watched;
            public bool RestartPending;
            public bool HeardSinceLoad;
            /* Whether the craft had a link the last time the camera's part was there. */
            public bool InContactAlive;
            /* The craft's edge as this camera last saw it, NaN before it has seen one. */
            public double Edge = double.NaN;
            /* The plans in a row that found the edge no later than before. */
            public int PlansSinceEdgeRose = QuietPlans;
            /* The plans in a row that found a known edge standing. A camera that has seen no edge yet has none. */
            public int PlansStood;
            /* The game time between the last two plans. */
            public double Interval;
            /* The last order for a past instant, null when the last one was for the present. */
            public ShownTimeOrder? Sent;
            /* The game time up to which a viewer was sent nothing they could be shown at the edge: until the edge
               passes it, the browser is still waiting for its first live picture. */
            public double NothingHeldBefore = double.NegativeInfinity;
        }

        /* The edge is moved on another thread, so one plan can find it unmoved while it still is moving. */
        private const int QuietPlans = 2;

        private readonly Dictionary<uint, Camera> _cameras = new Dictionary<uint, Camera>();
        private readonly Dictionary<string, double> _lastDelay = new Dictionary<string, double>();
        private readonly Dictionary<uint, CameraDelay> _cameraDelay = new Dictionary<uint, CameraDelay>();
        private double _lastPlanUt = double.NaN;
        private readonly Dictionary<string, double> _drawnDelay = new Dictionary<string, double>();
        private readonly Dictionary<string, double> _edgeAtLastPlan = new Dictionary<string, double>();
        private readonly HashSet<string> _arrivedSinceLoad = new HashSet<string>();
        private readonly List<KeyValuePair<double, double>> _warps = new List<KeyValuePair<double, double>>();
        private readonly double _reachRealSeconds;
        private double _longestDelay;
        private double _lastWarp = 1.0;

        /* NaN until a load, then the game time of the first plan after it. */
        private double _loadUt = double.NaN;
        private bool _loadPending;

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

        /// <summary>Has the history cover <paramref name="seconds"/> of delay as well, for a camera planned elsewhere.</summary>
        public void Cover(double seconds)
        {
            if (IsDelay(seconds) && seconds > _longestDelay) _longestDelay = seconds;
        }

        /// <summary>
        /// A game was loaded. The history covers at once the longest delay
        /// already known for it, so a save made before any craft is flown
        /// keeps enough: a save keeps only the history in force when it is
        /// made, and what it drops cannot be recovered.
        /// </summary>
        /// <param name="savedLongestDelay">The figure stored with the save, or null for a save that has none.</param>
        /// <param name="knownDelays">The current delay to each craft the home command centre has heard of, in game seconds.</param>
        /// <param name="savedCameraDelays">The figures of <see cref="CameraDelays"/> stored with the save.</param>
        public void OnLoaded(double? savedLongestDelay, IEnumerable<double> knownDelays,
            IReadOnlyDictionary<uint, CameraDelay>? savedCameraDelays = null)
        {
            if (savedCameraDelays != null)
                foreach (var pair in savedCameraDelays)
                    _cameraDelay[pair.Key] = pair.Value;
            _longestDelay = 0;
            if (savedLongestDelay.HasValue && IsDelay(savedLongestDelay.Value)) _longestDelay = savedLongestDelay.Value;
            foreach (var delay in knownDelays)
                if (IsDelay(delay) && delay > _longestDelay) _longestDelay = delay;
        }

        private static bool IsDelay(double seconds) => !double.IsNaN(seconds) && !double.IsInfinity(seconds) && seconds > 0;

        /// <summary>
        /// The delay each camera was last shown at, for saving with the game, so
        /// a camera whose craft has no edge after a load can still be drawn to
        /// its end. A figure older than the history is left out.
        /// </summary>
        public IReadOnlyDictionary<uint, CameraDelay> CameraDelays
        {
            get
            {
                var kept = new Dictionary<uint, CameraDelay>();
                foreach (var pair in _cameraDelay)
                    if (double.IsNaN(_lastPlanUt) || _lastPlanUt - pair.Value.AtUt <= HistorySeconds)
                        kept[pair.Key] = pair.Value;
                return kept;
            }
        }

        /// <summary>
        /// The delay in game seconds the craft's cameras were drawn or held at
        /// by the last plan, or null where that plan had nothing to show of it.
        /// </summary>
        public double? DelayOf(string vesselId) =>
            _drawnDelay.TryGetValue(vesselId, out var delay) ? delay : (double?)null;

        /// <summary>Nothing is being planned, so no craft has a delay to say.</summary>
        public void Idle() => _drawnDelay.Clear();

        /// <summary>The mode a camera is in, <see cref="ShownMode.None"/> for one never planned.</summary>
        public ShownMode ModeOf(uint flightId) =>
            _cameras.TryGetValue(flightId, out var c) ? c.Mode : ShownMode.None;

        /// <summary>Forgets every camera and craft, for a different game, whose cameras are not this game's.</summary>
        public void Forget()
        {
            _cameras.Clear();
            _lastDelay.Clear();
            _cameraDelay.Clear();
            _lastPlanUt = double.NaN;
            _drawnDelay.Clear();
            _edgeAtLastPlan.Clear();
            _arrivedSinceLoad.Clear();
            _loadUt = double.NaN;
            _loadPending = true;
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

        /// <param name="cameras">Every part and kerbal camera to show this tick. Command feeds are left out by the caller.</param>
        /// <param name="edgeUt">The newest instant the home command centre knows of a craft, by its vessel id, or null when it knows nothing.</param>
        /// <param name="nowUt">Game time now.</param>
        /// <param name="warp">Game seconds per real second now.</param>
        /// <param name="drawable">Whether Kerbcast's record can draw a camera at an instant, from <c>DrawableAt</c>.</param>
        /// <param name="unrecorded">Whether an instant is one Kerbcast's record has not reached for a camera.</param>
        /// <returns>One instruction per camera to send this tick. A camera on a craft with nothing to show gets none.</returns>
        public IReadOnlyList<ShownTimeOrder> Plan(
            IReadOnlyList<PlannedCamera> cameras,
            Func<string, double?> edgeUt,
            double nowUt,
            double warp,
            Func<uint, double, bool> drawable,
            Func<uint, double, bool>? unrecorded = null)
        {
            if (_loadPending)
            {
                _loadUt = nowUt;
                _loadPending = false;
            }

            _lastPlanUt = nowUt;
            warp = Math.Max(warp, 1e-6);
            var warpDropped = warp < _lastWarp;
            _lastWarp = warp;
            NoteWarp(nowUt, warp);

            _drawnDelay.Clear();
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

                var viewerArrived = cam.HasViewers && (!state.HadViewers || cam.ViewersReplaced);
                state.HadViewers = cam.HasViewers;
                if (double.IsNaN(cam.PartEndUt)) state.InContactAlive = cam.InContact;

                var edge = edgeUt(cam.VesselId);
                var arrived = edge == null || double.IsNaN(edge.Value) || HasArrivedSinceLoad(cam.VesselId, edge.Value, nowUt);
                /* A kept camera whose craft has no edge is drawn at the delay its
                   craft last had, which is how far home is behind the wreck. A part
                   that broke off before it ended is on a craft never heard from, so
                   the camera's own last delay stands in. */
                if ((edge == null || double.IsNaN(edge.Value)) && !double.IsNaN(cam.PartEndUt))
                {
                    if (_lastDelay.TryGetValue(cam.VesselId, out var craftDelay))
                        edge = nowUt - craftDelay;
                    else if (_cameraDelay.TryGetValue(cam.FlightId, out var own))
                        edge = nowUt - own.Seconds;
                }
                if (edge == null || double.IsNaN(edge.Value))
                {
                    state.Mode = ShownMode.None;
                    state.LastUt = nowUt;
                    continue;
                }

                var knownUt = ToTheEnd(state, cam, Math.Min(edge.Value, nowUt), nowUt);
                var delay = nowUt - knownUt;
                /* Core keeps a destroyed craft's last edge for the session, so its delay grows without end.
                   Once the edge has passed the part's end nothing later is drawn, so it no longer counts. */
                var needsHistory = double.IsNaN(cam.PartEndUt) || knownUt < cam.PartEndUt;
                /* For a while after a load the edge can still be the capture time of the state the save kept, and
                   its age is no delay. A real delay longer than the floor is counted once the floor has passed. */
                var savedEdge = knownUt < _loadUt && nowUt - _loadUt < HistoryFloorSeconds;
                if (needsHistory && !savedEdge && delay > _longestDelay) _longestDelay = delay;

                /* An instant at or past a part's end draws no picture, only that the camera has ended. */
                /* The newest instant known can be from before the record began. Streaming the present then
                   would send a picture newer than the delay allows, so wait for the record to reach it. After a
                   load, any instant from before it that cannot be drawn is waited out too. */
                var beforeRecord = state.Mode == ShownMode.None && double.IsNaN(cam.PartEndUt)
                    && delay >= StartPastAboveSeconds
                    && (unrecorded?.Invoke(cam.FlightId, knownUt) == true
                        || (knownUt < _loadUt && !drawable(cam.FlightId, knownUt)));
                if ((!arrived && !(knownUt >= cam.PartEndUt)) || beforeRecord)
                {
                    state.Mode = ShownMode.None;
                    state.LastUt = nowUt;
                    continue;
                }
                /* Only an edge that is moving is one signal delay old: one that stands still, as through a loss of
                   signal, ages with the clock, and a wreck drawn at that age would stay that far behind. */
                var following = knownUt > state.Edge;
                var wentBack = knownUt < state.Edge;
                var edgeBefore = state.Edge;
                var stood = state.PlansStood >= QuietPlans;
                state.PlansStood = knownUt <= edgeBefore ? Math.Min(QuietPlans, state.PlansStood + 1) : 0;
                state.Edge = knownUt;
                if (following || !_lastDelay.ContainsKey(cam.VesselId)) _lastDelay[cam.VesselId] = delay;
                if (needsHistory && !savedEdge && (following || !_cameraDelay.ContainsKey(cam.FlightId)))
                    _cameraDelay[cam.FlightId] = new CameraDelay(delay, nowUt);
                _drawnDelay[cam.VesselId] = delay;
                var dt = double.IsNaN(state.LastUt) ? 0 : Math.Max(0, nowUt - state.LastUt);
                state.LastUt = nowUt;
                state.PlansSinceEdgeRose = following ? 0 : Math.Min(QuietPlans, state.PlansSinceEdgeRose + 1);
                var interval = Math.Max(dt, state.Interval);
                state.Interval = dt;
                /* The furthest Kerbcast can have drawn by now on the last order. */
                var reached = state.Sent is { } sent
                    ? Math.Min(Math.Min(sent.ShownUt + sent.Rate * (nowUt - sent.AtUt), sent.NotAfterUt), nowUt)
                    : double.NegativeInfinity;

                /* The first edge since the load ends the stored one: a jump from it is not a gap to ease across. An
                   edge ahead of the clock is left over from the game before the load. */
                if (!state.HeardSinceLoad && double.IsNaN(cam.PartEndUt) && edge.Value >= _loadUt && edge.Value <= nowUt)
                {
                    state.HeardSinceLoad = true;
                    var behind = (state.Mode == ShownMode.Past || state.Mode == ShownMode.Easing)
                        && knownUt > state.Drawn + EaseRate * dt + StartPastAboveSeconds;
                    viewerArrived |= behind;
                }

                /* An edge that stood and then moved further than easing covers was not being heard: what the camera saw
                   meanwhile never reached home, so the picture starts again at the edge. A jump with no standstill
                   before it is a delay that shortened or a late order, and is eased through. */
                var heardAgain = stood && knownUt > edgeBefore + EaseRate * dt + StartPastAboveSeconds;
                if (knownUt >= state.NothingHeldBefore) state.NothingHeldBefore = double.NegativeInfinity;
                var nothingHeld = delay >= StartPastAboveSeconds
                    && (!cam.HasViewers || viewerArrived || state.Mode == ShownMode.None
                        || knownUt < state.NothingHeldBefore);
                var next = NextMode(state.Mode, cam, delay / warp, knownUt, viewerArrived, nothingHeld, warpDropped,
                    drawable);
                if (next != ShownMode.Live) state.NothingHeldBefore = double.NegativeInfinity;
                if (next == ShownMode.Live && nothingHeld
                    && (!cam.HasViewers || viewerArrived || state.Mode == ShownMode.None))
                    state.NothingHeldBefore = nowUt;
                /* Kerbcast never moves a shown instant back without a restart,
                   so every move from the present to the record carries one.
                   Frames someone was sent belong to a picture that is over once
                   they leave, and the next starts then: Kerbcast can draw a new
                   viewer's first frame before this plan has seen them. */
                var restart = next != ShownMode.Live
                    && (state.RestartPending || heardAgain
                        || state.Mode == ShownMode.Live || state.Mode == ShownMode.None
                        || (state.Watched && (!cam.HasViewers || viewerArrived)));
                /* With nobody sent this picture yet, it starts at the edge. */
                var fromEdge = restart || !state.Watched || double.IsNegativeInfinity(state.Drawn);
                state.Watched = cam.HasViewers || (state.Watched && !restart);
                state.RestartPending = false;

                if (next == ShownMode.Easing)
                {
                    var drawn = fromEdge
                        ? knownUt
                        : Math.Max(state.Drawn + EaseRate * dt, reached);
                    if (drawn < nowUt)
                    {
                        state.Mode = ShownMode.Easing;
                        state.Drawn = drawn;
                        /* Easing runs on past the edge towards the present; with the edge standing, none of that
                           may be received. */
                        var until = state.PlansStood < QuietPlans ? double.PositiveInfinity : knownUt;
                        state.Sent = ShownTimeOrder.Past(cam.FlightId, nowUt, drawn, EaseRate,
                            until, restart, double.PositiveInfinity);
                        orders.Add(state.Sent.Value);
                        continue;
                    }

                    next = ShownMode.Live;
                }

                if (next == ShownMode.Live)
                {
                    state.Mode = ShownMode.Live;
                    state.Drawn = nowUt;
                    state.Sent = null;
                    orders.Add(ShownTimeOrder.Live(cam.FlightId));
                    continue;
                }

                /* A forward jump of the edge is caught up at the easing rate, so
                   no instant is skipped. A backward move is sent as the edge
                   without a restart, and Kerbcast holds the picture until the
                   edge passes what it showed. */
                var target = fromEdge
                    ? knownUt
                    : Math.Min(knownUt, state.Drawn + EaseRate * dt);
                var rate = target < knownUt ? EaseRate : 1.0;
                var notAfter = knownUt;
                /* An order that ended at the edge would hold the picture still until the next one. While the craft is
                   heard from, it runs on towards where the edge will be then; the viewer's page shows no frame before
                   its own clock reaches it. */
                if (state.PlansSinceEdgeRose < QuietPlans && !wentBack && double.IsNaN(cam.PartEndUt))
                {
                    notAfter += Math.Min(interval * LeadMargin, LeadCapSeconds * Math.Max(1.0, warp));
                    if (!fromEdge) target = Math.Max(target, Math.Min(reached, notAfter));
                }

                state.Mode = ShownMode.Past;
                state.Drawn = restart ? target : Math.Max(Math.Max(target, state.Drawn), reached);
                state.Sent = ShownTimeOrder.Past(cam.FlightId, nowUt, target, rate, notAfter, restart, knownUt);
                orders.Add(state.Sent.Value);
            }

            /* A camera not loaded this tick keeps its state: switching to another
               craft and back brings the same ids back. It counts as unwatched
               while away, so it starts a new picture when it is watched again. */
            foreach (var pair in _cameras)
                if (!seen.Contains(pair.Key)) pair.Value.HadViewers = false;

            return orders;
        }

        /* Kerbcast says a camera has ended only once the shown instant passes its part's end, and a destroyed craft's
           edge stops at the last telemetry tick that saw it, which warp or a slow frame puts any distance short. A
           craft that had a link then was heard to the end; one that did not keeps its last instant. */
        private double ToTheEnd(Camera state, PlannedCamera cam, double knownUt, double nowUt)
        {
            if (double.IsNaN(cam.PartEndUt) || !state.InContactAlive) return knownUt;
            double delay;
            if (!_lastDelay.TryGetValue(cam.VesselId, out delay))
            {
                if (!_cameraDelay.TryGetValue(cam.FlightId, out var own)) return knownUt;
                delay = own.Seconds;
            }

            return Math.Max(knownUt, Math.Min(nowUt - delay, cam.PartEndUt + PastEndSeconds));
        }

        private bool HasArrivedSinceLoad(string vesselId, double edge, double nowUt)
        {
            if (double.IsNaN(_loadUt) || _arrivedSinceLoad.Contains(vesselId)) return true;
            var rose = _edgeAtLastPlan.TryGetValue(vesselId, out var before) && edge > before;
            _edgeAtLastPlan[vesselId] = edge;
            /* An edge ahead of the clock is left over from the game before the load. One that has not risen is the
               instant of the state the load started from, which is known at once and so is newer than the delay allows. */
            if (edge > nowUt || !rose) return false;
            _arrivedSinceLoad.Add(vesselId);
            return true;
        }

        private ShownMode NextMode(ShownMode mode, PlannedCamera cam, double realDelay, double knownUt,
            bool viewerArrived, bool nothingHeld, bool warpDropped, Func<uint, double, bool> drawable)
        {
            if (!double.IsNaN(cam.PartEndUt)) return ShownMode.Past;
            if (realDelay > _reachRealSeconds) return ShownMode.Past;

            switch (mode)
            {
                case ShownMode.Past when realDelay >= _reachRealSeconds * LiveBelowShareOfReach:
                    return ShownMode.Past;

                /* Only a picture someone is already watching has to catch up
                   without a jump. One with a new viewer starts afresh below. */
                case ShownMode.Past when cam.HasViewers && !viewerArrived:
                case ShownMode.Easing when cam.HasViewers && !viewerArrived:
                    return ShownMode.Easing;

                default:
                    /* A camera with nothing held, or a hold thinned by high warp,
                       is redrawn from the edge where the record can draw it, and
                       otherwise waits on live video. */
                    var thinHold = warpDropped && HeldThinly(knownUt);
                    if ((nothingHeld || thinHold) && drawable(cam.FlightId, knownUt))
                        return cam.HasViewers ? ShownMode.Easing : ShownMode.Past;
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
