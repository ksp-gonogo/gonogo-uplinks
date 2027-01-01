using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>The craft the game has a kerbal in: their own while they are on EVA.</summary>
    public readonly struct CrewPlace
    {
        public CrewPlace(Guid craft, bool onEva)
        {
            Craft = craft;
            OnEva = onEva;
        }

        public Guid Craft { get; }
        public bool OnEva { get; }
    }

    /// <summary>
    /// Tells each part camera which game instant to show, and each kerbal camera
    /// on a Kerbcast with <see cref="KerbcastApiMinor6.CrewStill"/>, so its
    /// picture arrives at the home command centre's delay, and asks Kerbcast to
    /// keep enough history for the longest delay. Runs on the main thread, after the lock is
    /// held, on a Kerbcast that implements <see cref="ApiFeature.ShownTime"/>.
    /// </summary>
    public sealed class KerbcastShownTime
    {
        /// <summary>How often the history length is sent again while it holds steady, in real seconds.</summary>
        public const double HistoryBeatSeconds = 1.0;

        /* How far past the instant a kerbal left a craft its edge may still be used, in game seconds: the edge of the
           craft they went to starts at that instant, but is told a sample or two later. */
        private const double HandoverSeconds = 5.0;

        /// <summary>
        /// How long, in real seconds, a camera is on no screen before the next
        /// screen to show it counts as a new viewer. Shorter than a page takes to
        /// load, and longer than a screen takes to subscribe again.
        /// </summary>
        public const double ReloadGapSeconds = 0.25;

        private readonly struct CrewCraft
        {
            public CrewCraft(string craft, double lastUt)
            {
                Craft = craft;
                LastUt = lastUt;
            }

            public string Craft { get; }
            public double LastUt { get; }
        }

        /* How long a camera's bound has to stand, in game seconds, to be logged as stopped: telemetry arrives in steps. */
        private const double StoodAfterSeconds = 1.0;

        private sealed class Clock
        {
            public bool Present;
            public double Rate;
            public double NotAfterUt;
            public double MovedUt;
            public bool Stood;
            public bool PastEnd;
        }

        private readonly Dictionary<uint, Clock> _clocks = new Dictionary<uint, Clock>();
        private readonly Action<string>? _log;
        private readonly ShownTimePlanner _planner;
        private readonly KerbcastRecordEnds _ends = new KerbcastRecordEnds();
        private readonly List<PlannedCamera> _planned = new List<PlannedCamera>();
        private readonly Func<bool> _crewStill;
        private readonly Func<IKerbcast, IReadOnlyList<CameraView>?> _crewCameras;
        private static readonly IReadOnlyDictionary<string, CrewPlace> NoCrew = new Dictionary<string, CrewPlace>();
        private readonly Func<IReadOnlyDictionary<string, CrewPlace>> _crewAboard;
        /* The last craft each kerbal was in that the centre had heard from, and when they were last in it. */
        private readonly Dictionary<uint, CrewCraft> _crewCraft = new Dictionary<uint, CrewCraft>();
        private readonly Func<uint, bool>? _onShow;
        private readonly Func<string, bool> _inContact;
        /* Every watched camera a screen has had on show, with the real time the last screen went, or null while one has it. */
        private readonly Dictionary<uint, double?> _screensGone = new Dictionary<uint, double?>();
        private double _realSeconds;
        private int _tenure = -1;
        private double _historySent = double.NaN;
        private double? _historyBeat;

        /// <param name="crewStill">Whether this Kerbcast can be told a shown time for a kerbal camera, <see cref="KerbcastApiMinor6.CrewStill"/>; null means it can not.</param>
        /// <param name="crewCameras">Every kerbal camera, live and kept, normally <see cref="KerbcastApiMinor6.CrewCameras"/>; it gives null where Kerbcast has no such list.</param>
        /// <param name="crewAboard">The craft the game has each loaded kerbal in now, by the name their camera carries; null means none can be read.</param>
        /// <param name="inContact">Whether a craft has a link home now, by its <c>Vessel.id</c> string; null means none is known to.</param>
        /// <param name="log">Told each time a camera's clock changes; null logs nothing.</param>
        /// <param name="onShow">Whether any screen has a camera's feed on show, by its <c>FlightId</c>; null means it can not be told.</param>
        public KerbcastShownTime(ShownTimePlanner? planner = null, Func<bool>? crewStill = null,
            Func<IKerbcast, IReadOnlyList<CameraView>?>? crewCameras = null,
            Func<IReadOnlyDictionary<string, CrewPlace>>? crewAboard = null,
            Func<uint, bool>? onShow = null,
            Action<string>? log = null,
            Func<string, bool>? inContact = null)
        {
            _inContact = inContact ?? (_ => false);
            _log = log;
            _onShow = onShow;
            _crewAboard = crewAboard ?? (() => NoCrew);
            _planner = planner ?? new ShownTimePlanner();
            _crewStill = crewStill ?? (() => false);
            _crewCameras = crewCameras ?? KerbcastApiMinor6.CrewCameras;
        }

        /// <summary>The longest delay the history covers, in game seconds, for saving with the game.</summary>
        public double LongestDelay => _planner.LongestDelay;

        /// <summary>Has the history cover a delay of <paramref name="seconds"/> as well, such as a camera network's.</summary>
        public void Cover(double seconds) => _planner.Cover(seconds);

        /// <summary>The delay each camera was last shown at, for saving with the game.</summary>
        public IReadOnlyDictionary<uint, CameraDelay> CameraDelays => _planner.CameraDelays;

        /// <summary>The delay in game seconds the last tick showed a craft's cameras at, by its <c>Vessel.id</c> string, or null.</summary>
        public double? DelayOf(string vesselId) => _planner.DelayOf(vesselId);

        /// <summary>The cameras whose record ends stood at the last tick.</summary>
        public IReadOnlyList<RecordEnd> RecordEnds => _ends.Standing;

        /// <summary>This tick told no camera a time, so no record end stands.</summary>
        public void ForgetRecordEnds() => _ends.Forget();

        /// <summary>No tick is telling cameras a time.</summary>
        public void Idle()
        {
            _planner.Idle();
            _ends.Forget();
        }

        /// <summary>
        /// A game was loaded. The next tick asks for history covering the
        /// longest of <paramref name="savedLongestDelay"/> and
        /// <paramref name="knownDelays"/> before any order is sent.
        /// </summary>
        public void OnGameLoaded(double? savedLongestDelay, IEnumerable<double> knownDelays,
            IReadOnlyDictionary<uint, CameraDelay>? savedCameraDelays = null)
        {
            _planner.Forget();
            _ends.Forget();
            _crewCraft.Clear();
            _screensGone.Clear();
            _clocks.Clear();
            _planner.OnLoaded(savedLongestDelay, knownDelays, savedCameraDelays);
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
            _realSeconds = realSeconds;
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
            if (_crewStill())
            {
                var aboard = _crewAboard();
                foreach (var view in CrewList(kerbcast) ?? Array.Empty<CameraView>())
                    AddCrew(view, edgeUt, nowUt, aboard, loadedCraft);
            }

            var orders = _planner.Plan(_planned, edgeUt, nowUt, warp,
                (flightId, ut) => KerbcastApiMinor6.DrawableAt(command, flightId, ut) == UndrawnReason.None,
                (flightId, ut) => KerbcastApiMinor6.DrawableAt(command, flightId, ut) == UndrawnReason.NoRecord);
            _ends.Note(orders, _planned, nowUt, warp);
            foreach (var order in orders)
            {
                if (_log != null) NoteClock(order, nowUt);
                if (KerbcastApiMinor6.Send(command, order) != ShownTimeResult.Ok) _planner.Refused(order.FlightId);
            }

            /* The planner may have met a longer delay this tick: ask for it now, not at the next beat. */
            SendHistory(command, realSeconds);
        }

        /* One line when a camera moves between the present and the record, changes rate, starts again, or its bound
           stops, moves again or passes the part's end. The bound itself moves every tick, so it is not a change. */
        private void NoteClock(ShownTimeOrder order, double nowUt)
        {
            var isNew = !_clocks.TryGetValue(order.FlightId, out var clock);
            if (isNew)
            {
                clock = new Clock();
                _clocks[order.FlightId] = clock;
            }

            var changed = isNew || order.Restart || clock!.Present != order.Present || clock.Rate != order.Rate;
            var stood = false;
            var pastEnd = false;
            if (!order.Present)
            {
                if (changed || order.NotAfterUt > clock!.NotAfterUt) clock!.MovedUt = nowUt;
                stood = nowUt - clock!.MovedUt >= StoodAfterSeconds;
                foreach (var camera in _planned)
                    if (camera.FlightId == order.FlightId)
                        pastEnd = order.NotAfterUt > camera.PartEndUt;
            }

            changed |= clock!.Stood != stood || clock.PastEnd != pastEnd;
            clock.Present = order.Present;
            clock.Rate = order.Rate;
            clock.NotAfterUt = order.NotAfterUt;
            clock.Stood = stood;
            clock.PastEnd = pastEnd;
            if (!changed) return;

            _log!(order.Present
                ? FormattableString.Invariant($"[Kerbcast] camera {order.FlightId} clock: present, at ut {nowUt:F2}")
                : FormattableString.Invariant($"[Kerbcast] camera {order.FlightId} clock: record, at ut {nowUt:F2} shown {order.ShownUt:F2} rate {order.Rate} notAfter {order.NotAfterUt:F2}")
                    + (order.Restart ? " restart" : "")
                    + (stood ? " standing" : "")
                    + (pastEnd ? " past-end" : ""));
        }

        /// <summary>
        /// Whether every camera a lock that withholds would turn black can be
        /// told a time. False on a Kerbcast that has crew stills but gives no
        /// list of its kerbal cameras; a list with none in it is true.
        /// </summary>
        public bool CanTellEveryCamera(IKerbcast kerbcast) => !_crewStill() || CrewList(kerbcast) != null;

        /* Null when this Kerbcast.API has no such list, which its first call says by throwing. */
        private IReadOnlyList<CameraView>? CrewList(IKerbcast kerbcast)
        {
            try
            {
                return _crewCameras(kerbcast);
            }
            catch (Exception ex) when (ex is MissingMemberException || ex is TypeLoadException)
            {
                return null;
            }
        }

        private void Add(CameraView view)
        {
            if (view == null || view.Kind != CameraKind.Part || view.PartFlightId == 0) return;
            var craft = view.VesselId.ToString();
            _planned.Add(new PlannedCamera(view.FlightId, craft,
                KerbcastApiMinor6.HasViewers(view), KerbcastApiMinor6.PartEndUt(view), ViewersReplaced(view),
                _inContact(craft)));
        }

        /* Kerbcast says only whether anyone is watching, and a page that reloads opens its new connection before the
           old one is dropped, so to Kerbcast nobody left. Its subscription to the camera does lapse, and with a second
           screen open that one's stands, so a lapse means every viewer there was has gone. */
        private bool ViewersReplaced(CameraView view)
        {
            if (_onShow == null) return false;
            if (!KerbcastApiMinor6.HasViewers(view))
            {
                _screensGone.Remove(view.FlightId);
                return false;
            }
            var hadScreen = _screensGone.TryGetValue(view.FlightId, out var goneAt);
            if (_onShow(view.FlightId))
            {
                _screensGone[view.FlightId] = null;
                return goneAt.HasValue && _realSeconds - goneAt.Value >= ReloadGapSeconds;
            }
            if (hadScreen && !goneAt.HasValue) _screensGone[view.FlightId] = _realSeconds;
            return false;
        }

        private void AddCrew(CameraView view, Func<string, double?> edgeUt, double nowUt,
            IReadOnlyDictionary<string, CrewPlace> aboard, IReadOnlyList<Guid> loadedCraft)
        {
            if (view == null || view.Kind != CameraKind.Kerbal) return;
            var endUt = KerbcastApiMinor6.PartEndUt(view);
            var craft = double.IsNaN(endUt)
                ? CraftOfLive(view, edgeUt, nowUt, aboard, loadedCraft) : CraftOfKept(view, edgeUt, nowUt);
            _planned.Add(new PlannedCamera(view.FlightId, craft,
                KerbcastApiMinor6.HasViewers(view), endUt, ViewersReplaced(view), _inContact(craft)));
        }

        /* The game is asked first, because the view names no craft while the camera is withheld, and under a clock
           it names the craft at the instant shown, which may have docked into another and have an edge that stands still. */
        private string CraftOfLive(CameraView view, Func<string, double?> edgeUt, double nowUt,
            IReadOnlyDictionary<string, CrewPlace> aboard, IReadOnlyList<Guid> loadedCraft)
        {
            var known = aboard.TryGetValue(view.Name ?? "", out var place);
            var craft = known ? place.Craft : view.VesselId;
            var heard = known && place.OnEva ? NewestHeard(craft, loadedCraft, edgeUt)
                : craft != Guid.Empty && edgeUt(craft.ToString()).HasValue ? craft : (Guid?)null;
            if (heard is { } from) return Remember(view.FlightId, from.ToString(), nowUt);

            /* A craft that has just come to be is not heard from until one delay later. Until then the centre is
               still watching the kerbal in the craft they left, and that craft's edge is the right one. */
            if (_crewCraft.TryGetValue(view.FlightId, out var left)
                && edgeUt(left.Craft) is { } edge && edge <= left.LastUt + HandoverSeconds)
                return left.Craft;
            return craft == Guid.Empty ? NoCraft(view) : craft.ToString();
        }

        /* A kept camera names the craft of the instant shown, whose edge may stop before the kerbal's end. The last
           craft they were in goes on to it. */
        private string CraftOfKept(CameraView view, Func<string, double?> edgeUt, double nowUt)
        {
            if (_crewCraft.TryGetValue(view.FlightId, out var last)) return last.Craft;
            if (view.VesselId == Guid.Empty) return NoCraft(view);
            var craft = view.VesselId.ToString();
            return edgeUt(craft).HasValue ? Remember(view.FlightId, craft, nowUt) : craft;
        }

        private string Remember(uint flightId, string craft, double nowUt)
        {
            _crewCraft[flightId] = new CrewCraft(craft, nowUt);
            return craft;
        }

        /* An id no craft has, so the planner falls back on the camera's own last delay. */
        private static string NoCraft(CameraView view) => "crew-" + view.FlightId;

        /* A suit's own antenna may not reach home, and the loaded craft around it are at the same distance, so the
           newest edge among them is the delay of the place the kerbal is in. */
        private static Guid? NewestHeard(Guid suit, IReadOnlyList<Guid> loadedCraft, Func<string, double?> edgeUt)
        {
            Guid? newest = null;
            var newestUt = double.NegativeInfinity;
            void Consider(Guid craft)
            {
                if (!(edgeUt(craft.ToString()) is { } edge) || !(edge > newestUt)) return;
                newest = craft;
                newestUt = edge;
            }

            Consider(suit);
            foreach (var craft in loadedCraft) Consider(craft);
            return newest;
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
        /// <summary>The feature of a Kerbcast that shows a still portrait for a kerbal camera told a past instant.</summary>
        public const ApiFeature CrewStill = ApiFeature.CrewStill;

        /// <summary>Every kerbal camera, live and kept; throws on a Kerbcast.API with no such list.</summary>
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static IReadOnlyList<CameraView>? CrewCameras(IKerbcast kerbcast) => kerbcast.Cameras.CrewCameras();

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

        /// <param name="setSite">Sets the member an order names, normally <see cref="KerbcastApiUnpackaged.SetSite"/>; without it that part of the order is left out.</param>
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static ShownTimeResult Send(ICommand command, ShownTimeOrder order, Action<object, string, double>? setSite = null)
        {
            if (order.Present)
            {
                return command.SetShownTime(order.FlightId, null, KerbcastAuthority.Owner);
            }
            var shown = new ShownTime
            {
                AtUt = order.AtUt,
                ShownUt = order.ShownUt,
                Rate = order.Rate,
                NotAfterUt = order.NotAfterUt,
                Restart = order.Restart,
            };
            if (order.SiteKey != null)
            {
                setSite?.Invoke(shown, order.SiteKey, order.SiteUntilUt);
            }
            return command.SetShownTime(order.FlightId, shown, KerbcastAuthority.Owner);
        }
    }
}
