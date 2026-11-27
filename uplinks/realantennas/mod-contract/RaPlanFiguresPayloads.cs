#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink;

/// <summary>
/// One antenna's link figures: everything RealAntennas' link computation reads of an
/// antenna, so a prediction can work out a link the game has not made yet. An
/// absent figure is null and never zero. Used by the editor, vessel and station
/// antenna Topics.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasPlanAntenna
{
    /// <summary>
    /// The antenna's address: for a craft the same id <c>realantennas.antennas</c>
    /// gives it (the part id and an ordinal, <c>"1234567890/0"</c>), for a station its
    /// index in the station's list.
    /// </summary>
    [SitrepUnit(Units.Id)]
    public string AntennaId { get; set; } = "";

    /// <summary>The part the antenna is on, by the id the editor's own part Topic gives it. Null for a station's antenna.</summary>
    [SitrepUnit(Units.Id)]
    public string? PartId { get; set; }

    /// <summary>Whether the antenna can hold a target at all. Null when its shape could not be read, which is not an omni.</summary>
    [SitrepUnit(Units.Flag)]
    public bool? Steerable { get; set; }

    /// <summary>RF band the antenna works on (L/S/X/K). Two antennas in different bands never pair.</summary>
    [SitrepUnit(Units.Text)]
    public string? Band { get; set; }

    /// <summary>Carrier frequency (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? Frequency { get; set; }

    /// <summary>Transmit power (dBm).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? TxPowerDbm { get; set; }

    /// <summary>Antenna gain (dBi).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? Gain { get; set; }

    /// <summary>Beamwidth, as RealAntennas holds it (degrees).</summary>
    [SitrepUnit(Units.Degrees)]
    public double? Beamwidth { get; set; }

    /// <summary>The fastest symbol rate the antenna's modulator runs (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? SymbolRate { get; set; }

    /// <summary>The slowest symbol rate it steps down to (Hz).</summary>
    [SitrepUnit(Units.Hertz)]
    public double? MinSymbolRate { get; set; }

    /// <summary>The most modulation bits the modulator supports.</summary>
    [SitrepUnit(Units.Count)]
    public int? ModulationBits { get; set; }

    /// <summary>The antenna's tech level (0..9).</summary>
    [SitrepUnit(Units.Count)]
    public int? TechLevel { get; set; }

    /// <summary>The encoder's name.</summary>
    [SitrepUnit(Units.Text)]
    public string? EncoderName { get; set; }

    /// <summary>The encoder's tech level. Two antennas talk through the lower-level encoder of the two.</summary>
    [SitrepUnit(Units.Count)]
    public int? EncoderTechLevel { get; set; }

    /// <summary>The encoder's coding rate, the share of the bits sent that are data.</summary>
    [SitrepUnit(Units.Ratio)]
    public double? CodingRate { get; set; }

    /// <summary>The energy per bit over noise density the encoder needs (dB).</summary>
    [SitrepUnit(Units.Decibels)]
    public double? EncoderRequiredEbN0 { get; set; }

    /// <summary>The receiver's own noise temperature (K): a station's, or its tech level's receiver.</summary>
    [SitrepUnit(Units.Kelvin)]
    public double? MicrowaveTemperature { get; set; }

    /// <summary>Electric charge the antenna draws while transmitting (units/s).</summary>
    [SitrepUnit(Units.ResourceUnitsPerSecond)]
    public double? PowerDrawEc { get; set; }
}

/// <summary>
/// The link figures of each antenna on the craft in the vehicle editor. Useful for
/// predicting contact and data rate for a craft not yet launched.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("realantennas.editor.antennaFigures")]
public class RealAntennasEditorAntennaFigures
{
    /// <summary>Each antenna on the craft, in part order. Empty for a craft with none. Null outside the vehicle editor, which withdraws the last craft's rows.</summary>
    public List<RealAntennasPlanAntenna>? Antennas { get; set; }
}

/// <summary>
/// The link figures of each antenna on the reported craft, with the ids
/// <c>realantennas.antennas</c> uses. Useful for predicting contact and data rate
/// for a craft in flight.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("realantennas.vessel.antennaFigures")]
public class RealAntennasVesselAntennaFigures
{
    /// <summary>Each antenna on the craft, in the order RealAntennas holds them. Empty for a craft with none.</summary>
    public List<RealAntennasPlanAntenna>? Antennas { get; set; }
}

/// <summary>One ground station and the link figures of its antennas.</summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class RealAntennasStationFigures
{
    /// <summary>The station's id, as <c>comms.groundStations</c> names it.</summary>
    [SitrepUnit(Units.Id)]
    public string Id { get; set; } = "";

    /// <summary>The station's name. Null when the game gives none.</summary>
    [SitrepUnit(Units.Text)]
    public string? Name { get; set; }

    /// <summary>The body the station stands on, whose atmosphere its receiver sees through. Null when it cannot be read.</summary>
    [SitrepUnit(Units.Text)]
    public string? BodyName { get; set; }

    /// <summary>The station's antennas. Empty for a station with none.</summary>
    public List<RealAntennasPlanAntenna> Antennas { get; set; } = new();
}

/// <summary>
/// The link figures of every ground station's antennas. Useful for predicting
/// contact and data rate from any place a craft can fly.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("realantennas.stations.antennaFigures")]
public class RealAntennasStationAntennaFigures
{
    /// <summary>Every ground station, in the order the scene lists them.</summary>
    public List<RealAntennasStationFigures> Stations { get; set; } = new();
}
