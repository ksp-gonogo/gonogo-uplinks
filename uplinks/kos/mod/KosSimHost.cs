// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The threads the kOS simulations of predicted runs work on, away from
    /// the game's own. Commands are taken in the order they come, each by one
    /// thread, which answers the requests it carries in their own order. A
    /// command that closes a simulation is taken ahead of every command
    /// queued before it that closes none, so the requests still queued for
    /// that simulation find it gone and are answered at once. With
    /// one thread every request is answered in the order it came; with more,
    /// two commands are answered in either order, so a caller sends a
    /// simulation its next request only once the last is answered. Each thread
    /// works at most <see cref="Share"/> of the time so a long prediction
    /// leaves the game room. A thread starts when a request finds none free
    /// and stops once it has had none for <see cref="IdleSeconds"/>. Every
    /// answer carries <c>waited</c>, the milliseconds its command sat in the
    /// queue.
    /// </summary>
    public sealed class KosSimHost : IDisposable
    {
        /// <summary>The share of one core each thread may take while it works.</summary>
        public const double Share = 1.0;

        /// <summary>Seconds with no request after which a thread stops, to start again with a later one.</summary>
        public const int IdleSeconds = 30;

        /// <summary>The most threads a host chooses for itself. A setting can ask for more.</summary>
        public const int MostThreads = 2;

        /// <summary>
        /// The threads to work on for a machine with <paramref name="processors"/>
        /// logical processors: one fewer than half of them, at least one and at
        /// most <see cref="MostThreads"/>.
        /// </summary>
        public static int ThreadsFor(int processors) => Math.Max(1, Math.Min(MostThreads, processors / 2 - 1));

        readonly Func<Action<string, string, bool, Action<string, string>>> load;
        readonly Action<string, string> answer;
        readonly Queue<Asked> queue = new Queue<Asked>();
        /* The commands that close a simulation, which are taken before any in the queue. */
        readonly Queue<Asked> closes = new Queue<Asked>();

        readonly struct Asked
        {
            public readonly string RequestId;
            public readonly string Body;
            public readonly bool SessionOnly;
            /* Whether its sender is told when a thread takes it. */
            public readonly bool Taken;
            /* When it was queued, in Stopwatch ticks. */
            public readonly long At;

            public Asked(string requestId, string body, bool sessionOnly, bool taken)
            {
                RequestId = requestId;
                Body = body;
                SessionOnly = sessionOnly;
                Taken = taken;
                At = Stopwatch.GetTimestamp();
            }
        }
        readonly object gate = new object();
        readonly object loading = new object();
        readonly object answering = new object();
        readonly int threads;
        Action<string, string, bool, Action<string, string>>? handle;
        /* Under the gate: the threads alive, and those of them waiting for a request. */
        int alive;
        int free;
        bool stopping;

        /// <param name="load">Loads the simulation and gives its handler, which takes a request id, what that command carried and whether it came by the command that only steps a simulation already open, and the way to answer by request id. Called on the thread, at its first request.</param>
        /// <param name="answer">Sends one answer, by request id. Called on a thread of the host, one answer at a time.</param>
        /// <param name="threads">The most threads to work on. The handler is then called on several at once, and never for two requests of one command.</param>
        public KosSimHost(Func<Action<string, string, bool, Action<string, string>>> load, Action<string, string> answer, int threads = 1)
        {
            this.load = load;
            this.answer = answer;
            this.threads = Math.Max(1, threads);
        }

        /// <summary>
        /// Queues one request for the thread, starting it if it is not running.
        /// With <paramref name="taken"/>, or where the request
        /// <see cref="AsksWhenTaken"/>, the sender is answered
        /// <see cref="TakenMark"/> under the request's id as a thread takes it,
        /// ahead of any answer to it.
        /// </summary>
        public void Submit(string requestId, string body, bool sessionOnly = false, bool taken = false)
        {
            lock (gate)
            {
                if (stopping)
                {
                    return;
                }
                (Closes(body) ? closes : queue).Enqueue(new Asked(requestId, body, sessionOnly, taken || AsksWhenTaken(body)));
                if (queue.Count + closes.Count > free && alive < threads)
                {
                    alive++;
                    new Thread(Run) { IsBackground = true, Priority = ThreadPriority.BelowNormal, Name = "Gonogo kOS simulation" }.Start();
                }
                Monitor.Pulse(gate);
            }
        }

        void Run()
        {
            while (true)
            {
                Asked next;
                lock (gate)
                {
                    while (queue.Count + closes.Count == 0 && !stopping)
                    {
                        free++;
                        var pulsed = Monitor.Wait(gate, TimeSpan.FromSeconds(IdleSeconds));
                        free--;
                        if (!pulsed && queue.Count + closes.Count == 0)
                        {
                            alive--;
                            return;
                        }
                    }
                    if (stopping)
                    {
                        alive--;
                        return;
                    }
                    next = (closes.Count > 0 ? closes : queue).Dequeue();
                }
                var clock = Stopwatch.StartNew();
                var waited = (Stopwatch.GetTimestamp() - next.At) * 1000.0 / Stopwatch.Frequency;
                Action<string, string> timed = (id, body) =>
                {
                    lock (answering)
                    {
                        answer(id, Waited(body, waited));
                    }
                };
                /* A command may sit behind minutes of others, and its sender can only time the work on it from here. */
                if (next.Taken)
                {
                    timed(next.RequestId, TakenMark);
                }
                /* A request the simulation leaves unanswered, one for a session of an editor already left, gets no answer. */
                try
                {
                    Action<string, string, bool, Action<string, string>> loaded;
                    lock (loading)
                    {
                        loaded = handle ??= load();
                    }
                    loaded(next.RequestId, next.Body, next.SessionOnly, timed);
                }
                catch (Exception e)
                {
                    timed(next.RequestId, "{\"error\":" + Quote(e.Message) + "}");
                }
                var rest = clock.Elapsed.TotalMilliseconds * (1 - Share) / Share;
                if (rest >= 1)
                {
                    Thread.Sleep((int)Math.Min(rest, 1000));
                }
            }
        }

        /// <summary>
        /// An answer with <c>waited</c> added: the milliseconds its command sat
        /// in the queue before the thread came to it. An answer that is not a
        /// JSON object is left as it is.
        /// </summary>
        public static string Waited(string answer, double milliseconds)
        {
            var end = answer.Length - 1;
            if (end < 1 || answer[0] != '{' || answer[end] != '}')
            {
                return answer;
            }
            var field = "\"waited\":" + Math.Round(milliseconds, 3).ToString("R", System.Globalization.CultureInfo.InvariantCulture) + "}";
            return answer.Substring(0, end) + (end > 1 ? "," : "") + field;
        }

        /// <summary>
        /// What a sender that asked is answered as a thread takes its command,
        /// with <c>waited</c> added as on any answer. It is no answer to the
        /// command or to any request in it: those follow under their own ids.
        /// </summary>
        public const string TakenMark = "{\"taken\":true}";

        /// <summary>
        /// Whether a command's own <c>taken</c> field is <c>true</c>, which
        /// asks for <see cref="TakenMark"/>. A request inside a batch, a state
        /// or a script saying the same does not.
        /// </summary>
        public static bool AsksWhenTaken(string body)
        {
            var at = ValueOf(body, 0, "taken");
            if (at < 0)
            {
                return false;
            }
            while (at < body.Length && char.IsWhiteSpace(body[at]))
            {
                at++;
            }
            return string.CompareOrdinal(body, at, "true", 0, 4) == 0;
        }

        /// <summary>
        /// Whether a request's own <c>op</c> field is <c>open</c>. A CPU tag, a
        /// file name or a script saying the same is not.
        /// </summary>
        public static bool AsksToOpen(string body) => OpOf(body, 0) == "open";

        /// <summary>
        /// Whether a command closes a simulation: its own <c>op</c> is
        /// <c>close</c> or <c>closeAll</c>, or it is a <c>batch</c> with a
        /// request whose <c>op</c> is <c>close</c>. A key, a CPU tag or a file
        /// name saying the same is not.
        /// </summary>
        public static bool Closes(string body)
        {
            var op = OpOf(body, 0);
            if (op == "close" || op == "closeAll")
            {
                return true;
            }
            var at = op == "batch" ? ValueOf(body, 0, "requests") : -1;
            if (at < 0 || !Take(body, ref at, '['))
            {
                return false;
            }
            while (true)
            {
                var inner = ValueOf(body, at, "body");
                if (inner >= 0 && OpOf(body, inner) == "close")
                {
                    return true;
                }
                if (!SkipValue(body, ref at))
                {
                    return false;
                }
            }
        }

        /* The `op` of the object that starts at `i`, or null when it has none. */
        static string? OpOf(string s, int i)
        {
            var at = ValueOf(s, i, "op");
            return at < 0 ? null : ReadString(s, ref at);
        }

        /*
         * Where the value of the field `name` starts in the object that starts
         * at `i`, or -1. Walked rather than parsed: a review carries many
         * states, and this runs on the game's thread. Anything malformed has no
         * such field, and goes to the simulation to be answered with why.
         */
        static int ValueOf(string s, int i, string name)
        {
            if (!Take(s, ref i, '{'))
            {
                return -1;
            }
            while (true)
            {
                var key = ReadString(s, ref i);
                if (key == null || !Take(s, ref i, ':'))
                {
                    return -1;
                }
                if (key == name)
                {
                    return i;
                }
                if (!SkipValue(s, ref i))
                {
                    return -1;
                }
            }
        }

        static bool Take(string s, ref int i, char c)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i]))
            {
                i++;
            }
            if (i >= s.Length || s[i] != c)
            {
                return false;
            }
            i++;
            return true;
        }

        /* The text between the quotes as written, escapes left in. */
        static string? ReadString(string s, ref int i)
        {
            if (!Take(s, ref i, '"'))
            {
                return null;
            }
            var start = i;
            while (i < s.Length && s[i] != '"')
            {
                i += s[i] == '\\' ? 2 : 1;
            }
            if (i >= s.Length)
            {
                return null;
            }
            return s.Substring(start, i++ - start);
        }

        /* Moves past one value and the comma after it. False when no further field follows. */
        static bool SkipValue(string s, ref int i)
        {
            var depth = 0;
            while (i < s.Length)
            {
                switch (s[i])
                {
                    case '"':
                        if (ReadString(s, ref i) == null)
                        {
                            return false;
                        }
                        continue;
                    case '{':
                    case '[':
                        depth++;
                        break;
                    case '}':
                    case ']':
                        if (depth-- == 0)
                        {
                            return false;
                        }
                        break;
                    case ',':
                        if (depth == 0)
                        {
                            i++;
                            return true;
                        }
                        break;
                }
                i++;
            }
            return false;
        }

        /// <summary>A JSON string holding <paramref name="text"/>.</summary>
        public static string Quote(string text)
        {
            var b = new System.Text.StringBuilder("\"");
            foreach (var c in text)
            {
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < ' ')
                        {
                            b.Append("\\u").Append(((int)c).ToString("x4"));
                        }
                        else
                        {
                            b.Append(c);
                        }
                        break;
                }
            }
            return b.Append('"').ToString();
        }

        public void Dispose()
        {
            lock (gate)
            {
                stopping = true;
                queue.Clear();
                closes.Clear();
                Monitor.PulseAll(gate);
            }
        }
    }
}
