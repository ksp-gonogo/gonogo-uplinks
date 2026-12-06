#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// One kOS CPU on the craft being built in the VAB or SPH, or on the active
/// craft in flight, with the Archive files it is given at launch and its boot
/// file. The list holds every CPU part on the craft in the editor, or on the
/// active craft in flight with <see cref="InFlight"/> true, and is empty in
/// every other scene. The files are kept on the part, so they travel with the
/// saved craft; when the craft launches, each one is copied from the Archive
/// onto the CPU's own drive before the CPU runs its boot file. Used by a
/// script editor to choose which files each CPU carries.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.loadout", isArray: true)]
public class KosLoadoutCpu
{
    /// <summary>The part's persistent id, as text: the handle the <c>kos.loadout.*</c> commands take. Stable while the craft is being built.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The part's title, as the game names it, such as "CX-4181 Scriptable Control System".</summary>
    [SitrepUnit(Units.Text)]
    public string Part { get; set; } = "";

    /// <summary>The CPU's name tag; null when the part has none.</summary>
    [SitrepUnit(Units.Text)]
    public string? Tag { get; set; }

    /// <summary>The CPU's boot file as an Archive path, such as <c>boot/launch.ks</c>; null when it has none.</summary>
    [SitrepUnit(Units.Text)]
    public string? BootFile { get; set; }

    /// <summary>The size of the CPU's drive in bytes, as chosen in the part's menu.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public long Capacity { get; set; }

    /// <summary>The Archive paths copied onto the drive at launch, in the order they were chosen.</summary>
    [SitrepUnit(Units.Text)]
    public List<string> Files { get; set; } = new List<string>();

    /// <summary>True for a CPU of the active craft in flight, which the <c>kos.loadout.*</c> commands refuse to change; false for one on the craft being built.</summary>
    [SitrepUnit(Units.Flag)]
    public bool InFlight { get; set; }
}

/// <summary>
/// Args for the <c>kos.loadout.file</c> command: adds one Archive file to the
/// files a CPU on the craft being built is given at launch, or takes it off.
/// Refused outside the VAB and SPH. Nothing travels to a craft, so it is not
/// delayed; the change shows on <c>kos.loadout</c> and is kept when the craft
/// is saved or launched.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.loadout.file")]
public class KosLoadoutFileArgs
{
    /// <summary>The CPU part, by its <see cref="KosLoadoutCpu.PartId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The Archive path, under the path rules of <c>kos.files.read</c>, except that a compiled .ksm file is taken.</summary>
    [SitrepUnit(Units.Text)]
    public string Path { get; set; } = "";

    /// <summary>True to give the CPU the file at launch, false to take it off.</summary>
    [SitrepUnit(Units.Flag)]
    public bool On { get; set; }
}

/// <summary>
/// Args for the <c>kos.loadout.boot</c> command: sets the boot file of a CPU
/// on the craft being built, the file kOS copies onto the drive and runs when
/// the craft launches, as the part's own "Boot File" menu does. Any Archive
/// file can be one; kOS's menu lists a file outside <c>boot/</c> as well,
/// marked with a <c>*</c>. Refused outside the VAB and SPH. Not delayed, as
/// <see cref="KosLoadoutFileArgs"/> is not.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.loadout.boot")]
public class KosLoadoutBootArgs
{
    /// <summary>The CPU part, by its <see cref="KosLoadoutCpu.PartId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The Archive path of the boot file, such as <c>boot/launch.ks</c>, or null for none.</summary>
    [SitrepUnit(Units.Text)]
    public string? Path { get; set; }
}

/// <summary>
/// Args for the <c>kos.loadout.tag</c> command: sets the name tag of a CPU on
/// the craft being built, the name its scripts and terminal know it by, as
/// kOS's own "Change Name Tag" part menu does. Refused outside the VAB and
/// SPH. Not delayed, as <see cref="KosLoadoutFileArgs"/> is not.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.loadout.tag")]
public class KosLoadoutTagArgs
{
    /// <summary>The CPU part, by its <see cref="KosLoadoutCpu.PartId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The name tag, such as <c>flight</c>, with spaces at either end dropped; null or blank for none.</summary>
    [SitrepUnit(Units.Text)]
    public string? Tag { get; set; }
}
