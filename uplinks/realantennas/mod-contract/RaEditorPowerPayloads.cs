#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink;

/// <summary>
/// The electric charge each antenna on the craft in the vehicle editor draws
/// while it is on, one row for each antenna. Useful for predicting how long the
/// craft's charge lasts with its antennas switched on.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("realantennas.editor.power")]
public class RealAntennasEditorPower
{
    /// <summary>
    /// Each antenna on the craft, in part order. Empty for a craft with none.
    /// Null outside the vehicle editor, which withdraws the last craft's rows.
    /// </summary>
    public List<RealAntennasEditorAntenna>? Antennas { get; set; }
}

/// <summary>One antenna's draw on <c>realantennas.editor.power</c>.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasEditorAntenna
{
    /// <summary>The part the antenna is on, by the id the editor's own part Topic gives it.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>
    /// Electric charge the antenna draws while it is on (units/s): the base
    /// power of its tech level. Null when unreadable, which is not zero.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? IdlePowerDrawEc { get; set; }

    /// <summary>
    /// The antenna's condition as RealAntennas names it: <c>Enabled</c>,
    /// <c>Disabled</c>, <c>PermanentShutdown</c> or <c>Broken</c>, or several of
    /// those joined by a comma and a space. Null when RealAntennas states none.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Condition { get; set; }
}
