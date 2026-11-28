// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// What an Archive command came to: a refusal, the fields to answer with, or
    /// an error kOS raised while it ran, with any changes to announce.
    /// </summary>
    public sealed class KosArchiveOutcome
    {
        private KosArchiveOutcome(CommandResult? refusal, Dictionary<string, object?>? fields, IReadOnlyList<KosArchiveChange> changes, string? error)
        {
            Refusal = refusal;
            Fields = fields;
            Changes = changes;
            Error = error;
        }

        public CommandResult? Refusal { get; }
        public Dictionary<string, object?>? Fields { get; }

        /// <summary>
        /// The changes every screen is told about, in order: any outside change
        /// the command found, then its own. Empty when nothing changed.
        /// </summary>
        public IReadOnlyList<KosArchiveChange> Changes { get; }
        public string? Error { get; }

        private static readonly IReadOnlyList<KosArchiveChange> None = Array.Empty<KosArchiveChange>();

        public static KosArchiveOutcome Refused(CommandResult refusal, IReadOnlyList<KosArchiveChange>? changes = null) =>
            new KosArchiveOutcome(refusal, null, changes ?? None, null);

        public static KosArchiveOutcome Answered(Dictionary<string, object?> fields, IReadOnlyList<KosArchiveChange>? changes = null) =>
            new KosArchiveOutcome(null, fields, changes ?? None, null);

        public static KosArchiveOutcome Failed(string error, IReadOnlyList<KosArchiveChange>? changes = null) =>
            new KosArchiveOutcome(null, null, changes ?? None, error);

    }

    /// <summary>A file found changed on disk outside Gonogo while its shared text is open.</summary>
    public sealed class KosOutsideEdit
    {
        public KosOutsideEdit(string text, string hash, int rev, IReadOnlyList<KosArchiveChange> changes, IReadOnlyList<(int Rev, string Text)> bases)
        {
            Text = text;
            Hash = hash;
            Rev = rev;
            Changes = changes;
            Bases = bases;
        }

        /// <summary>The file's text on disk now.</summary>
        public string Text { get; }

        public string Hash { get; }

        /// <summary>The revision the disk text was kept as.</summary>
        public int Rev { get; }

        /// <summary>The change to announce for it.</summary>
        public IReadOnlyList<KosArchiveChange> Changes { get; }

        /// <summary>The revisions before it the outside editor may have started from, newest first.</summary>
        public IReadOnlyList<(int Rev, string Text)> Bases { get; }
    }
}
