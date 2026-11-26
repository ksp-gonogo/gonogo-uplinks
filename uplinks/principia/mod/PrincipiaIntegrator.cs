using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// Integrates from a given state by asking a private copy of the player's own
    /// Principia build, inside the game's process.
    ///
    /// <para><b>A caller is never held for long.</b> Catching a large solar system up to
    /// a seed can take seconds and the caller may be the thread that carries telemetry,
    /// so the exchange runs on a thread of its own. An ask that does not finish within
    /// <see cref="WaitMilliseconds"/> is refused with a sentence saying to ask again, and
    /// the answer is held for that next ask.</para>
    /// </summary>
    public sealed class PrincipiaIntegrator
    {
        /// <summary>How long a caller waits for an answer before being told to ask again.</summary>
        public const int WaitMilliseconds = 250;

        /// <summary>The most points one path carries. Each is a step of the private plugin.</summary>
        public const int MaxPoints = 1024;

        /// <summary>The furthest one path reaches, in seconds: longer than any widget asks, short of what a long catch-up would cost.</summary>
        public const double MaxSpanSeconds = 30 * 86400.0;

        /// <summary>
        /// The longest burn flown, in seconds. The copy steps a burning craft every second
        /// of its span, and one pass serves every ask, so a longer burn would hold every
        /// other forecast waiting behind it.
        /// </summary>
        public const double MaxBurnSeconds = 3600.0;

        /// <summary>The most seeds one pass of the copy carries.</summary>
        public const int MaxBatch = 256;

        /// <summary>How long the asks that arrive together are gathered before a pass starts.</summary>
        public const int GatherMilliseconds = 30;

        /// <summary>How many answered asks are kept for their askers to collect.</summary>
        public const int HeldAnswers = 2048;

        /// <summary>What a stopped copy tells an asker and the Uplink's roster entry.</summary>
        public const string StoppedSentence =
            "Principia's forecasts stopped after an internal error. Restart the game to bring them back.";

        /// <summary>Why forecasts stopped for this session, or null while they run.</summary>
        public string? StoppedReason { get; private set; }

        private bool _reportedBuild;

        private const string Catching =
            "Principia is still catching up to that instant. Ask again shortly.";

        private readonly Func<IPrincipiaWorkerChannel?> _spawn;
        private readonly Func<string?> _system;
        private readonly string _directory;
        private readonly Func<bool> _forceCheck;
        private readonly Action<UplinkLogLevel, string> _log;
        private readonly PrincipiaDiagnostic? _diagnostic;
        private readonly object _gate = new object();
        private readonly object _channelGate = new object();

        private string? _libraryPath;
        private string? _basis;
        private string? _refusal = "Principia's build has not been checked yet.";
        private IPrincipiaWorkerChannel? _channel;
        private string? _systemJson;
        private string? _runningKey;
        private string? _heldKey;
        private PropagatedPath? _held;
        private ManualResetEventSlim? _finished;
        private readonly Dictionary<string, BatchAsk> _pending = new Dictionary<string, BatchAsk>();
        private readonly Dictionary<string, PropagatedPath> _answers = new Dictionary<string, PropagatedPath>();
        private readonly Queue<string> _answerOrder = new Queue<string>();
        private readonly Dictionary<string, PropagatedPath> _refusedOnce = new Dictionary<string, PropagatedPath>();
        private readonly HashSet<string> _inPass = new HashSet<string>();
        private bool _batching;

        /// <summary>One ask waiting for a pass: its seed, the body its points are read about, and how far and finely.</summary>
        internal readonly struct BatchAsk
        {
            public BatchAsk(
                PropagationSeed seed,
                int centre,
                double toUt,
                int count,
                IReadOnlyList<ThrustWindow>? burn = null,
                StateVector? parentAboutMain = null,
                Sitrep.Contract.Vector3d parentAcceleration = default)
            {
                Seed = seed;
                Centre = centre;
                ToUt = toUt;
                Count = count;
                Burn = burn;
                ParentAboutMain = parentAboutMain;
                ParentAcceleration = parentAcceleration;
            }

            /// <summary>The acceleration of that body about the game's main body, in m/s².</summary>
            public Sitrep.Contract.Vector3d ParentAcceleration { get; }

            /// <summary>Where the body the burn's state is about sits about the game's main body, when they differ.</summary>
            public StateVector? ParentAboutMain { get; }

            /// <summary>The engines' windows when the craft burns over the path, or null for a coast.</summary>
            public IReadOnlyList<ThrustWindow>? Burn { get; }

            public PropagationSeed Seed { get; }

            public int Centre { get; }

            public double ToUt { get; }

            public int Count { get; }
        }

        /// <param name="spawn">Opens the private copy, or returns null where it cannot run.</param>
        /// <param name="system">The solar system as text, or null when it cannot be read yet.</param>
        /// <param name="directory">Where the temporary file of the copy may be written.</param>
        /// <param name="log">Where a caught failure in the copy is written so an operator can find it.</param>
        /// <param name="forceCheck">
        /// True when the next ask should first force a fatal check in the copy, so recovery
        /// can be exercised in the real game. Null never forces one.
        /// </param>
        public PrincipiaIntegrator(
            Func<IPrincipiaWorkerChannel?> spawn,
            Func<string?> system,
            string directory = "",
            Func<bool>? forceCheck = null,
            Action<UplinkLogLevel, string>? log = null,
            PrincipiaDiagnostic? diagnostic = null,
            Func<double, PrincipiaFrameAt?>? frameAt = null,
            Func<double?>? frameFromUt = null)
        {
            _spawn = spawn ?? throw new ArgumentNullException(nameof(spawn));
            _system = system ?? throw new ArgumentNullException(nameof(system));
            _directory = directory;
            _forceCheck = forceCheck ?? (() => false);
            _log = log ?? ((_, _) => { });
            _diagnostic = diagnostic;
            _frameAt = frameAt;
            _frameFromUt = frameFromUt;
        }

        /// <summary>The instant of the game's first recorded frame, or null where none is recorded yet.</summary>
        private readonly Func<double?>? _frameFromUt;

        /// <summary>The earliest instant a path can start from, the game's first recorded frame, or null where none is recorded yet.</summary>
        public double? FirstFrameUt => _frameFromUt?.Invoke();

        private const string BeforeFirstFrame =
            "Principia has no game frame from before its first recording, so a path cannot begin then.";

        /// <summary>The game's frame at an instant, or null where none was recorded.</summary>
        private readonly Func<double, PrincipiaFrameAt?>? _frameAt;

        /// <summary>The body the game's frame is centred on at an instant, or null where none was recorded.</summary>
        public int? MainBodyAt(double ut) => _frameAt?.Invoke(ut)?.MainBody;

        /// <summary>
        /// Takes the conformance gate's answer. Until a build has passed and the decision
        /// says a worker may run, every ask is refused with the decision's reason.
        /// </summary>
        public void Authorise(string? libraryPath, string? releaseName, PrincipiaWorkerDecision decision)
        {
            lock (_gate)
            {
                if (StoppedReason != null)
                {
                    return;
                }
                _libraryPath = libraryPath;
                if (!decision.MayRun || string.IsNullOrEmpty(libraryPath))
                {
                    _refusal = PrincipiaWords.Unusable(decision.Reason);
                    return;
                }
                _refusal = null;
                _basis = "Principia " + (releaseName ?? "(unnamed build)") + ", " + DescribeProvenance(decision.Provenance);
            }
        }

        private static string DescribeProvenance(PrincipiaNumericsProvenance provenance)
        {
            switch (provenance)
            {
                case PrincipiaNumericsProvenance.Reproduced: return "the game's own arithmetic";
                case PrincipiaNumericsProvenance.ReproducedExceptTrig: return "the game's own arithmetic, trigonometry not confirmed";
                default: return "an independent estimate";
            }
        }

        /// <summary>The path from <paramref name="seed"/>, or a refusal saying why there is none.</summary>
        public PropagatedPath Propagate(PropagationSeed seed, double toUt, int maxPoints)
        {
            if (!(toUt > seed.Ut) || double.IsInfinity(toUt) || double.IsNaN(seed.Ut))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("The path has to end after the state it starts from."));
            }
            if (!Sane(seed))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("That state is not one a craft can be in."));
            }

            var count = maxPoints > 0 ? Math.Min(maxPoints, MaxPoints) : PropagatedPath.DefaultPoints;
            toUt = Math.Min(toUt, seed.Ut + MaxSpanSeconds);
            var key = Key(seed, toUt, count);
            ManualResetEventSlim finished;
            lock (_gate)
            {
                if (_refusal != null)
                {
                    return PropagatedPath.Refused(_refusal);
                }
                if (_heldKey == key && _held != null)
                {
                    return TakeHeld();
                }
                if (_runningKey != null)
                {
                    if (_runningKey != key)
                    {
                        return PropagatedPath.Working(Catching);
                    }
                    finished = _finished!;
                }
                else
                {
                    _runningKey = key;
                    finished = _finished = new ManualResetEventSlim(false);
                    var library = _libraryPath!;
                    var basis = _basis;
                    var done = finished;
                    var worker = new Thread(() => Run(key, library, basis, seed, toUt, count, done))
                    {
                        IsBackground = true,
                        Name = "Gonogo Principia integrator",
                    };
                    worker.Start();
                }
            }

            if (!finished.Wait(WaitMilliseconds))
            {
                return PropagatedPath.Working(Catching);
            }
            lock (_gate)
            {
                return _heldKey == key && _held != null
                    ? TakeHeld()
                    : PropagatedPath.Working(Catching);
            }
        }

        /// <summary>A path stays held for the next ask; a refusal is answered once, so asking again tries again.</summary>
        private PropagatedPath TakeHeld()
        {
            var held = _held!;
            if (!held.Solved)
            {
                _held = null;
                _heldKey = null;
            }
            return held;
        }

        /// <summary>Reads the solar system now. Call on the game's thread, where reading it is safe.</summary>
        public void Preload()
        {
            lock (_channelGate)
            {
                _systemJson ??= _system();
            }
        }

        /// <summary>
        /// The path from <paramref name="seed"/> with its points read about the body
        /// <paramref name="centre"/>, or why there is none. Asks that arrive together are
        /// answered in one forward pass of the copy, the earliest seed first, so each is
        /// told to ask again until its answer is held for it.
        /// </summary>
        public PropagatedPath PropagateAbout(PropagationSeed seed, int centre, double toUt, int maxPoints) =>
            PropagateAbout(seed, centre, toUt, maxPoints, null);

        /// <summary>
        /// The path from <paramref name="seed"/> while the engines push the craft through
        /// <paramref name="burn"/>'s windows, under Principia's own gravity, in the same pass
        /// as any other ask. A burn about a body other than the one the game's frame is
        /// centred on needs <paramref name="parentAboutMain"/>, and is refused without it.
        /// </summary>
        public PropagatedPath PropagateAbout(
            PropagationSeed seed,
            int centre,
            double toUt,
            int maxPoints,
            IReadOnlyList<ThrustWindow>? burn,
            StateVector? parentAboutMain = null,
            Sitrep.Contract.Vector3d parentAcceleration = default)
        {
            if (burn is { Count: > 0 } && !BurnReadable(seed, burn))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("A burn's windows have to start where its state does, with a craft of some mass."));
            }
            if (!(toUt > seed.Ut) || double.IsInfinity(toUt) || double.IsNaN(seed.Ut))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("The path has to end after the state it starts from."));
            }
            if (!Sane(seed) || centre < 0)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("That state is not one a craft can be in."));
            }
            if (burn is { Count: > 0 } && toUt - seed.Ut > MaxBurnSeconds)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("A burn longer than an hour is not flown, so the other forecasts are not held behind it."));
            }
            var count = maxPoints > 0 ? Math.Min(maxPoints, MaxPoints) : PropagatedPath.DefaultPoints;
            toUt = Math.Min(toUt, seed.Ut + MaxSpanSeconds);
            var key = Key(seed, toUt, count) + "|" + centre.ToString(CultureInfo.InvariantCulture) + BurnKey(burn);
            lock (_gate)
            {
                if (_refusal != null)
                {
                    return PropagatedPath.Refused(_refusal);
                }
                if (_answers.TryGetValue(key, out var answered))
                {
                    return answered;
                }
                if (_refusedOnce.TryGetValue(key, out var refused))
                {
                    _refusedOnce.Remove(key);
                    return refused;
                }
                if (!_pending.ContainsKey(key) && !_inPass.Contains(key))
                {
                    _pending[key] = new BatchAsk(seed, centre, toUt, count, burn is { Count: > 0 } ? burn : null, parentAboutMain, parentAcceleration);
                }
                if (!_batching)
                {
                    _batching = true;
                    var library = _libraryPath!;
                    var basis = _basis;
                    var worker = new Thread(() => RunBatches(library, basis))
                    {
                        IsBackground = true,
                        Name = "Gonogo Principia batch",
                    };
                    worker.Start();
                }
            }
            return PropagatedPath.Working(Catching);
        }

        private void RunBatches(string library, string? basis)
        {
            Thread.Sleep(GatherMilliseconds);
            for (;;)
            {
                List<KeyValuePair<string, BatchAsk>> batch;
                lock (_gate)
                {
                    if (_pending.Count == 0 || _refusal != null)
                    {
                        _batching = false;
                        return;
                    }
                    batch = new List<KeyValuePair<string, BatchAsk>>(_pending);
                    batch.Sort((a, b) => a.Value.Seed.Ut.CompareTo(b.Value.Seed.Ut));
                    if (batch.Count > MaxBatch)
                    {
                        batch.RemoveRange(MaxBatch, batch.Count - MaxBatch);
                    }
                    foreach (var asked in batch)
                    {
                        _pending.Remove(asked.Key);
                        _inPass.Add(asked.Key);
                    }
                }

                var asks = new List<BatchAsk>(batch.Count);
                foreach (var asked in batch)
                {
                    asks.Add(asked.Value);
                }
                IReadOnlyList<PropagatedPath> paths;
                try
                {
                    paths = ExchangeBatch(library, basis, asks);
                }
                catch (Exception)
                {
                    DropChannel();
                    Stop("talking to the copy failed", null, asks[0].Seed);
                    paths = asks.ConvertAll(_ => PropagatedPath.Refused(StoppedSentence));
                }

                lock (_gate)
                {
                    for (var i = 0; i < batch.Count; i++)
                    {
                        _inPass.Remove(batch[i].Key);
                        Hold(batch[i].Key, i < paths.Count ? paths[i] : PropagatedPath.Refused(PrincipiaWords.Work("Principia returned no path from that state.")));
                    }
                }
            }
        }

        /*
         * A path is kept for the asker to collect, the oldest let go once there are too many.
         * A refusal is answered once, as on the single-seed path, because many of them mean
         * "not ready yet" (no solar system read, no frame recorded, no copy running) and the
         * body table asks again with the same seed for a whole lattice step.
         */
        private void Hold(string key, PropagatedPath path)
        {
            if (!path.Solved)
            {
                if (_refusedOnce.Count >= HeldAnswers)
                {
                    _refusedOnce.Clear();
                }
                _refusedOnce[key] = path;
                return;
            }
            if (!_answers.ContainsKey(key))
            {
                _answerOrder.Enqueue(key);
            }
            _answers[key] = path;
            while (_answerOrder.Count > HeldAnswers)
            {
                _answers.Remove(_answerOrder.Dequeue());
            }
        }

        private IReadOnlyList<PropagatedPath> ExchangeBatch(string library, string? basis, List<BatchAsk> asks)
        {
            lock (_channelGate)
            {
                var system = _systemJson ??= _system();
                if (system == null)
                {
                    return asks.ConvertAll(_ => PropagatedPath.Refused(PrincipiaWords.Work("The solar system could not be read for Principia yet.")));
                }

                /* A seed about a body this system lacks is refused alone; the rest go on in the pass. */
                var known = asks.FindAll(ask => HasBody(system, ask.Seed.ParentBodyIndex) && HasBody(system, ask.Centre));
                if (known.Count < asks.Count)
                {
                    var answered = known.Count == 0 ? new List<PropagatedPath>() : new List<PropagatedPath>(ExchangeKnown(library, basis, system, known));
                    var next = 0;
                    return asks.ConvertAll(ask => HasBody(system, ask.Seed.ParentBodyIndex) && HasBody(system, ask.Centre)
                        ? answered[next++]
                        : PropagatedPath.Refused(PrincipiaWords.Work("That state is about a body this solar system does not have.")));
                }
                return ExchangeKnown(library, basis, system, asks);
            }
        }

        private IReadOnlyList<PropagatedPath> ExchangeKnown(string library, string? basis, string system, List<BatchAsk> asks)
        {
            lock (_channelGate)
            {
                /*
                 * A seed from before the first recorded frame is refused on its own. The pass is
                 * framed at its earliest seed, so leaving one in would refuse every other ask
                 * that shares the pass, and that refusal is held under each of their keys.
                 */
                var before = asks.ConvertAll(ask => HeldFrom(ask.Seed.Ut));
                if (before.Exists(held => held != null))
                {
                    var framed = new List<BatchAsk>();
                    for (var i = 0; i < asks.Count; i++)
                    {
                        if (before[i] == null)
                        {
                            framed.Add(asks[i]);
                        }
                    }
                    var answered = framed.Count == 0 ? new List<PropagatedPath>() : new List<PropagatedPath>(ExchangeKnown(library, basis, system, framed));
                    var next = 0;
                    return before.ConvertAll(held => held ?? answered[next++]);
                }

                var channel = _channel ??= _spawn();
                if (channel == null)
                {
                    return asks.ConvertAll(_ => PropagatedPath.Refused(PrincipiaWords.NotInstalled));
                }

                PrincipiaFrameAt? frame = null;
                if (_frameAt != null)
                {
                    frame = _frameAt(asks[0].Seed.Ut);
                    if (frame == null)
                    {
                        var held = HeldFrom(asks[0].Seed.Ut);
                        return asks.ConvertAll(_ => held ?? PropagatedPath.Refused(PrincipiaWords.Work(NotRecordedSentence)));
                    }

                    /*
                     * The copy is framed on the main body at the earliest seed, and a burn's seat
                     * was placed about the main body at its own instant. A burn whose main body
                     * differs goes in a pass of its own, framed at its own seed, or its craft
                     * would go in a whole body's distance from where it is.
                     */
                    var main = frame.Value.MainBody;
                    var apart = asks.ConvertAll(ask => ask.Burn != null && _frameAt(ask.Seed.Ut)?.MainBody != main);
                    if (apart.Contains(true))
                    {
                        var together = new List<BatchAsk>();
                        var alone = new List<BatchAsk>();
                        for (var i = 0; i < asks.Count; i++)
                        {
                            (apart[i] ? alone : together).Add(asks[i]);
                        }
                        var first = new List<PropagatedPath>(ExchangeKnown(library, basis, system, together));
                        var second = new List<PropagatedPath>(ExchangeKnown(library, basis, system, alone));
                        int a = 0, b = 0;
                        return apart.ConvertAll(isApart => isApart ? second[b++] : first[a++]);
                    }
                }

                var reply = channel.Exchange(BatchRequest(library, _directory, system, asks, frame));
                if (reply == null)
                {
                    DropChannel();
                    Stop("the copy ended without answering", null, asks[0].Seed);
                    return asks.ConvertAll(_ => PropagatedPath.Refused(StoppedSentence));
                }
                if (Report(reply, asks[0].Seed))
                {
                    return asks.ConvertAll(_ => PropagatedPath.Refused(StoppedSentence));
                }
                var paths = ParseBatch(reply, asks.ConvertAll(a => a.Centre), CopyRotation(system, frame));
                /*
                 * A burn is held to this like a coast. Its craft goes in with its state carried
                 * a step back, but the copy's clock stands at the burn's own instant while it
                 * does, so a burn the copy can start has its first point at its seed's instant.
                 */
                for (var i = 0; i < paths.Count; i++)
                {
                    paths[i] = FromItsSeed(paths[i], asks[i].Seed.Ut);
                }
                if (paths.Exists(p => p.Solved) && !_reportedBuild)
                {
                    _reportedBuild = true;
                    _log(UplinkLogLevel.Info, "private copy computing paths: " + basis);
                }
                return paths;
            }
        }

        private static bool HasBody(string system, int index) =>
            system.Contains("\nB\t" + index.ToString(CultureInfo.InvariantCulture) + "\t");

        internal static string BatchRequest(
            string library, string directory, string system, List<BatchAsk> asks, PrincipiaFrameAt? frame)
        {
            var into = -CopyRotation(system, frame);
            var text = new StringBuilder();
            text.Append(string.Join("\t", new[]
            {
                "B", library, directory,
                frame is { } at ? Text(at.RotationDegrees) : "-",
                frame is { } on ? on.MainBody.ToString(CultureInfo.InvariantCulture) : "-",
                asks.Count.ToString(CultureInfo.InvariantCulture),
            }));
            text.Append('\n');
            foreach (var ask in asks)
            {
                var p = AboutPole(ask.Seed.State.Position, into);
                var v = AboutPole(ask.Seed.State.Velocity, into);
                text.Append(string.Join("\t", new[]
                {
                    Text(ask.Seed.Ut), ask.Seed.ParentBodyIndex.ToString(CultureInfo.InvariantCulture),
                    Text(p.X), Text(p.Y), Text(p.Z), Text(v.X), Text(v.Y), Text(v.Z),
                    Text(ask.ToUt), ask.Count.ToString(CultureInfo.InvariantCulture),
                    ask.Centre.ToString(CultureInfo.InvariantCulture),
                }));
                if (ask.Burn is { Count: > 0 } burn)
                {
                    text.Append('\t').Append(Windows(burn, into)).Append('\t').Append(Text(ask.Seed.Mu));
                    if (ask.ParentAboutMain is { } place)
                    {
                        var q = AboutPole(place.Position, into);
                        var w = AboutPole(place.Velocity, into);
                        var a = AboutPole(ask.ParentAcceleration, into);
                        text.Append('\t').Append(string.Join(",", new[] { Text(q.X), Text(q.Y), Text(q.Z), Text(w.X), Text(w.Y), Text(w.Z), Text(a.X), Text(a.Y), Text(a.Z) }));
                    }
                }
                text.Append('\n');
            }
            text.Append(system);
            return text.ToString();
        }

        /// <summary>The paths of a batch reply, one for each ask in the order asked, each read about its own centre.</summary>
        internal static List<PropagatedPath> ParseBatch(string reply, IReadOnlyList<int> centres, double rotationDegrees = 0.0)
        {
            var paths = new List<PropagatedPath>(centres.Count);
            if (PrincipiaWorkerProcess.BoolField(reply, "ok") != true)
            {
                var why = PrincipiaWords.Work(
                    PrincipiaWorkerProcess.PlainStringField(reply, "reason") ?? "Principia could not integrate from that state.");
                for (var i = 0; i < centres.Count; i++)
                {
                    paths.Add(PropagatedPath.Refused(why));
                }
                return paths;
            }
            var parts = (PrincipiaWorkerProcess.PlainStringField(reply, "paths") ?? "").Split('|');
            for (var i = 0; i < centres.Count; i++)
            {
                if (i >= parts.Length || parts[i].Length == 0)
                {
                    paths.Add(PropagatedPath.Refused(PrincipiaWords.Work("Principia returned no path from that state.")));
                    continue;
                }
                if (parts[i][0] == '!')
                {
                    paths.Add(PropagatedPath.Refused(PrincipiaWords.Work(parts[i].Substring(1))));
                    continue;
                }
                var hash = parts[i].IndexOf('#');
                if (hash < 0
                    || !double.TryParse(parts[i].Substring(0, hash), NumberStyles.Float, CultureInfo.InvariantCulture, out var reached))
                {
                    paths.Add(PropagatedPath.Refused(PrincipiaWords.AnswerUnread));
                    continue;
                }
                var states = Points(parts[i].Substring(hash + 1), rotationDegrees);
                paths.Add(states == null
                    ? PropagatedPath.Refused(PrincipiaWords.AnswerUnread)
                    : new PropagatedPath
                    {
                        Solved = true,
                        Kind = TrajectoryKind.Integrated,
                        CentreBodyIndex = centres[i],
                        States = states,
                        ReachedUt = reached,
                    });
            }
            return paths;
        }

        /* The first line of defence: a bad value here is a fatal check in the copy. */
        private static bool Sane(PropagationSeed seed)
        {
            var p = seed.State.Position;
            var v = seed.State.Velocity;
            return seed.ParentBodyIndex >= 0
                && Finite(p.X) && Finite(p.Y) && Finite(p.Z)
                && Finite(v.X) && Finite(v.Y) && Finite(v.Z)
                && p.Magnitude() > 0.0;
        }

        private static bool Finite(double value) => !double.IsNaN(value) && !double.IsInfinity(value);

        private static bool BurnReadable(PropagationSeed seed, IReadOnlyList<ThrustWindow> burn)
        {
            if (burn[0].Ut > seed.Ut + 1e-6)
            {
                return false;
            }
            for (var i = 0; i < burn.Count; i++)
            {
                var w = burn[i];
                if (!(w.Mass > 0.0) || !Finite(w.ForceX) || !Finite(w.ForceY) || !Finite(w.ForceZ) || !Finite(w.MassFlow)
                    || !Finite(w.Ut) || (i > 0 && !(w.Ut > burn[i - 1].Ut)))
                {
                    return false;
                }
            }
            return true;
        }

        /* Two asks from one state are one path only when they burn the same windows. */
        private static string BurnKey(IReadOnlyList<ThrustWindow>? burn) =>
            burn is { Count: > 0 } ? "|" + Windows(burn, 0.0) : "";

        /// <summary>A burn's windows as the native batch reads them, the force turned into the copy's frame as the state is.</summary>
        internal static string Windows(IReadOnlyList<ThrustWindow> burn, double into)
        {
            var parts = new string[burn.Count];
            for (var i = 0; i < burn.Count; i++)
            {
                var w = burn[i];
                var f = AboutPole(new Sitrep.Contract.Vector3d(w.ForceX, w.ForceY, w.ForceZ), into);
                parts[i] = string.Join(",", new[] { Text(w.Ut), Text(f.X), Text(f.Y), Text(f.Z), Text(w.Mass), Text(w.MassFlow) });
            }
            return string.Join(";", parts);
        }

        private void Run(
            string key,
            string library,
            string? basis,
            PropagationSeed seed,
            double toUt,
            int count,
            ManualResetEventSlim finished)
        {
            PropagatedPath path;
            try
            {
                path = Exchange(library, basis, seed, toUt, count);
            }
            catch (Exception)
            {
                DropChannel();
                Stop("talking to the copy failed", null, seed);
                path = PropagatedPath.Refused(StoppedSentence);
            }

            lock (_gate)
            {
                _held = path;
                _heldKey = key;
                _runningKey = null;
            }
            finished.Set();
        }

        private PropagatedPath Exchange(string library, string? basis, PropagationSeed seed, double toUt, int count)
        {
            lock (_channelGate)
            {
                var system = _systemJson ??= _system();
                if (system == null)
                {
                    return PropagatedPath.Refused(PrincipiaWords.Work("The solar system could not be read for Principia yet."));
                }

                if (!system.Contains("\nB\t" + seed.ParentBodyIndex.ToString(CultureInfo.InvariantCulture) + "\t"))
                {
                    return PropagatedPath.Refused(PrincipiaWords.Work("That state is about a body this solar system does not have."));
                }

                var channel = _channel ??= _spawn();
                if (channel == null)
                {
                    return PropagatedPath.Refused(PrincipiaWords.NotInstalled);
                }

                if (_forceCheck())
                {
                    if (Report(channel.Exchange("X\t" + library + "\t" + _directory + "\n"), seed))
                    {
                        return PropagatedPath.Refused(StoppedSentence);
                    }
                }

                PrincipiaFrameAt? frame = null;
                if (_frameAt != null)
                {
                    frame = _frameAt(seed.Ut);
                    if (frame == null)
                    {
                        return HeldFrom(seed.Ut) ?? PropagatedPath.Refused(PrincipiaWords.Work(NotRecordedSentence));
                    }
                }

                var reply = channel.Exchange(Request(library, _directory, system, seed, toUt, count, frame));
                if (reply == null)
                {
                    DropChannel();
                    Stop("the copy ended without answering", null, seed);
                    return PropagatedPath.Refused(StoppedSentence);
                }
                if (Report(reply, seed))
                {
                    return PropagatedPath.Refused(StoppedSentence);
                }
                var path = FromItsSeed(Parse(reply, seed, CopyRotation(system, frame)), seed.Ut);
                if (path.Solved && !_reportedBuild)
                {
                    _reportedBuild = true;
                    _log(UplinkLogLevel.Info, "private copy computing paths: " + basis);
                }
                _diagnostic?.Compare(channel, library, _directory, system, seed.Ut, frame?.RotationDegrees, message => _log(UplinkLogLevel.Info, message));
                return path;
            }
        }

        /*
         * A fatal check most likely means this request was wrong, so asking again would
         * fail again, and each copy set aside keeps its threads and heap until the game
         * exits. So the first one ends forecasts for the session.
         */
        private void Stop(string what, string? check, PropagationSeed? seed)
        {
            lock (_gate)
            {
                _refusal = StoppedSentence;
                StoppedReason = StoppedSentence;
                _held = null;
                _heldKey = null;
            }
            _log(
                UplinkLogLevel.Error,
                "private copy: " + what + (string.IsNullOrEmpty(check) ? "" : ": " + check!.Trim())
                    + (seed == null ? "" : ". Asked from UT " + Text(seed.Value.Ut) + ", body "
                        + seed.Value.ParentBodyIndex.ToString(CultureInfo.InvariantCulture)
                        + ", state " + Text(seed.Value.State.Position.X) + "," + Text(seed.Value.State.Position.Y) + ","
                        + Text(seed.Value.State.Position.Z) + "," + Text(seed.Value.State.Velocity.X) + ","
                        + Text(seed.Value.State.Velocity.Y) + "," + Text(seed.Value.State.Velocity.Z))
                    + ". Forecasts are off until the game restarts.");
        }

        private bool Report(string? reply, PropagationSeed? seed)
        {
            if (PrincipiaWorkerProcess.BoolField(reply, "caught") != true)
            {
                return false;
            }
            Stop(
                PrincipiaWorkerProcess.PlainStringField(reply, "reason") ?? "a failure was caught",
                PrincipiaWorkerProcess.PlainStringField(reply, "check"),
                seed);
            return true;
        }

        private void DropChannel()
        {
            lock (_channelGate)
            {
                _channel?.Dispose();
                _channel = null;
            }
        }

        private static string Key(PropagationSeed seed, double toUt, int count)
        {
            var p = seed.State.Position;
            var v = seed.State.Velocity;
            return string.Join(
                "|",
                new[]
                {
                    Text(seed.Ut), Text(toUt), count.ToString(CultureInfo.InvariantCulture),
                    seed.ParentBodyIndex.ToString(CultureInfo.InvariantCulture),
                    Text(p.X), Text(p.Y), Text(p.Z), Text(v.X), Text(v.Y), Text(v.Z),
                });
        }

        private static string Text(double value) => PrincipiaWorkerSystem.Number(value);

        internal static string Request(
            string library, string directory, string system, PropagationSeed seed, double toUt, int count,
            PrincipiaFrameAt? frame = null)
        {
            // The copy's states are in the game's frame turned about the pole by the rotation
            // the copy is built at; the seed, from the game's orbital elements, is not.
            var into = -CopyRotation(system, frame);
            var p = AboutPole(seed.State.Position, into);
            var v = AboutPole(seed.State.Velocity, into);
            return string.Join(
                "\t",
                new[]
                {
                    "P", library, Text(seed.Ut), seed.ParentBodyIndex.ToString(CultureInfo.InvariantCulture),
                    Text(p.X), Text(p.Y), Text(p.Z), Text(v.X), Text(v.Y), Text(v.Z),
                    Text(toUt), count.ToString(CultureInfo.InvariantCulture), directory,
                    frame is { } at ? Text(at.RotationDegrees) : "-",
                    frame is { } on ? on.MainBody.ToString(CultureInfo.InvariantCulture) : "-",
                })
                + "\n" + system;
        }

        /// <summary>
        /// The rotation the copy is built at for an ask, in degrees: the game's at the seed
        /// when it is known, else the one the system was read with, as the native side does.
        /// </summary>
        internal static double CopyRotation(string system, PrincipiaFrameAt? frame)
        {
            if (frame is { } at)
            {
                return at.RotationDegrees;
            }
            var end = system.IndexOf('\n');
            var first = end < 0 ? system : system.Substring(0, end);
            var field = first.Substring(first.LastIndexOf('\t') + 1);
            return double.TryParse(field, NumberStyles.Float, CultureInfo.InvariantCulture, out var degrees) ? degrees : 0.0;
        }

        /// <summary>A vector turned about the pole, which is z in these axes, by an angle in degrees.</summary>
        internal static Sitrep.Contract.Vector3d AboutPole(Sitrep.Contract.Vector3d v, double degrees)
        {
            var radians = degrees * Math.PI / 180.0;
            var cos = Math.Cos(radians);
            var sin = Math.Sin(radians);
            return new Sitrep.Contract.Vector3d((v.X * cos) - (v.Y * sin), (v.X * sin) + (v.Y * cos), v.Z);
        }

        /// <summary>The points of one path, turned back out of the copy's frame into the fixed frame the seeds came in, or null when they cannot be read.</summary>
        private static List<BodyState>? Points(string text, double rotationDegrees)
        {
            var states = new List<BodyState>();
            foreach (var row in text.Split(';'))
            {
                var cells = row.Split(',');
                if (cells.Length != 7)
                {
                    return null;
                }
                var values = new double[7];
                for (var i = 0; i < 7; i++)
                {
                    if (!double.TryParse(cells[i], NumberStyles.Float, CultureInfo.InvariantCulture, out values[i]))
                    {
                        return null;
                    }
                }
                var position = AboutPole(new Sitrep.Contract.Vector3d(values[1], values[2], values[3]), rotationDegrees);
                var velocity = AboutPole(new Sitrep.Contract.Vector3d(values[4], values[5], values[6]), rotationDegrees);
                states.Add(new BodyState
                {
                    Ut = values[0],
                    X = position.X,
                    Y = position.Y,
                    Z = position.Z,
                    Vx = velocity.X,
                    Vy = velocity.Y,
                    Vz = velocity.Z,
                });
            }
            return states;
        }

        /// <summary>
        /// The path as it is when it starts at its seed's instant, or a refusal naming where
        /// the copy holds from when it starts later. The copy's plugin only moves forward, so
        /// asked from before its own instant it places the craft at that instant instead and
        /// stamps every point with the plugin's time: the path is then of another craft, one
        /// that had the seed's state at a later time.
        /// </summary>
        internal static PropagatedPath FromItsSeed(PropagatedPath path, double seedUt)
        {
            if (!path.Solved || path.States.Count == 0 || !(path.States[0].Ut > seedUt + LateStartSeconds))
            {
                return path;
            }
            return PropagatedPath.RefusedBefore(
                "Principia holds nothing from before its own start, so a path cannot begin then.",
                path.States[0].Ut);
        }

        private const double LateStartSeconds = 1e-6;

        private const string NotRecordedSentence =
            "The game's frame at the instant of that state was not recorded, so Principia cannot place it.";

        /*
         * A seed from before the game's first recorded frame is a late start like any other:
         * nothing is placed with a guessed frame, and the refusal names the first instant
         * that can be answered. The plugin's own start can still be later than that, and an
         * ask from there says so through FromItsSeed.
         */
        private PropagatedPath? HeldFrom(double seedUt) =>
            _frameFromUt?.Invoke() is double first && seedUt < first
                ? PropagatedPath.RefusedBefore(BeforeFirstFrame, first)
                : null;

        internal static PropagatedPath Parse(string reply, PropagationSeed seed, double rotationDegrees = 0.0)
        {
            if (PrincipiaWorkerProcess.BoolField(reply, "ok") != true)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work(
                    PrincipiaWorkerProcess.PlainStringField(reply, "reason") ?? "Principia could not integrate from that state."));
            }

            var reached = PrincipiaWorkerProcess.NumberField(reply, "reachedUt");
            var text = PrincipiaWorkerProcess.PlainStringField(reply, "points");
            if (reached == null || string.IsNullOrEmpty(text))
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("Principia returned no path from that state."));
            }

            var states = Points(text!, rotationDegrees);
            if (states == null)
            {
                return PropagatedPath.Refused(PrincipiaWords.AnswerUnread);
            }

            return new PropagatedPath
            {
                Solved = true,
                Kind = TrajectoryKind.Integrated,
                CentreBodyIndex = seed.ParentBodyIndex,
                States = states,
                ReachedUt = reached,
            };
        }
    }
}
