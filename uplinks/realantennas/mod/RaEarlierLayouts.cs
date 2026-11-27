using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>A body that can fill an antenna's beam with warm sky: where it is is read from the plan's positions by index.</summary>
    public sealed class RaOccluder
    {
        public int BodyIndex;
        public double RadiusMeters;

        /// <summary>The body's base temperature as RealAntennas reads it, before a star's frequency scaling.</summary>
        public double TemperatureKelvin;

        public bool IsStar;

        /// <summary>
        /// What RealAntennas reads of the body to give it a temperature, so the
        /// temperature can be worked out at each instant from the body's distance to the
        /// Sun. Null for a body captured without it, which keeps the temperature it was
        /// captured at.
        /// </summary>
        public RaBodyThermal? Thermal;

        /// <summary>True where the temperature was read by an earlier layout that did not say whether the body has air, so it may not be the one the body has now.</summary>
        public bool TemperatureInQuestion;
    }

    /// <summary>
    /// Readers of the two layouts an earlier build wrote for a pair's link and its
    /// strength. They read data and nothing else: a layout's figures are carried
    /// into the current models, which work everything out from them.
    /// </summary>
    internal static class RaEarlierLayouts
    {
        /// <summary>The layout name of an earlier build's contact link.</summary>
        internal const string ContactLink = "realantennas.contactLink.v1";

        /// <summary>The layout name of an earlier build's link strength.</summary>
        internal const string LinkStrength = "realantennas.linkStrength.v1";

        /// <summary>What the earlier contact link layout held.</summary>
        internal sealed class ContactLinkData
        {
            public List<RaPlannedAntenna> From = new List<RaPlannedAntenna>();
            public List<RaPlannedAntenna> To = new List<RaPlannedAntenna>();
            public int MinRelayTechLevel;
            public bool FromIsHome;
            public bool ToIsHome;
            public List<RaOccluder> Occluders = new List<RaOccluder>();
        }

        /// <summary>The earlier contact link layout, or null for data that is not that layout.</summary>
        internal static ContactLinkData? ReadContactLink(IReadOnlyDictionary<string, object?> data)
        {
            data.TryGetValue("from", out var from);
            data.TryGetValue("to", out var to);
            var fromAntennas = RaPlannedAntennaData.From(from);
            var toAntennas = RaPlannedAntennaData.From(to);
            if (fromAntennas == null || toAntennas == null
                || !(data.TryGetValue("minRelayTechLevel", out var minRelay) && minRelay is double minRelayTechLevel)
                || !(data.TryGetValue("fromIsHome", out var fromHome) && fromHome is bool fromIsHome)
                || !(data.TryGetValue("toIsHome", out var toHome) && toHome is bool toIsHome)
                || !(data.TryGetValue("occluders", out var listed) && listed is List<object?> items))
            {
                return null;
            }

            var occluders = new List<RaOccluder>(items.Count);
            foreach (var item in items)
            {
                if (!(item is Dictionary<string, object?> body)
                    || !(body.TryGetValue("bodyIndex", out var index) && index is double bodyIndex)
                    || !(body.TryGetValue("radiusMeters", out var radius) && radius is double radiusMeters)
                    || !(body.TryGetValue("temperatureKelvin", out var temperature) && temperature is double temperatureKelvin)
                    || !(body.TryGetValue("isStar", out var star) && star is bool isStar))
                {
                    return null;
                }

                occluders.Add(new RaOccluder { BodyIndex = (int)bodyIndex, RadiusMeters = radiusMeters, TemperatureKelvin = temperatureKelvin, IsStar = isStar });
            }

            return new ContactLinkData
            {
                From = fromAntennas,
                To = toAntennas,
                MinRelayTechLevel = (int)minRelayTechLevel,
                FromIsHome = fromIsHome,
                ToIsHome = toIsHome,
                Occluders = occluders,
            };
        }

        /// <summary>The antennas of the earlier link strength layout, or null for data that is not that layout.</summary>
        internal static (List<RaPlannedAntenna> From, List<RaPlannedAntenna> To)? ReadLinkStrength(IReadOnlyDictionary<string, object?> data)
        {
            data.TryGetValue("from", out var from);
            data.TryGetValue("to", out var to);
            var fromAntennas = RaPlannedAntennaData.From(from);
            var toAntennas = RaPlannedAntennaData.From(to);
            return fromAntennas == null || toAntennas == null ? null : (fromAntennas, toAntennas);
        }
    }
}
