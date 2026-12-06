#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoFerramAerospaceResearchUplink;

/// <summary>
/// The <c>aero.editorTables</c> channel: Ferram Aerospace Research's own force
/// and moment on the craft open in the vehicle editor, sampled across a grid of
/// flow conditions for each arrangement of parts the craft flies in, so a
/// prediction can fly the craft with FAR's aerodynamics without FAR present.
/// Useful for predicting the flight of a craft the game flies with Ferram
/// Aerospace Research's aerodynamics. A single object, or <c>null</c> when no
/// editor is open or no table has been built for the craft yet.
///
/// <para><b>One table per configuration.</b> Every stage separation changes the
/// shape the air meets, so each arrangement of attached parts has its own
/// <see cref="AeroConfigTable"/>, named by the ids of the parts in it.</para>
///
/// <para><b>Which craft a table is for.</b> <see cref="CraftKey"/> is made from
/// the craft's parts and where they sit, so it matches what <c>editor.parts</c>
/// says of the same craft and changes whenever a part is added, removed or moved
/// by a millimetre. Build it from <c>editor.parts</c> as: for each part sorted by
/// <c>Id</c> in ordinal order, <c>id@x,y,z</c> with each coordinate in whole
/// millimetres, rounded as <c>floor(metres * 1000 + 0.5)</c>, joined with
/// <c>;</c>.</para>
///
/// <para>Classified <c>DelayRole.Delayed</c> and held at the home command, the
/// same as the <c>editor.*</c> Topics it is read beside, so the tables and the
/// craft they describe are never revealed at different times.</para>
/// </summary>
[SitrepContract]
[SitrepTopic("aero.editorTables")]
#if SITREP_CODEGEN
[TsInterface]
#endif
public sealed class AeroEditorTables
{
    /// <summary>The craft these tables are for, as described on the type.</summary>
    [SitrepUnit(Units.Text)]
    public string CraftKey { get; set; } = "";

    /// <summary>The version of Ferram Aerospace Research the tables were sampled from.</summary>
    [SitrepUnit(Units.Text)]
    public string FarVersion { get; set; } = "";

    /// <summary>
    /// The ratio of specific heats of the air the tables were sampled in. FAR's
    /// shock curves depend on it, so a flight in air with another value is not
    /// described by these tables.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double AdiabaticIndex { get; set; }

    /// <summary>One table per arrangement of parts, the whole craft first.</summary>
    public List<AeroConfigTable> Tables { get; set; } = new();

    /// <summary>
    /// Each RealChuteFAR parachute on the craft. Empty for a craft with none.
    /// FAR replaces the stock parachute module on the parts it patches, so these
    /// are the only parachutes the craft has.
    /// </summary>
    public List<AeroParachuteSpec> Parachutes { get; set; } = new();
}

/// <summary>
/// The <c>aero.flightTables</c> channel: Ferram Aerospace Research's own force
/// and moment on the vessel in flight, sampled across a grid of flow conditions
/// for the arrangement of parts it has now, so a prediction can fly the vessel
/// with FAR's aerodynamics without FAR present. Useful for predicting an ascent
/// or an entry already under way on a game Ferram Aerospace Research flies. A
/// single object, or <c>null</c> when nothing is flying or no table has been
/// built for the vessel yet.
///
/// <para><b>One table.</b> Only the parts attached now are described. A new
/// table follows a stage separation, a docking, a part lost, a change of the
/// part the vessel is controlled from, or FAR reshaping the vessel, a few
/// seconds after it. A table is built while the vessel is under physics, in the
/// air of the body whose sphere of influence it is in, whether or not the vessel
/// is inside that air. About a body with no atmosphere no table can be
/// built.</para>
///
/// <para><b>Which craft the table is for.</b> <see cref="CraftKey"/> is made from
/// <c>vessel.parts</c> as <see cref="AeroEditorTables"/> describes for
/// <c>editor.parts</c>: for each part sorted by <c>Id</c> in ordinal order,
/// <c>id@x,y,z</c> in whole millimetres, joined with <c>;</c>.</para>
/// </summary>
[SitrepContract]
[SitrepTopic("aero.flightTables")]
#if SITREP_CODEGEN
[TsInterface]
#endif
public sealed class AeroFlightTables
{
    /// <summary>The vessel this table is for, as described on the type.</summary>
    [SitrepUnit(Units.Text)]
    public string CraftKey { get; set; } = "";

    /// <summary>The version of Ferram Aerospace Research the table was sampled from.</summary>
    [SitrepUnit(Units.Text)]
    public string FarVersion { get; set; } = "";

    /// <summary>
    /// The ratio of specific heats of the air the table was sampled in. FAR's
    /// shock curves depend on it, so a flight in air with another value is not
    /// described by this table.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double AdiabaticIndex { get; set; }

    /// <summary>The table for the parts attached now. A list of one.</summary>
    public List<AeroConfigTable> Tables { get; set; } = new();

    /// <summary>Each RealChuteFAR parachute on the vessel. Empty for a vessel with none.</summary>
    public List<AeroParachuteSpec> Parachutes { get; set; } = new();
}

/// <summary>
/// FAR's force and moment on one arrangement of the craft's parts, as three
/// packed blocks of coefficients over dynamic pressure, with the axes they are
/// sampled on and the frame they are in. Useful for working out the air's push
/// on the craft at any flow by interpolation. Part of {@link AeroEditorTables} and
/// {@link AeroFlightTables}.
///
/// <para><b>Frame and angles.</b> Everything is in the craft's frame, the
/// frame <c>editor.parts</c> positions are in, or <c>vessel.parts</c>
/// positions in flight. The body axes are
/// <see cref="NoseAxis"/> (forward), <see cref="RightAxis"/> and
/// <see cref="UpAxis"/>, with down the negative of up. The flow is the velocity
/// of the craft through the air, taken in those axes as
/// <c>(forward, right, down)</c>. The angle of attack is
/// <c>atan2(down, forward)</c> in degrees, so a positive angle is the nose
/// above the path, and the sideslip is <c>asin(right / speed)</c> in degrees, so
/// a positive angle is the craft moving to its right. Angles repeat every 360
/// degrees: the angle-of-attack axis lists 180 and not -180.</para>
///
/// <para><b>Entries.</b> Each entry is six 32-bit floats: the force over dynamic
/// pressure along the craft frame's x, y and z, in square metres, then the
/// moment over dynamic pressure about <see cref="ReferencePoint"/> along x, y
/// and z, in cubic metres. Multiply by the dynamic pressure in kilopascals to
/// get kilonewtons and kilonewton-metres. A block is the entries one after
/// another, as base64 of little-endian 32-bit floats, the last index varying
/// fastest.</para>
///
/// <para><b>Blocks.</b> <see cref="Base"/> is indexed
/// <c>[angle of attack][sideslip][mach]</c> at the first density of
/// <see cref="DensityAxis"/> with the pitch command at zero. <see cref="Pitch"/>
/// is indexed <c>[command][angle of attack][mach]</c>, one entry per value of
/// <see cref="CommandAxis"/>, as the difference from <see cref="Base"/> at zero
/// sideslip. <see cref="DensityIncrement"/> is indexed
/// <c>[further density][angle of attack][mach]</c>, one entry per value of
/// <see cref="DensityAxis"/> after the first, as the difference from
/// <see cref="Base"/> at zero sideslip. The coefficients at a flow are the base
/// interpolated linearly in angle of attack, sideslip and mach, plus the pitch
/// increment interpolated in angle of attack and mach and scaled linearly by the
/// command between zero and the nearer end of <see cref="CommandAxis"/>, plus
/// the density increments interpolated in angle of attack and mach and in the
/// logarithm of the density, taken as zero at the first density and held at the
/// last beyond it.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public sealed class AeroConfigTable
{
    /// <summary>The <c>Id</c>s on <c>editor.parts</c>, or <c>vessel.parts</c> in flight, of the parts attached in this arrangement, sorted in ordinal order.</summary>
    [SitrepUnit(Units.Id)]
    public List<string> PartIds { get; set; } = new();

    /// <summary>The point the moments are about, in the craft's frame.</summary>
    [SitrepUnit(Units.Metres)]
    [SitrepFrame(Frames.VesselLocal)]
    public Vec3 ReferencePoint { get; set; } = new();

    /// <summary>The craft's forward direction, as a unit vector in the craft's frame.</summary>
    [SitrepUnit(Units.Dimensionless)]
    [SitrepFrame(Frames.VesselLocal)]
    public Vec3 NoseAxis { get; set; } = new();

    /// <summary>The craft's right-hand direction, as a unit vector in the craft's frame.</summary>
    [SitrepUnit(Units.Dimensionless)]
    [SitrepFrame(Frames.VesselLocal)]
    public Vec3 RightAxis { get; set; } = new();

    /// <summary>The craft's upward direction, as a unit vector in the craft's frame.</summary>
    [SitrepUnit(Units.Dimensionless)]
    [SitrepFrame(Frames.VesselLocal)]
    public Vec3 UpAxis { get; set; } = new();

    /// <summary>The Mach numbers sampled, ascending. Includes this arrangement's critical Mach number and FAR's own knots.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public List<double> MachAxis { get; set; } = new();

    /// <summary>The angles of attack sampled, ascending, in degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public List<double> AngleOfAttackAxis { get; set; } = new();

    /// <summary>The sideslip angles sampled, ascending, in degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public List<double> SideslipAxis { get; set; } = new();

    /// <summary>The pitch commands sampled, from -1 to 1 where positive pitches the nose up.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public List<double> CommandAxis { get; set; } = new();

    /// <summary>The air densities sampled in kilograms per cubic metre, the one <see cref="Base"/> was sampled at first.</summary>
    [SitrepUnit(Units.KilogramsPerCubicMetre)]
    public List<double> DensityAxis { get; set; } = new();

    /// <summary>The base block, as described on the type.</summary>
    [SitrepUnit(Units.Text)]
    public string Base { get; set; } = "";

    /// <summary>The pitch increment block, as described on the type.</summary>
    [SitrepUnit(Units.Text)]
    public string Pitch { get; set; } = "";

    /// <summary>The density increment block, as described on the type.</summary>
    [SitrepUnit(Units.Text)]
    public string DensityIncrement { get; set; } = "";

    /// <summary>
    /// The worst difference between FAR and the interpolated table over points
    /// away from the grid, as a fraction of the largest value of that
    /// coefficient over those points. Measured for this table, not assumed.
    /// </summary>
    [SitrepUnit(Units.Ratio)]
    public double HoldOutError { get; set; }
}

/// <summary>
/// One RealChuteFAR parachute on the craft: when it opens, and how big it is.
/// Useful for predicting when a capsule's parachute opens and what it does to the
/// descent. Part of {@link AeroEditorTables} and
/// {@link AeroFlightTables}.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public sealed class AeroParachuteSpec
{
    /// <summary>The <c>Id</c> on <c>editor.parts</c>, or <c>vessel.parts</c> in flight, of the part that carries the parachute.</summary>
    [SitrepUnit(Units.Id)]
    public string PartId { get; set; } = "";

    /// <summary>The air pressure at and above which the parachute opens.</summary>
    [SitrepUnit(Units.Kilopascals)]
    public double MinPressure { get; set; }

    /// <summary>The height above the ground the parachute opens fully at.</summary>
    [SitrepUnit(Units.Metres)]
    public double DeployAltitude { get; set; }

    /// <summary>The area of the half-open canopy. <c>null</c> when FAR's parachute does not state it.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? PreDeployedArea { get; set; }

    /// <summary>The area of the fully open canopy. <c>null</c> when FAR's parachute does not state it.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? DeployedArea { get; set; }
}
