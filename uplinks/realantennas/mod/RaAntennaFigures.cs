using System;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// Reads one RealAntennas antenna's link figures into the plain data the plan and the
    /// planning Topics carry. The figures are everything RealAntennas' link computation
    /// reads of an antenna; what the antenna is aimed at and which dish it is are the
    /// caller's to add.
    /// </summary>
    internal static class RaAntennaFigures
    {
        internal static RaPlannedAntenna Of(RaReflection ra, object antenna, string id)
        {
            var target = ra.Target(antenna);
            return new RaPlannedAntenna
            {
                Id = id,
                Steerable = ra.Steerable(antenna) == true,
                BeamwidthRadians = ra.Beamwidth(antenna) * (Math.PI / 180.0),
                BeamwidthDegrees = ra.Beamwidth(antenna),
                Band = ra.BandName(antenna),
                TxPowerDbm = ra.TxPower(antenna),
                GainDbi = ra.Gain(antenna),
                FrequencyHz = ra.Frequency(antenna),
                SymbolRateHz = ra.SymbolRate(antenna),
                NoiseTemperatureKelvin = ra.NoiseTemperatureKelvin(antenna),
                RequiredEbN0Db = ra.RequiredEbN0Db(antenna),
                MinSymbolRateHz = ra.MinSymbolRate(antenna),
                ModulationBits = ra.ModulationBits(antenna),
                TechLevel = ra.TechLevel(antenna),
                EncoderName = ra.EncoderName(antenna),
                EncoderTechLevel = ra.EncoderTechLevel(antenna),
                CodingRate = ra.CodingRate(antenna),
                EncoderRequiredEbN0Db = ra.EncoderRequiredEbN0Db(antenna),
                PowerDrawEc = ra.PowerDrawEcPerSecond(antenna),
                AimLabel = RaCraftNames.Label(target),
            };
        }
    }
}
