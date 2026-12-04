// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>What a save of a shared document came to, from the Archive.</summary>
    public sealed class KosDocSaved
    {
        public KosDocSaved(CommandResult? refusal, string? error, int rev, string hash, double? ut)
        {
            Refusal = refusal;
            Error = error;
            Rev = rev;
            Hash = hash;
            Ut = ut;
        }

        public CommandResult? Refusal { get; }
        public string? Error { get; }
        public int Rev { get; }
        public string Hash { get; }
        public double? Ut { get; }
    }

    /// <summary>
    /// The authority for every Archive file open in a Script Editor: one shared
    /// text per file that each screen's editor pushes its changes to, in the
    /// order <c>@codemirror/collab</c> expects. KSP-free, so it is tested
    /// headlessly.
    ///
    /// <para>The authority only keeps the order: a push made against the
    /// current version is applied and sent to every screen, and any other push is
    /// refused, after which that screen applies what it missed, rebases its own
    /// changes over it and pushes again. Every rebase happens in the editors, so
    /// nothing here maps one change through another.</para>
    ///
    /// <para>Every event goes out on <c>kos.doc</c>, which every screen hears,
    /// keyed by the file's path. A document stays open while any screen has it
    /// open, or while it holds edits nobody has saved, so closing a tab never
    /// loses typing. The text of a file deleted from the Archive lasts only as
    /// long as a screen has it open.</para>
    /// </summary>
    public sealed class KosDocAuthority
    {
        private sealed class Peer
        {
            public string Name = "";
            public int Head;
            public int Anchor;
            public int Version;
            public long LastSeenMs;
            public bool Here;
        }

        private sealed class Doc
        {
            public string Text = "";
            public int Version;
            public int SavedVersion;
            /// <summary>The text the Archive holds for this file as far as this document knows, to tell when typing has been undone.</summary>
            public string SavedText = "";
            public string? BaseHash;
            public int? Rev;
            public bool FileDeleted;
            public readonly Dictionary<string, Peer> Peers = new Dictionary<string, Peer>(StringComparer.Ordinal);
            public readonly List<string> EditedBy = new List<string>();
        }

        /// <summary>
        /// Milliseconds a screen may go unheard before it is taken out of a
        /// shared text. Each open editor sends its cursor at least every 5 s,
        /// so this misses three of them: a screen whose browser was closed or
        /// killed, which sends no close, leaves within this.
        /// </summary>
        public const long PeerTimeoutMs = 15000;

        private readonly Dictionary<string, Doc> _docs = new Dictionary<string, Doc>(StringComparer.Ordinal);
        private readonly Action<Dictionary<string, object?>> _publish;
        private readonly Func<long> _nowMs;
        private readonly Func<string, bool> _isHere;

        /// <param name="publish">Sends one event on <c>kos.doc</c>.</param>
        /// <param name="nowMs">Real time in milliseconds, for taking out screens that have gone quiet.</param>
        /// <param name="isHere">
        /// Whether a screen, by its client id, still holds its own topic on
        /// <c>kos.doc.here.</c>. A screen that held it and no longer does has
        /// closed or lost its link, and leaves at the next
        /// <see cref="ExpireQuietPeers"/>.
        /// </param>
        public KosDocAuthority(Action<Dictionary<string, object?>> publish, Func<long>? nowMs = null, Func<string, bool>? isHere = null)
        {
            _publish = publish;
            _nowMs = nowMs ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            _isHere = isHere ?? (_ => false);
        }

        public bool IsOpen(string path) => _docs.ContainsKey(path);

        /// <summary>The shared text of an open document, or null.</summary>
        public string? TextOf(string path) => _docs.TryGetValue(path, out var doc) ? doc.Text : null;

        /// <summary>
        /// Joins <paramref name="clientId"/> to the file's shared document,
        /// opening it from <paramref name="read"/> when no screen has it open,
        /// and answers with a snapshot: the text and the version the screen's
        /// editor starts from.
        /// </summary>
        /// <param name="read">The file in the Archive as text, hash and revision, or a refusal.</param>
        public CommandResult Open(string requestId, string path, string clientId, string name, Func<string, KosArchiveOutcome> read)
        {
            if (string.IsNullOrEmpty(clientId))
            {
                return CommandResult.Fail(CommandErrorCode.NotFound, "the open names no editor");
            }
            if (!_docs.TryGetValue(path, out var doc))
            {
                var outcome = read(path);
                if (outcome.Refusal != null)
                {
                    if (!Equals(outcome.Refusal.ErrorCode, KosErrorCodes.FileNotFound))
                    {
                        return outcome.Refusal;
                    }
                    doc = new Doc();
                }
                else if (outcome.Fields == null)
                {
                    return CommandResult.Fail(CommandErrorCode.WrongState, outcome.Error ?? "the file could not be read");
                }
                else
                {
                    doc = new Doc
                    {
                        Text = (string)outcome.Fields["text"]!,
                        SavedText = (string)outcome.Fields["text"]!,
                        BaseHash = (string)outcome.Fields["hash"]!,
                        Rev = outcome.Fields["rev"] as int?,
                    };
                }
                _docs[path] = doc;
            }
            doc.Peers[clientId] = new Peer { Name = NameOf(name), Version = doc.Version, LastSeenMs = _nowMs() };
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "snapshot",
                ["requestId"] = requestId,
                ["path"] = path,
                ["text"] = doc.Text,
                ["version"] = doc.Version,
                ["savedVersion"] = doc.SavedVersion,
                ["rev"] = doc.Rev,
                ["editedBy"] = doc.EditedBy.ToArray(),
                ["peers"] = PeersOf(doc),
            });
            PublishPresence(path, doc);
            return CommandResult.Ok();
        }

        /// <summary>
        /// Applies a screen's changes when it made them against the current
        /// version, and sends them to every screen. Refused with
        /// <see cref="KosErrorCodes.DocBehind"/> otherwise, or when a change does
        /// not fit the text, and then nothing is applied.
        /// </summary>
        /// <param name="changes">Each change as CodeMirror <c>ChangeSet</c> JSON, in order.</param>
        public CommandResult Push(string path, string clientId, string name, int version, IReadOnlyList<string> changes)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return CommandResult.Fail(KosErrorCodes.DocNotOpen);
            }
            if (version != doc.Version)
            {
                return CommandResult.Fail(KosErrorCodes.DocBehind);
            }
            var text = doc.Text;
            foreach (var change in changes)
            {
                var next = KosChangeSet.Apply(text, change);
                if (next == null)
                {
                    return CommandResult.Fail(KosErrorCodes.BadChange);
                }
                text = next;
            }
            if (Encoding.UTF8.GetByteCount(text) > KosFileRules.MaxFileBytes)
            {
                return CommandResult.Fail(KosErrorCodes.FileTooLarge);
            }
            var start = doc.Version;
            doc.Text = text;
            doc.Version += changes.Count;
            var by = NameOf(name);
            if (doc.Text == doc.SavedText)
            {
                // Typing undone back to the saved text leaves nothing unsaved.
                doc.SavedVersion = doc.Version;
                doc.EditedBy.Clear();
            }
            else if (changes.Count > 0 && !doc.EditedBy.Contains(by))
            {
                doc.EditedBy.Add(by);
            }
            if (!doc.Peers.TryGetValue(clientId, out var peer))
            {
                peer = new Peer { Name = by };
                doc.Peers[clientId] = peer;
            }
            peer.Version = doc.Version;
            peer.LastSeenMs = _nowMs();
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "updates",
                ["path"] = path,
                ["version"] = start,
                ["clientId"] = clientId,
                ["by"] = by,
                ["changes"] = changes.ToArray(),
                ["editedBy"] = doc.EditedBy.ToArray(),
                ["savedVersion"] = doc.SavedVersion,
            });
            return CommandResult.Ok();
        }

        /// <summary>
        /// Records where a screen's cursor is, at the version it was read at,
        /// and tells every screen when it moved. A screen not in the text, having
        /// been taken out after going quiet, is put back.
        /// </summary>
        public CommandResult Cursor(string path, string clientId, string name, int version, int head, int anchor)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return CommandResult.Fail(KosErrorCodes.DocNotOpen);
            }
            if (!doc.Peers.TryGetValue(clientId, out var peer))
            {
                // A screen taken out after going quiet, such as a browser tab whose timers were slowed, comes back as it was.
                peer = new Peer { Name = NameOf(name), Version = -1 };
                doc.Peers[clientId] = peer;
            }
            var renamed = peer.Name != NameOf(name);
            peer.Name = NameOf(name);
            var moved = renamed || peer.Version != version || peer.Head != Math.Max(0, head) || peer.Anchor != Math.Max(0, anchor);
            peer.Version = version;
            peer.Head = Math.Max(0, head);
            peer.Anchor = Math.Max(0, anchor);
            peer.LastSeenMs = _nowMs();
            if (moved)
            {
                PublishPresence(path, doc);
            }
            return CommandResult.Ok();
        }

        /// <summary>
        /// Saves the shared text to the Archive through <paramref name="write"/>,
        /// compare-and-set on the hash the document was opened or last saved
        /// with, and tells every screen the revision it made.
        /// </summary>
        public CommandResult Save(string requestId, string path, string by, Func<string, string, string?, string, KosDocSaved> write)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return CommandResult.Fail(KosErrorCodes.DocNotOpen);
            }
            var saved = write(path, doc.Text, doc.BaseHash, NameOf(by));
            if (saved.Refusal != null)
            {
                return saved.Refusal;
            }
            if (saved.Error != null)
            {
                return CommandResult.Fail(CommandErrorCode.WrongState, saved.Error);
            }
            doc.BaseHash = saved.Hash;
            doc.FileDeleted = false;
            doc.SavedVersion = doc.Version;
            doc.SavedText = doc.Text;
            doc.Rev = saved.Rev;
            doc.EditedBy.Clear();
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "saved",
                ["requestId"] = requestId,
                ["path"] = path,
                ["rev"] = saved.Rev,
                ["hash"] = saved.Hash,
                ["version"] = doc.SavedVersion,
                ["by"] = NameOf(by),
                ["ut"] = saved.Ut,
            });
            DropIfIdle(path, doc);
            return CommandResult.Ok();
        }

        /// <summary>Leaves the document. It closes when no screen has it open and nothing is unsaved.</summary>
        public CommandResult Close(string path, string clientId)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return CommandResult.Ok();
            }
            doc.Peers.Remove(clientId);
            PublishPresence(path, doc);
            DropIfIdle(path, doc);
            return CommandResult.Ok();
        }

        /// <summary>
        /// Takes out of every shared text the screens that have let go of
        /// their own topic on <c>kos.doc.here.</c>, and those not heard from
        /// for <see cref="PeerTimeoutMs"/>, and tells the screens left. Run
        /// about once a second.
        /// </summary>
        public void ExpireQuietPeers()
        {
            var now = _nowMs();
            foreach (var path in _docs.Keys.ToList())
            {
                var doc = _docs[path];
                var quiet = doc.Peers.Where(p => Gone(p.Key, p.Value) || now - p.Value.LastSeenMs > PeerTimeoutMs).Select(p => p.Key).ToList();
                if (quiet.Count == 0)
                {
                    continue;
                }
                foreach (var clientId in quiet)
                {
                    doc.Peers.Remove(clientId);
                }
                PublishPresence(path, doc);
                DropIfIdle(path, doc);
            }
        }

        /*
         * A screen is only taken out for letting go of its topic once it has
         * been seen holding it, so one whose subscription has not arrived yet
         * is not dropped as it joins, and is left to the timeout instead.
         */
        private bool Gone(string clientId, Peer peer)
        {
            if (_isHere(clientId))
            {
                peer.Here = true;
                return false;
            }
            return peer.Here;
        }

        /// <summary>The paths of every open shared text.</summary>
        public IReadOnlyList<string> OpenPaths() => _docs.Keys.ToList();

        /// <summary>The hash of the Archive file the open text was opened from or last saved as, or null.</summary>
        public string? BaseHashOf(string path) => _docs.TryGetValue(path, out var doc) ? doc.BaseHash : null;

        /// <summary>
        /// Merges an edit made to the file outside Gonogo into its open shared
        /// text, as one change from <c>outside</c> that every screen's editor
        /// rebases its own typing over, and tells every screen which lines it
        /// brought in.
        ///
        /// <para>An outside editor saves a whole file and does not say what it
        /// started from, so the base is the earlier revision closest to what it
        /// saved, or empty text for a shared text with unsaved typing and no
        /// file behind it. Nothing typed in Gonogo is lost: lines both sides changed keep
        /// both versions and are marked as a clash. The next save writes the
        /// merged text.</para>
        /// </summary>
        public void ApplyOutside(string path, KosOutsideEdit edit)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return;
            }
            var baseRev = (int?)null;
            // A text with no file behind it was typed from nothing, so no revision of that path is what it started from.
            var onNoFile = doc.BaseHash == null;
            var baseText = onNoFile && doc.Version != doc.SavedVersion ? "" : doc.Text;
            var best = int.MaxValue;
            foreach (var (rev, text) in onNoFile ? Array.Empty<(int Rev, string Text)>() : edit.Bases)
            {
                var distance = KosLineMerge.Distance(text, edit.Text);
                if (distance < best)
                {
                    best = distance;
                    baseRev = rev;
                    baseText = text;
                }
            }
            var merged = KosLineMerge.Merge(baseText, doc.Text, edit.Text, out var regions);
            var hadUnsaved = doc.Version != doc.SavedVersion;
            var start = doc.Version;
            if (merged != doc.Text)
            {
                var change = KosLineMerge.ChangeJson(doc.Text, merged);
                doc.Text = merged;
                doc.Version += 1;
                _publish(new Dictionary<string, object?>
                {
                    ["kind"] = "updates",
                    ["path"] = path,
                    ["version"] = start,
                    ["clientId"] = OutsideClient,
                    ["by"] = null,
                    ["changes"] = new[] { change },
                    ["editedBy"] = doc.EditedBy.ToArray(),
                });
            }
            doc.BaseHash = edit.Hash;
            doc.FileDeleted = false;
            doc.Rev = edit.Rev;
            doc.SavedText = edit.Text;
            if (!hadUnsaved && merged == edit.Text)
            {
                doc.SavedVersion = doc.Version;
            }
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "outside",
                ["path"] = path,
                ["rev"] = edit.Rev,
                ["baseRev"] = baseRev,
                ["version"] = doc.Version,
                ["savedVersion"] = doc.SavedVersion,
                ["regions"] = regions
                    .Select(r => new Dictionary<string, object?> { ["from"] = r.From, ["to"] = r.To, ["clash"] = r.Clash })
                    .ToList(),
            });
        }

        /// <summary>The client id an outside edit's change carries, so no screen takes it for its own.</summary>
        public const string OutsideClient = "outside";

        /// <summary>
        /// Moves an open document to the file's new path, so a rename made while
        /// screens have it open keeps their shared text, and tells them.
        /// </summary>
        public void Renamed(string path, string newPath)
        {
            if (!_docs.TryGetValue(path, out var doc) || _docs.ContainsKey(newPath))
            {
                return;
            }
            _docs.Remove(path);
            _docs[newPath] = doc;
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "renamed",
                ["path"] = path,
                ["newPath"] = newPath,
            });
        }

        /// <summary>
        /// Takes the file away from an open document once it is deleted from the
        /// Archive. The screens that have it open keep the text, and a save makes
        /// the file again. When the last of them leaves, the text goes too, so a
        /// later file at that path does not open as this one.
        /// </summary>
        public void Deleted(string path)
        {
            if (!_docs.TryGetValue(path, out var doc))
            {
                return;
            }
            doc.BaseHash = null;
            doc.Rev = null;
            doc.FileDeleted = true;
            DropIfIdle(path, doc);
        }

        private void DropIfIdle(string path, Doc doc)
        {
            if (doc.Peers.Count == 0 && (doc.Version == doc.SavedVersion || doc.FileDeleted))
            {
                _docs.Remove(path);
            }
        }

        private void PublishPresence(string path, Doc doc) =>
            _publish(new Dictionary<string, object?>
            {
                ["kind"] = "presence",
                ["path"] = path,
                ["peers"] = PeersOf(doc),
            });

        private static List<Dictionary<string, object?>> PeersOf(Doc doc) =>
            doc.Peers
                .OrderBy(p => p.Key, StringComparer.Ordinal)
                .Select(p => new Dictionary<string, object?>
                {
                    ["clientId"] = p.Key,
                    ["name"] = p.Value.Name,
                    ["head"] = p.Value.Head,
                    ["anchor"] = p.Value.Anchor,
                    ["version"] = p.Value.Version,
                })
                .ToList();

        private static string NameOf(string? name) => string.IsNullOrWhiteSpace(name) ? "Unnamed screen" : name!.Trim();
    }
}
