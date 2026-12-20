#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// The electric charge the kOS processors on the craft in the vehicle editor
/// draw, one row for each processor. Useful for predicting how long the craft's
/// charge lasts with its processors running.
/// </summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.editor.power")]
public class KosEditorPower
{
    /// <summary>Each processor on the craft, in part order. Empty for a craft with none.</summary>
    public List<KosProcessorDraw> Processors { get; set; } = new();
}

/// <summary>
/// The electric charge the kOS processors on the active vessel draw, one row
/// for each processor. Useful for predicting how long the vessel's charge
/// lasts with its processors running.
/// </summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.vessel.power")]
public class KosVesselPower
{
    /// <summary>Each processor on the vessel, in part order. Empty for a vessel with none.</summary>
    public List<KosProcessorDraw> Processors { get; set; } = new();
}

/// <summary>One kOS processor's draw on <c>kos.editor.power</c> or <c>kos.vessel.power</c>.</summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosProcessorDraw
{
    /// <summary>
    /// The part the processor is on, by the id the craft's own Topic gives it:
    /// the editor's part id on <c>kos.editor.power</c> and the vessel's on
    /// <c>kos.vessel.power</c>.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>
    /// The charge the processor draws a second. On <c>kos.vessel.power</c> it
    /// is the mean of what kOS has charged the processor over the last minute
    /// or so of game time, and it changes only when that mean has moved by more
    /// than a fifth or a program starts or ends. On <c>kos.editor.power</c>,
    /// where no program runs, it is <see cref="Most"/>. Never below
    /// <see cref="Least"/> or above <see cref="Most"/>.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double Rate { get; set; }

    /// <summary>
    /// The least the processor draws while it is switched on, which is what a
    /// processor running no program draws: its disk's standing cost and one
    /// instruction every physics step.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double Least { get; set; }

    /// <summary>
    /// The most the processor draws: its disk's standing cost and as many
    /// instructions every physics step as kOS's settings let a processor run.
    /// A physics step is longer under physics time warp, so the figure is lower
    /// there.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double Most { get; set; }

    /// <summary>
    /// Whether a program is running on the processor, including one that is
    /// waiting. False at the terminal's prompt, on <c>kos.editor.power</c>, and
    /// where kOS does not say.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool Running { get; set; }

    /// <summary>Whether the processor is switched on. One that is off draws nothing.</summary>
    [SitrepUnit(Units.Flag)]
    public bool On { get; set; }
}
