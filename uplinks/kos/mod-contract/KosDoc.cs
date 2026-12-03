#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// Args for the <c>kos.doc.open</c> command: joins one Archive file's shared
/// text, the one live copy every screen editing that file types into. The
/// shared text is held at mission control with the Archive, so every
/// <c>kos.doc.*</c> command reaches it at once from a ground command centre and
/// after that centre's delay home from one aboard a craft. The answer is a
/// <c>snapshot</c> <see cref="KosDocEvent"/> on
/// <c>kos.doc</c> whose <see cref="KosDocEvent.RequestId"/> echoes
/// <see cref="RequestId"/>: the text and the version the editor starts from.
/// A file that does not exist yet opens as an empty text.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.doc.open")]
public class KosDocOpenArgs
{
    /// <summary>Caller-generated correlation token, echoed on the snapshot.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive, such as <c>lib/launch.ks</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The editor joining: a token the screen makes for each editor it opens, the same on every later command from it.</summary>
    [SitrepUnit(Units.Id)]
    public string ClientId { get; set; } = "";

    /// <summary>The name of the screen joining, shown beside its cursor on every other screen.</summary>
    [SitrepUnit(Units.Text)]
    public string Name { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.doc.push</c> command: one editor's changes to a shared
/// text, made against <see cref="Version"/>. Applied, and sent to
/// every screen as an <c>updates</c> <see cref="KosDocEvent"/>, only when
/// <see cref="Version"/> is the shared text's current version; refused with
/// <c>kos.docBehind</c> otherwise, after which the editor applies the changes it
/// has not seen yet, rebases its own over them and pushes again.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.doc.push")]
public class KosDocPushArgs
{
    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The editor pushing, as it named itself on <c>kos.doc.open</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string ClientId { get; set; } = "";

    /// <summary>The name of the screen pushing, kept as one of the names that edited the text since its last save.</summary>
    [SitrepUnit(Units.Text)]
    public string Name { get; set; } = "";

    /// <summary>The version of the shared text the changes were made against: how many changes it has taken since it was opened.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Version { get; set; }

    /// <summary>Each change, in order, as the JSON of a CodeMirror <c>ChangeSet</c>. Each one counts as one version.</summary>
    [SitrepUnit(Units.Text)]
    public List<string> Changes { get; set; } = new List<string>();
}

/// <summary>
/// Args for the <c>kos.doc.cursor</c> command: where one editor's cursor and
/// selection are, so every other screen can draw it with the screen's name.
/// Sent to every screen as a <c>presence</c> <see cref="KosDocEvent"/> when it
/// moved. An open editor sends it at least every 5 s: a screen not heard from
/// for 15 s, by this or a push, is taken out of the shared text, so a closed
/// browser leaves without sending <c>kos.doc.close</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.doc.cursor")]
public class KosDocCursorArgs
{
    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The editor whose cursor moved.</summary>
    [SitrepUnit(Units.Id)]
    public string ClientId { get; set; } = "";

    /// <summary>The name of the screen, so a screen taken out after going quiet is put back as it was.</summary>
    [SitrepUnit(Units.Text)]
    public string Name { get; set; } = "";

    /// <summary>
    /// The version of the shared text the positions are in. While the editor
    /// has changes the mod has not confirmed, this is the version those
    /// changes will make, so a screen that has not had them yet does not move
    /// the cursor through them twice.
    /// </summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Version { get; set; }

    /// <summary>The cursor, as a character offset from the start of the text.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Head { get; set; }

    /// <summary>The other end of the selection, the same as <see cref="Head"/> when nothing is selected.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Anchor { get; set; }
}

/// <summary>
/// Args for the <c>kos.doc.save</c> command: saves the shared text to the
/// Archive as a new revision, with every screen's edits in it.
/// Compare-and-set on the hash the text was opened or last saved with, so a
/// file changed outside Gonogo since is never saved over. On success every
/// screen hears a <c>saved</c> <see cref="KosDocEvent"/> with the revision.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.doc.save")]
public class KosDocSaveArgs
{
    /// <summary>Caller-generated correlation token, echoed on the <c>saved</c> event.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The name of the screen saving, kept on the revision.</summary>
    [SitrepUnit(Units.Text)]
    public string By { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.doc.close</c> command: one editor leaves a shared text.
/// The text stays open while any screen has it open or while it
/// holds edits nobody has saved.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.doc.close")]
public class KosDocCloseArgs
{
    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>The editor leaving.</summary>
    [SitrepUnit(Units.Id)]
    public string ClientId { get; set; } = "";
}

/// <summary>One screen in a shared text, and where its cursor is.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosDocPeer
{
    /// <summary>The editor, as it named itself on <c>kos.doc.open</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string ClientId { get; set; } = "";

    /// <summary>The name of its screen.</summary>
    [SitrepUnit(Units.Text)]
    public string Name { get; set; } = "";

    /// <summary>Its cursor, as a character offset in <see cref="Version"/> of the text.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Head { get; set; }

    /// <summary>The other end of its selection.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Anchor { get; set; }

    /// <summary>The version of the text its positions are in.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int Version { get; set; }
}

/// <summary>
/// One event in a shared text, on the <c>kos.doc</c> channel, which every screen
/// hears. <see cref="Kind"/> says which fields are set:
/// <c>snapshot</c> (the answer to an open: <see cref="RequestId"/>,
/// <see cref="Text"/>, <see cref="Version"/>, <see cref="SavedVersion"/>,
/// <see cref="Rev"/>, <see cref="EditedBy"/>, <see cref="Peers"/>),
/// <c>updates</c> (changes applied from <see cref="Version"/>:
/// <see cref="ClientId"/>, <see cref="By"/>, <see cref="Changes"/>,
/// <see cref="EditedBy"/>, <see cref="SavedVersion"/>), <c>presence</c> (<see cref="Peers"/>),
/// <c>saved</c> (<see cref="RequestId"/>, <see cref="Rev"/>,
/// <see cref="Hash"/>, the <see cref="Version"/> saved, <see cref="By"/>,
/// <see cref="Ut"/>), <c>renamed</c> (<see cref="NewPath"/>) and
/// <c>outside</c> (an edit made to the file outside Gonogo, already merged in by
/// the <c>updates</c> before it: <see cref="Rev"/> it was kept as,
/// <see cref="BaseRev"/>, the <see cref="Version"/> after it,
/// <see cref="SavedVersion"/> and <see cref="Regions"/>). An outside edit's
/// <c>updates</c> carry the <see cref="ClientId"/> <c>outside</c> and no
/// <see cref="By"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.doc")]
public class KosDocEvent
{
    /// <summary><c>snapshot</c>, <c>updates</c>, <c>presence</c>, <c>saved</c>, <c>renamed</c> or <c>outside</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string Kind { get; set; } = "";

    /// <summary>The file's path inside the Archive.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>Echoes the open or save that caused a <c>snapshot</c> or <c>saved</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string? RequestId { get; set; }

    /// <summary>The whole shared text, on a <c>snapshot</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Text { get; set; }

    /// <summary>The text's version: the current one on a <c>snapshot</c>, the one the changes apply to on <c>updates</c>, the one saved on <c>saved</c>.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Version { get; set; }

    /// <summary>The version last saved to the Archive, on a <c>snapshot</c> and on <c>updates</c>. Typing undone back to the saved text moves it to the current version.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? SavedVersion { get; set; }

    /// <summary>The Archive revision the text was opened from or saved as. Null for a file not yet saved.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Rev { get; set; }

    /// <summary>The content hash of the saved revision, on <c>saved</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string? Hash { get; set; }

    /// <summary>The names of the screens that have typed in the text since it was last saved, in the order they first did.</summary>
    [SitrepUnit(Units.Text)]
    public List<string>? EditedBy { get; set; }

    /// <summary>Every screen in the text and its cursor.</summary>
    public List<KosDocPeer>? Peers { get; set; }

    /// <summary>The editor that pushed <c>updates</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string? ClientId { get; set; }

    /// <summary>The name of the screen that pushed <c>updates</c> or saved.</summary>
    [SitrepUnit(Units.Text)]
    public string? By { get; set; }

    /// <summary>The changes, each as CodeMirror <c>ChangeSet</c> JSON, on <c>updates</c>.</summary>
    [SitrepUnit(Units.Text)]
    public List<string>? Changes { get; set; }

    /// <summary>The game's universal time of a save, in seconds, or null when no game was loaded.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? Ut { get; set; }

    /// <summary>The file's new path, on <c>renamed</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? NewPath { get; set; }

    /// <summary>On <c>outside</c>, the earlier revision the outside editor most likely started from, the one closest to what it saved; null when there was none.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? BaseRev { get; set; }

    /// <summary>On <c>outside</c>, the parts of the text the outside edit brought in.</summary>
    public List<KosDocRegion>? Regions { get; set; }
}

/// <summary>A part of a shared text an edit made outside Gonogo brought in.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosDocRegion
{
    /// <summary>Character offset where it starts, in the text at the event's version.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int From { get; set; }

    /// <summary>Character offset where it ends.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int To { get; set; }

    /// <summary>True when the same lines were also typed in Gonogo, so both versions are there, Gonogo's first.</summary>
    [SitrepUnit(Units.Flag)]
    public bool Clash { get; set; }
}
