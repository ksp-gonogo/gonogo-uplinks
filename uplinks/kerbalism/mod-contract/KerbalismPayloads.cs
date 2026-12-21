using System.Collections.Generic;
using Sitrep.Contract;
#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif

[assembly: SitrepReckonableOn(
    "vessel.resources",
    "resources.*.current",
    ReckoningBases.RateIntegration,
    "@kerbalism.lifesupport#rates",
    "@kerbalism.lifesupport#asOfKerbalismUt")]

namespace GonogoKerbalismUplink;

// ─────────────────────────────────────────────────────────────────────────────
// Kerbalism Topic payloads (Domain "kerbalism").
//
// The GonogoKerbalismUplink (mod/GonogoKerbalismUplink/) publishes these by
// reflecting over Kerbalism's KERBALISM.API / Features / DB.Kerbal(name).rules
// and the ProcessController PartModules.
//
// TYPING-ONLY: these mirror, field-for-field, the
// Dictionary<string, object?> value trees KerbalismCapture.Build* emit (camelCase
// wire keys via RtConfig.CamelCaseForProperties). They add no wire bytes; the
// wire is written by JsonWriter walking the uplink's live value tree. All members
// are nullable to mirror the permissive-on-absence convention; a live payload
// always carries concrete values.
//
// These types are declared in this Uplink's own contract slice, never in
// mod/Sitrep.Contract: no uplink-specific wire type may live in core. See this
// project's .csproj header for the rule.
//
// kerbalism.available is a BARE JSON boolean declared client-side
// (mod/GonogoKerbalismUplink/client/src/topics.ts via registerUplinkTopic),
// NOT here, same treatment as the other Uplinks' bare `<domain>.available`.
// ─────────────────────────────────────────────────────────────────────────────

/// <summary>
/// Space-weather situation for the active vessel, radiation, magnetic belts,
/// storm state. Mirrors <c>KERBALISM.API</c> vessel reads (<c>Radiation</c>,
/// <c>HabitatRadiation</c>, <c>Magnetosphere</c>/<c>InnerBelt</c>/<c>OuterBelt</c>,
/// <c>StormIncoming</c>/<c>StormInProgress</c>/<c>Blackout</c>, <c>InSunlight</c>)
/// plus the <c>Shielding</c> resource.
///
/// <para>This payload names no vessel. Solar activity is SUN-sourced: the
/// storms, the ejection speed and the star geometry describe what the Sun is
/// doing, and the channel is delayed by its own Sun-to-observer geometry
/// rather than a vessel-attributed sample. Binding it to a vessel id would
/// encode the wrong subject and have to be unpicked.
/// Distinct from <see cref="KerbalismFeatures"/>/<see cref="KerbalismProfile"/>,
/// which are install-wide facts with no subject to name at all; this one has a
/// subject, and it is the Sun.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.spaceweather")]
public class KerbalismSpaceWeather
{
    /// <summary>
    /// Raw <c>API.Radiation(v)</c>, i.e. <c>VesselData.EnvRadiation</c>. Units
    /// confirmed rad/s from Kerbalism source (UI/Monitor.cs computes rad/h
    /// display values as <c>EnvHabitatRadiation * 3600.0</c>, the same
    /// per-second-to-per-hour factor the client applies here).
    /// </summary>
    [SitrepUnit(Units.RadPerSecond)]
    public double? RadiationRadPerSecond { get; set; }
    [SitrepUnit(Units.RadPerSecond)]
    public double? HabitatRadiationRadPerSecond { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Magnetosphere { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? InnerBelt { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? OuterBelt { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? StormIncoming { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? StormInProgress { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Blackout { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? InSunlight { get; set; }
    /// <summary>
    /// The average sunlight exposure of the craft's solar panels, 0 to 1, as Kerbalism
    /// averages it over a loaded craft. Null until it has been measured.
    /// </summary>
    [SitrepUnit(Units.Ratio)]
    public double? SolarPanelExposure { get; set; }
    /// <summary>Shielding resource amount/capacity (0 in the default profile; present under RO/Habitat).</summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? ShieldingAmount { get; set; }
    [SitrepUnit(Units.ResourceUnits)]
    public double? ShieldingCapacity { get; set; }
    /// <summary>
    /// One entry per star Kerbalism enumerates (<c>Sim.suns</c>, populated from
    /// Kopernicus <c>LightShifter</c> bodies, or the stock single sun when none
    /// are found), this vessel's own vantage on each
    /// (<c>VesselData.EnvSunsInfo</c>). Star-agnostic: 1..N entries, uniform
    /// shape for a binary/trinary pack same as a single star.
    /// </summary>
    public List<KerbalismStarInfo>? Stars { get; set; }
    /// <summary>
    /// One CME slot per star. Which slot depends on where the vessel is:
    /// around a body it is the shared (body, star) slot
    /// (<c>Storm.StormKey(body, star)</c>-keyed); in solar orbit the vessel is
    /// its own storm target and the slot is its private per-vessel one. Each
    /// entry names its own target, see
    /// <see cref="KerbalismStormEntry.TargetKind"/>. See
    /// <see cref="KerbalismStormEntry"/> for the fair-vs-cheating read boundary
    /// that governs which of its members are populated.
    /// </summary>
    public List<KerbalismStormEntry>? Storms { get; set; }
    /// <summary>
    /// Global CME transit speed, <c>PreferencesRadiation.Instance.StormEjectionSpeed</c>
    /// (a fraction of c; stock default 0.33c &#x2248; 99,000 km/s, read live in case a
    /// save overrides it). One value shared by every storm on every body/star pair,
    /// never per-storm (confirmed against Kerbalism source: <c>Storm.Time_to_impact</c>
    /// reads the same global preference for every call).
    /// </summary>
    [SitrepUnit(Units.MetresPerSecond)]
    public double? StormEjectionSpeed { get; set; }
}

/// <summary>
/// One star's vantage from the active vessel (Kerbalism's
/// <c>VesselData.EnvSunsInfo</c> entry, i.e. <c>SunInfo</c>). Join key onto
/// <see cref="KerbalismStormEntry.Star"/> is <see cref="Star"/> (the star's
/// <c>CelestialBody.bodyName</c>).
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismStarInfo
{
    /// <summary>Star body name (<c>Sim.SunData.body.bodyName</c>).</summary>
    [SitrepUnit(Units.Text)]
    public string? Star { get; set; }
    /// <summary>Normalized vessel-to-sun direction, <c>VesselData.SunInfo.Direction</c>.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public Vec3? Direction { get; set; }
    /// <summary>Vessel-to-sun-surface distance, <c>VesselData.SunInfo.Distance</c>.</summary>
    [SitrepUnit(Units.Metres)]
    public double? Distance { get; set; }
}

/// <summary>What a CME is aimed at: a celestial body, or one vessel on its own.</summary>
#if SITREP_CODEGEN
[TsEnum]
#endif
[SitrepContract]
public enum KerbalismStormTargetKind
{
    /// <summary>
    /// The shared per-(body, star) slot, <c>DB.Storm(Storm.StormKey(body,
    /// star))</c>. Every vessel in that body's SOI sees the same storm, so the
    /// target is the body and the storm is correlated across its traffic.
    /// </summary>
    Body = 0,
    /// <summary>
    /// The vessel's own private slot,
    /// <c>VesselData.GetStormDataForStar(star)</c> / <c>stormDataByStar</c>.
    /// Kerbalism rolls this per-vessel for a craft with no body SOI (solar
    /// orbit or a barycenter), against that vessel's own sun distance, so the
    /// vessel is the target and no other craft shares the storm.
    /// </summary>
    Vessel = 1,
}

/// <summary>
/// One CME slot per star, read against Kerbalism's own <c>StormData</c>. Which
/// slot is read depends on where the vessel is, and
/// <see cref="TargetKind"/>/<see cref="TargetName"/> say which one this entry
/// came from: the shared <c>Storm.StormKey(body, star)</c> slot for a vessel in
/// a body's SOI, or the vessel's private <c>stormDataByStar</c> slot for a
/// vessel in solar orbit (Kerbalism's <c>Storm.Update(Vessel)</c> overload
/// rolls those per-vessel, so an interplanetary craft is its own target rather
/// than borrowing whatever body it happens to be reckoned against).
///
/// <para><b>FAIR-vs-CHEATING boundary.</b> <see cref="StormState"/> mirrors
/// <c>StormData.storm_state</c> (0 none / 1 inbound-in-transit / 2 in
/// progress-arrived) and is always read. <see cref="StormTime"/>,
/// <see cref="StormDuration"/> and <see cref="Dist"/> are populated only when
/// <see cref="StormState"/> is nonzero: <c>Storm.CreateStorm</c> sets
/// <c>storm_time</c>/<c>storm_duration</c> and flips <c>storm_state</c> from 0
/// to 1 atomically, in the same call, on a successful roll, so reading all
/// three together observes one already-launched CME, never a future one. When
/// <c>storm_state</c> is 0 these are genuinely absent state on the Kerbalism
/// side too (<c>StormData.Reset()</c> zeroes them), so null is the honest
/// value, not a withheld one.</para>
///
/// <para><c>StormData.storm_generation</c> (the UT of the next roll attempt,
/// win or lose) is never read or shipped anywhere in this contract, by design.
/// Unlike <c>storm_time</c>/<c>storm_state</c> it is always populated whether
/// or not a storm currently exists, so reading it would expose the RNG's
/// schedule for an event that may never happen: information no in-universe
/// sun-watcher could observe. This is the one deliberate omission in an
/// otherwise "capture everything knowable" field, and it must stay that way.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismStormEntry
{
    /// <summary>Source star body name. Join key onto <see cref="KerbalismStarInfo.Star"/>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Star { get; set; }
    /// <summary>
    /// Whether this slot is the shared per-body one or the vessel's own private
    /// one. Always populated (it describes which slot was read, not the storm's
    /// state, so it is outside the fair-vs-cheating boundary below and carries
    /// even when <see cref="StormState"/> is 0).
    /// </summary>
    [SitrepUnit(Units.Enumeration)]
    public KerbalismStormTargetKind? TargetKind { get; set; }
    /// <summary>
    /// The target's name: the body's <c>CelestialBody.bodyName</c> when
    /// <see cref="TargetKind"/> is <see cref="KerbalismStormTargetKind.Body"/>,
    /// the vessel's <c>Vessel.vesselName</c> when it is
    /// <see cref="KerbalismStormTargetKind.Vessel"/>. Always populated,
    /// alongside <see cref="TargetKind"/>.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? TargetName { get; set; }
    /// <summary><c>StormData.storm_state</c>: 0 none, 1 inbound (in transit), 2 in progress (arrived).</summary>
    [SitrepUnit(Units.Count)]
    public int? StormState { get; set; }
    /// <summary>Arrival UT, <c>StormData.storm_time</c>. Null when <see cref="StormState"/> is 0.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? StormTime { get; set; }
    /// <summary>Storm duration once it hits, <c>StormData.storm_duration</c>. Null when <see cref="StormState"/> is 0.</summary>
    [SitrepUnit(Units.Seconds)]
    public double? StormDuration { get; set; }
    /// <summary>
    /// Live sun-to-body distance (<c>Vector3d.Distance(body.position,
    /// star.position)</c>, the identical geometry <c>Storm.Update</c> itself
    /// computes). Kerbalism does not persist the roll-time distance on
    /// <c>StormData</c>, so this is the current distance, not necessarily the
    /// exact one the roll used; the two diverge only by however far the body
    /// has moved in its orbit since the roll, negligible at interplanetary
    /// scale. Null when <see cref="StormState"/> is 0.
    /// </summary>
    [SitrepUnit(Units.Metres)]
    public double? Dist { get; set; }
}

/// <summary>One life-support consumable: amount, capacity, signed net rate (units/s, negative = draining).</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismResource
{
    [SitrepUnit(Units.ResourceUnits)]
    public double? Amount { get; set; }
    [SitrepUnit(Units.ResourceUnits)]
    public double? Capacity { get; set; }
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? Rate { get; set; }
}

/// <summary>Habitat scalars from <c>KERBALISM.API</c> (all 0..1 factors except Volume/Surface).</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismHabitat
{
    [SitrepUnit(Units.Ratio)]
    public double? Pressure { get; set; }
    /// <summary>
    /// The same habitat pressure in kilopascals, as Kerbalism's own panels print it
    /// (the ratio times 101). Null whenever <c>Pressure</c> is.
    /// </summary>
    [SitrepUnit(Units.Kilopascals)]
    public double? PressureKpa { get; set; }
    [SitrepUnit(Units.Ratio)]
    public double? Poisoning { get; set; }
    [SitrepUnit(Units.Ratio)]
    public double? Shielding { get; set; }
    [SitrepUnit(Units.Ratio)]
    public double? LivingSpace { get; set; }
    [SitrepUnit(Units.Ratio)]
    public double? Comfort { get; set; }
    [SitrepUnit(Units.CubicMetres)]
    public double? Volume { get; set; }
    [SitrepUnit(Units.SquareMetres)]
    public double? Surface { get; set; }
    /// <summary>
    /// Whether the craft holds enough atmosphere to supply more than one EVA
    /// (Kerbalism's own "EVA status": <c>safe</c> or <c>risky</c>). Null when
    /// Kerbalism does not model it: the pressure feature is off, no atmosphere is
    /// lost per EVA, the craft is an EVA kerbal, or the figure could not be read.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? EvaSafe { get; set; }
}

/// <summary>
/// One consumer or producer of a resource as Kerbalism accounts for it: a
/// process, a crew rule, a kind of part, or <c>"Others"</c> for the stock
/// modules Kerbalism does not run itself.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismBrokerRate
{
    /// <summary>
    /// Kerbalism's broker id. A process uses its profile name
    /// (<see cref="KerbalismProcessDef.Name"/>), a crew rule its rule name, an
    /// averaged interval rule its rule name followed by <c>"Avg"</c>.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Id { get; set; }
    /// <summary>
    /// Kerbalism's broker category: <c>Converter</c> for a process,
    /// <c>Kerbal</c> for a crew rule, <c>SolarPanel</c>, <c>VesselSystem</c>,
    /// <c>Comms</c>, <c>Science</c> and so on, <c>Unknown</c> for <c>"Others"</c>.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Category { get; set; }
    /// <summary>The broker's title as Kerbalism displays it, localised.</summary>
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }
    /// <summary>Signed units/s: positive produces, negative consumes.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? RatePerSecond { get; set; }
}

/// <summary>One ProcessController process (scrubber / recycler / fuel cell).</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismProcessEntry
{
    /// <summary>
    /// The PSEUDO-RESOURCE this controller gates on ("_Scrubber",
    /// "_WaterRecycler", ...), not a real resource. It is the join key onto
    /// <see cref="KerbalismProcessDef.Modifiers"/>: the profile Process whose
    /// modifier list contains this token is the one this controller runs.
    /// Confirmed against a captured fixture and the stock profile config.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Resource { get; set; }
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }
    /// <summary>
    /// Process capacity of the hosting part. Kerbalism scales every rate in the
    /// matched <see cref="KerbalismProcessDef"/> by this, so
    /// <c>profileRate * capacity</c> is this instance's contribution and the
    /// unit the per-source ledger is built from.
    /// </summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? Capacity { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Running { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Broken { get; set; }
    /// <summary>
    /// Host part, as KSP's <c>Part.flightID</c>: matches <c>VesselSchematicPart.flightId</c>
    /// exactly, so a ledger row joins straight onto a part in the ship diagram.
    /// flightID and not the part name: the dev dump records its <c>_part</c> as
    /// a part name ("mk1pod.v2") for readability, which would collapse a vessel
    /// carrying two identical pods into one row. Without this field the ledger
    /// can say what is consuming but never where.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public double? FlightId { get; set; }
    /// <summary>
    /// Active dump valve, indexing <see cref="KerbalismProcessDef.DumpValves"/>
    /// (<c>ProcessController.valve_i</c>). Which outputs are vented rather than
    /// stored is live per-part state and changes what the ledger means, the
    /// profile only lists the possible combinations.
    /// </summary>
    [SitrepUnit(Units.Count)]
    public int? ValveIndex { get; set; }
    /// <summary>
    /// The live modifier product k, Kerbalism's own
    /// <c>Modifiers.Evaluate(vessel, vesselData, vesselResources, modifiers)</c>,
    /// evaluated over the matched <see cref="KerbalismProcessDef.Modifiers"/>
    /// list minus the capacity join token (<see cref="Resource"/> itself,
    /// already accounted for via <see cref="Capacity"/>, so including it here
    /// too would double-count it). Multiply into the nominal per-capacity rate
    /// (<c>KerbalismProcessDef</c> input/output * <see cref="Capacity"/>) for
    /// the actual rate. Null when Kerbalism's internals moved or the join
    /// could not be resolved; a consumer should treat null as 1.0 (no
    /// correction applied), same as an absent term elsewhere on this contract.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? EnvModifier { get; set; }
}

// ─────────────────────────────────────────────────────────────────────────────
// The loaded profile (Topic "kerbalism.profile").
//
// Kerbalism's own static configuration, normalised onto the wire so the app can
// derive the resource graph, the per-source rate ledger and the root-cause walk
// WITHOUT gonogo ever naming a resource. Kerbalism ships static config; we read
// it. We never ship a list of resources.
//
// The mod parses, the app derives: these are DEFINITIONS only. No adjacency, no
// cycle detection, no derived rates beyond the one noted on
// KerbalismRuleDef.RatePerSecond. That keeps the wire stable while the app's
// analysis evolves.
// ─────────────────────────────────────────────────────────────────────────────

/// <summary>
/// Static facts about one resource the loaded profile touches, from KSP's own
/// resource definition plus the profile's Supply declarations.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismResourceDef
{
    /// <summary>
    /// KSP <c>ResourceFlowMode</c> as its enum name (<c>ALL_VESSEL</c>,
    /// <c>ALL_VESSEL_BALANCE</c>, <c>STAGE_PRIORITY_FLOW</c>,
    /// <c>STACK_PRIORITY_SEARCH</c>, <c>NO_FLOW</c>). An open string rather than a
    /// closed enum: an unrecognised mode must degrade, not break the payload.
    ///
    /// <para>Why it matters: for a pooled mode the per-part split is bookkeeping
    /// and the vessel drains one pool, so a per-tank meter is at best decorative
    /// and at worst misleading. A consumer cannot know that without this field,
    /// which is why per-part resource meters depend on it.</para>
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? FlowMode { get; set; }

    /// <summary>
    /// <see cref="FlowMode"/>'s KSP ordinal, typed to
    /// <c>Sitrep.Contract.KspResourceFlowMode</c>. The enum is stock KSP's, not
    /// Kerbalism's, which is why the mirror lives in the core contract.
    ///
    /// <para>The pooled/not-pooled verdict is derived from this ordinal, never
    /// from the name. Comparing the name against a set of known spellings fails
    /// in the one way this field's own doc rules out: an unrecognised name
    /// yields <c>false</c>, a confident "not pooled", rather than the
    /// <c>undefined</c> that means "vessel-wide pool, mode unknown". A resource
    /// that pools across the whole vessel then gets a per-part meter presented
    /// as a reading.</para>
    ///
    /// <para><c>null</c> when the resource definition could not be read at all,
    /// the same case that already leaves <see cref="FlowMode"/> null.</para>
    /// </summary>
    [SitrepUnit(Units.Enumeration)]
    public Sitrep.Contract.KspResourceFlowMode? FlowModeOrdinal { get; set; }
    /// <summary>Localised display name from the KSP resource definition, when it differs from the key.</summary>
    [SitrepUnit(Units.Text)]
    public string? DisplayName { get; set; }
    [SitrepUnit(Units.KilogramsPerCubicMetre)]
    public double? Density { get; set; }
    /// <summary>
    /// True when the profile declares a <c>Supply</c> for this resource, i.e. it is
    /// life support rather than a propellant some process merely touches.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? IsSupply { get; set; }
    /// <summary>Kerbalism's own warning level (<c>Supply.low_threshold</c>). Null when not a Supply.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? LowThreshold { get; set; }
}

/// <summary>
/// One <c>Profile.rules[]</c> entry: a PER-KERBAL consumption, not a vessel
/// process. Crew rules scale with head count; processes scale with part capacity.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismRuleDef
{
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    /// <summary>The rule's name as the game shows it, localised (<c>Rule.title</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }
    /// <summary>Consumed resource. Empty for rules modelling a pure accumulator (stress, radiation). <c>null</c> when it could not be read, which is not empty.</summary>
    [SitrepUnit(Units.Text)]
    public string? Input { get; set; }
    /// <summary>Produced resource. Empty when the rule produces nothing; rule outputs are always dumped by Kerbalism.</summary>
    [SitrepUnit(Units.Text)]
    public string? Output { get; set; }
    /// <summary>
    /// Canonical. Consumption per kerbal per second, already divided by
    /// <see cref="Interval"/>. Use this one.
    ///
    /// <para>Carried pre-divided, rather than leaving each consumer to do it,
    /// because forgetting to is a silent error that reads as entirely plausible:
    /// <c>drinking</c> has <c>interval = 5400</c> and <c>eating</c> has
    /// <c>interval = 10800</c>, so reading their raw <c>rate</c> as per-second
    /// overstates them by 5,400x and 10,800x. <c>breathing</c> has no interval
    /// and genuinely is per second, which is why the mistake survives the one
    /// resource anybody sanity-checks first.</para>
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? RatePerSecond { get; set; }
    /// <summary>
    /// Output made per unit of input, as Kerbalism resolved it: the rule's own
    /// <c>ratio</c>, or the input's density over the output's. 0 when the rule has
    /// no output, <c>null</c> when the value could not be read. A rule's output is
    /// always thrown overboard, but still made.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? Ratio { get; set; }
    /// <summary>Raw <c>Profile.rules[].rate</c>, for fidelity. Not a per-second figure unless <see cref="Interval"/> is 0.</summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? Rate { get; set; }
    /// <summary>
    /// <c>Profile.rules[].interval</c>, seconds: the rule fires once per interval.
    /// 0 means continuous, in which case <see cref="RatePerSecond"/> equals <see cref="Rate"/>.
    /// </summary>
    [SitrepUnit(Units.Seconds)]
    public double? Interval { get; set; }
    /// <summary>
    /// What the rule's accumulator gains: each second for a continuous rule, and
    /// once per <see cref="Interval"/> for a rule that has one, whatever the unit
    /// label says. The accumulator reaches <see cref="FatalThreshold"/> after
    /// <c>FatalThreshold / Degeneration</c> of those steps, with no recovery while
    /// the input is missing.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? Degeneration { get; set; }
    [SitrepUnit(Units.ResourceUnits)]
    public double? FatalThreshold { get; set; }
    /// <summary>
    /// The accumulator level at which Kerbalism posts the warning message
    /// (<c>Profile.rules[].warning_threshold</c>, 0.33 where the profile does
    /// not say), in the same unit as <see cref="FatalThreshold"/>. <c>null</c>
    /// when it could not be read, which is not 0.
    /// </summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? WarningThreshold { get; set; }
    /// <summary>
    /// The accumulator level at which Kerbalism posts the danger message
    /// (<c>Profile.rules[].danger_threshold</c>, 0.66 where the profile does not
    /// say), in the same unit as <see cref="FatalThreshold"/>. <c>null</c> when it
    /// could not be read, which is not 0.
    /// </summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? DangerThreshold { get; set; }
    /// <summary>
    /// How far each kerbal's accumulator rate varies from the rule's, as a
    /// fraction (<c>Profile.rules[].variance</c>): each kerbal's gain is the rule's
    /// degeneration times a factor within one plus or minus this, from their name,
    /// courage and stupidity. 0 means every kerbal gains at the rule's rate.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? Variance { get; set; }
    /// <summary>
    /// How far each kerbal's consumption rate varies from the rule's, as a
    /// fraction (<c>Profile.rules[].individuality</c>). <c>null</c> when it could not
    /// be read.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? Individuality { get; set; }
    /// <summary>
    /// When true the accumulator is a dose for the kerbal's lifetime
    /// (<c>Profile.rules[].lifetime</c>, as the radiation rule is under the
    /// lifetime radiation preference): it is not recovered over a flight. <c>null</c>
    /// when it could not be read, which is not false.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? Lifetime { get; set; }
    /// <summary>When true, reaching fatal redirects to a recoverable breakdown event instead of killing the kerbal.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Breakdown { get; set; }
    /// <summary>Raw modifier keyword tokens, deliberately unparsed. See <see cref="KerbalismProcessDef.Modifiers"/>.</summary>
    [SitrepUnit(Units.Text)]
    public List<string>? Modifiers { get; set; }
}

/// <summary>
/// One <c>Profile.processes[]</c> entry: a vessel converter. Every rate below is
/// per unit of process capacity; multiply by a hosting
/// <see cref="KerbalismProcessEntry.Capacity"/> for that instance's real contribution.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismProcessDef
{
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    /// <summary>The process's name as the game shows it, localised (<c>Process.title</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }
    /// <summary>Resource name -> rate per unit of process capacity, per second.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public Dictionary<string, double>? Inputs { get; set; }
    /// <summary>Resource name -> rate per unit of process capacity, per second.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public Dictionary<string, double>? Outputs { get; set; }
    /// <summary>
    /// The Process's own modifier tokens. Required: this list contains the
    /// pseudo-resource (e.g. "_Scrubber") that joins to
    /// <see cref="KerbalismProcessEntry.Resource"/>, which is how a part's
    /// controller is matched to the recipe it runs.
    ///
    /// <para>Tokens are shipped raw and unparsed on purpose. Kerbalism's
    /// <c>Modifiers.cs</c> recognises 14 keywords and its default case treats any
    /// unknown token as a resource-amount lookup (with an <c>inv:</c> prefix
    /// inverting it), so there is no closed set to model. Parsing them here would
    /// mean freezing a keyword list we would then have to chase, or shipping a
    /// half-interpretation the app cannot reason about. Raw tokens let a consumer
    /// act on what it recognises and render the rest as honest provenance.</para>
    /// </summary>
    [SitrepUnit(Units.Text)]
    public List<string>? Modifiers { get; set; }
    /// <summary>
    /// Dump valve options in Kerbalism's own order, each an
    /// <c>&amp;</c>-joined combination of output resources, the first being
    /// "nothing dumped" (empty) for a process with valves.
    /// <see cref="KerbalismProcessEntry.ValveIndex"/> indexes into this list.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public List<string>? DumpValves { get; set; }

    /// <summary>True when every output of the process is thrown overboard whatever the valve.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? DumpAlways { get; set; }
}

/// <summary>
/// The figures Kerbalism works out a craft's temperature from in flight: the areas
/// it shows the star and the body below, its whole surface and how well it
/// radiates, as Kerbalism measures them from the craft's drag cubes.
/// <internal>
/// VesselData.VesselSolarCrossSection, VesselBodyCrossSection,
/// VesselBodyCrossSectionOrbitAvg, VesselSurfaceArea and VesselEmissivity
/// (VesselData.cs:520-546); Sim.TemperatureWithGeometry consumes them.
/// </internal>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismVesselThermal
{
    /// <summary>The area the craft shows the star.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double SolarCrossSection { get; set; }

    /// <summary>The area the craft shows the body below, as it is now.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double BodyCrossSection { get; set; }

    /// <summary>The area the craft shows the body below, averaged over one orbit, which Kerbalism uses for a craft on rails. Null until Kerbalism has measured it.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? BodyCrossSectionOrbitAverage { get; set; }

    /// <summary>
    /// The least area found that the craft shows a star or a body from any direction, with its parts shading each other as the game shades them in flight. It is the smallest of the directions tried, so the craft can show a little less at one that was not, or while it turns quickly. Null when it could not be measured, and while a craft whose parts have changed is being measured.
    /// <internal>
    /// Measured by this Uplink over a fixed set of directions and searched on from the lowest (KerbalismCrossSections), so it holds for the craft as built and does not move as the craft turns.
    /// </internal>
    /// </summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? CrossSectionLeast { get; set; }

    /// <summary>The most area the craft shows a star or a body from any direction, with no part shading another. Null when it could not be measured, and while a craft whose parts have changed is being measured.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? CrossSectionMost { get; set; }

    /// <summary>The area the craft shows a star or a body, averaged over every direction, with the parts that shade each other counted. Null when it could not be measured, and while a craft whose parts have changed is being measured.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double? CrossSectionMean { get; set; }

    /// <summary>The craft's whole surface.</summary>
    [SitrepUnit(Units.SquareMetres)]
    public double SurfaceArea { get; set; }

    /// <summary>How well the craft radiates its heat, from 0 to 1.</summary>
    [SitrepUnit(Units.Ratio)]
    public double Emissivity { get; set; }
}

/// <summary>
/// The crew of the craft in the vehicle editor, as the crew manifest lists
/// them: how many are assigned and how many seats the craft has, with the
/// craft's process controllers. <c>null</c> outside the editor. In the editor
/// the manifest exists as soon as a craft is loaded, so the crew is read
/// whether or not the crew assignment has been opened.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.editorPlan")]
public class KerbalismEditorPlan
{
    /// <summary>Where the craft is read from: <c>editor</c> for the craft in the vehicle editor, whose parts are on <c>editor.parts</c>, or <c>flight</c> for the active vessel, whose parts are on <c>vessel.parts</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Scene { get; set; }

    /// <summary>The craft's figures Kerbalism works out its temperature in flight from. Null in the editor, where Kerbalism's own planner uses the surroundings' temperature instead, and in flight before Kerbalism has measured the craft.</summary>
    public KerbalismVesselThermal? Thermal { get; set; }

    /// <summary>Kerbals assigned to seats in the craft.</summary>
    [SitrepUnit(Units.Count)]
    public int? CrewCount { get; set; }

    /// <summary>Seats the craft has.</summary>
    [SitrepUnit(Units.Count)]
    public int? CrewCapacity { get; set; }
    /// <summary>
    /// The <c>bonus</c> of each enabled comfort module on the craft's parts, as Kerbalism's own planner reads
    /// them: <c>firm-ground</c>, <c>not-alone</c>, <c>call-home</c>, <c>exercise</c>, <c>panorama</c>, <c>plants</c>.
    /// <c>null</c> when the parts could not be read, which is not an empty list.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public List<string>? ComfortBonuses { get; set; }
    /// <summary>Whether a gravity ring on the craft is deployed, which gives the crew a firm floor. <c>null</c> when the parts could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? GravityRingDeployed { get; set; }
    /// <summary>Whether the craft has an antenna, as Kerbalism's planner decides it, which adds a link home to the crew's comfort. <c>null</c> when the parts could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? HasComms { get; set; }
    /// <summary>The charge a second the craft's non-internal antennas draw while sending, before the settings' active factor: the sum of <c>DataResourceCost x DataRate</c> of each antenna that can communicate. 0 for a craft with none. <c>null</c> in flight, where the vessel's connection is read.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? AntennaSendingDraw { get; set; }
    /// <summary>The same sum over the craft's internal antennas, which only idle. 0 for a craft with none. <c>null</c> in flight.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? AntennaInternalDraw { get; set; }
    /// <summary>
    /// The charge a second the craft's enabled RealAntennas antennas draw while idle, summed: each antenna's
    /// <c>RAAntenna.IdlePowerDraw</c>, deployed or not. Taken as given, with neither of the settings' factors.
    /// 0 when no RealAntennas antenna on the craft is enabled. <c>null</c> when the craft carries no
    /// RealAntennas antenna, and in flight. Not to be read while <c>antennasNotRead</c> is set.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? RealAntennasIdleDraw { get; set; }
    /// <summary>
    /// The least charge a second one enabled RealAntennas antenna adds to its idle draw while sending home:
    /// <c>RAAntenna.PowerDrawLinear x 1e-6</c>, least across the craft's enabled antennas, since which one
    /// sends is chosen in flight. <c>null</c> when none is enabled, and in flight. Not to be read while
    /// <c>antennasNotRead</c> is set.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? RealAntennasSendingDrawLeast { get; set; }
    /// <summary>The same figure, most across the craft's enabled RealAntennas antennas.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? RealAntennasSendingDrawMost { get; set; }
    /// <summary>Why the antennas' draw could not be given, naming the antenna member that could not be read, or that the parts could not be read. <c>null</c> when every antenna was read.</summary>
    [SitrepUnit(Units.Text)]
    public string? AntennasNotRead { get; set; }

    /// <summary>
    /// Each Kerbalism process controller on the craft, with whether it is set
    /// to run. Empty when the craft has none. The part is named as
    /// <c>editor.parts</c> names it.
    /// </summary>
    public List<KerbalismEditorProcess>? Processes { get; set; }

    /// <summary>
    /// Each Kerbalism part module on the craft that draws electric charge while
    /// it is on: an active shield (<c>Emitter</c>), a module that drains charge
    /// for another (<c>ECDrainViaPM</c>), a gravity ring, a scanner's charge
    /// (<c>KerbalismScansat</c>), a drill (<c>Harvester</c>), a greenhouse, a
    /// laboratory and landing gear as it moves (<c>Deploy</c>). Empty when the
    /// craft has none. The part is named as <c>editor.parts</c> names it.
    /// </summary>
    public List<KerbalismEditorDevice>? Devices { get; set; }

    /// <summary>
    /// Each Kerbalism experiment on the craft, with what it needs to run. Empty
    /// when the craft has none. The part is named as <c>editor.parts</c> names it.
    /// </summary>
    public List<KerbalismEditorExperiment>? Experiments { get; set; }

    /// <summary>
    /// Each part of the craft that is a Kerbalism habitat, with whether it can
    /// hold air pressure. Empty when the craft has none. <c>null</c> when the
    /// parts could not be read, which is not an empty list.
    /// </summary>
    public List<KerbalismEditorHabitat>? Habitats { get; set; }

    /// <summary>The file space left on all the craft's drives: each drive's capacity less the files it already holds (<c>Drive.FileCapacityAvailable</c>). <c>null</c> when any drive is unlimited or a drive could not be read.</summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.Megabytes)]
    public double? DriveFileCapacity { get; set; }

    /// <summary>The sample space left on all the craft's drives: each drive's free slots at Kerbalism's slot size (<c>Lib.SlotsToSampleSize</c>). <c>null</c> when any drive is unlimited or a drive could not be read.</summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.Megabytes)]
    public double? DriveSampleCapacity { get; set; }

    /// <summary>True when a drive of the craft holds unlimited files (<c>effectiveDataCapacity</c> of -1).</summary>
    [SitrepUnit(Units.Flag)]
    public bool? DriveFileUnlimited { get; set; }

    /// <summary>True when a drive of the craft holds unlimited samples (<c>effectiveSampleCapacity</c> of -1).</summary>
    [SitrepUnit(Units.Flag)]
    public bool? DriveSampleUnlimited { get; set; }
}

/// <summary>
/// One Kerbalism experiment on a part of the craft in the vehicle editor: its
/// charge, whether it is set to run, and where it may run. Part of
/// <see cref="KerbalismEditorPlan"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEditorExperiment
{
    /// <summary>The part carrying it, by its id in <c>editor.parts</c> for a plan made in the editor and in <c>vessel.parts</c> for one made in flight.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartId { get; set; }

    /// <summary>Which <c>Experiment</c> module on the part it is, from 0 in the part's module order.</summary>
    [SitrepUnit(Units.Count)]
    public int? Ordinal { get; set; }

    /// <summary>The experiment's name as the game shows it. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }

    /// <summary>The electric charge it draws a second while it runs. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? EcRate { get; set; }

    /// <summary>How it is set: <c>Stopped</c>, <c>Running</c>, <c>Forced</c> or <c>Broken</c> (<c>Experiment.RunningState</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? State { get; set; }

    /// <summary>The labels the part's menu gives the actions that start and stop it.</summary>
    public List<KerbalismEditorAction>? Actions { get; set; }

    /// <summary>The situations it may run in, by Kerbalism's names (<c>SrfLanded</c>, <c>SrfSplashed</c>, <c>FlyingLow</c>, <c>FlyingHigh</c>, <c>InSpaceLow</c>, <c>InSpaceHigh</c>, <c>Surface</c>, <c>Flying</c>, <c>Space</c>, <c>BodyGlobal</c>). <c>null</c> when they could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public List<string>? Situations { get; set; }

    /// <summary>The bodies it may run about, by name, as its body conditions allow them. <c>null</c> when they could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public List<string>? Bodies { get; set; }

    /// <summary>Its further requirements, each by Kerbalism's name for it and its value. <c>null</c> when they could not be read.</summary>
    public List<KerbalismRequirement>? Requirements { get; set; }

    /// <summary>The data one full result holds (<c>ExperimentInfo.DataSize</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.Megabytes)]
    public double? DataSize { get; set; }

    /// <summary>The seconds it takes to record one full result at its data rate (<c>DataSize / data_rate</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Seconds)]
    public double? FullResultSeconds { get; set; }

    /// <summary>True when it records a sample, which goes to sample slots rather than to file space. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? IsSample { get; set; }

    /// <summary>The science subjects it can record into, one per allowed body and situation, from Kerbalism's own <c>ScienceDB</c>. <c>null</c> when they could not be read.</summary>
    public List<KerbalismExperimentSubject>? Subjects { get; set; }
}

/// <summary>
/// One science subject of a Kerbalism experiment: a body and a situation, how
/// much science the career has left to collect in it, and whether it is
/// split by biome. Part of <see cref="KerbalismEditorExperiment"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismExperimentSubject
{
    /// <summary>The body, by name.</summary>
    [SitrepUnit(Units.Text)]
    public string? Body { get; set; }

    /// <summary>The situation, by Kerbalism's name for it.</summary>
    [SitrepUnit(Units.Text)]
    public string? Situation { get; set; }

    /// <summary>True when the experiment records a separate subject per biome in this situation (<c>IsBiomesRelevantForExperiment</c>).</summary>
    [SitrepUnit(Units.Flag)]
    public bool? BiomeSplit { get; set; }

    /// <summary>The science the career has left to collect in the subject (<c>ScienceRemainingToCollect</c>). <c>null</c> for a subject split by biome or one that could not be read.</summary>
    [SitrepUnit(Units.Science)]
    public double? ScienceRemaining { get; set; }

    /// <summary>The most science the subject gives (<c>ScienceMaxValue</c>). <c>null</c> for a subject split by biome or one that could not be read.</summary>
    [SitrepUnit(Units.Science)]
    public double? ScienceMax { get; set; }

    /// <summary>
    /// Where the biome of a subject split by biome comes from: <c>map</c> for the body's biome map,
    /// <c>virtual</c> for Kerbalism's own biomes (hemispheres, radiation belts, magnetosphere, reentry
    /// and the rest), as <c>GetExperimentSituation</c> chooses. <c>null</c> for a subject that is not
    /// split by biome or could not be read.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? BiomeKind { get; set; }

    /// <summary>The subject of each biome the experiment can record in, for a subject split by biome. <c>null</c> otherwise or when they could not be read.</summary>
    public List<KerbalismExperimentBiome>? Biomes { get; set; }
}

/// <summary>
/// One biome of a split <see cref="KerbalismExperimentSubject"/>: its name and how much science
/// the career has left to collect in it. A biome of the body's map is named as the map names it,
/// a virtual biome as Kerbalism does (<c>NorthernHemisphere</c>, <c>Reentry</c>, <c>NoBiome</c>).
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismExperimentBiome
{
    /// <summary>The biome's name.</summary>
    [SitrepUnit(Units.Text)]
    public string? Biome { get; set; }

    /// <summary>The science the career has left to collect in the subject of this biome (<c>ScienceRemainingToCollect</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Science)]
    public double? ScienceRemaining { get; set; }

    /// <summary>The most science the subject of this biome gives (<c>ScienceMaxValue</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Science)]
    public double? ScienceMax { get; set; }
}

/// <summary>
/// One requirement of a Kerbalism experiment: its name (<c>ExperimentRequirements.Require</c>)
/// and its value. Part of <see cref="KerbalismEditorExperiment"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismRequirement
{
    /// <summary>Kerbalism's name for the requirement, such as <c>AltitudeMax</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }

    /// <summary>Its value where it is a number, in the unit Kerbalism reads it in. <c>null</c> otherwise.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? Value { get; set; }

    /// <summary>Its value where it is a name, such as a part's. <c>null</c> otherwise.</summary>
    [SitrepUnit(Units.Text)]
    public string? Text { get; set; }
}

/// <summary>
/// One Kerbalism part module on the craft in the vehicle editor that draws
/// electric charge at <see cref="EcRate"/> while it is on. Part of
/// <see cref="KerbalismEditorPlan"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEditorDevice
{
    /// <summary>The part carrying it, by its id in <c>editor.parts</c> for a plan made in the editor and in <c>vessel.parts</c> for one made in flight.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartId { get; set; }

    /// <summary>The Kerbalism module's class name: <c>Emitter</c>, <c>ECDrainViaPM</c>, <c>GravityRing</c>, <c>KerbalismScansat</c> (a scanner's charge, drawn in place of SCANsat), <c>Harvester</c>, <c>Greenhouse</c>, <c>Laboratory</c> or <c>Deploy</c> (landing gear's charge while it moves).</summary>
    [SitrepUnit(Units.Text)]
    public string? Module { get; set; }

    /// <summary>The class name of the module that is the device: the Kerbalism module itself, the scanner module a <c>KerbalismScansat</c> draws for, or the wheel module a <c>Deploy</c> draws for. <c>null</c> when that module could not be found.</summary>
    [SitrepUnit(Units.Text)]
    public string? Device { get; set; }

    /// <summary>Which module of <see cref="Device"/>'s class on the part the device is, from 0 in the part's module order. <c>null</c> when it could not be found.</summary>
    [SitrepUnit(Units.Count)]
    public int? Ordinal { get; set; }

    /// <summary>What the part's menu calls the device. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? Title { get; set; }

    /// <summary>The electric charge it draws a second while on, or for <c>Deploy</c> while it moves. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? EcRate { get; set; }

    /// <summary>True when it is on: running for a shield or a drain, deployed for a gravity ring that deploys, and always for one that does not. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Running { get; set; }

    /// <summary>The label the part's menu gives the action that switches it, as an action group binds it. <c>null</c> when it has no such action or the label could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? ActionLabel { get; set; }

    /// <summary>For a <c>Harvester</c>: what it harvests from, 0 the ground, 1 an ocean, 2 the air, 3 the space above the air, 4 an asteroid or comet (<c>Harvester.type</c>).</summary>
    [SitrepUnit(Units.Count)]
    public int? HarvestType { get; set; }

    /// <summary>For a <c>Harvester</c> of the air: the least air pressure it harvests in.</summary>
    [SitrepUnit(Units.Kilopascals)]
    public double? MinPressure { get; set; }

    /// <summary>For a <c>Harvester</c> with a deploy animation: whether it is deployed, which it must be to run. <c>null</c> when it could not be read or it has no animation.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Deployed { get; set; }

    /// <summary>For a <c>Harvester</c> with a deploy animation: the class name of the module that deploys it.</summary>
    [SitrepUnit(Units.Text)]
    public string? DeployDevice { get; set; }

    /// <summary>For a <c>Harvester</c> with a deploy animation: which module of <see cref="DeployDevice"/>'s class on the part deploys it, from 0.</summary>
    [SitrepUnit(Units.Count)]
    public int? DeployOrdinal { get; set; }

    /// <summary>For a <c>Harvester</c> with a deploy animation: the actions that deploy, retract and toggle it, each by the label the part's menu gives it.</summary>
    public List<KerbalismEditorAction>? DeployActions { get; set; }

    /// <summary>For a <c>Laboratory</c>: whether the crew seated in its part meet its researcher requirement. <c>null</c> when that could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? ResearcherAboard { get; set; }

    /// <summary>For a <c>KerbalismScansat</c>: the megabytes it records for the whole of a body's coverage by its scan type, so each percent of the body newly covered is a hundredth of it (<c>ExperimentInfo.DataSize</c> of the scanner's experiment). <c>null</c> for any other device and when it could not be read, which is not 0.</summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.Megabytes)]
    public double? ScanDataSize { get; set; }

    /// <summary>For a <c>KerbalismScansat</c>: SCANsat's bit for the scan type whose coverage it records by, such as 1 for low-resolution altimetry. <c>null</c> for any other device and when it could not be read.</summary>
    [SitrepUnit(Units.Count)]
    public int? ScanType { get; set; }
}

/// <summary>
/// A part action that switches a device, by the label the part's menu gives it.
/// Part of <see cref="KerbalismEditorDevice"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEditorAction
{
    /// <summary>The label the part's menu gives the action.</summary>
    [SitrepUnit(Units.Text)]
    public string? Label { get; set; }

    /// <summary>What it does: <c>on</c>, <c>off</c> or <c>toggle</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Sets { get; set; }
}
/// <summary>
/// One habitat part of the craft. Part of <see cref="KerbalismEditorPlan"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEditorHabitat
{
    /// <summary>The part, by its id in <c>editor.parts</c> for a plan made in the editor and in <c>vessel.parts</c> for one made in flight.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartId { get; set; }

    /// <summary>
    /// Whether the habitat can hold air pressure. Kerbalism counts the waste air
    /// of a habitat that can toward the craft's CO2 poisoning, and never that of
    /// one that cannot, such as the Mk1 Command Pod. <c>null</c> when it could
    /// not be read.
    /// <internal>
    /// Habitat.nonPressurizable, set when the part's max_pressure is under
    /// Settings.PressureThreshold; VesselHabitatInfo.HabitatsUpdate leaves such a
    /// habitat's WasteAtmosphere out of the poisoning sum and keeps its volume in.
    /// </internal>
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? Pressurizable { get; set; }
}

/// <summary>
/// One process controller on a part of the craft in the vehicle editor: which
/// pseudo-resource it gates on and whether it is switched on. Part of
/// <see cref="KerbalismEditorPlan"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEditorProcess
{
    /// <summary>The part carrying it, by its id in <c>editor.parts</c> for a plan made in the editor and in <c>vessel.parts</c> for one made in flight.</summary>
    [SitrepUnit(Units.Text)]
    public string? PartId { get; set; }

    /// <summary>The pseudo-resource it gates on, which names the profile process it runs.</summary>
    [SitrepUnit(Units.Text)]
    public string? Resource { get; set; }

    /// <summary>True when it is switched on. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Running { get; set; }

    /// <summary>The dump valve it is set to, indexing the profile process's dump valves. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Count)]
    public int? ValveIndex { get; set; }

    /// <summary>The label the part's menu gives the action that starts and stops it, as an action group binds it. <c>null</c> when it has no such action or the label could not be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? ActionLabel { get; set; }

    /// <summary>The module's class name: <c>ProcessController</c> or <c>Sickbay</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Module { get; set; }

    /// <summary>Which module of <see cref="Module"/>'s class on the part it is, from 0 in the part's module order.</summary>
    [SitrepUnit(Units.Count)]
    public int? Ordinal { get; set; }
}

/// <summary>
/// The loaded Kerbalism profile's own definitions. Static for the life of the
/// KSP session (swapping profile is a restart), so this Topic is declared
/// low-cadence and built once.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.profile")]
public class KerbalismProfile
{
    /// <summary>Loaded profile name ("Default", "RealismOverhaul", ...). Display and fixture keying only, never a behavioural switch.</summary>
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    /// <summary>
    /// Every resource this profile touches: the union of all rule and process
    /// inputs/outputs plus every declared Supply, keyed by KSP resource name.
    ///
    /// <para>The authoritative list. gonogo must never carry one of its own: the
    /// same enumeration drives which names the life-support capture asks
    /// Kerbalism for a rate about, so the two can never drift.</para>
    /// </summary>
    public Dictionary<string, KerbalismResourceDef>? Resources { get; set; }
    public List<KerbalismRuleDef>? Rules { get; set; }
    public List<KerbalismProcessDef>? Processes { get; set; }

    /// <summary>
    /// The thermal surroundings figures Kerbalism's own planner works a craft's
    /// temperature from, read from the running game. Null when the game could
    /// not be asked.
    /// </summary>
    public KerbalismEnvironment? Environment { get; set; }
}

/// <summary>
/// What Kerbalism's climate rule needs of the craft's surroundings, from its own
/// <c>Sim</c> and <c>Settings</c>: the star's flux, the survival band the
/// temperature difference is measured against and each body's thermal figures.
/// Part of <see cref="KerbalismProfile"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEnvironment
{
    /// <summary>The temperature a crew survives at, K (<c>Settings.LifeSupportSurvivalTemperature</c>). A craft's temperature difference is how far its surroundings are outside the band of <see cref="SurvivalRange"/> either side of it.</summary>
    [SitrepUnit(Units.Kelvin)]
    public double? SurvivalTemperature { get; set; }
    /// <summary>The kelvin either side of <see cref="SurvivalTemperature"/> that count as no difference (<c>Settings.LifeSupportSurvivalRange</c>).</summary>
    [SitrepUnit(Units.Kelvin)]
    public double? SurvivalRange { get; set; }
    /// <summary>The share of a habitat's air capacity that its waste air must exceed before the crew are poisoned (<c>Settings.PoisoningThreshold</c>).</summary>
    [SitrepUnit(Units.Ratio)]
    public double? PoisoningThreshold { get; set; }
    /// <summary>What a rule under the <c>poisoning</c> modifier is multiplied by while the waste air is at or below <see cref="PoisoningThreshold"/>; above it the multiplier is 1 (<c>Settings.PoisoningFactor</c>).</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? PoisoningFactor { get; set; }
    /// <summary>
    /// Whether the save's difficulty has random stress breakdowns on
    /// (<c>PreferencesComfort.stressBreakdowns</c>: off at Easy, on from Normal). While it is
    /// off the stress rule does nothing at all. <c>null</c> when it could not be read, which is
    /// not off.
    /// </summary>
    [SitrepUnit(Units.Flag)]
    public bool? StressBreakdowns { get; set; }
    /// <summary>The save's breakdown rate setting (<c>PreferencesComfort.stressBreakdownRate</c>), a multiple of the rule's own chance. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? StressBreakdownRate { get; set; }
    /// <summary>How much each experience level of a kerbal resists stress (<c>PreferencesComfort.stressExperienceBonus</c>, per level): the gain of a breakdown rule is divided by one plus the level times it. <c>null</c> when it could not be read, which is not 0.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? StressExperienceBonus { get; set; }
    /// <summary>What the antennas' sending draw is multiplied by (<c>Settings.TransmitterActiveEcFactor</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? TransmitterActiveEcFactor { get; set; }
    /// <summary>What the antennas' idle draw is multiplied by (<c>Settings.TransmitterPassiveEcFactor</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? TransmitterPassiveEcFactor { get; set; }
    /// <summary>Whether a file with no send flag of its own is sent (<c>PreferencesScience.transmitScience</c>). <c>null</c> when it could not be read, which is not false.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? TransmitScience { get; set; }
    /// <summary>The save's ideal living space for each kerbal, cubic metres (<c>PreferencesComfort.livingSpace</c>): a craft whose habitable volume per kerbal is under it is cramped. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.CubicMetres)]
    public double? ComfortLivingSpace { get; set; }
    /// <summary>What a firm floor under the crew adds to their comfort, from 0 to 1 (<c>PreferencesComfort.firmGround</c>): on the ground, or under a deployed gravity ring. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortFirmGround { get; set; }
    /// <summary>What company adds to the crew's comfort, from 0 to 1 (<c>PreferencesComfort.notAlone</c>): more than one kerbal aboard. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortNotAlone { get; set; }
    /// <summary>What a link home adds to the crew's comfort, from 0 to 1 (<c>PreferencesComfort.callHome</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortCallHome { get; set; }
    /// <summary>What exercise equipment adds to the crew's comfort, from 0 to 1 (<c>PreferencesComfort.exercise</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortExercise { get; set; }
    /// <summary>What a panorama window adds to the crew's comfort, from 0 to 1 (<c>PreferencesComfort.panorama</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortPanorama { get; set; }
    /// <summary>What plants add to the crew's comfort, from 0 to 1 (<c>PreferencesComfort.plants</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? ComfortPlants { get; set; }
    /// <summary>What a rule under the <c>pressure</c> modifier is multiplied by on a craft that is not pressurised (<c>Settings.PressureFactor</c>). <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? PressureFactor { get; set; }
    /// <summary>The body the game calls home, where a landed craft is taken to have no temperature difference.</summary>
    [SitrepUnit(Units.Text)]
    public string? HomeBody { get; set; }
    /// <summary>The star's flux at <see cref="StarFluxDistance"/> from its centre, W/m² (<c>Sim.SunData.SolarFlux</c>). Falls with the square of the distance.</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? StarFlux { get; set; }
    /// <summary>The distance from the star's centre <see cref="StarFlux"/> is given at, m: the home body's own distance.</summary>
    [SitrepUnit(Units.Metres)]
    public double? StarFluxDistance { get; set; }
    /// <summary>The cosmic background's flux, W/m² (<c>Sim.BackgroundFlux</c>).</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? BackgroundFlux { get; set; }
    /// <summary>The Stefan-Boltzmann constant the game uses, W/m²/K⁴ (<c>PhysicsGlobals.StefanBoltzmanConstant</c>).</summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.WattsPerSquareMetrePerKelvinToTheFourth)]
    public double? StefanBoltzmann { get; set; }
    /// <summary>Each body's thermal figures, keyed by body name. A star is not listed.</summary>
    public Dictionary<string, KerbalismBodyThermal>? Bodies { get; set; }
}

/// <summary>
/// One body's figures for the temperature of a craft about it, from Kerbalism's
/// own <c>Sim.BodyFlux</c> and the body's definition. Part of
/// <see cref="KerbalismEnvironment"/>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismBodyThermal
{
    /// <summary>The share of sunlight the body reflects, 0 to 1.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? Albedo { get; set; }
    /// <summary>The height of the body's air, m. 0 for a body with none.</summary>
    [SitrepUnit(Units.Metres)]
    public double? AtmosphereDepth { get; set; }
    /// <summary>The heat the body gives off at its surface, W/m² (<c>Sim.BodyFlux</c> at altitude 0), falling with the square of the distance past <see cref="AtmosphereDepth"/>.</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? BodyFlux { get; set; }
    /// <summary>The air temperature at the surface, K. Null for a body with no air.</summary>
    [SitrepUnit(Units.Kelvin)]
    public double? SurfaceTemperature { get; set; }
    /// <summary>Whether the body has an ocean, where a craft landed below 5 m under the datum counts as splashed (<c>CelestialBody.ocean</c>).</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Ocean { get; set; }
    /// <summary>The height above the datum below which a craft in the air flies low, m (<c>scienceValues.flyingAltitudeThreshold</c>).</summary>
    [SitrepUnit(Units.Metres)]
    public double? FlyingAltitudeThreshold { get; set; }
    /// <summary>The height above the datum above which a craft in space is high, m (<c>scienceValues.spaceAltitudeThreshold</c>).</summary>
    [SitrepUnit(Units.Metres)]
    public double? SpaceAltitudeThreshold { get; set; }
    /// <summary>The heights <see cref="AirTemperatures"/> are given at, lowest first, m. Empty for a body with no air.</summary>
    [SitrepUnit(Units.Metres)]
    public List<double>? AirAltitudes { get; set; }
    /// <summary>The air temperature at each of <see cref="AirAltitudes"/>, K, as the game's own <c>CelestialBody.GetTemperature</c> gives it: the body's temperature curve, with no time of day or latitude in it.</summary>
    [SitrepUnit(Units.Kelvin)]
    public List<double>? AirTemperatures { get; set; }
    /// <summary>The air's density at each of <see cref="AirAltitudes"/>, kg/m³, as the game's own <c>CelestialBody.GetDensity</c> gives it from <c>GetPressure</c> and <c>GetTemperature</c> at that height. Empty for a body with no air; the first entry of the home body's is the sea-level density the game measures sunlight through air against.</summary>
    [SitrepUnit(Units.KilogramsPerCubicMetre)]
    public List<double>? AirDensities { get; set; }
}

/// <summary>
/// One active Greenhouse part's growing state, field-for-field against
/// Kerbalism's own <c>Greenhouse.Data</c> class (src/Kerbalism/Modules/Greenhouse.cs)
/// plus the part's own (non-persistent) config constants. <c>Greenhouse.Data</c>
/// itself carries exactly three fields, <c>Natural</c>, <c>Artificial</c>, <c>Issue</c>,
/// there is no growth fraction or harvest countdown anywhere in the module; Food
/// is produced continuously via a ResourceRecipe, not a discrete harvest event.
/// <c>Natural</c>/<c>Artificial</c> are not meaningfully summed: the lighting gate is
/// <c>natural + artificial &gt;= light_tolerance</c>, so the lamp only ever needs to cover
/// the shortfall, not double the total, present both, never a combined figure.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismGreenhouseEntry
{
    /// <summary>The resource this greenhouse produces (stock: "Food").</summary>
    [SitrepUnit(Units.Text)]
    public string? CropResource { get; set; }
    /// <summary>Derived continuous production rate, units/s (crop_size * crop_rate when active and lit; 0 when blocked).</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? FoodRatePerSec { get; set; }
    /// <summary>Natural light flux reaching the greenhouse, W/m^2 (<c>Greenhouse.Data.natural</c>).</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? Natural { get; set; }
    /// <summary>Supplemental lamp light flux, W/m^2 (<c>Greenhouse.Data.artificial</c>).</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? Artificial { get; set; }
    /// <summary>Persisted on/off KSPField, the player's own toggle, independent of whether it is currently producing.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Active { get; set; }
    /// <summary>Blocking reason string (<c>Greenhouse.Data.issue</c>), e.g. the localized "insufficient lighting". Empty when growing normally.</summary>
    [SitrepUnit(Units.Text)]
    public string? Issue { get; set; }
    /// <summary>Part config: max lamp EC draw, units/s (<c>ec_rate</c>).</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? EcRateMaxPerSec { get; set; }
    /// <summary>Derived actual lamp EC draw this tick, units/s (0 when lamps are off or fully unlit by the sun).</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? LampEcDrawPerSec { get; set; }
    /// <summary>Part config: total light flux needed to grow, W/m^2 (<c>light_tolerance</c>).</summary>
    [SitrepUnit(Units.WattsPerSquareMetre)]
    public double? LightToleranceWm2 { get; set; }
    /// <summary>Part config: minimum habitat pressure fraction required (<c>pressure_tolerance</c>).</summary>
    [SitrepUnit(Units.Ratio)]
    public double? PressureTolerance { get; set; }
    /// <summary>Part config: max radiation tolerated, rad/s (<c>radiation_tolerance</c>).</summary>
    [SitrepUnit(Units.RadPerSecond)]
    public double? RadiationToleranceRadPerSec { get; set; }
}

/// <summary>Vessel life-support ledger: consumables, habitat, and the process list.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.lifesupport")]
public class KerbalismLifeSupport
{
    /// <summary>
    /// Signed net rate per resource, units/s, keyed by KSP resource name
    /// (Kerbalism's <c>ResourceAverageRate</c>). Negative = draining.
    ///
    /// <para><b>Amounts and capacities are deliberately not here.</b>
    /// <c>vessel.resources</c> already carries them for every resource on the
    /// vessel, and <c>VesselSchematicPart.resources</c> carries them per part. The rate
    /// is the one number the generic path cannot derive, so it is the only one
    /// this channel adds.</para>
    ///
    /// <para><b>Three-way absence</b>, identical to <c>vessel.resources</c>'s
    /// convention: a key absent means Kerbalism reports no rate for that
    /// resource; a key present with 0 is a real, measured zero (in balance); the
    /// whole channel absent means no vessel, or Kerbalism not installed. Every
    /// emission is the full map, never a delta, so a key disappearing is itself
    /// a real statement.</para>
    ///
    /// <para>Which resources appear is enumerated from the loaded profile
    /// (<see cref="KerbalismProfile.Resources"/>), never from a list in gonogo.
    /// This map replaced four fixed properties (Food/Water/Oxygen/ElectricCharge)
    /// against a default profile that runs on twelve.</para>
    ///
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public Dictionary<string, double>? Rates { get; set; }
    public KerbalismHabitat? Habitat { get; set; }

    /// <summary>
    /// The per-part process list, with a THREE-WAY absence that a consumer must
    /// respect: a populated list is what is running, an empty list means the
    /// craft was read and carries no processes, and null means the list could
    /// not be read at all for this craft this tick.
    ///
    /// <para>Null happens for a background craft: KSP discards a vessel's
    /// <c>Part</c> objects when it unloads, and every process fact here (which
    /// part, its title, whether it is broken, its dump valve) lives on the part
    /// module. Kerbalism keeps simulating the craft's processes from a
    /// pseudo-resource, so the supplies and rates alongside this field are real
    /// while the per-part detail is simply unavailable. Rendering null as "no
    /// processes running" would turn a gap in our reading into a false
    /// statement about the craft, which is why it is not an empty list.</para>
    /// </summary>
    public List<KerbalismProcessEntry>? Processes { get; set; }
    /// <summary>
    /// Live modifier product k per rule name, keyed to join against
    /// <see cref="KerbalismRuleDef.Name"/> on <c>kerbalism.profile.rules</c>
    /// (same math as <see cref="KerbalismProcessEntry.EnvModifier"/>: Kerbalism's
    /// own <c>Modifiers.Evaluate</c>, over the rule's full modifier list, no
    /// capacity-token exclusion since a rule has no pseudo-resource join key).
    ///
    /// <para>Rides this live/delayed channel rather than living directly on
    /// <see cref="KerbalismRuleDef"/> because <c>kerbalism.profile</c> is a
    /// pull-style channel whose mapper is declared KSP-free and runs off the
    /// main thread (<c>IUplinkHost.AddChannelSource</c>), while a live
    /// vessel/environment read like <c>Modifiers.Evaluate</c> needs
    /// <c>VesselData</c>/<c>VesselResources</c> and must run on the main thread
    /// (see <c>IUplinkHost.AddSampledSource</c>'s doc comment: a Courier-thread
    /// live-KSP read is a crash risk, not a style nit) &#x2014; exactly the thread
    /// this <c>kerbalism.lifesupport</c> Topic is already captured on. A rule
    /// name absent from this map means "no correction available"; a consumer
    /// should treat that as k = 1.0, same as a null
    /// <see cref="KerbalismProcessEntry.EnvModifier"/>.</para>
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public Dictionary<string, double>? RuleEnvModifiers { get; set; }
    /// <summary>
    /// Kerbalism's own breakdown of a resource's rate by consumer and producer,
    /// keyed by KSP resource name, from <c>KERBALISM.API.ResourceBrokers</c>.
    /// Each entry is the rate one broker actually moved over Kerbalism's last
    /// step, after Kerbalism throttled every process by the inputs it had and
    /// the room its outputs had, so the entries of one resource add up to the
    /// rate in <see cref="Rates"/>. A broker groups by kind, not by part: every
    /// scrubber aboard is one entry.
    ///
    /// <para>Changes made by stock modules outside Kerbalism (reaction wheels,
    /// stock generators) arrive as one entry with the id <c>"Others"</c>.</para>
    ///
    /// <para>A resource is absent when its breakdown was not read; only
    /// <c>ElectricCharge</c> is read today. A present empty list means Kerbalism
    /// reported no consumer or producer for it.</para>
    /// </summary>
    public Dictionary<string, List<KerbalismBrokerRate>>? BrokerRates { get; set; }
    /// <summary>
    /// Active Greenhouse parts on the vessel, if any (most vessels carry none,
    /// an empty/absent list is the normal case, not an error). Not yet populated
    /// by <c>GonogoKerbalismUplink</c>'s capture pipeline as of this field's
    /// addition, reflecting Kerbalism's <c>Greenhouses(Vessel)</c> API into the
    /// wire capture is separate mod-side work. This field defines the honest
    /// forward-looking wire shape so the widget-side augment can be built and
    /// fixture-tested against it now.
    /// </summary>
    public List<KerbalismGreenhouseEntry>? Greenhouses { get; set; }

    /// <summary>
    /// The UT these values were last recomputed at by Kerbalism, which is not
    /// the UT they were read at and can be a long way behind it.
    ///
    /// <para>Kerbalism steps exactly one unloaded vessel per physics tick, the
    /// one that has waited longest, catching it up with the whole interval it
    /// waited. So a background craft's life support is integrated correctly and
    /// refreshed rarely: with N unloaded craft, every N ticks. That staleness is
    /// independent of comms delay and invisible without this stamp, a fleet
    /// readout would otherwise show a value from several ticks ago as though it
    /// were current.</para>
    ///
    /// <para>Null when Kerbalism's own last-evaluation marker could not be read,
    /// which is a statement of ignorance and never a substituted capture time:
    /// stamping the read time would claim a freshness we did not measure.</para>
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? AsOfKerbalismUt { get; set; }
}

/// <summary>
/// One survival rule for a kerbal: the current accumulator value (from
/// <c>KerbalData.rules</c>) plus the per-rule config constants (from
/// <c>Profile.rules[]</c>) the two-stage death-clock needs.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismCrewRule
{
    [SitrepEntryKey]
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    /// <summary>Current accumulator value ("problem") from KerbalData.rules.</summary>
    [SitrepReckonable(ReckoningBases.RateIntegration, "fatalThreshold")]
    [SitrepUnit(Units.ResourceUnits)]
    public double? Problem { get; set; }
    /// <summary>
    /// Per-rule degeneration rate (units/s) from Profile.rules[].degeneration.
    /// Stage-2 death-clock input. Confirmed against Kerbalism source: `Rule.degeneration`
    /// is a public double field (Profile/Rule.cs); values are set per-rule in
    /// GameData/KerbalismConfig/Profiles/Default.cfg.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? DegenPerSec { get; set; }
    /// <summary>
    /// Fatal accumulator threshold from Profile.rules[].fatal_threshold. Confirmed
    /// against Kerbalism source (Profile/Rule.cs ctor defaults this to 1.0; the
    /// default profile overrides it only for the radiation rule, to 50.0,
    /// GameData/KerbalismConfig/Profiles/Default.cfg's radiation Rule block).
    /// </summary>
    [SitrepUnit(Units.ResourceUnits)]
    public double? FatalThreshold { get; set; }
    /// <summary>
    /// This kerbal's multiplier on the rule's <see cref="DegenPerSec"/>, from
    /// Kerbalism's own per-kerbal variance (their name, courage and stupidity), divided by
    /// their experience resistance for a rule that ends in a breakdown: 1 where the profile
    /// gives the rule no variance and no breakdown. <c>null</c> when the rule has
    /// variance and the kerbal's figure could not be read, which is not 1.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? GainFactor { get; set; }
    /// <summary>
    /// This kerbal's multiplier on what the rule consumes, from the rule's
    /// individuality: 1 where the profile gives the rule none. <c>null</c> when the
    /// rule has individuality and the kerbal's figure could not be read, which is not 1.
    /// </summary>
    [SitrepUnit(Units.Dimensionless)]
    public double? DrawFactor { get; set; }
    /// <summary>
    /// Why <see cref="GainFactor"/> or <see cref="DrawFactor"/> is <c>null</c>: what the game's own
    /// figure could not be read for (the rule, the kerbal's rule data, or one of its methods), or
    /// which figure of the profile was not read. <c>null</c> when both were read.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? FactorsNotRead { get; set; }
    /// <summary>
    /// The game time this kerbal last took the rule, for a rule the profile runs once
    /// every so often, such as a meal: the next is one interval of the rule after it.
    /// <c>null</c> for a rule that runs all the time, and when the rule's interval, the
    /// kerbal's time since the last, or the game time could not be read.
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? LastTakenUt { get; set; }
}

/// <summary>Per-kerbal survival state (dose is the rule named "radiation").</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.crew", isArray: true)]
public class KerbalismCrewEntry
{
    [SitrepEntryKey]
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    [SitrepUnit(Units.Text)]
    public string? Trait { get; set; }
    /// <summary>The kerbal's experience level, whole (<c>ProtoCrewMember.experienceLevel</c>), which divides the gain of a rule that ends in a breakdown. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Count)]
    public int? ExperienceLevel { get; set; }
    public List<KerbalismCrewRule>? Rules { get; set; }
    /// <summary>
    /// The UT at which the soonest fatal rule kills this kerbal, derived in two
    /// stages:
    /// how long the rule's input resource lasts at its current net rate, since a
    /// rule only degenerates once its input is gone, then how long the
    /// accumulator takes to climb from where it is to the fatal threshold.
    ///
    /// <para>Computed mod-side because stage one needs resource amounts, which
    /// only <c>vessel.resources</c> carries and only for the active craft: a
    /// client holding a background craft's crew channel has the degeneration
    /// rate and no way to know when degeneration starts. Breakdown rules
    /// (stress) are excluded, because Kerbalism resets their accumulator at the
    /// threshold rather than killing anyone.</para>
    ///
    /// <para>Null means not derivable, and is deliberately not a large number: a
    /// craft whose deadline cannot be computed and a craft with years of
    /// supplies must not render the same, and a sentinel is indistinguishable
    /// from a real answer to anything doing arithmetic on it. Null is also the
    /// answer when nothing is closing in at all, a craft in balance on its
    /// consumables has no deadline rather than an enormous one.</para>
    ///
    /// <para><b>An instant, not a remaining duration, and that is the whole
    /// reason for the name.</b> The deadline is derived from a reading taken at
    /// <see cref="AsOfUt"/>, which for a background craft can be N ticks behind
    /// the read time, so a "seconds remaining" figure is only true measured from
    /// that stamp and a consumer rendering it raw is off by however long ago the
    /// stamp was. That is the same defect as an absolute UT reaching a countdown,
    /// and it had the same cause: <c>"s"</c> said nothing about what the duration
    /// was measured from.</para>
    ///
    /// <para>Emitting <c>AsOfUt + remaining</c> instead loses nothing (the same
    /// information, and <see cref="AsOfUt"/> is still published beside it as
    /// provenance) and makes the arithmetic unskippable: the field is a
    /// <c>Value&lt;"ut"&gt;</c>, <c>&lt;Countdown&gt;</c> refuses one outright,
    /// and a consumer has to subtract the frame's view time. It is not restamped
    /// to now: nothing is advanced, the instant is exactly the one the
    /// stamped-at reading implied.</para>
    ///
    /// <para><b>Telling "nothing is closing in" from "this install cannot
    /// compute deadlines at all".</b> Both are null here, and they are not the
    /// same news: the second is a missing capability wearing the first's
    /// reassuring blank. The distinguishing fact is on <c>kerbalism.profile</c>,
    /// which carries the loaded profile's rules: if no rule has
    /// <c>degeneration &gt; 0</c> with <c>breakdown</c> false, no fatal rule
    /// exists and no deadline can ever be computed on this install, whatever the
    /// craft is doing. A profile that defines processes and no life-support rules
    /// is a real configuration, not a broken one (KerbalismModularScience is
    /// exactly that), so a consumer that means to show a deadline should read
    /// that list once and say "not modelled" rather than "stable".</para>
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? DeathClockUt { get; set; }

    /// <summary>
    /// The UT this kerbal's rule accumulators were last advanced at, which for
    /// a kerbal aboard a background craft can be well behind the read time: the
    /// accumulators move on their vessel's Kerbalism turn, and unloaded craft
    /// take those turns one per tick, in rotation. Same meaning and same
    /// null-is-ignorance rule as <see cref="KerbalismLifeSupport.AsOfUt"/>, on
    /// each entry rather than on the list because two kerbals can be on
    /// different craft with different turns.
    /// </summary>
    [SitrepUnit(Units.UniversalTime)]
    public double? RulesAsOfKerbalismUt { get; set; }
}

/// <summary>
/// The suit of a kerbal who is outside: their own supplies, the radiation at
/// their position and their survival rules. Useful for showing the operator what
/// a spacewalk has left in the suit while the vessel they stepped out of stays in
/// the vessel-wide channels. Used by the Ship Systems widget.
///
/// <para>Absent while no kerbal is on EVA, and absent when Kerbalism is not
/// installed or does not simulate the kerbal. Every member inside is null when
/// Kerbalism does not report it, never zero.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.eva")]
public class KerbalismEva
{
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }

    /// <summary>
    /// Amount, capacity and signed net rate of each profile resource the suit
    /// reports, keyed by KSP resource name. A resource the suit carries no tank
    /// for has no key.
    /// </summary>
    public Dictionary<string, KerbalismResource>? Resources { get; set; }

    [SitrepUnit(Units.RadPerSecond)]
    public double? RadiationRadPerSecond { get; set; }

    /// <summary>The kerbal's survival rules, one entry per rule Kerbalism tracks for them.</summary>
    public List<KerbalismEvaRule>? Rules { get; set; }
}

/// <summary>One survival rule of the kerbal outside: how far its accumulator has climbed toward the fatal threshold.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KerbalismEvaRule
{
    [SitrepEntryKey]
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }
    [SitrepUnit(Units.ResourceUnits)]
    public double? Problem { get; set; }
    [SitrepUnit(Units.ResourceUnits)]
    public double? FatalThreshold { get; set; }
}

/// <summary>
/// Kerbalism feature toggles (auto-detected from the loaded profile). Drives the
/// per-domain "unmodeled vs healthy" gate, under RO, <c>Reliability</c> is false.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.features")]
public class KerbalismFeatures
{
    [SitrepUnit(Units.Flag)]
    public bool? Reliability { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Radiation { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? SpaceWeather { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Shielding { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? LivingSpace { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Comfort { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Poisoning { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Pressure { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Habitat { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Supplies { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Science { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Automation { get; set; }
    [SitrepUnit(Units.Flag)]
    public bool? Deploy { get; set; }
}

/// <summary>
/// What Kerbalism reports about the craft's transmission to the command centre:
/// the rate it can send at, who it is sending to, and the science it has sent in
/// total. Published on <c>kerbalism.transmission</c>, and not for an EVA kerbal,
/// whose suit has no transmitter to report on.
///
/// <para>A figure Kerbalism does not report stays null and rides as null: an
/// unread total is not a total of zero, and a craft with no link has no rate.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kerbalism.transmission")]
public class KerbalismTransmission
{
    /// <summary>
    /// The data rate Kerbalism gives the craft's link to the command centre:
    /// the antenna's base rate scaled by the link's signal strength, never
    /// below Kerbalism's minimum data rate setting. Null while the craft has no
    /// link, and when the link is through a relay whose own rate cannot be read.
    /// </summary>
    [SitrepUnit(Units.BitsPerSecond)]
    public double? DataRate { get; set; }

    /// <summary>
    /// What the first hop of the craft's link ends at, as Kerbalism names it
    /// ("DSN: KSC" for the command centre, a relay's name otherwise). Null while
    /// the craft has no link.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Target { get; set; }

    /// <summary>
    /// The science points this craft has transmitted since launch, the total
    /// Kerbalism's own telemetry page prints as "total science transmitted".
    /// </summary>
    [SitrepUnit(Units.Science)]
    public double? ScienceTransmitted { get; set; }
    /// <summary>
    /// The charge a second the craft's antennas draw while they send
    /// (<c>Connection.ec</c>, already scaled by <c>TransmitterActiveEcFactor</c>), the figure the cost of
    /// sending data is measured against. <c>null</c> when it could not be read, which is not 0.
    /// </summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? EcActive { get; set; }
    /// <summary>The charge a second the antennas draw whether or not anything is sent (<c>Connection.ec_idle</c>), billed every step. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? EcIdle { get; set; }
    /// <summary>Whether the craft's link to the command centre is up. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Linked { get; set; }
    /// <summary>Whether the craft's data transmission device is on: nothing is sent while it is off. <c>null</c> when it could not be read.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? DeviceTransmit { get; set; }
    /// <summary>
    /// The data on the craft's drives flagged to be sent: each file's size where its drive's send
    /// flag, or the save's <c>TransmitScience</c> where it has none, says send. While it is above 0 and the link is up the
    /// craft pays the cost of sending. <c>null</c> where the craft has no drive or a drive or file could not be read, which is not 0.
    /// </summary>
    [SitrepUnit(GonogoKerbalismUplink.Contract.Units.Megabytes)]
    public double? FlaggedData { get; set; }
}
