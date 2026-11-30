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
            var full = new List<Dictionary<string, object?>>(keys.Count);
            foreach (var key in keys.OfType<Dictionary<string, object?>>())
            {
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
            var times = Times(ticks);
            var index = at.Select(i => i is double d ? (int)d : -1).ToList();
            if (index.Count != full.Count || full.Count == 0 || index[0] != 0 || index[index.Count - 1] != times.Count - 1)
            {
                throw new FormatException("a packed review's keys do not stand at its first and last ticks");
            }
            var states = new List<Dictionary<string, object?>>(times.Count);
            var k = 0;
            for (var i = 0; i < times.Count; i++)
            {
                while (k < index.Count - 1 && index[k + 1] <= i)
                {
                    k++;
                }
                if (index[k] == i)
                {
                    states.Add(full[k]);
                    continue;
                }
                var t0 = times[index[k]];
                var t1 = times[index[k + 1]];
                var f = t1 > t0 ? (times[i] - t0) / (t1 - t0) : 0;
                states.Add((Dictionary<string, object?>)Blend(full[k], full[k + 1], f)!);
            }
            return states;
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
            switch (a)
            {
                case double x when b is double y:
                    return x + (y - x) * f;
                case List<object?> xs when b is List<object?> ys && xs.Count == ys.Count:
                    return xs.Select((x, i) => Blend(x, ys[i], f)).ToList();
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
    }
}
