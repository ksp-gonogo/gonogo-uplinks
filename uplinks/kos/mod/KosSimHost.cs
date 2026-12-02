// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The thread the kOS simulations of predicted runs work on, away from the
    /// game's own. Requests are answered one at a time in the order they come,
    /// the requests one command carries together in their own order, and the
    /// thread works at most <see cref="Share"/> of the time so a long
    /// prediction leaves the game room. It starts with the first request and
    /// stops once it has had none for <see cref="IdleSeconds"/>. Every answer
    /// carries <c>waited</c>, the milliseconds its command sat in the queue.
    /// </summary>
    public sealed class KosSimHost : IDisposable
    {
        /// <summary>The share of one core the simulations may take while they work.</summary>
        public const double Share = 0.5;

        /// <summary>Seconds with no request after which the thread stops, to start again with the next.</summary>
        public const int IdleSeconds = 30;

        readonly Func<Action<string, string, bool, Action<string, string>>> load;
        readonly Action<string, string> answer;
        readonly Queue<Asked> queue = new Queue<Asked>();

        readonly struct Asked
        {
            public readonly string RequestId;
            public readonly string Body;
            public readonly bool SessionOnly;
            /* When it was queued, in Stopwatch ticks. */
            public readonly long At;

            public Asked(string requestId, string body, bool sessionOnly)
            {
                RequestId = requestId;
                Body = body;
                SessionOnly = sessionOnly;
                At = Stopwatch.GetTimestamp();
            }
        }
        readonly object gate = new object();
        Action<string, string, bool, Action<string, string>>? handle;
        Thread? thread;
        bool stopping;

        /// <param name="load">Loads the simulation and gives its handler, which takes a request id, what that command carried and whether it came by the command that only steps a simulation already open, and the way to answer by request id. Called on the thread, at its first request.</param>
        /// <param name="answer">Sends one answer, by request id. Called on the thread.</param>
        public KosSimHost(Func<Action<string, string, bool, Action<string, string>>> load, Action<string, string> answer)
        {
            this.load = load;
            this.answer = answer;
        }

        /// <summary>Queues one request for the thread, starting it if it is not running.</summary>
        public void Submit(string requestId, string body, bool sessionOnly = false)
        {
            lock (gate)
            {
                if (stopping)
                {
                    return;
                }
                queue.Enqueue(new Asked(requestId, body, sessionOnly));
                if (thread == null)
                {
                    thread = new Thread(Run) { IsBackground = true, Priority = ThreadPriority.BelowNormal, Name = "Gonogo kOS simulation" };
                    thread.Start();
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
                    while (queue.Count == 0 && !stopping)
                    {
                        if (!Monitor.Wait(gate, TimeSpan.FromSeconds(IdleSeconds)) && queue.Count == 0)
                        {
                            thread = null;
                            return;
                        }
                    }
                    if (stopping)
                    {
                        thread = null;
                        return;
                    }
                    next = queue.Dequeue();
                }
                var clock = Stopwatch.StartNew();
                var waited = (Stopwatch.GetTimestamp() - next.At) * 1000.0 / Stopwatch.Frequency;
                Action<string, string> timed = (id, body) => answer(id, Waited(body, waited));
                /* A request the simulation leaves unanswered, one for a session of an editor already left, gets no answer. */
                try
                {
                    handle ??= load();
                    handle(next.RequestId, next.Body, next.SessionOnly, timed);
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
        /// Whether a request's own <c>op</c> field is <c>open</c>. A CPU tag, a
        /// file name or a script saying the same is not.
        /// </summary>
        public static bool AsksToOpen(string body)
        {
            /*
             * Walked rather than parsed: a review carries many states, and this
             * runs on the game's thread. Anything malformed is not an open, and
             * goes to the simulation to be answered with why.
             */
            var i = 0;
            if (!Take(body, ref i, '{'))
            {
                return false;
            }
            while (true)
            {
                var key = ReadString(body, ref i);
                if (key == null || !Take(body, ref i, ':'))
                {
                    return false;
                }
                if (key == "op")
                {
                    return ReadString(body, ref i) == "open";
                }
                if (!SkipValue(body, ref i))
                {
                    return false;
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
                Monitor.PulseAll(gate);
            }
        }
    }
}
