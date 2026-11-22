#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// One file or folder in the Archive (<c>0:</c>, the game's
/// <c>Ships/Script</c> folder). The <c>kos.archive.files</c> channel carries
/// every one, at every depth, folders before the files inside them and each
/// folder's entries by name. It is sent again whenever a file is saved, renamed, deleted or made, and
/// every few seconds while any screen listens, so a file added outside Gonogo
/// appears too. The Archive is held at mission control, so this needs no CPU,
/// no craft and no link home, and like every <c>kos.archive.*</c> channel and
/// command it reaches a ground command centre at once and one aboard a craft
/// after that centre's delay home.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.archive.files", isArray: true)]
public class KosArchiveEntry
{
    /// <summary>The path inside the Archive, such as <c>lib/launch.ks</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>True for a folder.</summary>
    [SitrepUnit(Units.Flag)]
    public bool IsDir { get; set; }

    /// <summary>The file's size in bytes; null for a folder.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public long? Size { get; set; }

    /// <summary>The file's newest saved revision; null for a folder, or for a file whose name a file command refuses, such as one with a space in it.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Rev { get; set; }

    /// <summary>The content hash of that revision, the value a CPU's copy is compared with; null where <see cref="Rev"/> is.</summary>
    [SitrepUnit(Units.Id)]
    public string? Hash { get; set; }
}

/// <summary>
/// Args for the <c>kos.archive.read</c> command: asks for the text of one
/// Archive file, as it is now or as one of its saved revisions. The Archive is
/// held at mission control, so this needs no CPU, no craft and no link home.
/// The answer arrives on <c>kos.archive.result</c> with the fields <c>op</c>
/// (<c>read</c>), <c>path</c>, <c>text</c>, <c>hash</c> (the content hash
/// <see cref="KosArchiveWriteArgs.ExpectedHash"/> takes), <c>size</c> (in bytes),
/// and the revision's <c>rev</c>, <c>ut</c>, <c>by</c> and <c>at</c> as
/// <see cref="KosArchiveRevisionsArgs"/> describes them.
///
/// <para>The path rules are those of <see cref="KosFilesReadArgs"/>. A file
/// changed on disk since its newest revision, by a text editor, the in-game
/// editor or a running script, is saved as a new revision with <c>by</c> null
/// before it is answered, so the text read always has a revision.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.read")]
public class KosArchiveReadArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive, such as <c>lib/launch.ks</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The saved revision to read, or null for the file as it is now.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Rev { get; set; }
}

/// <summary>
/// Args for the <c>kos.archive.write</c> command: saves text as one Archive file
/// and keeps it as a new revision. Compare-and-set like
/// <see cref="KosFilesWriteArgs"/>: refused, with nothing written, when the
/// file's hash is no longer <see cref="ExpectedHash"/>. On success the answer
/// arrives on <c>kos.archive.result</c> with the fields <c>op</c>
/// (<c>write</c>), <c>path</c>, <c>hash</c>, <c>size</c>, <c>rev</c>,
/// <c>ut</c>, <c>by</c> and <c>at</c>, and the change is announced to every
/// screen on <c>kos.archive.changed</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.write")]
public class KosArchiveWriteArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The file's new text. A <c>\r\n</c> line ending is saved as <c>\n</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Text { get; set; } = "";

    /// <summary>
    /// The <c>hash</c> the last read of this file answered with, or null to
    /// create a file, which is then refused if one already has that name.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public string? ExpectedHash { get; set; }

    /// <summary>The name of the screen saving, kept on the revision as <c>by</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string By { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.archive.delete</c> command: deletes one Archive file,
/// compare-and-set like <see cref="KosArchiveWriteArgs"/>. Its
/// saved revisions are kept, so a run that used it can still show the text it
/// ran. On success the answer arrives on <c>kos.archive.result</c> with the
/// fields <c>op</c> (<c>delete</c>) and <c>path</c>, and the change is
/// announced on <c>kos.archive.changed</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.delete")]
public class KosArchiveDeleteArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The <c>hash</c> the last read of this file answered with. Required.</summary>
    [SitrepUnit(Units.Id)]
    public string ExpectedHash { get; set; } = "";

    /// <summary>The name of the screen deleting, announced as <c>by</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string By { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.archive.rename</c> command: renames or moves one Archive
/// file, compare-and-set like <see cref="KosArchiveWriteArgs"/>, and refused
/// when a file already has the new name. Its saved revisions
/// move with it. On success the answer arrives on <c>kos.archive.result</c>
/// with the fields <c>op</c> (<c>rename</c>), <c>path</c> (the old path),
/// <c>newPath</c> and <c>hash</c>, and the change is announced on
/// <c>kos.archive.changed</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.rename")]
public class KosArchiveRenameArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's current path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The path the file moves to.</summary>
    [SitrepUnit(Units.Text)]
    public string NewPath { get; set; } = "";

    /// <summary>The <c>hash</c> the last read of this file answered with. Required.</summary>
    [SitrepUnit(Units.Id)]
    public string ExpectedHash { get; set; } = "";

    /// <summary>The name of the screen renaming, announced as <c>by</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string By { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.archive.mkdir</c> command: makes one folder in the
/// Archive, and any folder above it that is missing. A folder
/// name follows the rules of a file path's folders in
/// <see cref="KosFilesReadArgs"/>, with no extension. On success the answer
/// arrives on <c>kos.archive.result</c> with the fields <c>op</c>
/// (<c>mkdir</c>) and <c>path</c>, and the change is announced on
/// <c>kos.archive.changed</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.mkdir")]
public class KosArchiveMkdirArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The folder's path inside the Archive, such as <c>lib/ascent</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The name of the screen making it, announced as <c>by</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string By { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.archive.revisions</c> command: asks for the saved
/// revisions of one Archive file, newest first. The answer
/// arrives on <c>kos.archive.result</c> with the fields <c>op</c>
/// (<c>revisions</c>), <c>path</c> and <c>revisions</c>: a JSON array of
/// <c>{ rev, hash, size, ut, by, at }</c>.
///
/// <para><c>rev</c> counts up from 1 for each path. <c>ut</c> is the game's
/// universal time when the revision was saved, in seconds, from whichever save
/// was loaded, and null when no game was loaded. <c>by</c> is the name of the
/// screen that saved it, or null when the file was changed outside Gonogo.
/// <c>at</c> is the real time it was saved, in milliseconds since 1970. The
/// last 50 revisions of each file are kept.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.archive.revisions")]
public class KosArchiveRevisionsArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosArchiveResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";
}

/// <summary>
/// The answer to one <c>kos.archive.*</c> command, on the
/// <c>kos.archive.result</c> channel, held at mission control with the Archive.
/// Every screen receives every answer and keeps the ones whose
/// <see cref="RequestId"/> it sent.
///
/// <para>Exactly one of <see cref="Fields"/> and <see cref="Error"/> is
/// non-null. A refusal, such as a changed hash or a bad path, is the command's
/// own reply and publishes nothing here.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.archive.result")]
public class KosArchiveResult
{
    /// <summary>Echoes the triggering command's <c>RequestId</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The fields each command's own args describe, keyed by name. Null on an error.</summary>
    public Dictionary<string, object?>? Fields { get; set; }

    /// <summary>Why the command failed after it was accepted, such as a disk error. Null on success.</summary>
    [SitrepUnit(Units.Text)]
    public string? Error { get; set; }
}

/// <summary>
/// One change to the Archive, on the <c>kos.archive.changed</c> channel, sent to
/// every screen whether it asked or not, so each can keep its file list and
/// open files current.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.archive.changed")]
public class KosArchiveChange
{
    /// <summary>What happened: <c>write</c>, <c>delete</c>, <c>rename</c> or <c>mkdir</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Op { get; set; } = "";

    /// <summary>The file or folder's path inside the Archive; for a rename, the old path.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>For a rename, the new path. Null otherwise.</summary>
    [SitrepUnit(Units.Text)]
    public string? NewPath { get; set; }

    /// <summary>For a write, the new revision's number. Null otherwise.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Rev { get; set; }

    /// <summary>The file's content hash after the change. Null for a delete or a folder.</summary>
    [SitrepUnit(Units.Id)]
    public string? Hash { get; set; }

    /// <summary>The name of the screen that made the change, or null when it was made outside Gonogo.</summary>
    [SitrepUnit(Units.Text)]
    public string? By { get; set; }

    /// <summary>The game's universal time of the change, in seconds, or null when no game was loaded.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? Ut { get; set; }
}
