using System;
using System.Collections.Generic;
using System.Reflection;
using CommNet;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The ground stations of the network, with RealAntennas' own facts about
    /// each in its extension bag. The place of a station comes off the stock
    /// <c>CommNetHome</c> RealAntennas builds its station nodes from; the bag
    /// comes off the antennas on that node.
    ///
    /// <para>Main thread only: it reads live Unity objects. The set of homes is
    /// found by a scene search, so it is looked for again at most once every few
    /// seconds, while each pass still reads the antennas, so a station upgrade
    /// shows within one search interval.</para>
    /// </summary>
    internal sealed class RaGroundStations
    {
        private const float SearchIntervalSeconds = 5f;

        private static readonly FieldInfo? CommField = typeof(CommNetHome).GetField("comm", BindingFlags.NonPublic | BindingFlags.Instance);
        private static readonly FieldInfo? BodyField = typeof(CommNetHome).GetField("body", BindingFlags.NonPublic | BindingFlags.Instance);
        private static readonly FieldInfo? LatitudeField = typeof(CommNetHome).GetField("lat", BindingFlags.NonPublic | BindingFlags.Instance);
        private static readonly FieldInfo? LongitudeField = typeof(CommNetHome).GetField("lon", BindingFlags.NonPublic | BindingFlags.Instance);
        private static readonly FieldInfo? AltitudeField = typeof(CommNetHome).GetField("alt", BindingFlags.NonPublic | BindingFlags.Instance);

        /* Main thread only, from here to the instance fields: the id of the station at each home node. */
        private static readonly Dictionary<CommNode, string> IdsByNode = new Dictionary<CommNode, string>();
        private static readonly Dictionary<CommNode, CelestialBody> BodiesByNode = new Dictionary<CommNode, CelestialBody>();
        private static float _idsReadAt = float.NegativeInfinity;

        /// <summary>The shortest time between two scene searches for a node no home has been seen with.</summary>
        private const float UnknownNodeSearchSeconds = 1f;

        private readonly RaReflection _ra;
        private CommNetHome[] _homes = new CommNetHome[0];
        private float _searchedAt = float.NegativeInfinity;

        public RaGroundStations(RaReflection ra)
        {
            _ra = ra;
        }

        /// <summary>
        /// The id of the station at <paramref name="node"/> without its <c>"ground:"</c>
        /// prefix, under <see cref="RaStationIds"/>' rule, or null for a node no home in
        /// the scene stands at. Main thread only.
        /// </summary>
        public static string? IdOf(CommNode node)
        {
            ReadIfStale(node);
            return IdsByNode.TryGetValue(node, out var id) ? id : null;
        }

        /// <summary>
        /// The index in <c>FlightGlobals.Bodies</c> of the body the home at
        /// <paramref name="node"/> stands on, or null for a node no home in the scene
        /// stands at or a home with no readable body. Main thread only.
        /// </summary>
        public static int? BodyIndexOf(CommNode node)
        {
            ReadIfStale(node);
            return BodiesByNode.TryGetValue(node, out var body) ? RaStationBodies.IndexOf(body, FlightGlobals.Bodies) : null;
        }

        private static void ReadIfStale(CommNode node)
        {
            var age = UnityEngine.Time.realtimeSinceStartup - _idsReadAt;
            if (age >= SearchIntervalSeconds || (age >= UnknownNodeSearchSeconds && !IdsByNode.ContainsKey(node)))
            {
                ReadIds();
            }
        }

        private static void ReadIds()
        {
            _idsReadAt = UnityEngine.Time.realtimeSinceStartup;
            var homes = UnityEngine.Object.FindObjectsOfType<CommNetHome>();
            var facts = new List<RaStationIds.Home>(homes.Length);
            foreach (var home in homes)
            {
                var longitude = LongitudeField?.GetValue(home) as double?;
                facts.Add(new RaStationIds.Home(
                    home.nodeName,
                    LatitudeField?.GetValue(home) as double?,
                    longitude == null ? (double?)null : WrapLongitude(longitude.Value)));
            }

            var ids = RaStationIds.Mint(facts);
            IdsByNode.Clear();
            BodiesByNode.Clear();
            for (var i = 0; i < homes.Length; i++)
            {
                if (CommField?.GetValue(homes[i]) is CommNode comm)
                {
                    IdsByNode[comm] = ids[i];
                    if (BodyField?.GetValue(homes[i]) is CelestialBody body)
                    {
                        BodiesByNode[comm] = body;
                    }
                }
            }
        }

        /// <summary>Every home with a node, in the order the scene lists them.</summary>
        public IReadOnlyList<CommsGroundStation> Read()
        {
            var now = UnityEngine.Time.realtimeSinceStartup;
            if (now - _searchedAt >= SearchIntervalSeconds)
            {
                _homes = UnityEngine.Object.FindObjectsOfType<CommNetHome>();
                _searchedAt = now;
            }

            var stations = new List<CommsGroundStation>();
            foreach (var home in _homes)
            {
                if (home == null)
                {
                    continue;
                }
                var comm = CommField?.GetValue(home) as CommNode;
                if (comm == null)
                {
                    continue;
                }
                var body = BodyField?.GetValue(home) as CelestialBody;
                var latitude = LatitudeField?.GetValue(home) as double?;
                var longitude = LongitudeField?.GetValue(home) as double?;
                var placed = body != null && latitude != null && longitude != null
                    && !double.IsNaN(latitude.Value) && !double.IsNaN(longitude.Value);
                var techLevels = new List<int?>();
                foreach (var antenna in _ra.NodeAntennas(comm))
                {
                    techLevels.Add(_ra.TechLevel(antenna));
                }
                stations.Add(new CommsGroundStation
                {
                    Id = RaCommsBackend.NodeId(comm),
                    Name = RaCommsBackend.NodeDisplayName(comm),
                    BodyName = placed ? body!.name : null,
                    Latitude = placed ? latitude : null,
                    Longitude = placed ? WrapLongitude(longitude!.Value) : null,
                    Altitude = Altitude(placed, AltitudeField?.GetValue(home) as double?),
                    Extensions = Bag(techLevels),
                });
            }
            return stations;
        }

        /// <summary>
        /// Every home with a node as <c>realantennas.stations.antennaFigures</c> rows: the
        /// station, the body it stands on and the link figures of each of its antennas.
        /// </summary>
        public List<Dictionary<string, object?>> Figures()
        {
            var now = UnityEngine.Time.realtimeSinceStartup;
            if (now - _searchedAt >= SearchIntervalSeconds)
            {
                _homes = UnityEngine.Object.FindObjectsOfType<CommNetHome>();
                _searchedAt = now;
            }

            var stations = new List<Dictionary<string, object?>>();
            foreach (var home in _homes)
            {
                var comm = home == null ? null : CommField?.GetValue(home) as CommNode;
                if (comm == null)
                {
                    continue;
                }
                var body = BodyField?.GetValue(home) as CelestialBody;
                var antennas = new List<RaPlannedAntenna>();
                var index = 0;
                foreach (var antenna in _ra.NodeAntennas(comm))
                {
                    antennas.Add(RaAntennaFigures.Of(_ra, antenna, (index++).ToString(System.Globalization.CultureInfo.InvariantCulture)));
                }
                stations.Add(RaPlanWire.Station(RaCommsBackend.NodeId(comm), RaCommsBackend.NodeDisplayName(comm), body?.name, antennas));
            }
            return stations;
        }

        /// <summary>
        /// Every home with a node as the link model's nodes: the id <c>comms.groundStations</c>
        /// names it by, the body it stands on by index, and each antenna read in full with that
        /// body as the one its receiver sees through.
        /// </summary>
        public List<RaModelNode> ModelNodes()
        {
            var now = UnityEngine.Time.realtimeSinceStartup;
            if (now - _searchedAt >= SearchIntervalSeconds)
            {
                _homes = UnityEngine.Object.FindObjectsOfType<CommNetHome>();
                _searchedAt = now;
            }

            var bodies = FlightGlobals.Bodies;
            var nodes = new List<RaModelNode>();
            foreach (var home in _homes)
            {
                var comm = home == null ? null : CommField?.GetValue(home) as CommNode;
                if (comm == null)
                {
                    continue;
                }
                var body = BodyField?.GetValue(home) as CelestialBody;
                var index = body == null || bodies == null ? -1 : bodies.IndexOf(body);
                var antennas = new List<RaPlannedAntenna>();
                var ordinal = 0;
                foreach (var antenna in _ra.NodeAntennas(comm))
                {
                    var read = RaAntennaFigures.Of(_ra, antenna, (ordinal++).ToString(System.Globalization.CultureInfo.InvariantCulture));
                    read.GroundBodyIndex = index >= 0 ? index : (int?)null;
                    antennas.Add(read);
                }
                nodes.Add(new RaModelNode
                {
                    Id = "ground:" + RaCommsBackend.NodeId(comm),
                    BodyIndex = index >= 0 ? index : (int?)null,
                    IsGroundStation = true,
                    Antennas = antennas,
                });
            }
            return nodes;
        }

        /// <summary>
        /// The station's <c>"realantennas"</c> extension bag: its tech level, the
        /// highest among its antennas, and how many it carries. A station whose
        /// antennas cannot be listed gets no bag, and a station with antennas but
        /// no readable level gets a count alone.
        /// </summary>
        public static Dictionary<string, object?>? Bag(IReadOnlyList<int?> antennaTechLevels)
        {
            if (antennaTechLevels.Count == 0)
            {
                return null;
            }
            int? highest = null;
            foreach (var level in antennaTechLevels)
            {
                if (level != null && (highest == null || level.Value > highest.Value))
                {
                    highest = level;
                }
            }
            return new Dictionary<string, object?>
            {
                [RaHopExtensions.ProviderId] = new Dictionary<string, object?>
                {
                    ["techLevel"] = highest,
                    ["antennaCount"] = antennaTechLevels.Count,
                },
            };
        }

        /// <summary>A longitude wrapped to (-180, 180], the range every geographic value on the wire uses.</summary>
        /// <summary>
        /// A station's height above its body's radius in metres, as its home holds it:
        /// RealAntennas sets it from the <c>alt</c> of the station's definition, and the
        /// game places the station's node there. Null for a station with no place, and
        /// where the height could not be read or is not a number, never zero.
        /// </summary>
        public static double? Altitude(bool placed, double? metres) =>
            placed && metres is double height && !double.IsNaN(height) && !double.IsInfinity(height)
                ? height
                : (double?)null;

        public static double WrapLongitude(double degrees)
        {
            var wrapped = degrees % 360.0;
            if (wrapped > 180.0)
            {
                wrapped -= 360.0;
            }
            else if (wrapped <= -180.0)
            {
                wrapped += 360.0;
            }
            return wrapped;
        }
    }
}
