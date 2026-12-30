using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One ground station as the game has it in the scene: its network node's name and where it stands.</summary>
    public readonly struct GroundNode
    {
        public GroundNode(string nodeName, int bodyIndex, double latitude, double longitude)
        {
            NodeName = nodeName;
            BodyIndex = bodyIndex;
            Latitude = latitude;
            Longitude = longitude;
        }

        public string NodeName { get; }

        public int BodyIndex { get; }

        public double Latitude { get; }

        public double Longitude { get; }
    }

    /// <summary>
    /// The roster id of the ground station that is home, from the elected
    /// <c>homeCommand</c> claimant. A station's name says nothing about it: stock
    /// calls its own "KSC", and a comms mod or a planet pack calls it something else.
    /// </summary>
    public static class HomeStation
    {
        /// <summary>
        /// Home's roster id, or null when the claimant cannot say which of
        /// <paramref name="nodes"/> it is. Main thread only.
        /// </summary>
        public static string? Find(ILensSites? sites, IHomeCommandProvider? claimant, IReadOnlyList<GroundNode> nodes)
        {
            if (sites == null || claimant == null)
            {
                return null;
            }
            var centres = new List<ICommandCentre>();
            foreach (var name in nodes.GroupBy(n => n.NodeName, StringComparer.Ordinal))
            {
                /* Two stations of one name have an id each that only their place tells apart. */
                var shared = name.Count() > 1;
                foreach (var node in name)
                {
                    var id = shared
                        ? sites.GroundStationNear(node.BodyIndex, node.Latitude, node.Longitude)
                        : sites.GroundStationNamed(node.NodeName);
                    if (id != null && !centres.Exists(c => c.Id == id))
                    {
                        centres.Add(new Station(id, node));
                    }
                }
            }
            return claimant.Identify(centres).CentreId;
        }

        private sealed class Station : ICommandCentre
        {
            private readonly GroundNode _node;

            public Station(string id, GroundNode node)
            {
                Id = id;
                _node = node;
            }

            public string Id { get; }

            public string DisplayName => _node.NodeName;

            public CommandCentreKind Kind => CommandCentreKind.GroundStation;

            public int? BodyIndex => _node.BodyIndex;

            public double? Latitude => _node.Latitude;

            public double? Longitude => _node.Longitude;

            public bool IsActiveNow() => true;
        }
    }
}
