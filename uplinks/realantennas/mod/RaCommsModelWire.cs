using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>One node of the network as the link model's input holds it.</summary>
    public sealed class RaModelNode
    {
        public string Id = "";
        public int? BodyIndex;
        public bool IsGroundStation;
        public IReadOnlyList<RaPlannedAntenna> Antennas = new List<RaPlannedAntenna>();
    }

    /// <summary>
    /// The wire shape of <c>realantennas.commsModel</c>, keys camelCase to match the
    /// generated shape, an absent figure null and never zero. The antennas are written
    /// by the same writer a save keeps them with, so the shape the prediction reads
    /// is the shape the plugin's own model is built from. KSP-free.
    /// </summary>
    public static class RaCommsModelWire
    {
        public static Dictionary<string, object?> Node(RaModelNode node)
        {
            var antennas = new List<object?>(node.Antennas.Count);
            foreach (var a in node.Antennas)
            {
                antennas.Add(RaPlannedAntennaData.Of(a));
            }

            return new Dictionary<string, object?>
            {
                ["id"] = node.Id,
                ["bodyIndex"] = node.BodyIndex == null ? null : (object)(double)node.BodyIndex.Value,
                ["isGroundStation"] = node.IsGroundStation,
                ["antennas"] = antennas,
            };
        }

        public static Dictionary<string, object?> Body(RaOccluder body) => new Dictionary<string, object?>
        {
            ["bodyIndex"] = (double)body.BodyIndex,
            ["radiusMeters"] = body.RadiusMeters,
            ["temperatureKelvin"] = body.TemperatureKelvin,
            ["isStar"] = body.IsStar,
            ["temperatureInQuestion"] = body.TemperatureInQuestion,
            ["thermal"] = body.Thermal == null ? null : RaThermalData.Of(body.Thermal),
        };

        /// <summary>The payload: nodes in id order so an unchanged network writes the same payload, then bodies in the order given.</summary>
        public static Dictionary<string, object?> Payload(IEnumerable<RaModelNode> nodes, IEnumerable<RaOccluder> bodies, int? minRelayTechLevel)
        {
            var ordered = new List<RaModelNode>(nodes);
            ordered.Sort((a, b) => string.CompareOrdinal(a.Id, b.Id));
            var rows = new List<object?>(ordered.Count);
            foreach (var node in ordered)
            {
                rows.Add(Node(node));
            }

            var occluders = new List<object?>();
            foreach (var body in bodies)
            {
                occluders.Add(Body(body));
            }

            return new Dictionary<string, object?>
            {
                ["minRelayTechLevel"] = minRelayTechLevel == null ? null : (object)(double)minRelayTechLevel.Value,
                ["nodes"] = rows,
                ["occluders"] = occluders,
            };
        }
    }
}
