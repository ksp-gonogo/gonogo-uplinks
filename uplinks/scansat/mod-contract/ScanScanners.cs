using System.Collections.Generic;
#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using Sitrep.Contract;

namespace GonogoScansatUplink;

/// <summary>
/// The SCANsat scanners on the craft open in the vehicle editor, one row per
/// scanner part, switched on or not. A single object, or <c>null</c> when no
/// editor is open. Useful for predicting how much of a body a craft's scanners
/// cover along a planned orbit.
/// </summary>
[SitrepContract]
[SitrepTopic("scansat.editor.scanners")]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class ScansatEditorScanners
{
    /// <summary>True while SCANsat's daylight check is on, so a scanner that needs light takes no data on the night side. When it is off every scanner takes data in the dark.</summary>
    [SitrepUnit(Units.Flag)]
    public bool DaylightCheck { get; set; }

    /// <summary>The radius of the game's home body, which SCANsat divides by a body's own radius to widen the field of view on a smaller one.</summary>
    [SitrepUnit(Units.Metres)]
    public double HomeRadius { get; set; }

    /// <summary>Every scanner part on the craft, in the editor's part order. Empty when it carries none.</summary>
    public List<ScansatScannerRow> Scanners { get; set; } = new();
}

/// <summary>
/// The SCANsat scanners on the active vessel, one row per scanner part,
/// switched on or not. A single object, or <c>null</c> outside the flight
/// scene. Useful for predicting how much of a body the vessel's scanners cover
/// along its path.
/// </summary>
[SitrepContract]
[SitrepTopic("scansat.vessel.scanners")]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class ScansatVesselScanners
{
    /// <summary>True while SCANsat's daylight check is on, so a scanner that needs light takes no data on the night side. When it is off every scanner takes data in the dark.</summary>
    [SitrepUnit(Units.Flag)]
    public bool DaylightCheck { get; set; }

    /// <summary>The radius of the game's home body, which SCANsat divides by a body's own radius to widen the field of view on a smaller one.</summary>
    [SitrepUnit(Units.Metres)]
    public double HomeRadius { get; set; }

    /// <summary>Every scanner part on the vessel, in the vessel's part order. Empty when it carries none.</summary>
    public List<ScansatScannerRow> Scanners { get; set; } = new();
}

/// <summary>
/// One SCANsat scanner part: which scan types it takes, how wide it sees and
/// between which heights, and the charge it draws while switched on. Used by
/// <see cref="ScansatEditorScanners"/> and <see cref="ScansatVesselScanners"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class ScansatScannerRow
{
    /// <summary>The part's id on <c>editor.parts</c> in the editor, or on <c>vessel.parts</c> in flight.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The part's name as the game lists it.</summary>
    [SitrepUnit(Units.Text)]
    public string PartTitle { get; set; } = "";

    /// <summary>The scan types the part takes, as the sum of SCANsat's type bits (1 low-resolution altimetry, 2 high-resolution altimetry, 4 low-resolution visual, 8 biome, 16 anomaly, 32 anomaly detail, 64 high-resolution visual, 128 low-resolution resource, 256 high-resolution resource).</summary>
    [SitrepUnit(Units.Id)]
    public int Types { get; set; }

    /// <summary>The scanner's field of view at its best height, as the angle it sees either side of the point below it.</summary>
    [SitrepStatic]
    [SitrepUnit(Units.Degrees)]
    public double Fov { get; set; }

    /// <summary>The lowest height above the body's datum at which the scanner takes data.</summary>
    [SitrepStatic]
    [SitrepUnit(Units.Metres)]
    public double MinAlt { get; set; }

    /// <summary>The highest height above the body's datum at which the scanner takes data.</summary>
    [SitrepStatic]
    [SitrepUnit(Units.Metres)]
    public double MaxAlt { get; set; }

    /// <summary>The height above the body's datum from which the scanner sees its full field of view. Below it the field narrows in proportion to the height.</summary>
    [SitrepStatic]
    [SitrepUnit(Units.Metres)]
    public double BestAlt { get; set; }

    /// <summary>True for a scanner that takes no data on the night side of the body.</summary>
    [SitrepUnit(Units.Flag)]
    public bool RequireLight { get; set; }

    /// <summary>The charge the scanner draws while it is switched on, whether or not it is inside its heights. <c>null</c> when the part declares none.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? Rate { get; set; }

    /// <summary>True while the scanner is switched on. In the editor it is the state the craft was saved with, so a craft saved with its scanners on reads <c>true</c>.</summary>
    [SitrepUnit(Units.Flag)]
    public bool Scanning { get; set; }

    /// <summary>
    /// Whether the craft is in the light SCANsat checks for a scanner that needs it: false on the night side of the body
    /// while SCANsat's daylight check is on, true otherwise. <c>null</c> for a craft in the editor, which has no place
    /// in the sky.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? Lit { get; set; }

    /// <summary>The label the part's menu gives the action that starts the scanner, as the game words it for this scanner (it carries the scanner's own name). <c>null</c> where the game does not give one.</summary>
    [SitrepUnit(Units.Text)]
    public string? StartAction { get; set; }

    /// <summary>The label of the action that stops the scanner. <c>null</c> where the game does not give one.</summary>
    [SitrepUnit(Units.Text)]
    public string? StopAction { get; set; }

    /// <summary>The label of the action that flips the scanner, whichever way an action group is going. <c>null</c> where the game does not give one.</summary>
    [SitrepUnit(Units.Text)]
    public string? ToggleAction { get; set; }

    /// <summary>The label of the part-menu event that starts the scanner. <c>null</c> where the game does not give one.</summary>
    [SitrepUnit(Units.Text)]
    public string? StartEvent { get; set; }

    /// <summary>The label of the part-menu event that stops the scanner. <c>null</c> where the game does not give one.</summary>
    [SitrepUnit(Units.Text)]
    public string? StopEvent { get; set; }
}
