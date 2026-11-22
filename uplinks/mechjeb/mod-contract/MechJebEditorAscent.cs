#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using Sitrep.Contract;

namespace Gonogo.MechJebUplink;

/// <summary>
/// MechJeb's ascent settings for the craft in the vehicle editor, as the craft's
/// MechJeb will hold them at launch: the global settings overlaid by the file
/// MechJeb keeps for a craft of that name. Published on
/// <c>mechjeb.editorAscent</c> while a craft is in the editor and MechJeb is
/// installed. Useful for predicting the flight the way MechJeb's ascent autopilot
/// will fly it.
///
/// <para>Each figure is the one MechJeb saved, in the unit it saves it in. A
/// craft whose name has no file of its own reads the global settings, which is
/// what MechJeb flies it with. The target orbit of an ascent is not here: it is
/// chosen at launch, not kept per craft.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("mechjeb.editorAscent")]
public class MechJebEditorAscent
{
    /// <summary>The MechJeb version that wrote the settings, such as <c>2.15.4.0</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? MechJebVersion { get; set; }

    /// <summary>The craft name the settings file was read for, or empty when the global settings were used.</summary>
    [SitrepUnit(Units.Text)]
    public string? CraftName { get; set; }

    /// <summary>The ascent guidance the craft flies, lower case: <c>classic</c> or another MechJeb has.</summary>
    [SitrepUnit(Units.Enumeration)]
    public string? Guidance { get; set; }

    /// <summary>True when MechJeb sets the turn from the body's air, false when it follows the fixed turn below.</summary>
    [SitrepUnit(Units.Flag)]
    public bool AutoPath { get; set; }

    /// <summary>The share of the air's depth at which an automatic turn starts.</summary>
    [SitrepUnit(Units.Ratio)]
    public double AutoTurnPercent { get; set; }

    /// <summary>The factor an automatic turn's start speed comes from, as its cube over 64.</summary>
    [SitrepUnit(Units.Ratio)]
    public double AutoTurnSpeedFactor { get; set; }

    /// <summary>The height a fixed turn starts at.</summary>
    [SitrepUnit(Units.Metres)]
    public double TurnStartAltitude { get; set; }

    /// <summary>The speed a fixed turn starts at.</summary>
    [SitrepUnit(Units.MetresPerSecond)]
    public double TurnStartVelocity { get; set; }

    /// <summary>The height a fixed turn ends at.</summary>
    [SitrepUnit(Units.Metres)]
    public double TurnEndAltitude { get; set; }

    /// <summary>The pitch above the horizon at the end of the turn.</summary>
    [SitrepUnit(Units.Degrees)]
    public double TurnEndAngle { get; set; }

    /// <summary>The exponent of the pitch curve between the start and the end of the turn.</summary>
    [SitrepUnit(Units.Ratio)]
    public double TurnShapeExponent { get; set; }

    /// <summary>True when the turn is corrected for the flight path angle error.</summary>
    [SitrepUnit(Units.Flag)]
    public bool CorrectiveSteering { get; set; }

    /// <summary>The gain of that correction.</summary>
    [SitrepUnit(Units.Ratio)]
    public double CorrectiveSteeringGain { get; set; }

    /// <summary>True when angle of attack is limited by dynamic pressure times angle.</summary>
    [SitrepUnit(Units.Flag)]
    public bool LimitQaEnabled { get; set; }

    /// <summary>The most dynamic pressure times angle of attack, in pascal radians, the craft is steered to.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double LimitQa { get; set; }

    /// <summary>True when angle of attack is limited to the figure below, which applies when the dynamic pressure limit is off.</summary>
    [SitrepUnit(Units.Flag)]
    public bool LimitAoA { get; set; }

    /// <summary>The most angle of attack allowed in thick air.</summary>
    [SitrepUnit(Units.Degrees)]
    public double MaxAoA { get; set; }

    /// <summary>The dynamic pressure under which that limit widens as the air thins.</summary>
    [SitrepUnit(Units.Kilopascals)]
    public double AoaLimitFadeoutPressure { get; set; }

    /// <summary>True when the ascent ends at the edge of the air with no circularisation burn.</summary>
    [SitrepUnit(Units.Flag)]
    public bool SkipCircularization { get; set; }

    /// <summary>True when MechJeb stages on its own during the ascent.</summary>
    [SitrepUnit(Units.Flag)]
    public bool Autostage { get; set; }

    /// <summary>Seconds MechJeb waits before it stages.</summary>
    [SitrepUnit(Units.Seconds)]
    public double AutostagePreDelay { get; set; }

    /// <summary>Seconds MechJeb waits after a stage that fires a decoupler before it stages again.</summary>
    [SitrepUnit(Units.Seconds)]
    public double AutostagePostDelay { get; set; }

    /// <summary>The stage number MechJeb stops staging at.</summary>
    [SitrepUnit(Units.Count)]
    public int AutostageLimit { get; set; }
}
