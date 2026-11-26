// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Gonogo.KosUplink
{
    /// <summary>A run of lines in a merged text that came from an edit made outside Gonogo.</summary>
    public readonly struct KosMergedRegion
    {
        public KosMergedRegion(int from, int to, bool clash)
        {
            From = from;
            To = to;
            Clash = clash;
        }

        /// <summary>Character offset in the merged text where the region starts.</summary>
        public int From { get; }

        /// <summary>Character offset where it ends.</summary>
        public int To { get; }

        /// <summary>True when the same lines were also typed in Gonogo since the base, so both versions are kept, Gonogo's first.</summary>
        public bool Clash { get; }
    }

    /// <summary>
    /// A three-way merge by lines, for an edit made to an Archive file outside
    /// Gonogo while screens have its shared text open: the base is the revision
    /// the outside editor started from, the live text is what the screens have
    /// typed since, and the disk text is what the outside editor saved. KSP-free.
    ///
    /// <para>Lines changed on one side only take that side's change. Lines
    /// changed on both sides keep both, the live text's first, and are reported
    /// as a clash, so nothing anyone typed is lost.</para>
    /// </summary>
    public static class KosLineMerge
    {
        private readonly struct Hunk
        {
            public Hunk(int baseFrom, int baseTo, string[] lines)
            {
                BaseFrom = baseFrom;
                BaseTo = baseTo;
                Lines = lines;
            }

            public int BaseFrom { get; }
            public int BaseTo { get; }
            public string[] Lines { get; }
        }

        public static string Merge(string baseText, string live, string disk, out List<KosMergedRegion> regions)
        {
            var output = MergeUnits(Split(baseText), Split(live), Split(disk), true, out var marks);
            var merged = string.Join("\n", output);
            regions = new List<KosMergedRegion>();
            var offsets = LineOffsets(output);
            foreach (var (fromLine, toLine, clash) in marks)
            {
                var from = offsets[fromLine];
                var to = toLine > fromLine ? offsets[toLine - 1] + output[toLine - 1].Length : from;
                regions.Add(new KosMergedRegion(from, to, clash));
            }
            return merged;
        }

        /// <summary>
        /// The merge over units, lines or characters. Where both sides change the
        /// same lines, the lines are merged again by character, and only a clash
        /// that remains there keeps both versions.
        /// </summary>
        private static List<string> MergeUnits(string[] b, string[] live, string[] disk, bool byLine, out List<(int FromLine, int ToLine, bool Clash)> marks)
        {
            var mine = Hunks(b, live);
            var theirs = Hunks(b, disk);
            var output = new List<string>();
            marks = new List<(int FromLine, int ToLine, bool Clash)>();
            var all = mine.Select(h => (Hunk: h, Mine: true))
                .Concat(theirs.Select(h => (Hunk: h, Mine: false)))
                .OrderBy(x => x.Hunk.BaseFrom)
                .ThenBy(x => x.Hunk.BaseTo)
                .ToList();
            var pos = 0;
            var k = 0;
            while (k < all.Count)
            {
                var groupFrom = all[k].Hunk.BaseFrom;
                var groupTo = all[k].Hunk.BaseTo;
                var mineGroup = new List<Hunk>();
                var theirGroup = new List<Hunk>();
                (all[k].Mine ? mineGroup : theirGroup).Add(all[k].Hunk);
                k++;
                while (k < all.Count && Overlaps(all[k].Hunk, groupFrom, groupTo, byLine))
                {
                    groupTo = Math.Max(groupTo, all[k].Hunk.BaseTo);
                    (all[k].Mine ? mineGroup : theirGroup).Add(all[k].Hunk);
                    k++;
                }
                for (; pos < groupFrom; pos++)
                {
                    output.Add(b[pos]);
                }
                if (theirGroup.Count == 0)
                {
                    output.AddRange(Apply(b, groupFrom, groupTo, mineGroup));
                }
                else if (mineGroup.Count == 0)
                {
                    var from = output.Count;
                    output.AddRange(Apply(b, groupFrom, groupTo, theirGroup));
                    marks.Add((from, output.Count, false));
                }
                else
                {
                    var mineLines = Apply(b, groupFrom, groupTo, mineGroup);
                    var theirLines = Apply(b, groupFrom, groupTo, theirGroup);
                    var from = output.Count;
                    if (mineLines.SequenceEqual(theirLines))
                    {
                        output.AddRange(mineLines);
                    }
                    else if (!byLine && groupFrom == groupTo)
                    {
                        // Both typed at the same point in a line: keep both, Gonogo's first, as two editors typing there would.
                        output.AddRange(mineLines);
                        output.AddRange(theirLines);
                        marks.Add((from, output.Count, false));
                    }
                    else if (byLine && TryByCharacter(b, groupFrom, groupTo, mineLines, theirLines, out var mergedLines))
                    {
                        output.AddRange(mergedLines);
                        marks.Add((from, output.Count, false));
                    }
                    else
                    {
                        output.AddRange(mineLines);
                        output.AddRange(theirLines);
                        marks.Add((from, output.Count, true));
                    }
                }
                pos = Math.Max(pos, groupTo);
            }
            for (; pos < b.Length; pos++)
            {
                output.Add(b[pos]);
            }
            return output;
        }

        private static bool TryByCharacter(string[] b, int from, int to, List<string> mineLines, List<string> theirLines, out List<string> merged)
        {
            static string[] Chars(string text) => text.Select(c => c.ToString()).ToArray();
            var baseText = string.Join("\n", b.Skip(from).Take(to - from));
            var result = MergeUnits(Chars(baseText), Chars(string.Join("\n", mineLines)), Chars(string.Join("\n", theirLines)), false, out var marks);
            merged = new List<string>();
            if (marks.Any(m => m.Clash))
            {
                return false;
            }
            merged.AddRange(string.Concat(result).Split('\n'));
            return true;
        }

        /// <summary>How many lines differ between two texts: the size of the change from one to the other.</summary>
        public static int Distance(string a, string b)
        {
            var x = Split(a);
            var y = Split(b);
            var common = Lcs(x, y).Count;
            return x.Length - common + y.Length - common;
        }

        /// <summary>
        /// The change from <paramref name="from"/> to <paramref name="to"/> as
        /// CodeMirror <c>ChangeSet</c> JSON: the text both share at the start and
        /// end is kept, and the middle replaced.
        /// </summary>
        public static string ChangeJson(string from, string to)
        {
            var prefix = 0;
            var max = Math.Min(from.Length, to.Length);
            while (prefix < max && from[prefix] == to[prefix])
            {
                prefix++;
            }
            var suffix = 0;
            while (suffix < max - prefix && from[from.Length - 1 - suffix] == to[to.Length - 1 - suffix])
            {
                suffix++;
            }
            var removed = from.Length - prefix - suffix;
            var inserted = to.Substring(prefix, to.Length - prefix - suffix);
            var sb = new StringBuilder("[");
            var parts = new List<string>();
            if (prefix > 0)
            {
                parts.Add(prefix.ToString(CultureInfo.InvariantCulture));
            }
            if (removed > 0 || inserted.Length > 0)
            {
                var replace = new StringBuilder("[").Append(removed.ToString(CultureInfo.InvariantCulture));
                foreach (var line in inserted.Split('\n'))
                {
                    replace.Append(',').Append(KosJsonText.Quote(line));
                }
                parts.Add(replace.Append(']').ToString());
            }
            if (suffix > 0)
            {
                parts.Add(suffix.ToString(CultureInfo.InvariantCulture));
            }
            return sb.Append(string.Join(",", parts)).Append(']').ToString();
        }

        /// <summary>
        /// Whether a hunk touches the base units a group already changes: the
        /// ranges share a unit, or both insert at the same point, or one inserts
        /// strictly inside the other's range. Changes to neighbouring lines do
        /// not clash. Within a line, a change that meets the edge of a range the
        /// other side replaced touches it too, since joining text onto a
        /// rewritten stretch of a line can read as one garbled line.
        /// </summary>
        private static bool Overlaps(Hunk h, int from, int to, bool byLine)
        {
            var hInsert = h.BaseFrom == h.BaseTo;
            var gInsert = from == to;
            if (hInsert && gInsert)
            {
                return h.BaseFrom == from;
            }
            if (!byLine)
            {
                return h.BaseFrom <= to && from <= h.BaseTo;
            }
            if (hInsert)
            {
                return h.BaseFrom > from && h.BaseFrom < to;
            }
            if (gInsert)
            {
                return from > h.BaseFrom && from < h.BaseTo;
            }
            return h.BaseFrom < to && from < h.BaseTo;
        }

        private static List<string> Apply(string[] b, int from, int to, List<Hunk> hunks)
        {
            var result = new List<string>();
            var pos = from;
            foreach (var h in hunks)
            {
                for (; pos < h.BaseFrom; pos++)
                {
                    result.Add(b[pos]);
                }
                result.AddRange(h.Lines);
                pos = Math.Max(pos, h.BaseTo);
            }
            for (; pos < to; pos++)
            {
                result.Add(b[pos]);
            }
            return result;
        }

        /// <summary>The changed runs from <paramref name="b"/> to <paramref name="other"/>, each a base line range and its replacement.</summary>
        private static List<Hunk> Hunks(string[] b, string[] other)
        {
            var hunks = new List<Hunk>();
            var pairs = Lcs(b, other);
            int bi = 0, oi = 0;
            foreach (var (pb, po) in pairs.Concat(new[] { (b.Length, other.Length) }))
            {
                if (pb > bi || po > oi)
                {
                    hunks.Add(new Hunk(bi, pb, other.Skip(oi).Take(po - oi).ToArray()));
                }
                bi = pb + 1;
                oi = po + 1;
            }
            return hunks;
        }

        /// <summary>
        /// The largest table, in cells, a common subsequence is worked out with: 4 MB.
        /// A middle bigger than this is matched only at its shared start and end, so
        /// a merge of it keeps both sides as a clash instead of running KSP out of memory.
        /// </summary>
        public const long MaxLcsCells = 1L << 20;

        /// <summary>
        /// The matching line pairs of a longest common subsequence, trimming the
        /// shared start and end first so a small edit to a large file stays cheap.
        /// A middle whose table would exceed <see cref="MaxLcsCells"/> has no pairs.
        /// </summary>
        private static List<(int, int)> Lcs(string[] a, string[] b)
        {
            var start = 0;
            while (start < a.Length && start < b.Length && a[start] == b[start])
            {
                start++;
            }
            var endA = a.Length;
            var endB = b.Length;
            while (endA > start && endB > start && a[endA - 1] == b[endB - 1])
            {
                endA--;
                endB--;
            }
            var n = endA - start;
            var m = endB - start;
            if ((long)(n + 1) * (m + 1) > MaxLcsCells)
            {
                n = 0;
                m = 0;
            }
            var table = new int[n + 1, m + 1];
            for (var x = n - 1; x >= 0; x--)
            {
                for (var y = m - 1; y >= 0; y--)
                {
                    table[x, y] = a[start + x] == b[start + y] ? table[x + 1, y + 1] + 1 : Math.Max(table[x + 1, y], table[x, y + 1]);
                }
            }
            var pairs = new List<(int, int)>();
            for (var k = 0; k < start; k++)
            {
                pairs.Add((k, k));
            }
            int p = 0, q = 0;
            while (p < n && q < m)
            {
                if (a[start + p] == b[start + q])
                {
                    pairs.Add((start + p, start + q));
                    p++;
                    q++;
                }
                else if (table[p + 1, q] >= table[p, q + 1])
                {
                    p++;
                }
                else
                {
                    q++;
                }
            }
            for (var k = 0; k < a.Length - endA; k++)
            {
                pairs.Add((endA + k, endB + k));
            }
            return pairs;
        }

        private static string[] Split(string text) => text.Split('\n');

        private static int[] LineOffsets(List<string> lines)
        {
            var offsets = new int[lines.Count + 1];
            for (var k = 0; k < lines.Count; k++)
            {
                offsets[k + 1] = offsets[k] + lines[k].Length + 1;
            }
            return offsets;
        }
    }

    /// <summary>JSON string quoting shared by the Archive's hand-written JSON.</summary>
    public static class KosJsonText
    {
        public static string Quote(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (var c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20)
                        {
                            sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }
            return sb.Append('"').ToString();
        }
    }
}
