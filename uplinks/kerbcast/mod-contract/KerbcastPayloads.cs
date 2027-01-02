using System.Collections.Generic;
#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using Sitrep.Contract;

namespace GonogoKerbcastUplink;

// ─────────────────────────────────────────────────────────────────────────────
// kerbcast Topic payloads: the CONTROL plane only.
//
// kerbcast (the camera-streaming mod) splits cleanly in two:
//
//   • MEDIA: H.264 video, sidecar -> browser over WebRTC, negotiated by
//     HTTP POST /offer and steered on the "kerbcast-control" data channel.
//     This Uplink does NOT carry video and never will: a keyframed,
//     UT-indexed telemetry channel is the wrong shape for a 30fps encoded
//     stream, and the WebRTC path already works. The client's delay authority
//     (`useViewClock()`) is what keeps that media aligned with telemetry,
//     see .superpowers/sdd/u4-kerbcast-report.md. Nothing here disturbs it.
//
//   • CONTROL: "what cameras exist, what can they do, which are docking
//     cameras, is the mod healthy, point that camera there". That is ordinary
//     Sitrep telemetry + commands, and it is what this Uplink owns.
//
// The split matters because the control plane is the half that must obey
// signal delay, must report health through `system.uplinks`, and must be
// readable by a station screen that never talks to the sidecar directly.
//
// This file is TYPING-ONLY (see SitrepTopicAttribute's doc): it mirrors, field
// for field, the serialized shape GonogoKerbcastUplink builds by hand as
// Dictionary<string, object?> (same camelCase wire keys via
// RtConfig.CamelCaseForProperties). Adding it changes no wire bytes.
//
// Naming: clean full names, never kerbcast's internal wire keys, `fieldOfView`
// not `fov`, `panYawMinimum` not `panYawMin`. The Uplink's contract is gonogo's
// vocabulary, not a passthrough of the upstream mod's abbreviations.
//
// Declared in this Uplink's own contract slice
// (GonogoKerbcastUplink.Contract), never in Sitrep.Contract: no
// uplink-specific wire type may live in core, even for an in-monorepo Uplink.
// KerbcastCameraEntry's nine Units.Degrees properties retype to Value<"deg">
// below (see KerbcastRtConfig.Configure); the three "Args" command
// types (KerbcastSetFieldOfViewArgs/KerbcastSetPanArgs/KerbcastSetCommandAimArgs) stay bare numbers,
// since ApplyUnitValueTypes deliberately skips inbound-only command args.
// ─────────────────────────────────────────────────────────────────────────────

/// <summary>
/// One kerbcast camera as it appears on the <c>kerbcast.cameras</c> channel,
/// a bare JSON array of these.
///
/// <para>Every field is the camera as kerbcast reports it, docking facts
/// included.</para>
/// <internal>
/// Read through Kerbcast.API's ICameras, by the Uplink's KerbcastApiAdapter.
/// </internal>
///
/// <para>R7 typed-absence discipline: every field is nullable. A camera whose
/// pan bounds could not be read carries <c>null</c>, never a 0 that a consumer
/// would read as a real "centred, no travel" limit.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.cameras", isArray: true)]
public class KerbcastCameraEntry
{
    /// <summary>
    /// kerbcast's own camera handle (<c>KerbcastCameraView.FlightId</c>): the
    /// id every kerbcast command and the WebRTC <c>subscribe</c> take. Note
    /// this is not reliably a KSP part id: kerbcast synthesises a hash for the
    /// 2nd+ camera module on a multi-camera part. Use <see cref="PartId"/> when
    /// you want part identity; use this when you want to talk to kerbcast.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public long? CameraId { get; set; }

    /// <summary>
    /// The real stock-KSP <c>Part.flightID</c> the camera is mounted on
    /// (<c>KerbcastCameraView.PartFlightId</c>): the join key onto
    /// <c>vessel.parts</c>. Null when the camera's part could not be read.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public long? PartId { get; set; }

    /// <summary>
    /// kerbcast's camera name. Not unique: Hullcam's docking-port patch names
    /// every docking-port camera "NavCam", which is precisely why
    /// <see cref="IsDockingCamera"/> is derived from the part's modules rather
    /// than sniffed from this string.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? CameraName { get; set; }

    /// <summary>The part's internal name (<c>Part.partInfo.name</c>), e.g. <c>DC.TurretCam</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartName { get; set; }

    /// <summary>The part's display title, e.g. <c>Clamp-O-Tron Docking Port Jr.</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartTitle { get; set; }

    /// <summary>The vessel this camera is on, as <c>vessel:&lt;guid&gt;</c>. Null when unreadable.</summary>
    [SitrepUnit(Units.Id)]
    public string? VesselId { get; set; }

    /// <summary>Whether the camera can zoom, kerbcast runtime-detects this from the part type.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? SupportsZoom { get; set; }

    /// <summary>
    /// Whether the camera can pan. kerbcast derives this from a hardcoded
    /// per-part capability table, so it is false for most stock camera parts.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? SupportsPan { get; set; }

    /// <summary>Current field of view, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? FieldOfView { get; set; }

    /// <summary>Narrowest field of view the camera allows, degrees (fully zoomed in).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? FieldOfViewMinimum { get; set; }

    /// <summary>Widest field of view the camera allows, degrees (fully zoomed out).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? FieldOfViewMaximum { get; set; }

    /// <summary>Current pan yaw, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanYaw { get; set; }

    /// <summary>Current pan pitch, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanPitch { get; set; }

    /// <summary>Minimum pan yaw the camera allows, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanYawMinimum { get; set; }

    /// <summary>Maximum pan yaw the camera allows, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanYawMaximum { get; set; }

    /// <summary>Minimum pan pitch the camera allows, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanPitchMinimum { get; set; }

    /// <summary>Maximum pan pitch the camera allows, degrees.</summary>
    [SitrepUnit(Units.Degrees)]
    public double? PanPitchMaximum { get; set; }

    /// <summary>
    /// Whether this camera is mounted on a docking port, the operator-facing
    /// question "which of my cameras can I dock with".
    ///
    /// <para>Derived, not reported by kerbcast: kerbcast has no docking concept
    /// on its wire at all. This Uplink reads the stock
    /// <c>ModuleDockingNode</c> off the camera's own <c>Part</c> (the part
    /// handle kerbcast's control facade already carries) and answers from the
    /// part's actual modules. That is why it is trustworthy where sniffing
    /// <see cref="PartTitle"/> for the word "Docking" is not.</para>
    ///
    /// <para>Null means "could not determine" (the part was unreadable),
    /// distinct from <c>false</c>, "read the part, it has no docking node".</para>
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? IsDockingCamera { get; set; }

    /// <summary>
    /// The docking node's <c>nodeType</c> (e.g. <c>size1</c>, <c>size2</c>) when
    /// <see cref="IsDockingCamera"/> is true, what this port can mate with.
    /// Null for a non-docking camera.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? DockingPortNodeType { get; set; }

    /// <summary>
    /// The docking node's live <c>state</c> (e.g. <c>Ready</c>, <c>Docked</c>,
    /// <c>Acquire</c>) when <see cref="IsDockingCamera"/> is true. Null for a
    /// non-docking camera.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? DockingPortState { get; set; }
}

/// <summary>
/// Args for the <c>kerbcast.setFieldOfView</c> command: zoom one camera.
/// Delayed like any other craft command: a zoom is an instruction to hardware
/// on the vessel, so it rides the signal-delay Courier.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kerbcast.setFieldOfView")]
public class KerbcastSetFieldOfViewArgs
{
    /// <summary>Target camera, identified by its <see cref="KerbcastCameraEntry.CameraId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public long CameraId { get; set; }

    /// <summary>
    /// The lens the command is for: the camera id in decimal, as the lens namespace keys it.
    /// Must name the same camera as <see cref="CameraId"/>, and sets which craft's signal
    /// delay the command takes.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string LensKey { get; set; } = "";

    /// <summary>Requested field of view, degrees. kerbcast clamps to the camera's own bounds.</summary>
    [SitrepUnit(Units.Degrees)]
    public double FieldOfView { get; set; }
}

/// <summary>
/// Args for the <c>kerbcast.setPan</c> command: aim one camera. Absolute
/// degrees, matching kerbcast's own <c>SetPan</c> facade (not a rate).
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kerbcast.setPan")]
public class KerbcastSetPanArgs
{
    /// <summary>Target camera, identified by its <see cref="KerbcastCameraEntry.CameraId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public long CameraId { get; set; }

    /// <summary>
    /// The lens the command is for: the camera id in decimal, as the lens namespace keys it.
    /// Must name the same camera as <see cref="CameraId"/>, and sets which craft's signal
    /// delay the command takes.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string LensKey { get; set; } = "";

    /// <summary>Requested yaw, degrees. kerbcast clamps to the camera's own bounds.</summary>
    [SitrepUnit(Units.Degrees)]
    public double Yaw { get; set; }

    /// <summary>Requested pitch, degrees. kerbcast clamps to the camera's own bounds.</summary>
    [SitrepUnit(Units.Degrees)]
    public double Pitch { get; set; }
}

/// <summary>
/// Args for the <c>kerbcast.setCommandAim</c> command: point one command
/// camera at a craft. The camera keeps following that craft, at the place its
/// command centre reckons it to be, until it is aimed at another. A camera
/// network can also be set back to following the active craft.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kerbcast.setCommandAim")]
public class KerbcastSetCommandAimArgs
{
    /// <summary>Target command camera, identified by its <see cref="KerbcastCameraEntry.CameraId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public long CameraId { get; set; }

    /// <summary>
    /// The lens the command is for: the camera id in decimal, as the lens namespace keys it.
    /// Must name the same camera as <see cref="CameraId"/>, and sets which craft's signal
    /// delay the command takes.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string LensKey { get; set; } = "";

    /// <summary>
    /// The craft to watch, by the persistent id the camera's list of craft gives it.
    /// <c>null</c> sets a camera network back to following the active craft, and
    /// changes nothing on any other camera.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public long? SubjectPersistentId { get; set; }
}

/// <summary>
/// Args for the <c>kerbcast.launchCountdown</c> command: tells the launchpad
/// cameras that a countdown to the liftoff of the active craft is running, or
/// that it was called off. While it runs the cameras widen their view of the
/// craft over the time left, and after liftoff they pull in again. It is a
/// choice about what the picture shows on the ground, not an order to a craft,
/// so it takes no signal delay.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kerbcast.launchCountdown", Delay = DelayRole.TrueNow)]
public class KerbcastLaunchCountdownArgs
{
    /// <summary>True while a countdown to liftoff is running, false when it was called off.</summary>
    [SitrepUnit(Units.Flag)]
    public bool Running { get; set; }

    /// <summary>Seconds left on the countdown when the command was sent. Ignored when it is not running.</summary>
    [SitrepUnit(Units.Seconds)]
    public double RemainingSeconds { get; set; }

    /// <summary>The countdown's whole length in seconds. Ignored when it is not running.</summary>
    [SitrepUnit(Units.Seconds)]
    public double LengthSeconds { get; set; }
}

/// <summary>
/// The craft being flown now and the cameras it carries, the value of the
/// <c>kerbcast.flownCraft</c> channel. It is not held back by signal delay: it
/// follows the switch the operator has just made, so it can name a craft the
/// delayed <c>kerbcast.cameras</c> list has not reached yet. It carries ids
/// and the delay its pictures are shown at, and no reading of the craft.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.flownCraft")]
public class KerbcastFlownCraft
{
    /// <summary>The flown craft, as <c>"vessel:&lt;guid&gt;"</c>, or <c>null</c> when none is flown.</summary>
    [SitrepUnit(Units.Id)]
    public string? VesselId { get; set; }

    /// <summary>The <c>cameraId</c> of each camera on that craft, empty when none is flown.</summary>
    [SitrepUnit(Units.Id)]
    public List<long> CameraIds { get; set; } = new List<long>();

    /// <summary>
    /// The signal delay the craft's camera pictures are shown at, in seconds.
    /// It is known as soon as the craft is flown, before the delayed
    /// <c>comms.delay</c> reading of it arrives. <c>null</c> when no camera
    /// picture of the craft is ready to show.
    /// </summary>
    [SitrepUnit(Units.Seconds)]
    public double? DelaySeconds { get; set; }

    /// <summary>
    /// How many times a game has been loaded or a flight reverted since KSP
    /// started. A switch to another craft does not count. A change means the
    /// timeline it was counted on has been replaced.
    /// </summary>
    [SitrepUnit(Units.Count)]
    public int LoadCount { get; set; }
}

/// <summary>
/// How one command centre knows one craft, as an entry of the
/// <c>kerbcast.craftKnowledge</c> channel, a bare JSON array with one entry for
/// every craft each command centre that has a command camera knows of.
///
/// <para>Useful for telling the operator whether the craft a ground camera is
/// aimed at is where its centre last heard it, where a model carries it, or
/// where it was last known. A camera's subject is found here by
/// <see cref="CraftId"/>, in the entry for the camera's own centre.</para>
///
/// <para>A craft the centre knows nothing of has no entry.</para>
/// <internal>
/// Built by KerbcastWorldModel from the same craft knowledge it publishes to
/// Kerbcast, so what the operator reads is what the camera aims by.
/// </internal>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.craftKnowledge", isArray: true)]
public class KerbcastCraftKnowledgeEntry
{
    /// <summary>
    /// The command centre that holds this knowledge, in the
    /// <c>commandCentre.roster</c> vocabulary: <c>ground:&lt;name&gt;</c> or
    /// <c>vessel:&lt;guid&gt;</c>.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public string? Centre { get; set; }

    /// <summary>The craft's <c>Vessel.persistentId</c>, the id a camera names its subject by.</summary>
    [SitrepUnit(Units.Id)]
    public long? CraftId { get; set; }

    /// <summary>
    /// How the centre knows the craft: <c>heard</c> (its telemetry reaches the
    /// centre), <c>seen</c> (a ground station has it in view), <c>modelled</c>
    /// (carried forward on the course it was holding) or <c>held</c> (the last
    /// place known, with nothing to carry it forward on).
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Knowledge { get; set; }

    /// <summary>The last instant the centre knows the craft's place. Null when the centre cannot say.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? LastKnownUt { get; set; }
}

/// <summary>
/// A camera whose recorded picture has nothing newer coming from its craft, as
/// an entry of the <c>kerbcast.recordEnds</c> channel, a bare JSON array with at
/// most one entry for each camera. It is sent when the list changes.
///
/// <para>Useful for telling the operator that the link to a camera's craft is
/// lost once the picture reaches <see cref="EndUt"/>. It holds only what the
/// command centres have heard, so a craft that has lost its link is listed one
/// signal delay later.</para>
///
/// <para>An empty list means no camera's record is standing. A camera with no
/// entry has its record still moving, or is being shown the present, or has
/// been heard to the end of its part, or has nothing heard from its craft at
/// all. None of those says that the link is lost. Where the channel has no
/// value, nothing is known either way.</para>
/// <internal>
/// Built by KerbcastRecordEnds from the NotAfterUt of the orders sent to
/// Kerbcast.
/// </internal>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.recordEnds", isArray: true)]
public class KerbcastRecordEnd
{
    /// <summary>The camera's <c>flightId</c>, as <c>kerbcast.cameras</c> names it.</summary>
    [SitrepUnit(Units.Id)]
    public long? FlightId { get; set; }

    /// <summary>The newest instant of the camera that has been heard, which its picture stands at.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? EndUt { get; set; }
}

/// <summary>
/// One place a command camera can stand, and how long its picture takes to
/// reach home, an entry of the <c>kerbcast.cameraSites</c> channel. Useful for
/// showing a camera network's picture as late as the signal that brings it. It
/// is not held back by signal delay itself. The list also names craft that
/// could join a network, so a craft's delay is known before its first picture.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.cameraSites", isArray: true)]
public class KerbcastCameraSite
{
    /// <summary>The place, as each picture taken from it is marked: a station's or launch site's name, or <c>"vessel:&lt;persistentId&gt;"</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string SiteKey { get; set; } = "";

    /// <summary>The command centre at that place, as <c>"ground:&lt;name&gt;"</c> or <c>"vessel:&lt;guid&gt;"</c>. A launch site has the ground station nearest it.</summary>
    [SitrepUnit(Units.Id)]
    public string Centre { get; set; } = "";

    /// <summary>
    /// The one-way signal delay from a craft to home, in seconds. It is never
    /// shorter than the path takes, and stays at its last figure while the path
    /// is lost. Zero for every place while signal delay is switched off. Otherwise
    /// <c>null</c> for a ground station, whose delay is in
    /// <c>commandCentre.separation</c>, and for a craft whose delay is not known.
    /// </summary>
    [SitrepUnit(Units.Seconds)]
    public double? DelaySeconds { get; set; }

    /// <summary>
    /// When a craft last lost its path to home, at the craft. Home sees the loss
    /// <c>delaySeconds</c> later. <c>null</c> when it has not been lost, and for a
    /// ground station.
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? LostUt { get; set; }

    /// <summary>
    /// When the path lost at <c>lostUt</c> came back, at the craft. Home sees its
    /// picture again <c>delaySeconds</c> later. <c>null</c> while the path is lost,
    /// and when it has not been.
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? ReturnedUt { get; set; }

    /// <summary>
    /// The latest delays of a craft's way home, oldest first, one for each change
    /// of its route. A delay that grows or shrinks steadily is given in steps, each
    /// at least as long as the way home while it stands. A picture takes the delay
    /// that stood when it left the craft, whatever the route does later. What was sent before the first entry has
    /// the first entry's delay. Empty for a ground station, and while no delay is
    /// known.
    /// </summary>
    public List<KerbcastSiteDelay> Delays { get; set; } = new List<KerbcastSiteDelay>();
}

/// <summary>
/// One delay a craft's way home has had and when it began, an entry of a
/// camera site's <c>delays</c>. Useful for holding each picture by the route it
/// left on.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbcastSiteDelay
{
    /// <summary>The game time this delay began, at the craft.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double FromUt { get; set; }

    /// <summary>The one-way signal delay to home of what the craft sends from then on, in seconds.</summary>
    [SitrepUnit(Units.Seconds)]
    public double Seconds { get; set; }
}

/// <summary>
/// The camera networks that are running and the craft that could join one, the
/// value of the <c>kerbcast.networks</c> channel. Useful for telling the
/// operator which member of a network gives the picture and why the others do
/// not.
///
/// <para>Each member's state is the one it is in now, not held back by signal
/// delay. Hold it for the delay <c>kerbcast.cameraSites</c> gives for that
/// member before showing it, as its picture is held.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbcast.networks")]
public class KerbcastNetworks
{
    /// <summary>Every craft home knows of that could be a member or be watched. Debris, flags and dropped parts are left out.</summary>
    public List<KerbcastNetworkCraft> Craft { get; set; } = new List<KerbcastNetworkCraft>();

    /// <summary>One entry for each network that has a camera running.</summary>
    public List<KerbcastNetwork> Networks { get; set; } = new List<KerbcastNetwork>();

    /// <summary>
    /// One entry for each command camera on a craft, no part of a network, that has
    /// been told to watch a craft it does not know yet. Empty when none waits.
    /// </summary>
    public List<KerbcastAwaitingCamera> AwaitingCameras { get; set; } = new List<KerbcastAwaitingCamera>();
}

/// <summary>
/// A command camera on a craft that has been told to watch another craft and
/// turns to it once it knows where that craft is. Useful for showing the operator
/// that the order arrived while the picture is still of the craft before.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbcastAwaitingCamera
{
    /// <summary>The camera, as the id every Kerbcast command takes.</summary>
    [SitrepUnit(Units.Id)]
    public long CameraId { get; set; }

    /// <summary>
    /// How long ago, in game seconds, this entry was so. 0 for a camera whose
    /// picture leaves the game at the present, and about one delay for one whose
    /// picture is drawn that much earlier.
    /// </summary>
    [SitrepUnit(Units.Seconds)]
    public double BehindSeconds { get; set; }

    /// <summary>The <c>Vessel.persistentId</c> of the craft the camera waits for. It is the one awaited <c>BehindSeconds</c> ago, to be held for what is left of the picture's delay.</summary>
    [SitrepUnit(Units.Id)]
    public long AwaitedCraftId { get; set; }
}

/// <summary>One craft home knows of, by the two ids it goes by.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbcastNetworkCraft
{
    /// <summary>The craft's <c>Vessel.persistentId</c>, the id Kerbcast names it by.</summary>
    [SitrepUnit(Units.Id)]
    public long CraftId { get; set; }

    /// <summary>The craft as <c>"vessel:&lt;guid&gt;"</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string VesselId { get; set; } = "";
}

/// <summary>One running camera network.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbcastNetwork
{
    /// <summary>The network's camera, as the id every Kerbcast command takes.</summary>
    [SitrepUnit(Units.Id)]
    public long CameraId { get; set; }

    /// <summary>
    /// How long ago, in game seconds, the rest of this entry was so: each member's
    /// state, which one was on air and the craft awaited. 0 for a network whose
    /// picture leaves the game at the present, and about one delay from the member
    /// on air for one whose picture is drawn that much earlier.
    /// </summary>
    [SitrepUnit(Units.Seconds)]
    public double BehindSeconds { get; set; }

    /// <summary>Every member, in the network's own order.</summary>
    public List<KerbcastNetworkMember> Members { get; set; } = new List<KerbcastNetworkMember>();

    /// <summary>
    /// The <c>Vessel.persistentId</c> of the craft the network has been told to
    /// watch and none of its members can see yet, so its picture is still of the
    /// craft before. <c>null</c> when there is none. Like each member's state it
    /// was so <c>BehindSeconds</c> ago, to be held for what is left of the picture's delay.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public long? AwaitedCraftId { get; set; }

    /// <summary>
    /// Whether the operator has the network watch whichever craft is active, as
    /// it is now and not <c>BehindSeconds</c> ago. It stays so across scenes,
    /// loads and restarts until the operator changes it. <c>null</c> when it is
    /// not known.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? WatchesActiveCraft { get; set; }

    /// <summary>
    /// The <c>Vessel.persistentId</c> of the craft the operator chose for the
    /// network to watch, as it is now and not <c>BehindSeconds</c> ago.
    /// <c>null</c> while it watches whichever craft is active, and when it is
    /// not known.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public long? WatchedCraftId { get; set; }
}

/// <summary>One member of a camera network.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbcastNetworkMember
{
    /// <summary>The place the member stands, as Kerbcast names it: a ground station's node name, or a craft's own key.</summary>
    [SitrepUnit(Units.Id)]
    public string SiteKey { get; set; } = "";

    /// <summary>The craft's <c>Vessel.persistentId</c>, or <c>null</c> for a ground station.</summary>
    [SitrepUnit(Units.Id)]
    public long? CraftId { get; set; }

    /// <summary>
    /// What the member sees: <c>ok</c>, or why it cannot see the craft, such as
    /// <c>occluded</c>, <c>belowHorizon</c>, <c>tooFar</c>, <c>subject</c>,
    /// <c>disabled</c>, <c>noSubject</c>, or <c>noPath</c> when no signal reaches home
    /// from it. More words may be added. <c>null</c> when it is not known.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? State { get; set; }

    /// <summary>The name of the body in the way while the state is <c>occluded</c>, else <c>null</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Occluder { get; set; }

    /// <summary>Whether the picture comes from this member now.</summary>
    [SitrepUnit(Units.Flag)]
    public bool OnAir { get; set; }
}
