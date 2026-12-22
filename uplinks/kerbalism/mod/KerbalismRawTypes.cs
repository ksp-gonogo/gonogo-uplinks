using System.Collections.Generic;
// The payload shapes moved out of core into this Uplink's own contract slice,
// which declares them in `GonogoKerbalismUplink` rather than `Sitrep.Contract`.
using GonogoKerbalismUplink;
using Sitrep.Contract;

namespace Gonogo.KerbalismUplink
{
    // Plain cross-thread / cross-layer data carriers produced by KerbalismReflection
    // (the KSP-referencing shell) and consumed by KerbalismCapture (the pure mappers).
    // KSP-FREE by design so the headless Tests project can compile the mappers + these
    // together without any KSP/Unity/Kerbalism reference (same split as RA's
    // RaLinkBudget/RaLinkDown vs RaReflection).

    public sealed class KerbalRulesRaw
    {
        public string Name = "";
        public string Trait = "";
        public Dictionary<string, double> Rules = new();   // rule name -> accumulator value

        /// <summary>
        /// Rule name -> the seconds of game time since this kerbal last took the
        /// rule, from Kerbalism's own <c>RuleData.time_since</c>. An entry missing
        /// means the read failed, which is not 0: 0 is the answer for a kerbal
        /// who took the rule this very update.
        /// </summary>
        public Dictionary<string, double> RuleSecondsSinceTaken = new();

        /// <summary>
        /// Rule name -> this kerbal's own degeneration multiplier, read from
        /// Kerbalism's own <c>Rule.Variance</c> rather than recomputed. Only
        /// filled for rules that have a variance (most have none, where the
        /// factor is exactly 1 and asking would be waste), and an entry missing
        /// for a rule that has one means the read failed, which
        /// <see cref="KerbalismDeathClock"/> treats as not knowing rather than
        /// as 1.
        /// </summary>
        public Dictionary<string, double> RuleVarianceFactors = new();

        /// <summary>
        /// Rule name -> this kerbal's own consumption multiplier from Kerbalism's
        /// <c>Rule.Variance</c> with the rule's individuality, filled like
        /// <see cref="RuleVarianceFactors"/> for the rules that have one: an
        /// entry missing for a rule that has individuality means the read
        /// failed.
        /// </summary>
        public Dictionary<string, double> RuleIndividualityFactors = new();

        /// <summary>
        /// Rule name -> what was not found when this kerbal's factors for it were
        /// read (the rule, the kerbal's rule data, or the game's method), so a
        /// missing factor says why. Absent for a rule whose factors were read.
        /// </summary>
        public Dictionary<string, string> RuleFactorReasons = new();

        /// <summary>The kerbal's experience level (<c>ProtoCrewMember.experienceLevel</c>), whole. Null when it could not be read.</summary>
        public int? ExperienceLevel;
    }

    /// <summary>
    /// What Kerbalism's per-vessel data says about the craft's transmission,
    /// each figure null when it could not be read: an unread total is not zero.
    /// </summary>
    public sealed class TransmissionRaw
    {
        /// <summary>Bits per second, converted from Kerbalism's megabytes per second. Null with no link or no readable rate, never zero.</summary>
        public double? DataRateBitsPerSecond;
        /// <summary>Null with no link or an empty name.</summary>
        public string? Target;
        public double? ScienceTransmitted;
        /// <summary>The charge a second the antennas draw while sending (<c>Connection.ec</c>, already scaled by the settings' active factor). Null when unread, which is not 0.</summary>
        public double? EcActive;
        /// <summary>The charge a second the antennas draw whether or not anything is sent (<c>Connection.ec_idle</c>). Null when unread.</summary>
        public double? EcIdle;
        /// <summary>Whether the craft's link is up (<c>Connection.linked</c>). Null when unread.</summary>
        public bool? Linked;
        /// <summary>Whether the craft's data transmission device is on (<c>VesselData.deviceTransmit</c>). Null when unread.</summary>
        public bool? DeviceTransmit;
        /// <summary>The data on the craft's drives flagged to be sent, in Mit: the sum of each file's size where the drive's send flag, or the save's setting where it has none, says send. Null when a drive or a file could not be read, or the craft has no drive.</summary>
        public double? FlaggedDataMits;
    }

    /// <summary>The comfort a craft's parts give its crew, read the way Kerbalism's own planner reads it (<c>Comforts(List&lt;Part&gt;, ...)</c>).</summary>
    public sealed class ComfortRaw
    {
        /// <summary>The <c>bonus</c> of each enabled <c>Comfort</c> module on the craft: firm-ground, not-alone, call-home, exercise, panorama or plants.</summary>
        public List<string> Bonuses = new();
        /// <summary>Whether an enabled <c>GravityRing</c> is deployed, which gives a firm floor.</summary>
        public bool GravityRingDeployed;
        /// <summary>Whether the craft has an antenna, as Kerbalism's planner decides it: an enabled <c>ModuleRTAntenna</c>, or a <c>ModuleDataTransmitter</c> that is not internal when CommNet is on (any, when it is off).</summary>
        public bool HasComms;
    }

    /// <summary>What the craft's antennas cost: the stock antennas summed the way Kerbalism's CommNet handler sums them, before the settings' two factors, and the RealAntennas antennas as RealAntennas' own handler bills them.</summary>
    public sealed class AntennaRaw
    {
        /// <summary>The charge a second the non-internal antennas draw while sending: the sum of <c>DataResourceCost x DataRate</c>.</summary>
        public double SendingDraw;
        /// <summary>The same sum over the internal antennas, which only idle.</summary>
        public double InternalDraw;
        /// <summary>The charge a second every enabled RealAntennas antenna draws while idle, summed. Null when the craft carries no RealAntennas antenna.</summary>
        public double? RealAntennasIdleDraw;
        /// <summary>The least charge a second one enabled RealAntennas antenna adds while sending, across the craft's antennas. Null when none is enabled.</summary>
        public double? RealAntennasSendingLeast;
        /// <summary>The most charge a second one enabled RealAntennas antenna adds while sending, across the craft's antennas. Null when none is enabled.</summary>
        public double? RealAntennasSendingMost;
        /// <summary>Null when every antenna was read, and otherwise what was not, naming the member that could not be read.</summary>
        public string? NotRead;
    }

    public struct RuleConstants
    {
        public double DegenPerSec;      // Profile.rules[].degeneration
        public double FatalThreshold;   // Profile.rules[].fatal_threshold
        /// <summary>Profile.rules[].variance. Null when unread, which is not 0: 0 is the answer for a rule whose kerbals all gain alike.</summary>
        public double? Variance;
        /// <summary>Profile.rules[].individuality. Null when unread, which is not 0.</summary>
        public double? Individuality;
        /// <summary>Profile.rules[].breakdown. Null when unread, which is not false: a breakdown rule's gain is divided by the kerbal's experience resistance.</summary>
        public bool? Breakdown;
        /// <summary>Profile.rules[].interval, in seconds. Null when unread, which is not 0: 0 is the answer for a rule that runs all the time.</summary>
        public double? Interval;
    }

    /// <summary>A Kerbalism experiment on a craft in the editor.</summary>
    public sealed class EditorExperimentRaw
    {
        public int? Ordinal;
        public string? Title;
        public double? EcRate;
        public string? State;
        public List<KeyValuePair<string, string>>? Actions;
        public List<string>? Situations;
        public List<string>? Bodies;
        public List<(string Name, double? Value, string? Text)>? Requirements;
        public double? DataSize, FullResultSeconds;
        public bool? IsSample;
        public List<ExperimentSubjectRaw>? Subjects;
    }

    /// <summary>One science subject of an editor experiment: a body and a situation, and either the science left in it or, for a subject split by biome, one row per biome.</summary>
    public sealed class ExperimentSubjectRaw
    {
        public string Body = "";
        public string Situation = "";
        public bool? BiomeSplit;
        public double? Remaining, Max;

        /// <summary><c>map</c> or <c>virtual</c> for a subject split by biome.</summary>
        public string? BiomeKind;

        public List<(string Biome, double? Remaining, double? Max)>? Biomes;
    }

    /// <summary>Kerbalism's measure of a craft for its temperature in flight: its areas toward the star and the body (now and averaged over an orbit), its surface and its emissivity.</summary>
    public sealed class VesselThermalRaw
    {
        public double SolarCrossSection, BodyCrossSection, SurfaceArea, Emissivity;
        public double? BodyCrossSectionOrbitAverage;

        /// <summary>The absorbing area the craft shows over every direction, as this Uplink measures it; null when it could not be measured.</summary>
        public double? CrossSectionLeast, CrossSectionMost, CrossSectionMean;
    }

    /// <summary>One Kerbalism <c>Habitat</c> module on a craft: whether it can hold air pressure (<c>!Habitat.nonPressurizable</c>). Null when unread.</summary>
    public sealed class EditorHabitatRaw
    {
        public bool? Pressurizable;
    }

    /// <summary>The craft's drives in the editor: their summed file and sample space, and whether any is unlimited.</summary>
    public sealed class EditorDrivesRaw
    {
        public double? FileCapacity, SampleCapacity;
        public bool? FileUnlimited, SampleUnlimited;
    }

    /// <summary>A Kerbalism part module on a craft in the editor that draws charge at a set rate while on.</summary>
    public sealed class EditorDeviceRaw
    {
        public string Module = "";
        public string? Device;
        public int? Ordinal;
        public string? Title;
        public double? EcRate;
        public bool? Running;
        public string? ActionLabel;
        public int? HarvestType;
        public double? MinPressure;
        public bool? Deployed;
        public string? DeployDevice;
        public int? DeployOrdinal;
        public List<KeyValuePair<string, string>>? DeployActions;
        public bool? ResearcherAboard;
        /// <summary>For a KerbalismScansat: the megabytes its experiment holds for a whole body (<c>ExperimentInfo.DataSize</c>). Null when unread.</summary>
        public double? ScanDataSize;
        /// <summary>For a KerbalismScansat: SCANsat's bit for the scan type it reads coverage by (<c>SCANsat.ScienceSensorType</c> of its experiment, else its own <c>sensorType</c>). Null when unread.</summary>
        public int? ScanType;
    }

    /// <summary>One entry of Kerbalism's <c>ResourceBrokers</c> list: the broker's info triple and the rate it moved.</summary>
    public sealed class BrokerRateRaw
    {
        public string Id = "";
        public string Category = "";
        public string Title = "";
        public double Rate;
    }

    public sealed class ProcessRaw
    {
        public string Resource = "";
        public string Title = "";
        /// <summary>Null when the field could not be read. Not zero: a capacity of zero scales every rate in the matched process to nothing, which reads as a fitted-and-idle plant rather than an unread one.</summary>
        public double? Capacity;
        /// <summary>Null when neither <c>running</c> nor <c>toggle</c> could be read.</summary>
        public bool? Running;
        /// <summary>Null when the field could not be read. False is "intact", which is the reassuring half of this pair.</summary>
        public bool? Broken;
        /// <summary>Host part's KSP flightID. 0 when the part could not be read.</summary>
        public double FlightId;
        /// <summary>ProcessController.valve_i: which dump-valve combination is active. Null when unread; 0 is the first combination, not an absence.</summary>
        public int? ValveIndex;
        /// <summary>The start/stop action's label in the part's menu. Null when the controller has no active action or it could not be read.</summary>
        public string? ActionLabel;
        /// <summary>The module's class name, and which module of that class on the part it is.</summary>
        public string Module = "";
        public int? Ordinal;
        /// <summary>
        /// Live Modifiers.Evaluate product over the matched profile Process's
        /// modifiers minus the capacity join token (this.Resource). Filled by
        /// KerbalismUplink.CaptureOnMain after joining against Profile().Processes
        /// (KerbalismReflection.Processes itself has no profile in scope). Null
        /// until then / when the join or the reflection call failed.
        /// </summary>
        public double? EnvModifier;
    }

    /// <summary>
    /// One Kerbalism <c>Harvester</c> module: the drill half of ISRU, which has no
    /// overlap at all with <see cref="ProcessRaw"/> (Kerbalism models extraction and
    /// conversion with two unrelated modules, the same split stock draws).
    /// </summary>
    public sealed class HarvesterRaw
    {
        /// <summary>Host part's KSP flightID. 0 when the part could not be read.</summary>
        public double FlightId;
        public string Resource = "";
        /// <summary>Null when the field could not be read: a drill nobody could ask is not a stowed one.</summary>
        public bool? Deployed;
        /// <summary>Null when the field could not be read. Gates <c>Rate</c>, so false here publishes a confident zero extraction.</summary>
        public bool? Running;
        /// <summary>The live blocking-reason string. Empty when nothing is wrong, which is the normal case.</summary>
        public string Issue = "";
        /// <summary>0-3 are the stock-equivalent harvest situations, 4 is asteroid/comet. Null when unread; 0 is surface, not an absence.</summary>
        public int? Type;
        /// <summary>Static config rate, calibrated against <see cref="AbundanceRate"/>. Not what is actually being extracted.</summary>
        public double Rate;
        /// <summary>The abundance level <see cref="Rate"/> is calibrated against.</summary>
        public double AbundanceRate;
        /// <summary>EC drawn per second, independent of abundance. Null when unread: zero reads as a drill that costs nothing to leave running, which is the case the field exists to expose.</summary>
        public double? EcRate;
        /// <summary>Live sampled abundance at the drill's position, 0..1. Null when unreadable.</summary>
        public double? Abundance;
        /// <summary>Rate after the abundance and crew adjustments: what is actually being extracted.</summary>
        public double? AdjustedRate;
        /// <summary>Asteroid/comet mining only: remaining rock mass. Null for every other harvest type.</summary>
        public double? SourceMassRemaining;
        /// <summary>Asteroid/comet mining only: the depletion threshold below which the source is exhausted.</summary>
        public double? SourceMassThreshold;
    }

    // ── Profile (static config) ──────────────────────────────────────────────
    // Kerbalism's own Profile.rules / .processes / .supplies, read once at load.
    // KSP-free like everything else here so the headless Tests project can
    // compile the mappers against captured fixtures.

    public sealed class RuleDefRaw
    {
        public string Name = "";
        public string? Title;
        /// <summary>The resource the rule consumes: empty for a rule with none (stress, radiation), and null when the field could not be read, which is not empty.</summary>
        public string? Input;
        public string Output = "";
        public double Rate;
        /// <summary>Seconds. The rule fires once per interval; 0 means continuous.</summary>
        public double Interval;
        public double Degeneration;
        public double FatalThreshold;
        /// <summary>
        /// Whether reaching fatal triggers a recoverable breakdown instead of
        /// killing. Null when the flag went unread, which is not false: false is
        /// what <c>KerbalismDeathClock</c> and the client's "no fatal rule
        /// exists on this install" test both read as "this rule kills".
        /// </summary>
        public bool? Breakdown;

        /// <summary>
        /// Per-kerbal randomisation of the degeneration rate, +/- this fraction
        /// (<c>Rule.variance</c>, 0 on most rules). Non-zero means no single
        /// number is the deadline for a crew, each kerbal has their own.
        /// </summary>
        public double Variance;
        /// <summary>The accumulator level of the warning message (<c>Rule.warning_threshold</c>). Null when unread, which is not 0.</summary>
        public double? WarningThreshold;
        /// <summary>The accumulator level of the danger message (<c>Rule.danger_threshold</c>). Null when unread, which is not 0.</summary>
        public double? DangerThreshold;
        /// <summary>Per-kerbal variation of the rule's consumption rate, +/- this fraction (<c>Rule.individuality</c>). Null when unread.</summary>
        public double? Individuality;
        /// <summary>Whether the accumulator is a lifetime dose that does not recover (<c>Rule.lifetime</c>). Null when unread, which is not false.</summary>
        public bool? Lifetime;
        /// <summary>Output made per unit of input, as Kerbalism resolved it from the rule or the two resources' densities. Null when unread, which is not 0.</summary>
        public double? Ratio;
        public List<string> Modifiers = new();
    }

    public sealed class ProcessDefRaw
    {
        public string Name = "";
        public string? Title;
        public Dictionary<string, double> Inputs = new();
        public Dictionary<string, double> Outputs = new();
        /// <summary>Contains the pseudo-resource that joins to ProcessRaw.Resource.</summary>
        public List<string> Modifiers = new();
        public List<string> DumpValves = new();
        /// <summary>True when every output of the process is thrown overboard.</summary>
        public bool DumpAlways;
    }

    public sealed class SupplyDefRaw
    {
        public string Resource = "";
        public double LowThreshold;
    }

    /// <summary>One KSP resource definition, for the resources the profile touches.</summary>
    public sealed class ResourceDefRaw
    {
        public string Name = "";
        public string DisplayName = "";
        public string FlowMode = "";
        /// <summary><c>(int)ResourceDefinition.resourceFlowMode</c>: what the
        /// client's pooled verdict reads. <c>FlowMode</c> beside it is the
        /// display label. Nullable so "not read" stays distinct from
        /// <c>NO_FLOW</c>, which is ordinal 0.</summary>
        public int? FlowModeOrdinal;
        public double Density;
    }

    public sealed class ProfileRaw
    {
        public string Name = "";
        public List<RuleDefRaw> Rules = new();
        public List<ProcessDefRaw> Processes = new();
        public List<SupplyDefRaw> Supplies = new();
        /// <summary>Keyed by resource name. Only the resources the profile mentions.</summary>
        public Dictionary<string, ResourceDefRaw> Resources = new();
        /// <summary>The thermal surroundings figures, null when the game could not be asked.</summary>
        public EnvironmentRaw? Environment;
    }

    /// <summary>Kerbalism's surroundings figures for the climate rule, as read from the game.</summary>
    public sealed class EnvironmentRaw
    {
        public double? SurvivalTemperature, SurvivalRange, PoisoningThreshold, PoisoningFactor, StarFlux, StarFluxDistance, BackgroundFlux, StefanBoltzmann;
        /// <summary>Whether the save's difficulty has stress breakdowns on (<c>PreferencesComfort.stressBreakdowns</c>). Null when it could not be read, which is not off.</summary>
        public bool? StressBreakdowns;
        /// <summary>The save's breakdown rate setting (<c>PreferencesComfort.stressBreakdownRate</c>). Null when it could not be read.</summary>
        public double? StressBreakdownRate;
        /// <summary>The save's experience resistance to stress, per level (<c>PreferencesComfort.stressExperienceBonus</c>): a breakdown rule's gain is divided by one plus the kerbal's level times it. Null when it could not be read, which is not 0.</summary>
        public double? StressExperienceBonus;
        /// <summary>What the antennas' sending draw is multiplied by (<c>Settings.TransmitterActiveEcFactor</c>). Null when unread.</summary>
        public double? TransmitterActiveEcFactor;
        /// <summary>What the antennas' idle draw is multiplied by (<c>Settings.TransmitterPassiveEcFactor</c>). Null when unread.</summary>
        public double? TransmitterPassiveEcFactor;
        /// <summary>Whether a file with no send flag of its own is sent (<c>PreferencesScience.transmitScience</c>). Null when unread, which is not false.</summary>
        public bool? TransmitScience;
        /// <summary>The save's ideal living space per kerbal in cubic metres (<c>PreferencesComfort.livingSpace</c>). Null when it could not be read.</summary>
        public double? ComfortLivingSpace;
        /// <summary>The comfort each factor adds, from the save (<c>PreferencesComfort.firmGround</c>, <c>notAlone</c>, <c>callHome</c>, <c>exercise</c>, <c>panorama</c>, <c>plants</c>). Each null when it could not be read.</summary>
        public double? ComfortFirmGround, ComfortNotAlone, ComfortCallHome, ComfortExercise, ComfortPanorama, ComfortPlants;
        /// <summary>What a rule under the <c>pressure</c> modifier is multiplied by on a craft that is not pressurised (<c>Settings.PressureFactor</c>). Null when it could not be read.</summary>
        public double? PressureFactor;
        public string? HomeBody;
        public Dictionary<string, BodyThermalRaw> Bodies = new();
    }

    /// <summary>One body's thermal figures.</summary>
    public sealed class BodyThermalRaw
    {
        public double? Albedo, AtmosphereDepth, BodyFlux, SurfaceTemperature, FlyingAltitudeThreshold, SpaceAltitudeThreshold;
        public bool? Ocean;
        /// <summary>The body's air temperature and density curves sampled from the ground to the top of its air, as <c>GetTemperature</c> and <c>GetDensity</c> give them.</summary>
        public List<double> AirAltitudes = new();
        public List<double> AirTemperatures = new();
        public List<double> AirDensities = new();
    }

    // ── Solar vantage / storms (star-agnostic) ───────────────────────────────
    // KSP-free by design (Vector3d components carried as plain doubles, not the
    // UnityEngine type), same split as everything else in this file.

    /// <summary>One VesselData.EnvSunsInfo entry: this vessel's vantage on one star.</summary>
    public sealed class StarInfoRaw
    {
        /// <summary>Star body name (Sim.SunData.body.bodyName).</summary>
        public string Star = "";
        /// <summary>Normalized vessel-to-sun direction components (VesselData.SunInfo.Direction).</summary>
        public double DirX, DirY, DirZ;
        /// <summary>
        /// Vessel-to-sun-surface distance, metres (VesselData.SunInfo.Distance).
        /// Null when the member could not be read, and it rides to the wire as
        /// null: the star card draws it through <c>&lt;Unit&gt;</c>, which has an
        /// absence placeholder, and a substituted zero read as a craft sitting
        /// on the star's surface.
        /// </summary>
        public double? Distance;
    }

    /// <summary>
    /// One CME slot for one star: the shared per-body slot, or the vessel's own
    /// private slot when it has no body SOI (TargetKind says which).
    /// StormTime/StormDuration/Dist are only meaningful when StormState != 0;
    /// KerbalismReflection.Solar only fills them in that case, matching the
    /// contract's fair-vs-cheating rule. Target/TargetName always carry: they
    /// describe which slot was read, not the storm's state.
    /// </summary>
    public sealed class StormEntryRaw
    {
        public string Star = "";
        /// <summary>StormData.storm_state: 0 none, 1 inbound, 2 in progress. Null when the field could not be read: 0 is a positive all-clear, and a card built from it disappears from the tracker without saying why.</summary>
        public int? StormState;
        public double? StormTime;
        public double? StormDuration;
        public double? Dist;
        /// <summary>Which slot this came from: the body's shared one, or the vessel's own.</summary>
        public KerbalismStormTargetKind TargetKind = KerbalismStormTargetKind.Body;
        /// <summary>Body name or vessel name, matching TargetKind.</summary>
        public string TargetName = "";
    }

    /// <summary>One switchable device as Kerbalism's computer lists it.</summary>
    public sealed class DeviceRaw
    {
        public string Id = "";
        public string Name = "";
        public string PartName = "";

        /// <summary>Kerbalism's status text with its colour tags removed.</summary>
        public string? Status;

        /// <summary>Whether the device is switched on, or null when it is neither on nor off.</summary>
        public bool? On;
    }

    /// <summary>One event script and the number of devices it sets.</summary>
    public sealed class ScriptRaw
    {
        public string Type = "";
        public int DeviceCount;

        /// <summary>What the script sets each device to, by device id.</summary>
        public List<ScriptStateRaw> States = new();
    }

    /// <summary>One device an event script sets, and the state it sets it to.</summary>
    public sealed class ScriptStateRaw
    {
        public string DeviceId = "";
        public bool On;
    }

    /// <summary>One entry of Kerbalism's message log.</summary>
    public sealed class LogEntryRaw
    {
        public string? Level;
        public string Message = "";
    }

    /// <summary>
    /// What <c>KerbalismReflection.Diagnostics</c> read. Devices and Scripts are
    /// null for a craft that is not loaded, where Kerbalism builds no device list,
    /// so an unloaded craft is never reported as having none.
    /// </summary>
    public sealed class DiagnosticsRaw
    {
        public List<DeviceRaw>? Devices;
        public List<ScriptRaw>? Scripts;
        public List<LogEntryRaw>? Log;
    }

    /// <summary>KerbalismReflection.Solar's return bundle: every star's vantage + every affected storm slot, for one vessel.</summary>
    public sealed class SolarRaw
    {
        public List<StarInfoRaw> Stars = new();
        public List<StormEntryRaw> Storms = new();

        /// <summary>
        /// <c>VesselData.SolarPanelsAverageExposure</c>, 0..1. Null when Kerbalism
        /// has none yet: it is negative until a loaded vessel's panels have been
        /// averaged, and a negative exposure is "not measured", never a dark panel.
        /// </summary>
        public double? PanelExposure;
    }

    /// <summary>
    /// The KERBALISM.PreferencesReliability difficulty settings that decide whether
    /// the reliability model is doing anything at all. Nullable per field: a value
    /// that could not be read is null, never a default, because
    /// <c>mtbfFailures = false</c> and <c>mtbfFailures</c> unreadable want opposite
    /// renders, one says "off" and the other says "cannot tell".
    /// </summary>
    /// <summary>What an attempted repair did, before it is mapped to the wire shape.</summary>
    public sealed class RepairAttemptRaw
    {
        public bool Repaired;
        public RefusalCode? Refusal;
        public int KitsUsed;
        public string? KitsFrom;
    }

    public sealed class ReliabilityPreferencesRaw
    {
        public bool? MtbfFailures;
        public bool? Highlights;
        public double? CriticalChance;
        public double? SafeModeChance;
        public bool? RequireRepairKits;
        public bool? IncentiveRedundancy;
    }

    /// <summary>
    /// One main-thread reliability capture for a vessel. Carries the UT it was
    /// taken at because the service budget is a clock difference
    /// (<c>ut - lastInspection</c>) and the Courier-thread mapper must not reach
    /// back into Planetarium to find out when "now" was.
    /// </summary>
    public sealed class ReliabilityRaw
    {
        public double Ut;
        public List<ReliabilityPartRaw> Parts = new();
    }

    /// <summary>
    /// One <c>KERBALISM.ReliabilityInfo</c> entry, joined to the underlying
    /// <c>KERBALISM.Reliability</c> PartModule for the two fields the projection
    /// does not expose. Every added field is nullable: a value that could not be
    /// read is null, never a default, because "no service clock" and "service due
    /// now" want opposite renders.
    /// </summary>
    public sealed class ReliabilityPartRaw
    {
        public string PartId = "";
        public string Title = "";
        /// <summary>ReliabilityInfo.group, which is the part's REDUNDANCY-SET name (module.redundancy), not a category. Empty on most parts.</summary>
        public string Group = "";
        /// <summary>Null when the field could not be read, which is the "unknown" condition rather than a healthy part.</summary>
        public bool? Broken;
        /// <summary>Null when the field could not be read. Also decides the repair kit count, so false understates a critical failure's cost.</summary>
        public bool? Critical;
        /// <summary>ReliabilityInfo.mtbf, already EffectiveMTBF(quality, mtbf). Seconds, despite every previous field name that carried it.</summary>
        public double? MtbfSeconds;
        /// <summary>NeedsMaintenance(): Kerbalism's NEEDS-SERVICE state, which is preventive and distinct from its needs-repair (broken and not critical). Null when the call could not be made.</summary>
        public bool? NeedsService;
        /// <summary>KSPField last_inspection on the Reliability module: a UT. Null when the module could not be paired to this entry.</summary>
        public double? LastInspection;
        /// <summary>KSPField quality: an editor build choice (a bool), scaling effective MTBF by Settings.QualityScale. Null when unpaired.</summary>
        public bool? Quality;
        public string? RepairTrait;
        public int? RepairLevel;
    }

    // ── science (the elected "science" capability's Kerbalism provider) ───────
    // One capture per tick on the MAIN thread (KerbalismReflection.Science), mapped
    // off it on the Courier thread by KerbalismScienceMap. Nothing here holds a live
    // KSP/Kerbalism reference, which is what makes that hand-off legal.

    /// <summary>KerbalismReflection.Science's return bundle for one vessel.</summary>
    public sealed class ScienceRaw
    {
        /// <summary>True when the Kerbalism assembly is loaded and the science feature is on. False makes the whole capture a no-op.</summary>
        public bool Modeled;
        public List<ScienceExperimentRaw> Experiments = new();
        /// <summary>The experiment modules the part's configuration has switched off, which <see cref="Experiments"/> leaves out: part id and experiment id of each.</summary>
        public List<KeyValuePair<string, string>> SwitchedOff = new();
        public List<ScienceStoredRaw> Stored = new();
        public List<ScienceLabRaw> Labs = new();
        public List<ScienceSensorRaw> Sensors = new();
        public List<ScienceScannerRaw> Scanners = new();
    }

    /// <summary>
    /// One Kerbalism <c>KerbalismScansat</c> PartModule: a SCANsat map scanner that
    /// Kerbalism has taken over. Its config patch deletes the part's
    /// <c>SCANexperiment</c> module outright, so with both mods installed this is
    /// the only module that still describes the scanner, and without this capture
    /// the part appears in no instrument list at all.
    /// </summary>
    public sealed class ScienceScannerRaw
    {
        public string PartId = "";
        public string PartName = "";
        /// <summary>The R&amp;D experiment id (SCANsatAltimetryHiRes, SCANsatBiomeAnomaly, ...), copied off the deleted SCANexperiment by Kerbalism's patch.</summary>
        public string ExperimentId = "";
        /// <summary>Kerbalism's free-text reason nothing is being produced; empty when nothing is wrong.</summary>
        public string Issue = "";
        /// <summary>Whether SCANsat is sweeping. Null on the older module, which keeps no such flag (see KerbalismReflection.ScannerOf).</summary>
        public bool? Scanning;
        /// <summary>Whether Kerbalism cut the scanner for want of EC, as opposed to an operator stopping it. Null when the build records no cut-out at all.</summary>
        public bool? PowerDisabled;
        /// <summary>Coverage of the current body for this sensor type, 0..100.</summary>
        public double? BodyCoveragePercent;
        /// <summary>The EC draw Kerbalism bills for the scanner, from the part's patched ec_rate.</summary>
        public double? EcRate;
    }

    /// <summary>One Kerbalism <c>Experiment</c> PartModule: the instrument, running or not, data or not.</summary>
    public sealed class ScienceExperimentRaw
    {
        public string PartId = "";
        public string PartName = "";
        public string ExperimentId = "";
        public string Title = "";
        /// <summary>Kerbalism's own free-text reason production is blocked; empty when nothing is wrong.</summary>
        public string Issue = "";
        /// <summary>Stopped | Running | Forced | Broken (the simulated state).</summary>
        public string RunningState = "";
        /// <summary>Stopped | Running | Forced | Waiting | Issue | Broken (the derived display state).</summary>
        public string ExpStatus = "";
        public double? DataRate;
        public double? ProdFactor;
        public double? RemainingSampleMass;
        /// <summary>Whether Kerbalism has a science subject for the vessel's current situation. False reads as "no science defined here"; null when the module could not be read.</summary>
        public bool? SubjectKnown;
        /// <summary>Fraction of the current subject's science already collected, 0..1, from Kerbalism's <c>PercentCollectedTotal</c>. Null with no subject.</summary>
        public double? ProgressFraction;
        /// <summary>Science still collectable from the current subject (<c>ScienceRemainingToCollect</c>). 0 is what makes Kerbalism call a switched-on experiment Waiting.</summary>
        public double? ScienceRemainingToCollect;
        /// <summary>Seconds a run needs to collect the rest of the subject at the current production factor, as Kerbalism's own countdown computes it.</summary>
        public double? SecondsToComplete;
        /// <summary>Science per megabyte of the current subject (<c>SciencePerMB</c>). Null with no subject or an unreadable one.</summary>
        public double? SciencePerMB;
        /// <summary>The current subject's stock-format id. Null with no subject.</summary>
        public string? SubjectId;
        /// <summary>Science collected so far from the current subject: its maximum times <c>PercentCollectedTotal</c>. Null with no subject or no readable maximum.</summary>
        public double? Science;
        /// <summary>The most science the current subject can yield (<c>ScienceMaxValue</c>). Null with no subject or an unreadable one.</summary>
        public double? ScienceCap;
        /// <summary>Whether the module takes a finite sample at all (drives whether RemainingSampleMass means anything).</summary>
        public bool TakesSample;
    }

    /// <summary>
    /// One file or sample sitting on a Kerbalism drive, plus that drive's capacity:
    /// the stored-result row core's <c>science.experiments</c> is a list of. The
    /// drive figures are repeated per entry rather than hoisted, because the topic
    /// has no per-part storage payload to hang them on and an operator reads
    /// "this result, on this drive, this full".
    /// </summary>
    public sealed class ScienceStoredRaw
    {
        public string PartId = "";
        public string PartName = "";
        public string SubjectId = "";
        public string ExperimentId = "";
        public string Title = "";
        public string Situation = "";
        public string Biome = "";
        /// <summary>"file" or "sample".</summary>
        public string Kind = "";
        /// <summary>Null when the blob's size could not be read: a stored result of unknown size is not a zero-byte one.</summary>
        public double? SizeMB;
        public double? SampleMass;
        public bool? Analyze;
        public double? SciencePerMB;
        public double? ScienceMaxValue;
        public double? ScienceRemainingTotal;
        public double? PercentCollectedTotal;
        public double? ScienceCollectedInFlight;
        public int? TimesCompleted;
        public double? TransmitRate;
        /// <summary>Derived from <see cref="TransmitRate"/>, so null with it: "not transmitting" is a claim about a downlink nobody read.</summary>
        public bool? Transmitting;
        /// <summary>
        /// Whether Kerbalism has this file flagged for transmission
        /// (<c>Drive.GetFileSend</c>), independent of whether it is actively
        /// draining right now. Null for a sample, which has no send flag.
        /// </summary>
        public bool? SendFlagged;
        /// <summary>Null when the drive is unlimited (Kerbalism's -1 sentinel), never a negative number.</summary>
        public double? DriveCapacityMB;
        /// <summary>Sum over the drive's files. Null when any file's size could not be read, because a total that quietly omits a file understates how full the drive is.</summary>
        public double? DriveUsedMB;
        /// <summary>Null when sample slots are unlimited.</summary>
        public int? SampleSlotsTotal;
        public int SampleSlotsUsed;
    }

    /// <summary>One Kerbalism <c>Laboratory</c> PartModule.</summary>
    public sealed class ScienceLabRaw
    {
        public string PartId = "";
        public string PartName = "";
        public double? AnalysisRate;
        public double? EffectiveRate;
        /// <summary>The electric charge the lab draws while it analyses, in EC/s (<c>Laboratory.ec_rate</c>). Null when it could not be read.</summary>
        public double? EcRate;
        /// <summary>Whether the lab can clean experiments (<c>Laboratory.cleaner</c>). Null when it could not be read.</summary>
        public bool? Cleaner;
        /// <summary>The lab's researcher requirement as Kerbalism's own crew spec text (<c>Laboratory.researcher</c>), empty when the lab needs none. Null when it could not be read.</summary>
        public string? Researcher;
        /// <summary>Disabled | NO_EC | NO_STORAGE | NO_SAMPLE | NO_RESEARCHER | running. Empty when it could not be read.</summary>
        public string Status = "";
        /// <summary>Null when the field could not be read, which with an unreadable <see cref="Status"/> leaves "is it processing" unanswerable rather than answered no.</summary>
        public bool? Running;
    }

    /// <summary>One Kerbalism <c>Sensor</c> PartModule: pure live readout, no storage.</summary>
    public sealed class ScienceSensorRaw
    {
        public string PartId = "";
        public string PartName = "";
        public string Type = "";
        public string Readout = "";
        /// <summary>Null when the field could not be read. It defaulted to true, which claimed a sensor was live on the strength of a failed read.</summary>
        public bool? Active;
    }

    /// <summary>What a live attempt to switch a Kerbalism module on or off did.</summary>
    public enum RunSwitchOutcome
    {
        /// <summary>The part, module or Kerbalism type could not be found.</summary>
        NotFound,
        /// <summary>Kerbalism refuses to switch an experiment on a craft with no live control source.</summary>
        NotControllable,
        /// <summary>The module was left as it was, with no state change and no animation under way.</summary>
        NotSwitched,
        /// <summary>The module changed, or is changing: its animation is under way and will set the state when it ends.</summary>
        Switched,
        /// <summary>The module was already in the requested state and nothing was called.</summary>
        AlreadyThere,
        /// <summary>The module is there but this Kerbalism build cannot switch it; <see cref="RunSwitchRaw.Reason"/> says why.</summary>
        Unavailable,
    }

    /// <summary>The outcome of one live switch, and whether the module is switched on once it settles.</summary>
    public sealed class RunSwitchRaw
    {
        public RunSwitchOutcome Outcome;
        public bool Running;
        /// <summary>Why the switch was refused, for <see cref="RunSwitchOutcome.Unavailable"/>.</summary>
        public string? Reason;
    }
}
