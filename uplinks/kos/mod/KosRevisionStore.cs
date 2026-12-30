// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace Gonogo.KosUplink
{
    /// <summary>One saved revision of an Archive file.</summary>
    public sealed class KosRevision
    {
        public KosRevision(int rev, string hash, int size, double? ut, string? by, long at)
        {
            Rev = rev;
            Hash = hash;
            Size = size;
            Ut = ut;
            By = by;
            At = at;
        }

        /// <summary>Counts up from 1 for each path.</summary>
        public int Rev { get; }

        public string Hash { get; }

        /// <summary>In bytes.</summary>
        public int Size { get; }

        /// <summary>The game's universal time it was saved at, or null when no game was loaded.</summary>
        public double? Ut { get; }

        /// <summary>The screen that saved it, or null when it was changed outside Gonogo.</summary>
        public string? By { get; }

        /// <summary>Real time, milliseconds since 1970.</summary>
        public long At { get; }

        public Dictionary<string, object?> Fields() => new Dictionary<string, object?>
        {
            ["rev"] = Rev,
            ["hash"] = Hash,
            ["size"] = Size,
            ["ut"] = Ut,
            ["by"] = By,
            ["at"] = At,
        };
    }

    /// <summary>
    /// The saved revisions of every Archive file, kept in a folder of their own
    /// beside the Archive: one folder per file path, holding <c>&lt;rev&gt;.txt</c>
    /// with the bytes and <c>&lt;rev&gt;.meta</c> with the rest. KSP-free, so it is
    /// tested headlessly.
    ///
    /// <para>Paths reach here only after <see cref="KosFileRules.PathRefusal"/>
    /// has accepted them, so each segment is a safe folder name. A file's
    /// folder is named after the file, extension included, and a folder in the
    /// Archive may not end in a file extension, so the two never collide.</para>
    /// </summary>
    public sealed class KosRevisionStore
    {
        /// <summary>How many revisions of each file are kept; older ones are deleted as new ones are saved.</summary>
        public const int Kept = 50;

        private readonly string _root;

        public KosRevisionStore(string root)
        {
            _root = root;
        }

        /// <summary>Every kept revision of <paramref name="path"/>, newest first.</summary>
        public IReadOnlyList<KosRevision> List(string path)
        {
            var folder = FolderOf(path);
            if (!Directory.Exists(folder))
            {
                return Array.Empty<KosRevision>();
            }
            var list = new List<KosRevision>();
            foreach (var rev in RevsIn(folder))
            {
                var revision = ReadMeta(folder, rev);
                if (revision != null)
                {
                    list.Add(revision);
                }
            }
            list.Sort((a, b) => b.Rev.CompareTo(a.Rev));
            return list;
        }

        /// <summary>The newest kept revision of <paramref name="path"/>, reading only the metadata it needs.</summary>
        public KosRevision? Newest(string path)
        {
            var folder = FolderOf(path);
            if (!Directory.Exists(folder))
            {
                return null;
            }
            foreach (var rev in RevsIn(folder).OrderByDescending(r => r))
            {
                var revision = ReadMeta(folder, rev);
                if (revision != null)
                {
                    return revision;
                }
            }
            return null;
        }

        public KosRevision? Get(string path, int rev)
        {
            var folder = FolderOf(path);
            return File.Exists(TextFile(folder, rev)) ? ReadMeta(folder, rev) : null;
        }

        /// <summary>The bytes of one revision, or null when it is not kept.</summary>
        public byte[]? Bytes(string path, int rev)
        {
            var file = TextFile(FolderOf(path), rev);
            return File.Exists(file) ? File.ReadAllBytes(file) : null;
        }

        /// <summary>Saves <paramref name="bytes"/> as the next revision of <paramref name="path"/> and drops any beyond <see cref="Kept"/>.</summary>
        public KosRevision Add(string path, byte[] bytes, double? ut, string? by, long at)
        {
            var folder = FolderOf(path);
            Directory.CreateDirectory(folder);
            var next = RevsIn(folder).DefaultIfEmpty(0).Max() + 1;
            var revision = new KosRevision(next, KosFileRules.Hash(bytes), bytes.Length, ut, by, at);
            File.WriteAllBytes(TextFile(folder, next), bytes);
            File.WriteAllText(MetaFile(folder, next), WriteMeta(revision));
            Prune(folder);
            return revision;
        }

        /// <summary>
        /// Carries the revisions of <paramref name="path"/> over to
        /// <paramref name="newPath"/>, after any the new path already has from a
        /// file that was there before, so no revision is lost and numbers keep
        /// counting up.
        /// </summary>
        public void Move(string path, string newPath)
        {
            var from = FolderOf(path);
            if (!Directory.Exists(from))
            {
                return;
            }
            var to = FolderOf(newPath);
            if (!Directory.Exists(to))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                Directory.Move(from, to);
                return;
            }
            foreach (var revision in List(path).Reverse())
            {
                var bytes = Bytes(path, revision.Rev);
                if (bytes != null)
                {
                    Add(newPath, bytes, revision.Ut, revision.By, revision.At);
                }
            }
            Directory.Delete(from, true);
        }

        /// <summary>
        /// Brings the revisions kept under <paramref name="from"/> into
        /// <paramref name="to"/>, for a store whose folder has moved. A file with
        /// revisions in both gets the old ones after those it has, each with a
        /// number of its own. A revision is deleted from <paramref name="from"/>
        /// only once it is in <paramref name="to"/>, so one stopped part way loses
        /// nothing and the next call finishes it. Anything that is not a whole
        /// revision stays where it is.
        /// </summary>
        public static void CarryOver(string from, string to)
        {
            if (!Directory.Exists(from))
            {
                return;
            }
            if (!Directory.Exists(to))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                try
                {
                    Directory.Move(from, to);
                    return;
                }
                catch (IOException)
                {
                    // A folder on another drive cannot be moved whole, so its files are copied below.
                }
            }
            CarryFolder(from, to);
        }

        private static void CarryFolder(string from, string to)
        {
            foreach (var folder in Directory.GetDirectories(from))
            {
                CarryFolder(folder, Path.Combine(to, Path.GetFileName(folder)));
            }
            var there = new HashSet<string>(StringComparer.Ordinal);
            if (Directory.Exists(to))
            {
                foreach (var rev in RevsIn(to))
                {
                    var revision = ReadMeta(to, rev);
                    if (revision != null && File.Exists(TextFile(to, rev)))
                    {
                        there.Add(SaveOf(revision));
                    }
                }
            }
            foreach (var rev in RevsIn(from).OrderBy(r => r).ToList())
            {
                var revision = ReadMeta(from, rev);
                if (revision == null || !File.Exists(TextFile(from, rev)))
                {
                    continue;
                }
                if (there.Add(SaveOf(revision)))
                {
                    Directory.CreateDirectory(to);
                    var number = Math.Max(rev, NumbersIn(to, "*.meta").Concat(NumbersIn(to, "*.txt")).DefaultIfEmpty(0).Max() + 1);
                    File.Copy(TextFile(from, rev), TextFile(to, number), false);
                    File.Copy(MetaFile(from, rev), MetaFile(to, number), false);
                }
                File.Delete(TextFile(from, rev));
                File.Delete(MetaFile(from, rev));
            }
            if (!Directory.EnumerateFileSystemEntries(from).Any())
            {
                Directory.Delete(from);
            }
        }

        /// <summary>What tells one save of a file from another: its text and the moment it was made.</summary>
        private static string SaveOf(KosRevision revision) => revision.Hash + "@" + revision.At.ToString(CultureInfo.InvariantCulture);

        private string FolderOf(string path) => Path.Combine(_root, path.Replace('/', Path.DirectorySeparatorChar));

        private static string TextFile(string folder, int rev) => Path.Combine(folder, rev.ToString(CultureInfo.InvariantCulture) + ".txt");

        private static string MetaFile(string folder, int rev) => Path.Combine(folder, rev.ToString(CultureInfo.InvariantCulture) + ".meta");

        private static IEnumerable<int> RevsIn(string folder) => NumbersIn(folder, "*.meta");

        private static IEnumerable<int> NumbersIn(string folder, string pattern)
        {
            foreach (var file in Directory.GetFiles(folder, pattern))
            {
                if (int.TryParse(Path.GetFileNameWithoutExtension(file), NumberStyles.None, CultureInfo.InvariantCulture, out var rev))
                {
                    yield return rev;
                }
            }
        }

        private static void Prune(string folder)
        {
            foreach (var rev in RevsIn(folder).OrderByDescending(r => r).Skip(Kept).ToList())
            {
                File.Delete(TextFile(folder, rev));
                File.Delete(MetaFile(folder, rev));
            }
        }

        private static string WriteMeta(KosRevision r)
        {
            var lines = new List<string>
            {
                "hash=" + r.Hash,
                "size=" + r.Size.ToString(CultureInfo.InvariantCulture),
                "at=" + r.At.ToString(CultureInfo.InvariantCulture),
            };
            if (r.Ut.HasValue)
            {
                lines.Add("ut=" + r.Ut.Value.ToString("R", CultureInfo.InvariantCulture));
            }
            if (r.By != null)
            {
                lines.Add("by=" + r.By.Replace('\n', ' ').Replace('\r', ' '));
            }
            return string.Join("\n", lines) + "\n";
        }

        private static KosRevision? ReadMeta(string folder, int rev)
        {
            var file = MetaFile(folder, rev);
            if (!File.Exists(file))
            {
                return null;
            }
            var values = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var line in File.ReadAllLines(file))
            {
                var eq = line.IndexOf('=');
                if (eq > 0)
                {
                    values[line.Substring(0, eq)] = line.Substring(eq + 1);
                }
            }
            if (!values.TryGetValue("hash", out var hash))
            {
                return null;
            }
            values.TryGetValue("by", out var by);
            return new KosRevision(
                rev,
                hash,
                values.TryGetValue("size", out var size) && int.TryParse(size, NumberStyles.Integer, CultureInfo.InvariantCulture, out var s) ? s : 0,
                values.TryGetValue("ut", out var ut) && double.TryParse(ut, NumberStyles.Float, CultureInfo.InvariantCulture, out var u) ? u : (double?)null,
                by,
                values.TryGetValue("at", out var at) && long.TryParse(at, NumberStyles.Integer, CultureInfo.InvariantCulture, out var a) ? a : 0);
        }
    }
}
