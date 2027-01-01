using System;
using System.Collections.Generic;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// Tells each camera network, and each command camera that stands on a craft,
    /// which game instant to draw, so its picture leaves the game already as old as
    /// its way home takes and a screen that opens it has one at once. Runs on the
    /// main thread, after the lock is held, on a Kerbcast that passes
    /// <see cref="KerbcastApiMinor8.DrawsNetworksInThePast"/>.
    /// <internal>
    /// The instant is now less the delay of the member on air at that instant.
    /// Kerbcast chooses the member for each instant, so the member is known only once
    /// the instant is drawn, and the delay follows it:
    ///
    /// - to a farther member the picture starts again at that member's own delay, and
    ///   the clock names the member until it reaches the instant of the cut. Kerbcast
    ///   chooses the nearer member up to there by itself, which would be shown twice
    /// - where the clock can name no member, or the farther one could not see the craft
    ///   then, the clock stands on the last instant of the nearer one until that
    ///   instant's light is in from the farther, then runs on. Only in the first moments
    ///   after a picture starts, when there is nothing yet to show twice, does it step
    ///   back at once
    /// - to a nearer member it steps forward once, past what is never shown
    /// - a craft that loses its path keeps the delay last known, and the clock runs on
    /// - to a ground station whose delay is not known it goes back to the present
    /// - a delay that drifts is followed by running the clock slightly fast or slow
    ///
    /// A camera nobody has on show draws the present, so the next screen to open it
    /// starts at the delay of the member on air then, and the clock names that member
    /// until it reaches the instant the network was opened.
    ///
    /// A deleted network plays until its clock reaches the deletion, and Kerbcast ends it
    /// at once if the clock is taken away. So its clock runs on whatever else happens:
    /// it never goes to the present and never steps forward.
    ///
    /// Under <see cref="StartSeconds"/>, with no delay known, and for an instant
    /// Kerbcast has no record of, the present is drawn and the browser holds it.
    /// A command camera on the ground that is no network is left alone: its picture
    /// goes straight to the command centre viewing it, which may be nearer than home.
    /// </internal>
    /// </summary>
    public sealed class KerbcastNetworkTime
    {
        /// <summary>The shortest delay a camera is drawn in the past for, in game seconds.</summary>
        public const double StartSeconds = 1.0;

        /// <summary>How much older than its delay a picture is drawn, in game seconds, so a delay that grows by a step never holds it.</summary>
        public const double SlackSeconds = 0.2;

        /// <summary>The largest difference from the delay that is followed by running the clock fast or slow, in game seconds; a larger one stands the clock or starts the picture again.</summary>
        public const double JumpSeconds = 1.0;

        /// <summary>The least real time from one start of the picture to a step forward, in seconds.</summary>
        public const double ForwardGapSeconds = 3.0;

        /// <summary>How long after a picture starts the clock may still step back to the member Kerbcast chose for it, in real seconds.</summary>
        public const double OpeningSeconds = 2.0;

        /// <summary>How long past the instant that named a member the clock keeps that member's delay, in game seconds: Kerbcast holds a member on air for ten before it cuts to a better one.</summary>
        public const double SettleSeconds = 15.0;

        /* Kerbcast also holds a member for three real seconds, which is longer in game time under warp. */
        private const double SettleRealSeconds = 4.0;

        /// <summary>How long Kerbcast may have no record of the instant shown before the camera goes back to the present, in real seconds.</summary>
        public const double UndrawnSeconds = 2.0;

        /* How long after a start the state Kerbcast gives may still be of the instant before it, in real seconds: it looks at a network twice a second. */
        private const double StaleStatusSeconds = 1.0;

        private const double EaseSeconds = 2.0;
        private const double MostEase = 0.05;
        private const double ClosestEase = 0.05;

        private sealed class Camera
        {
            public bool Told;
            public bool InPast;
            public double AtUt;
            public double ShownUt;
            public double Rate = 1.0;
            public double GuardUt = double.NegativeInfinity;
            public double StartedRealSeconds;
            public double OpenedRealSeconds;
            public double BehindBeforeStart;
            public double? UndrawnSince;
            public double Said;

            /* The member on air when last read, and the instant it came on air. */
            public string? OnAir;
            public double CutUt = double.NegativeInfinity;

            /* The member the clock names and until which instant, and whether the nearer member had been shown up to there. */
            public string? Site;
            public double SiteUntilUt;
            public bool SiteAfterCut;

            /* The member Kerbcast would not show when it was named. */
            public string? SiteRefused;

            public double ShownAt(double nowUt) => Math.Min(nowUt, ShownUt + Rate * (nowUt - AtUt));
        }

        private readonly Dictionary<uint, Camera> _cameras = new Dictionary<uint, Camera>();
        private readonly List<uint> _gone = new List<uint>();
        private readonly Func<uint, bool> _onShow;
        private readonly Action<string>? _log;
        private readonly Action<object, string, double>? _setSite;
        private readonly Func<uint, bool> _deleted;
        private int _tenure = -1;
        private double _nowUt = double.NaN;
        private double _realSeconds;

        /// <param name="onShow">Whether any screen has a camera's feed on show, by its <c>FlightId</c>; null means every one is.</param>
        /// <param name="log">Told each time a camera's picture starts again or goes back to the present; null logs nothing.</param>
        /// <param name="setSite">Sets the member a clock starts from and the instant it is held until, normally <see cref="KerbcastApiUnpackaged.SetSite"/>; null on a Kerbcast that takes none.</param>
        /// <param name="deleted">Whether a network has been deleted and its picture still plays, by its <c>FlightId</c>; null means none has.</param>
        public KerbcastNetworkTime(Func<uint, bool>? onShow = null, Action<string>? log = null, Action<object, string, double>? setSite = null, Func<uint, bool>? deleted = null)
        {
            _onShow = onShow ?? (_ => true);
            _log = log;
            _setSite = setSite;
            _deleted = deleted ?? (_ => false);
        }

        /// <summary>A game was loaded, or nothing is telling cameras a time: every camera starts again.</summary>
        public void Forget()
        {
            _cameras.Clear();
            _nowUt = double.NaN;
        }

        /// <summary>
        /// How long ago, in game seconds, what Kerbcast says of camera
        /// <paramref name="flightId"/> was so: 0 while it shows the present. Never more
        /// than the truth, and steady while the camera's delay is.
        /// </summary>
        public double BehindSeconds(uint flightId)
        {
            if (!_cameras.TryGetValue(flightId, out var camera) || !camera.InPast)
            {
                return 0.0;
            }
            return _realSeconds - camera.StartedRealSeconds < StaleStatusSeconds ? Math.Min(camera.Said, camera.BehindBeforeStart) : camera.Said;
        }

        /// <param name="kerbcast">Kerbcast in this scene.</param>
        /// <param name="tenure">The lock tenure, which changes each time the lock is taken anew.</param>
        /// <param name="delayHome">One way from a site to home in game seconds, by the site's own key; null while it is not known.</param>
        /// <param name="nowUt">Game time now.</param>
        /// <param name="warp">Game seconds per real second now.</param>
        /// <param name="realSeconds">Real time now, in seconds.</param>
        public void Tick(IKerbcast kerbcast, int tenure, Func<string, double?> delayHome, double nowUt, double warp, double realSeconds)
        {
            if (tenure != _tenure || nowUt < _nowUt)
            {
                _cameras.Clear();
                _tenure = tenure;
            }
            _nowUt = nowUt;
            _realSeconds = realSeconds;

            _gone.Clear();
            _gone.AddRange(_cameras.Keys);
            foreach (var feed in kerbcast.Command.Feeds())
            {
                if (feed == null)
                {
                    continue;
                }
                _gone.Remove(feed.FlightId);
                if (!_onShow(feed.FlightId) && !_deleted(feed.FlightId))
                {
                    if (_cameras.TryGetValue(feed.FlightId, out var camera))
                    {
                        Present(kerbcast.Command, feed.FlightId, camera, nowUt);
                    }
                    continue;
                }
                var network = KerbcastApiMinor5.IsNetwork(feed);
                if (feed.SiteKind == SiteKind.Vessel || network)
                {
                    var member = network && _setSite != null && !string.IsNullOrEmpty(feed.SiteKey) ? feed.SiteKey : null;
                    Plan(kerbcast.Command, feed.FlightId, member, delayHome(feed.SiteKey ?? ""), feed.SiteKind == SiteKind.Vessel, nowUt, warp, realSeconds);
                }
            }
            foreach (var flightId in _gone)
            {
                _cameras.Remove(flightId);
            }
        }

        /* `member` is the member on air where a clock can name one, and null where it can not. */
        private void Plan(ICommand command, uint flightId, string? member, double? delay, bool onCraft, double nowUt, double warp, double realSeconds)
        {
            if (!_cameras.TryGetValue(flightId, out var camera))
            {
                _cameras[flightId] = camera = new Camera();
            }
            var deleted = _deleted(flightId);
            if (!camera.InPast)
            {
                if (deleted)
                {
                    return;
                }
                camera.OnAir = member;
                camera.CutUt = double.NegativeInfinity;
                camera.SiteRefused = null;
                if (!(delay >= StartSeconds) || !Start(command, flightId, camera, delay!.Value, nowUt, warp, nowUt, realSeconds, member, nowUt))
                {
                    Present(command, flightId, camera, nowUt);
                }
                return;
            }

            var shown = camera.ShownAt(nowUt);
            if (camera.Site != null && shown >= camera.SiteUntilUt)
            {
                camera.Site = null;
            }
            if (camera.Site != null && member != null && member != camera.Site && SkipToTheCut(command, flightId, camera, warp, nowUt, realSeconds))
            {
                return;
            }
            if (member != camera.OnAir)
            {
                camera.OnAir = member;
                camera.CutUt = shown;
            }
            if (deleted || Drawable(command, flightId, shown))
            {
                camera.UndrawnSince = null;
            }
            else
            {
                camera.UndrawnSince ??= realSeconds;
                if (realSeconds - camera.UndrawnSince.Value >= UndrawnSeconds)
                {
                    Present(command, flightId, camera, nowUt);
                    return;
                }
            }

            var behind = nowUt - shown;
            var wanted = delay.HasValue ? delay.Value + SlackSeconds : behind;
            if (wanted - behind > JumpSeconds || (camera.Rate == 0.0 && wanted > behind))
            {
                GoToFartherMember(command, flightId, camera, member, delay!.Value, shown, warp, nowUt, realSeconds);
                return;
            }
            var settled = shown >= camera.GuardUt;
            if (settled)
            {
                camera.SiteRefused = null;
            }
            if (!deleted && settled && (delay < StartSeconds || (delay == null && !onCraft)) && realSeconds - camera.StartedRealSeconds >= ForwardGapSeconds)
            {
                Present(command, flightId, camera, nowUt);
                return;
            }
            if (behind - wanted > JumpSeconds)
            {
                if (!deleted && settled && realSeconds - camera.StartedRealSeconds >= ForwardGapSeconds
                    && Start(command, flightId, camera, delay!.Value, double.NegativeInfinity, warp, nowUt, realSeconds))
                {
                    return;
                }
                wanted = behind;
            }

            /* The correction is spread over at least two ticks, so a tick that is long in game time under warp never overshoots it. */
            var off = behind - wanted;
            var over = Math.Max(EaseSeconds, 2.0 * (nowUt - camera.AtUt));
            camera.Rate = Math.Abs(off) < ClosestEase ? 1.0 : 1.0 + Math.Max(-MostEase, Math.Min(MostEase, off / over));
            camera.AtUt = nowUt;
            camera.ShownUt = shown;
            Send(command, flightId, camera, false);
            Say(camera, behind);
        }

        /*
         * The one place that decides what a screen sees from the cut to a farther member until that member's light is in.
         * Starting again a delay back without naming the member would play the nearer one's last moments twice, as Kerbcast
         * chooses the member for an instant itself and may choose the nearer one there.
         */
        private void GoToFartherMember(ICommand command, uint flightId, Camera camera, string? member, double delay, double shown, double warp, double nowUt, double realSeconds)
        {
            if (member != null && member != camera.SiteRefused && shown - camera.CutUt <= JumpSeconds
                && Start(command, flightId, camera, delay, shown, warp, nowUt, realSeconds, member, camera.CutUt))
            {
                camera.SiteAfterCut = true;
                return;
            }
            if (realSeconds - camera.OpenedRealSeconds < OpeningSeconds && Start(command, flightId, camera, delay, shown, warp, nowUt, realSeconds))
            {
                return;
            }
            camera.Rate = 0.0;
            camera.AtUt = nowUt;
            camera.ShownUt = shown;
            Send(command, flightId, camera, false);
            Say(camera, nowUt - shown);
        }

        /*
         * Kerbcast shows another member than the one named when the one named is not listed or can not see the craft. After a
         * cut that is the nearer member again, in moments already shown, so the picture goes on from the cut instead. False
         * where it has nothing to skip.
         */
        private bool SkipToTheCut(ICommand command, uint flightId, Camera camera, double warp, double nowUt, double realSeconds)
        {
            camera.SiteRefused = camera.Site;
            camera.Site = null;
            return camera.SiteAfterCut && StartAt(command, flightId, camera, camera.SiteUntilUt, camera.SiteUntilUt, warp, nowUt, realSeconds);
        }

        /* Starts the picture again one delay back, from a member if one is named. False, changing nothing, where Kerbcast has no record of that instant. */
        private bool Start(ICommand command, uint flightId, Camera camera, double delay, double namedUt, double warp, double nowUt, double realSeconds, string? site = null, double siteUntilUt = double.NaN) =>
            StartAt(command, flightId, camera, nowUt - (delay + SlackSeconds), namedUt, warp, nowUt, realSeconds, site, siteUntilUt);

        private bool StartAt(ICommand command, uint flightId, Camera camera, double shown, double namedUt, double warp, double nowUt, double realSeconds, string? site = null, double siteUntilUt = double.NaN)
        {
            var behind = nowUt - shown;
            if (!Drawable(command, flightId, shown))
            {
                return false;
            }
            camera.BehindBeforeStart = camera.InPast ? camera.Said : 0.0;
            if (!camera.InPast)
            {
                camera.OpenedRealSeconds = realSeconds;
            }
            camera.InPast = true;
            camera.Site = site;
            camera.SiteUntilUt = siteUntilUt;
            camera.SiteAfterCut = false;
            camera.AtUt = nowUt;
            camera.ShownUt = shown;
            camera.Rate = 1.0;
            camera.GuardUt = Math.Max(camera.GuardUt, namedUt + Math.Max(SettleSeconds, SettleRealSeconds * warp));
            camera.StartedRealSeconds = realSeconds;
            camera.UndrawnSince = null;
            camera.Said = 0.0;
            Say(camera, behind);
            if (!Send(command, flightId, camera, true))
            {
                return false;
            }
            var from = site == null ? "" : FormattableString.Invariant($" from '{site}' until {siteUntilUt:F2}");
            _log?.Invoke(FormattableString.Invariant($"[Kerbcast] network camera {flightId} clock: record, at ut {nowUt:F2} shown {shown:F2} restart{from}"));
            return true;
        }

        private void Present(ICommand command, uint flightId, Camera camera, double nowUt)
        {
            if (camera.Told && !camera.InPast)
            {
                return;
            }
            var was = camera.InPast;
            camera.InPast = false;
            camera.Site = null;
            camera.GuardUt = double.NegativeInfinity;
            camera.Told = KerbcastApiMinor6.Send(command, ShownTimeOrder.Live(flightId)) == ShownTimeResult.Ok;
            if (was)
            {
                _log?.Invoke(FormattableString.Invariant($"[Kerbcast] network camera {flightId} clock: present, at ut {nowUt:F2}"));
            }
        }

        private bool Send(ICommand command, uint flightId, Camera camera, bool restart)
        {
            var order = ShownTimeOrder.Past(flightId, camera.AtUt, camera.ShownUt, camera.Rate, double.PositiveInfinity, restart);
            if (camera.Site != null)
            {
                order = order.From(camera.Site, camera.SiteUntilUt);
            }
            if (KerbcastApiMinor6.Send(command, order, _setSite) == ShownTimeResult.Ok)
            {
                camera.Told = true;
                return true;
            }
            _cameras.Remove(flightId);
            camera.InPast = false;
            camera.Told = true;
            return false;
        }

        private static bool Drawable(ICommand command, uint flightId, double ut) =>
            ut > 0.0 && KerbcastApiMinor6.DrawableAt(command, flightId, ut) == UndrawnReason.None;

        /* A tenth of a second at a time and never more than the truth, so a figure that wavers is not news on every tick. */
        private static void Say(Camera camera, double behind)
        {
            if (behind < camera.Said || behind > camera.Said + 0.3)
            {
                camera.Said = Math.Max(0.0, Math.Floor(behind * 10.0 - 0.5) / 10.0);
            }
        }
    }

    /// <summary>The features Kerbcast API 1.8 added, by number, so the Uplink builds against the API package released before it.</summary>
    public static class KerbcastApiMinor8
    {
        /// <summary>The feature of a Kerbcast that draws a command camera or a network at an earlier instant.</summary>
        public const ApiFeature CommandShownTime = (ApiFeature)16;

        /// <summary>
        /// The feature of a Kerbcast that draws an earlier instant with the aim and the
        /// members that stood then, and draws a deleted network until its picture reaches
        /// the deletion.
        /// </summary>
        public const ApiFeature CommandOrders = (ApiFeature)17;

        /// <summary>
        /// Whether camera networks are drawn one signal delay late. Without orders kept by time a
        /// camera would be seen to turn a whole delay before it can be, so both features
        /// are needed.
        /// </summary>
        public static bool DrawsNetworksInThePast(Func<ApiFeature, bool> supports) =>
            supports(ApiFeature.ShownTime) && supports(CommandShownTime) && supports(CommandOrders);
    }
}
