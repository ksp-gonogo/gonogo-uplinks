// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using kOS.Safe;
using kOS.Safe.Exceptions;
using kOS.Safe.Persistence;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The <c>kos.archive.*</c> commands: the Archive read and written through
    /// kOS's own <see cref="Archive"/> volume with no CPU, every save kept in a
    /// <see cref="KosRevisionStore"/>.
    ///
    /// <para>A file whose bytes on disk differ from its newest revision was
    /// changed outside Gonogo (a text editor, the in-game editor, a running
    /// script). Every command that touches a file saves that text as a revision,
    /// with no <c>by</c>, before it acts, so every text a screen has read is a
    /// revision and no outside change is lost to a later save.</para>
    ///
    /// <para>Runs on KSP's main thread, as every kOS writer does. No lambdas
    /// capture the volume, for the reason <see cref="KosFileOps"/> gives.</para>
    /// </summary>
    public sealed class KosArchiveService
    {
        private const string Volume = KosFileListing.ArchiveVolume;

        /*
         * Held as object: a field typed with a kOS type stops the plugin
         * loading when KSP loads it before kOS (see KosPluginLoadTests).
         */
        private readonly object _archiveObject;

        private Archive ArchiveVolume => (Archive)_archiveObject;
        private readonly string _archiveFolder;
        private readonly KosRevisionStore _revisions;
        private readonly Func<double?> _nowUt;
        private readonly Func<long> _nowMs;

        /// <summary>What the last listing saw of each file, so the next one reads only what it has to.</summary>
        private readonly Dictionary<string, Seen> _listed = new Dictionary<string, Seen>(StringComparer.Ordinal);

        private struct Seen
        {
            public long Size;
            public long Ticks;

            /// <summary>The file differed from the listing before when it was last seen to differ, and has not been quiet since.</summary>
            public bool Changing;

            /// <summary>The file is changing from one listing to the next, so it waits to be read until it holds still.</summary>
            public bool Held;

            /// <summary>The file was read as it is now, long enough after its last write to need no second read.</summary>
            public bool Done;
        }

        /*
         * A file modified this recently is read again on the next listing: a
         * file system that keeps modified times to the second could hide a
         * second write of the same size within it. A held file also waits this
         * long after its last write, so two listings close together do not take
         * a pause between writes for the end of them.
         */
        private static readonly TimeSpan SettledAfter = TimeSpan.FromSeconds(2);

        /// <param name="archiveFolder">The folder on disk the Archive volume reads, the one it was made with.</param>
        public KosArchiveService(Archive archive, string archiveFolder, KosRevisionStore revisions, Func<double?> nowUt, Func<long> nowMs)
        {
            _archiveObject = archive;
            _archiveFolder = archiveFolder;
            _revisions = revisions;
            _nowUt = nowUt;
            _nowMs = nowMs;
        }

        /// <summary>
        /// Every file and folder in the Archive, as a list of
        /// <see cref="KosArchiveEntry"/> dictionaries under <c>files</c>, with any file changed outside Gonogo
        /// kept as a revision first.
        /// </summary>
        public KosArchiveOutcome Files()
        {
            var changes = new List<KosArchiveChange>();
            var files = new List<Dictionary<string, object?>>();
            try
            {
                AppendListing(ArchiveVolume.Root, "", files, changes);
                return KosArchiveOutcome.Answered(new Dictionary<string, object?> { ["files"] = files }, changes);
            }
            catch (Exception e) when (IsFileError(e))
            {
                return KosArchiveOutcome.Failed("could not list the Archive: " + e.Message, changes);
            }
        }

        public KosArchiveOutcome Read(string path, int? rev)
        {
            var refusal = KosFileRules.PathRefusal(path);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            if (rev.HasValue)
            {
                return ReadRevision(path, rev.Value);
            }
            var changes = Adopt(path);
            var read = KosFileOps.Read(ArchiveVolume, Volume, path);
            var revision = _revisions.Newest(path);
            if (read.Fields == null || revision == null)
            {
                return From(read, changes);
            }
            var fields = read.Fields;
            fields.Remove("volume");
            Stamp(fields, revision);
            return KosArchiveOutcome.Answered(fields, changes);
        }

        public KosArchiveOutcome Write(string path, string? text, string? expectedHash, string? by)
        {
            var refusal = KosFileRules.PathRefusal(path) ?? KosFileRules.BytesOf(text, out _);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            var changes = Adopt(path);
            var written = KosFileOps.Write(ArchiveVolume, Volume, path, text, expectedHash);
            if (written.Fields == null)
            {
                return From(written, changes);
            }
            KosFileRules.BytesOf(text, out var bytes);
            var revision = _revisions.Add(path, bytes, _nowUt(), NameOf(by), _nowMs());
            var fields = written.Fields;
            fields.Remove("volume");
            Stamp(fields, revision);
            changes.Add(WriteChange(path, revision));
            return KosArchiveOutcome.Answered(fields, changes);
        }

        public KosArchiveOutcome Delete(string path, string? expectedHash, string? by)
        {
            var refusal = KosFileRules.PathRefusal(path);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            var changes = Adopt(path);
            var deleted = KosFileOps.Delete(ArchiveVolume, Volume, path, expectedHash);
            if (deleted.Fields == null)
            {
                return From(deleted, changes);
            }
            deleted.Fields.Remove("volume");
            changes.Add(new KosArchiveChange { Op = "delete", Path = path, By = NameOf(by), Ut = _nowUt() });
            return KosArchiveOutcome.Answered(deleted.Fields, changes);
        }

        public KosArchiveOutcome Rename(string path, string? newPath, string? expectedHash, string? by)
        {
            var refusal = KosFileRules.PathRefusal(path);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            var changes = Adopt(path);
            var renamed = KosFileOps.Rename(ArchiveVolume, Volume, path, newPath, expectedHash);
            if (renamed.Fields == null)
            {
                return From(renamed, changes);
            }
            _revisions.Move(path, newPath!);
            renamed.Fields.Remove("volume");
            changes.Add(new KosArchiveChange
            {
                Op = "rename",
                Path = path,
                NewPath = newPath,
                Hash = renamed.Fields["hash"] as string,
                By = NameOf(by),
                Ut = _nowUt(),
            });
            return KosArchiveOutcome.Answered(renamed.Fields, changes);
        }

        public KosArchiveOutcome Mkdir(string path, string? by)
        {
            var refusal = KosFileRules.FolderRefusal(path);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            try
            {
                var existing = ArchiveVolume.Open(VolumePath.FromString(path));
                if (existing is VolumeFile)
                {
                    return KosArchiveOutcome.Refused(CommandResult.Fail(KosErrorCodes.FileExists));
                }
                if (existing == null)
                {
                    ArchiveVolume.CreateDirectory(VolumePath.FromString(path));
                }
                return KosArchiveOutcome.Answered(
                    new Dictionary<string, object?> { ["op"] = "mkdir", ["path"] = path },
                    existing == null ? new[] { new KosArchiveChange { Op = "mkdir", Path = path, By = NameOf(by), Ut = _nowUt() } } : null);
            }
            catch (Exception e) when (IsFileError(e))
            {
                return KosArchiveOutcome.Failed("could not make " + Volume + path + ": " + e.Message);
            }
        }

        /// <summary>
        /// The revision of <paramref name="path"/> that was newest at
        /// <paramref name="startedMs"/>, when a run started, and the newest one
        /// now when a later save landed since. A file changed outside Gonogo is
        /// kept as a revision first. Both are null when no revision is kept.
        /// </summary>
        public (int? Rev, int? SavedDuringRun) RevisionAt(string path, long startedMs)
        {
            if (KosFileRules.PathRefusal(path) != null)
            {
                return (null, null);
            }
            Adopt(path);
            var list = _revisions.List(path);
            KosRevision? then = null;
            foreach (var r in list)
            {
                if (r.At <= startedMs)
                {
                    then = r;
                    break;
                }
            }
            var newest = list.Count > 0 ? list[0] : null;
            then ??= newest;
            return (then?.Rev, newest != null && then != null && newest.Rev > then.Rev ? newest.Rev : (int?)null);
        }

        /// <summary>How many earlier revisions an outside edit is compared with to find the one its editor started from.</summary>
        public const int OutsideBases = 10;

        /// <summary>
        /// The file's text when it differs on disk from <paramref name="knownHash"/>,
        /// the hash the shared text was opened or saved with, kept as a revision
        /// first; null when it has not changed or is gone.
        /// </summary>
        public KosOutsideEdit? Outside(string path, string? knownHash)
        {
            byte[] bytes;
            try
            {
                if (!(ArchiveVolume.Open(VolumePath.FromString(path)) is VolumeFile file))
                {
                    return null;
                }
                bytes = file.ReadAll().Bytes;
            }
            catch (Exception e) when (IsFileError(e))
            {
                return null;
            }
            var hash = KosFileRules.Hash(bytes);
            if (string.Equals(hash, knownHash, StringComparison.OrdinalIgnoreCase) || KosFileRules.TextOf(bytes, out var text) != null)
            {
                return null;
            }
            var changes = Adopt(path);
            var newest = _revisions.Newest(path)!;
            var bases = new List<(int Rev, string Text)>();
            foreach (var revision in _revisions.List(path))
            {
                if (revision.Rev == newest.Rev)
                {
                    continue;
                }
                var old = _revisions.Bytes(path, revision.Rev);
                if (old != null && KosFileRules.TextOf(old, out var oldText) == null)
                {
                    bases.Add((revision.Rev, oldText));
                }
                if (bases.Count == OutsideBases)
                {
                    break;
                }
            }
            return new KosOutsideEdit(text, hash, newest.Rev, changes, bases);
        }

        public KosArchiveOutcome Revisions(string path)
        {
            var refusal = KosFileRules.PathRefusal(path);
            if (refusal != null)
            {
                return KosArchiveOutcome.Refused(refusal);
            }
            var changes = Adopt(path);
            var sb = new StringBuilder("[");
            var first = true;
            foreach (var revision in _revisions.List(path))
            {
                if (!first)
                {
                    sb.Append(',');
                }
                first = false;
                sb.Append("{\"rev\":").Append(revision.Rev.ToString(CultureInfo.InvariantCulture))
                    .Append(",\"hash\":").Append(KosJsonText.Quote(revision.Hash))
                    .Append(",\"size\":").Append(revision.Size.ToString(CultureInfo.InvariantCulture))
                    .Append(",\"ut\":").Append(revision.Ut.HasValue ? revision.Ut.Value.ToString("R", CultureInfo.InvariantCulture) : "null")
                    .Append(",\"by\":").Append(revision.By == null ? "null" : KosJsonText.Quote(revision.By))
                    .Append(",\"at\":").Append(revision.At.ToString(CultureInfo.InvariantCulture))
                    .Append('}');
            }
            sb.Append(']');
            return KosArchiveOutcome.Answered(
                new Dictionary<string, object?>
                {
                    ["op"] = "revisions",
                    ["path"] = path,
                    ["revisions"] = sb.ToString(),
                },
                changes);
        }

        /// <summary>
        /// Saves the file's text on disk as a revision with no <c>by</c> when it
        /// differs from the newest one, and answers the change to announce for
        /// it: none when there is no file or nothing changed. The revision is
        /// stamped with the time the file was modified, when that is known and
        /// earlier than now, so a run that started after the edit names it.
        /// </summary>
        private List<KosArchiveChange> Adopt(string path)
        {
            var changes = new List<KosArchiveChange>();
            byte[] bytes;
            try
            {
                if (!(ArchiveVolume.Open(VolumePath.FromString(path)) is VolumeFile file))
                {
                    return changes;
                }
                bytes = file.ReadAll().Bytes;
            }
            catch (Exception e) when (IsFileError(e))
            {
                return changes;
            }
            var newest = _revisions.Newest(path);
            if (newest == null || !string.Equals(newest.Hash, KosFileRules.Hash(bytes), StringComparison.OrdinalIgnoreCase))
            {
                changes.Add(WriteChange(path, _revisions.Add(path, bytes, _nowUt(), null, ModifiedMs(path))));
            }
            return changes;
        }

        private KosArchiveOutcome ReadRevision(string path, int rev)
        {
            var revision = _revisions.Get(path, rev);
            var bytes = revision == null ? null : _revisions.Bytes(path, rev);
            if (revision == null || bytes == null)
            {
                return KosArchiveOutcome.Refused(CommandResult.Fail(KosErrorCodes.RevisionNotFound));
            }
            var notText = KosFileRules.TextOf(bytes, out var text);
            if (notText != null)
            {
                return KosArchiveOutcome.Refused(notText);
            }
            var fields = new Dictionary<string, object?>
            {
                ["op"] = "read",
                ["path"] = path,
                ["text"] = text,
            };
            Stamp(fields, revision);
            return KosArchiveOutcome.Answered(fields);
        }

        private static KosArchiveChange WriteChange(string path, KosRevision revision) => new KosArchiveChange
        {
            Op = "write",
            Path = path,
            Rev = revision.Rev,
            Hash = revision.Hash,
            By = revision.By,
            Ut = revision.Ut,
        };

        private static KosArchiveOutcome From(KosFileOutcome outcome, IReadOnlyList<KosArchiveChange> changes) =>
            outcome.Refusal != null ? KosArchiveOutcome.Refused(outcome.Refusal, changes)
            : outcome.Error != null ? KosArchiveOutcome.Failed(outcome.Error, changes)
            : KosArchiveOutcome.Answered(outcome.Fields!, changes);

        private static void Stamp(Dictionary<string, object?> fields, KosRevision revision)
        {
            foreach (var pair in revision.Fields())
            {
                fields[pair.Key] = pair.Value;
            }
        }

        /// <summary>A screen that sent no name is kept as an unnamed screen, never as an outside change.</summary>
        private static string NameOf(string? by) => string.IsNullOrWhiteSpace(by) ? "Unnamed screen" : by!.Trim();

        private void AppendListing(VolumeDirectory folder, string prefix, List<Dictionary<string, object?>> files, List<KosArchiveChange> changes)
        {
            var items = folder.List();
            var names = new List<string>(items.Keys);
            names.Sort(StringComparer.Ordinal);
            foreach (var name in names)
            {
                var item = items[name];
                var path = prefix + item.Name;
                var isDir = item is VolumeDirectory;
                var newest = isDir ? null : NewestOf(path, changes);
                files.Add(new Dictionary<string, object?>
                {
                    ["path"] = path,
                    ["isDir"] = isDir,
                    ["size"] = isDir ? null : (long?)item.Size,
                    ["rev"] = newest?.Rev,
                    ["hash"] = newest?.Hash,
                });
                if (item is VolumeDirectory child)
                {
                    AppendListing(child, path + "/", files, changes);
                }
            }
        }

        /// <summary>
        /// The newest revision of a listed file, after saving it as one if it
        /// changed outside Gonogo; null for a file whose name a file command
        /// would refuse, such as one with a space in it. A file that differs
        /// from one listing to the next, such as a log being appended to, is
        /// saved only once a listing finds it unchanged, and answers its last
        /// saved revision until then.
        /// </summary>
        private KosRevision? NewestOf(string path, List<KosArchiveChange> changes)
        {
            if (KosFileRules.PathRefusal(path) != null)
            {
                return null;
            }
            var disk = DiskFile(path);
            if (disk != null && disk.Length > KosFileRules.MaxFileBytes)
            {
                return null;
            }
            if (disk == null)
            {
                _listed.Remove(path);
                changes.AddRange(Adopt(path));
                return _revisions.Newest(path);
            }
            var known = _listed.TryGetValue(path, out var seen);
            var same = known && seen.Size == disk.Length && seen.Ticks == disk.LastWriteTimeUtc.Ticks;
            if (same && seen.Done)
            {
                seen.Changing = false;
                _listed[path] = seen;
                return _revisions.Newest(path);
            }
            var settled = DateTime.UtcNow - disk.LastWriteTimeUtc > SettledAfter;
            var held = same ? seen.Held && !settled : known && seen.Changing;
            if (!held)
            {
                changes.AddRange(Adopt(path));
            }
            _listed[path] = new Seen
            {
                Size = disk.Length,
                Ticks = disk.LastWriteTimeUtc.Ticks,
                Changing = !same || held,
                Held = held,
                Done = !held && settled,
            };
            return _revisions.Newest(path);
        }

        /// <summary>When the file at <paramref name="path"/> was modified, in real time, and now when that is unknown or later.</summary>
        private long ModifiedMs(string path)
        {
            var now = _nowMs();
            var disk = DiskFile(path);
            if (disk == null)
            {
                return now;
            }
            var modified = new DateTimeOffset(disk.LastWriteTimeUtc).ToUnixTimeMilliseconds();
            return Math.Min(modified, now);
        }

        /// <summary>The file on disk behind an Archive path, or null when it cannot be found there.</summary>
        private System.IO.FileInfo? DiskFile(string path)
        {
            try
            {
                var file = new System.IO.FileInfo(System.IO.Path.Combine(_archiveFolder, path.Replace('/', System.IO.Path.DirectorySeparatorChar)));
                return file.Exists ? file : null;
            }
            catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException || e is ArgumentException || e is NotSupportedException || e is System.Security.SecurityException)
            {
                return null;
            }
        }

        private static bool IsFileError(Exception e) =>
            e is KOSException
            || e is KOSPersistenceException
            || e is System.IO.IOException
            || e is UnauthorizedAccessException;
    }
}
