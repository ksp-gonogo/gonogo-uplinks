using System;
using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// A review's ticks sent packed: only the key states, each carrying the
    /// fields that changed since the key before it, with every tick between two
    /// keys a straight-line blend of them. The app picks the keys so that every
    /// blended tick is within a few parts per million of the state it flew, and
    /// keeps the keys of a session in step with this side's.
    ///
    /// The packed fields of a review:
    /// <list type="bullet">
    /// <item><c>ticks</c>: the time of every tick, as runs of <c>[first, step, count]</c></item>
    /// <item><c>at</c>: the tick each key state stands at, the first and last tick always among them</item>
    /// <item><c>states</c>: the key states. A field a key leaves out is as the key before it had it, and <c>unset</c> names the fields it no longer has</item>
    /// <item><c>whole</c>: true when the first key state builds on nothing and leaves no field out</item>
    /// </list>
    /// </summary>
    public static class SimPacking
    {
        /// <summary>
        /// Every tick of a packed review as a full state, in order. <paramref name="last"/>
        /// is the session's last key state, which the first key builds on and the
        /// last key replaces.
        /// </summary>
        public static List<Dictionary<string, object?>> Unpack(
            List<object?> keys,
            List<object?> ticks,
            List<object?> at,
            ref Dictionary<string, object?>? last)
        {
            var reader = new Reader(keys, ticks, at, last);
            var states = new List<Dictionary<string, object?>>(reader.Count);
            for (var i = 0; i < reader.Count; i++)
            {
                states.Add(reader.Tick(i));
            }
            last = reader.Last();
            return states;
        }

        /// <summary>
        /// A packed review read one tick at a time, each key state read only
        /// once a tick needs it. The ticks are asked for in order.
        /// </summary>
        public sealed class Reader
        {
            readonly List<object?> keys;
            readonly List<double> times;
            readonly List<int> index;
            /* The key states read so far, each whole, and the one the next builds on. */
            readonly List<Dictionary<string, object?>> full = new();
            Dictionary<string, object?>? last;
            int k;

            /// <param name="last">The session's last key state, which the first key builds on.</param>
            public Reader(List<object?> keys, List<object?> ticks, List<object?> at, Dictionary<string, object?>? last)
            {
                this.keys = keys;
                this.last = last;
                times = Times(ticks);
                index = at.Select(i => i is double d ? (int)d : -1).ToList();
                if (index.Count != keys.Count || keys.Count == 0 || index[0] != 0 || index[index.Count - 1] != times.Count - 1)
                {
                    throw new FormatException("a packed review's keys do not stand at its first and last ticks");
                }
            }

            /// <summary>How many ticks the review holds.</summary>
            public int Count => times.Count;

            /// <summary>Tick <paramref name="i"/> as a full state.</summary>
            public Dictionary<string, object?> Tick(int i)
            {
                var from = Around(i, out var to, out var f);
                return to == null ? from : (Dictionary<string, object?>)Blend(from, to, f)!;
            }

            /// <summary>
            /// The key state tick <paramref name="i"/> stands at, with
            /// <paramref name="to"/> null. For a tick between two key states,
            /// the one before it, with the one after it in <paramref name="to"/>
            /// and the fraction of the way from the first to the second in
            /// <paramref name="f"/>. Neither is to be changed.
            /// </summary>
            public Dictionary<string, object?> Around(int i, out Dictionary<string, object?>? to, out double f)
            {
                while (k < index.Count - 1 && index[k + 1] <= i)
                {
                    k++;
                }
                to = null;
                f = 0;
                if (index[k] == i)
                {
                    return Key(k);
                }
                var t0 = times[index[k]];
                var t1 = times[index[k + 1]];
                f = t1 > t0 ? (times[i] - t0) / (t1 - t0) : 0;
                var from = Key(k);
                to = Key(k + 1);
                return from;
            }

            /// <summary>The review's last key state, whole, which the session's next review builds on. Reads every key not read yet.</summary>
            public Dictionary<string, object?>? Last()
            {
                if (full.Count < keys.Count)
                {
                    Key(keys.Count - 1);
                }
                return last;
            }

            Dictionary<string, object?> Key(int j)
            {
                while (full.Count <= j)
                {
                    var read = keys[full.Count] is MiniJson.Unread unread ? unread.Read() : keys[full.Count];
                    if (read is not Dictionary<string, object?> key)
                    {
                        throw new FormatException("a key state is an object");
                    }
                    var state = last == null ? new Dictionary<string, object?>() : new Dictionary<string, object?>(last);
                    if (key.TryGetValue("unset", out var u) && u is List<object?> unset)
                    {
                        foreach (var name in unset.OfType<string>())
                        {
                            state.Remove(name);
                        }
                    }
                    foreach (var kv in key)
                    {
                        if (kv.Key != "unset")
                        {
                            state[kv.Key] = kv.Value;
                        }
                    }
                    full.Add(state);
                    last = state;
                }
                return full[j];
            }
        }

        /// <summary>The time of every tick, from runs of <c>[first, step, count]</c>.</summary>
        public static List<double> Times(List<object?> runs)
        {
            var times = new List<double>();
            foreach (var run in runs.OfType<List<object?>>())
            {
                if (run.Count != 3 || run[0] is not double first || run[1] is not double step || run[2] is not double count)
                {
                    throw new FormatException("a run of ticks is [first, step, count]");
                }
                for (var i = 0; i < (int)count; i++)
                {
                    times.Add(first + i * step);
                }
            }
            return times;
        }

        /// <summary>
        /// The state a fraction <paramref name="f"/> of the way from <paramref name="a"/>
        /// to <paramref name="b"/>: every number blended in a straight line, through
        /// lists and objects of one shape. Anything else is as <paramref name="a"/> has it.
        /// </summary>
        public static object? Blend(object? a, object? b, double f)
        {
            /*
             * A key carries over every field it does not name from the key
             * before it, as the same object, and a value blended with itself
             * is itself, so it is handed on as it is.
             */
            if (ReferenceEquals(a, b))
            {
                return a;
            }
            switch (a)
            {
                case double x when b is double y:
                    return x + (y - x) * f;
                case List<object?> xs when b is List<object?> ys && xs.Count == ys.Count:
                    var list = new List<object?>(xs.Count);
                    for (var i = 0; i < xs.Count; i++)
                    {
                        list.Add(Blend(xs[i], ys[i], f));
                    }
                    return list;
                case Dictionary<string, object?> xo when b is Dictionary<string, object?> yo:
                    var blended = new Dictionary<string, object?>(xo.Count);
                    foreach (var kv in xo)
                    {
                        blended[kv.Key] = yo.TryGetValue(kv.Key, out var y) ? Blend(kv.Value, y, f) : kv.Value;
                    }
                    return blended;
                default:
                    return a;
            }
        }

        /// <summary>
        /// One object of a state read field by field: either as it stands, or
        /// a fraction of the way from it to a second object. Every field reads
        /// as it would from what <see cref="Blend"/> makes of the two, without
        /// that object being made.
        /// </summary>
        public readonly struct Fields
        {
            readonly Dictionary<string, object?> from;
            readonly Dictionary<string, object?>? to;
            readonly double f;

            /// <param name="to">The object blended towards, or null to read <paramref name="from"/> as it stands.</param>
            public Fields(Dictionary<string, object?> from, Dictionary<string, object?>? to = null, double f = 0)
            {
                this.from = from;
                this.to = ReferenceEquals(from, to) ? null : to;
                this.f = f;
            }

            /// <summary>The names of the fields, in the order the object has them.</summary>
            public Dictionary<string, object?>.KeyCollection Names => from.Keys;

            /// <summary>The number under <paramref name="key"/>, or null where the field is missing or is not a number.</summary>
            public double? Maybe(string key)
            {
                if (!from.TryGetValue(key, out var a) || a is not double)
                {
                    return null;
                }
                object? b = null;
                to?.TryGetValue(key, out b);
                return Mix(a, b);
            }

            public double Number(string key, double fallback) => Maybe(key) ?? fallback;

            /// <summary>The text under <paramref name="key"/>, empty where the field is missing or is not text.</summary>
            public string Text(string key) => from.TryGetValue(key, out var a) && a is string s ? s : "";

            /// <summary>The three numbers under <paramref name="key"/> as a vector, zero where they are not there.</summary>
            public Vec Vector(string key)
            {
                if (!Items(key, out var xs, out var ys) || xs.Count != 3 || xs[0] is not double || xs[1] is not double || xs[2] is not double)
                {
                    return default;
                }
                return new Vec(Mix(xs[0], ys?[0]), Mix(xs[1], ys?[1]), Mix(xs[2], ys?[2]));
            }

            /// <summary>The object under <paramref name="key"/>, or null where the field is missing or is not an object.</summary>
            public Fields? Object(string key)
            {
                if (!from.TryGetValue(key, out var a) || a is not Dictionary<string, object?> x)
                {
                    return null;
                }
                object? b = null;
                to?.TryGetValue(key, out b);
                return new Fields(x, b as Dictionary<string, object?>, f);
            }

            /// <summary>
            /// The list under <paramref name="key"/> in <paramref name="xs"/>,
            /// with the list its items are blended towards in <paramref name="ys"/>,
            /// null where they stand as they are. Each item is read by index from
            /// the pair. False where the field is missing or is not a list.
            /// </summary>
            public bool Items(string key, out List<object?> xs, out List<object?>? ys)
            {
                ys = null;
                if (!from.TryGetValue(key, out var a) || a is not List<object?> list)
                {
                    xs = Nothing;
                    return false;
                }
                xs = list;
                object? b = null;
                to?.TryGetValue(key, out b);
                if (b is List<object?> other && other.Count == list.Count && !ReferenceEquals(list, other))
                {
                    ys = other;
                }
                return true;
            }

            /// <summary>Item <paramref name="i"/> of the pair of lists <see cref="Items"/> gave where it is a number, null where it is not.</summary>
            public double? Number(List<object?> xs, List<object?>? ys, int i) => xs[i] is double ? Mix(xs[i], ys?[i]) : null;

            /// <summary>Item <paramref name="i"/> of the pair of lists <see cref="Items"/> gave where it is an object, null where it is not.</summary>
            public Fields? Object(List<object?> xs, List<object?>? ys, int i) =>
                xs[i] is Dictionary<string, object?> x ? new Fields(x, ys?[i] as Dictionary<string, object?>, f) : null;

            static readonly List<object?> Nothing = new();

            /* A number that is known to be one, blended towards b where b is another number. */
            double Mix(object? a, object? b)
            {
                var x = (double)a!;
                return b is double y && !ReferenceEquals(a, b) ? x + (y - x) * f : x;
            }
        }
    }
}
