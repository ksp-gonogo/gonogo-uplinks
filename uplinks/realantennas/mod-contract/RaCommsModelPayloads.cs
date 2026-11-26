#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink;

/// <summary>
/// One antenna as the link model reads it: every figure RealAntennas' link
/// computation takes of an antenna, and what the antenna is aimed at. An absent
/// figure is null and never zero. Used by <c>realantennas.commsModel</c>.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasModelAntenna
{
    /// <summary>The antenna's address within its node.</summary>
    [SitrepUnit(Units.Id)]
    public string Id { get; set; } = "";

    /// <summary>The dish's id in a contact plan, or null for an antenna the plan does not name: an omni or a station's.</summary>
    [SitrepUnit(Units.Id)]
    public string? DishId { get; set; }

    /// <summary>Whether the antenna can hold a target at all, so a dish with no target turns to whatever it is paired with.</summary>
    [SitrepUnit(Units.Flag)]
    public bool Steerable { get; set; }

    /// <summary>Beamwidth as RealAntennas holds it (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? BeamwidthDegrees { get; set; }

    /// <summary>Beamwidth in radians, for a node read before the degrees were kept.</summary>
    [SitrepUnit(Units.Radians)]
    public double? BeamwidthRadians { get; set; }

    /// <summary>RF band the antenna works on. Two antennas in different bands never pair.</summary>
    [SitrepUnit(Units.Text)]
    public string? Band { get; set; }

    /// <summary>Transmit power (dBm).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? TxPowerDbm { get; set; }

    /// <summary>Antenna gain (dBi).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? GainDbi { get; set; }

    /// <summary>Carrier frequency (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? FrequencyHz { get; set; }

    /// <summary>The fastest symbol rate the modulator runs (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? SymbolRateHz { get; set; }

    /// <summary>The receiver's own noise temperature (K).</summary>
    [SitrepUnit(Units.Kelvin)]
    public double? NoiseTemperatureKelvin { get; set; }

    /// <summary>The energy per bit over noise density the antenna's modulation needs (dB), for a node read without an encoder's.</summary>
    [SitrepUnit(Units.Decibels)]
    public double? RequiredEbN0Db { get; set; }

    /// <summary>The slowest symbol rate the modulator steps down to (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? MinSymbolRateHz { get; set; }

    /// <summary>The most modulation bits the modulator supports.</summary>
    [SitrepUnit(Units.Count)]
    public double? ModulationBits { get; set; }

    /// <summary>The antenna's tech level.</summary>
    [SitrepUnit(Units.Count)]
    public double? TechLevel { get; set; }

    /// <summary>The encoder's name.</summary>
    [SitrepUnit(Units.Text)]
    public string? EncoderName { get; set; }

    /// <summary>The encoder's tech level.</summary>
    [SitrepUnit(Units.Count)]
    public double? EncoderTechLevel { get; set; }

    /// <summary>The encoder's coding rate, the share of the bits sent that are data.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? CodingRate { get; set; }

    /// <summary>The energy per bit over noise density the encoder needs (dB).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? EncoderRequiredEbN0Db { get; set; }

    /// <summary>Electric charge the antenna draws while transmitting (units/s).</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? PowerDrawEc { get; set; }

    /// <summary>What the antenna is aimed at: Untargeted, Vessel, BodyCentre, SurfacePoint, AzimuthElevation, OrbitRelative or Unplaced.</summary>
    [SitrepUnit(Units.Enumeration)]
    public string Aim { get; set; } = "Untargeted";

    /// <summary>What the antenna is aimed at, in RealAntennas' own words.</summary>
    [SitrepUnit(Units.Text)]
    public string? AimLabel { get; set; }

    /// <summary>The craft aimed at, as <c>"vessel:&lt;guid&gt;"</c>, for a vessel aim.</summary>
    [SitrepUnit(Units.Id)]
    public string? AimNodeId { get; set; }

    /// <summary>The body aimed at (a body centre aim) or the surface point's body, by index.</summary>
    [SitrepUnit(Units.Count)]
    public double? AimBodyIndex { get; set; }

    /// <summary>The body whose surface the antenna's station stands on, by index. Null for a craft's.</summary>
    [SitrepUnit(Units.Count)]
    public double? GroundBodyIndex { get; set; }

    /// <summary>A surface point's latitude (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? AimLatitude { get; set; }

    /// <summary>A surface point's longitude (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? AimLongitude { get; set; }

    /// <summary>A surface point's height above its body's radius (m).</summary>
    [SitrepUnit(Units.Metres)]
    public double? AimAltitude { get; set; }

    /// <summary>An azimuth-elevation target's azimuth (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? AimAzimuth { get; set; }

    /// <summary>The elevation of an azimuth-elevation or orbit-relative target (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? AimElevation { get; set; }

    /// <summary>An orbit-relative target's turn from the orbital velocity (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? AimForward { get; set; }
}

/// <summary>One node of the network, a craft or a ground station, with its antennas.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasModelNode
{
    /// <summary>The node's id: <c>"vessel:&lt;guid&gt;"</c> for a craft, and for a ground station <c>"ground:"</c> and the id <c>comms.groundStations</c> names it by.</summary>
    [SitrepUnit(Units.Id)]
    public string Id { get; set; } = "";

    /// <summary>The body a craft orbits or a station stands on, by index. Null where it cannot be read.</summary>
    [SitrepUnit(Units.Count)]
    public double? BodyIndex { get; set; }

    /// <summary>True for a ground station, which is a destination and never relays.</summary>
    [SitrepUnit(Units.Flag)]
    public bool IsGroundStation { get; set; }

    /// <summary>The node's antennas. Empty for a node with none.</summary>
    public List<RealAntennasModelAntenna> Antennas { get; set; } = new();
}

/// <summary>What RealAntennas reads of a body to give it a temperature at any distance from the Sun.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasModelThermal
{
    /// <summary>The Sun, which RealAntennas holds at a fixed temperature.</summary>
    [SitrepUnit(Units.Flag)]
    public bool IsSun { get; set; }

    /// <summary>A body with an atmosphere takes the air's temperature a metre up, which does not change.</summary>
    [SitrepUnit(Units.Flag)]
    public bool HasAtmosphere { get; set; }

    /// <summary>The air's temperature a metre up, for a body with an atmosphere (K).</summary>
    [SitrepUnit(Units.Kelvin)]
    public double AtmosphereTemperature { get; set; }

    /// <summary>The body's albedo.</summary>
    [SitrepUnit(Units.Ratio)]
    public double Albedo { get; set; }

    /// <summary>The body's core temperature offset (K).</summary>
    [SitrepUnit(Units.Kelvin)]
    public double CoreTemperatureOffset { get; set; }

    /// <summary>The Sun's luminosity as RealAntennas holds it (W).</summary>
    [SitrepUnit(Units.Watts)]
    public double SolarLuminosity { get; set; }

    /// <summary>The game's Stefan-Boltzmann constant (W/m²/K⁴).</summary>
    [SitrepUnit(RealAntennasUnits.WattsPerSquareMetrePerKelvinToTheFourth)]
    public double StefanBoltzmann { get; set; }
}

/// <summary>A body as the link model blocks a radio path and takes noise from it.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasModelBody
{
    /// <summary>The body, by the index the propagation provider names it by.</summary>
    [SitrepUnit(Units.Count)]
    public double BodyIndex { get; set; }

    /// <summary>The body's radius (m).</summary>
    [SitrepUnit(Units.Metres)]
    public double RadiusMeters { get; set; }

    /// <summary>The body's temperature as RealAntennas read it when captured (K).</summary>
    [SitrepUnit(Units.Kelvin)]
    public double TemperatureKelvin { get; set; }

    /// <summary>The Sun.</summary>
    [SitrepUnit(Units.Flag)]
    public bool IsStar { get; set; }

    /// <summary>True where the temperature was read without knowing whether the body has air, so it may not be the one it has now.</summary>
    [SitrepUnit(Units.Flag)]
    public bool TemperatureInQuestion { get; set; }

    /// <summary>What gives the body a temperature at each instant. Null for a body kept at the temperature it was captured at.</summary>
    public RealAntennasModelThermal? Thermal { get; set; }
}

/// <summary>
/// The <c>realantennas.commsModel</c> payload: everything RealAntennas' link
/// computation needs to work out any link between two nodes at an instant a
/// prediction has placed them for: every node's antennas and what they are aimed at,
/// every body, and the lowest antenna tech level the game lets a craft relay with.
/// Useful for predicting contact, data rate and the route the game picks.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("realantennas.commsModel")]
public class RealAntennasCommsModel
{
    /// <summary>The lowest antenna tech level a craft relays traffic with. Null or 0 where the game has no such rule.</summary>
    [SitrepUnit(Units.Count)]
    public double? MinRelayTechLevel { get; set; }

    /// <summary>Every node with antennas, craft and ground stations. Empty, never null.</summary>
    public List<RealAntennasModelNode> Nodes { get; set; } = new();

    /// <summary>Every body. Empty, never null.</summary>
    public List<RealAntennasModelBody> Occluders { get; set; } = new();
}
