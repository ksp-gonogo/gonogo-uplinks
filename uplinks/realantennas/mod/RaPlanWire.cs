using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The wire shapes of the antenna figure Topics Planning reads: the craft in the
    /// vehicle editor, the active craft, and every ground station. One row for each
    /// antenna, keys camelCase to match the generated shape, an absent figure null and
    /// never zero. KSP-free, so it is exercised headlessly.
    /// </summary>
    public static class RaPlanWire
    {
        /// <summary>One antenna's row. <paramref name="partId"/> is null for a ground station's.</summary>
        public static Dictionary<string, object?> Row(RaPlannedAntenna a, string? partId) => new Dictionary<string, object?>
        {
            ["antennaId"] = a.Id,
            ["partId"] = partId,
            ["steerable"] = a.Steerable,
            ["band"] = a.Band,
            ["frequency"] = a.FrequencyHz,
            ["txPowerDbm"] = a.TxPowerDbm,
            ["gain"] = a.GainDbi,
            ["beamwidth"] = a.BeamwidthDegrees,
            ["symbolRate"] = a.SymbolRateHz,
            ["minSymbolRate"] = a.MinSymbolRateHz,
            ["modulationBits"] = a.ModulationBits,
            ["techLevel"] = a.TechLevel,
            ["encoderName"] = a.EncoderName,
            ["encoderTechLevel"] = a.EncoderTechLevel,
            ["codingRate"] = a.CodingRate,
            ["encoderRequiredEbN0"] = a.EncoderRequiredEbN0Db ?? a.RequiredEbN0Db,
            ["microwaveTemperature"] = a.NoiseTemperatureKelvin,
            ["powerDrawEc"] = a.PowerDrawEc,
        };

        /// <summary>The payload for a craft's antennas, each given with the part it is on.</summary>
        public static Dictionary<string, object?> Antennas(IEnumerable<KeyValuePair<string?, RaPlannedAntenna>> byPart)
        {
            var rows = new List<object?>();
            foreach (var entry in byPart)
            {
                rows.Add(Row(entry.Value, entry.Key));
            }

            return new Dictionary<string, object?> { ["antennas"] = rows };
        }

        /// <summary>The payload that withdraws the last craft's rows: a reading with no antennas list.</summary>
        public static Dictionary<string, object?> Withdrawn() => new Dictionary<string, object?> { ["antennas"] = null };

        /// <summary>One ground station with its antennas.</summary>
        public static Dictionary<string, object?> Station(string id, string? name, string? bodyName, IEnumerable<RaPlannedAntenna> antennas)
        {
            var rows = new List<object?>();
            foreach (var a in antennas)
            {
                rows.Add(Row(a, null));
            }

            return new Dictionary<string, object?>
            {
                ["id"] = id,
                ["name"] = name,
                ["bodyName"] = bodyName,
                ["antennas"] = rows,
            };
        }

        /// <summary>The payload for every ground station, in the order given.</summary>
        public static Dictionary<string, object?> Stations(IEnumerable<Dictionary<string, object?>> stations) =>
            new Dictionary<string, object?> { ["stations"] = new List<object?>(stations) };
    }
}
