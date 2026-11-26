using System;
using System.Collections.Generic;
using System.Linq;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The id Gonogo names each ground station by, without its <c>"ground:"</c>
    /// prefix, so what this Uplink says about a station joins onto its command
    /// centre. It is Gonogo's own rule, which every claim about a station has to
    /// agree with: the home's node name (<c>"unknown"</c> with none), and for
    /// homes sharing a name a <c>#&lt;n&gt;</c> suffix from 2 upwards, handed out
    /// by position, that never takes a name another home has.
    /// </summary>
    internal static class RaStationIds
    {
        /// <summary>One CommNet home as the rule reads it. The position only breaks a tie between homes sharing a name.</summary>
        public readonly struct Home
        {
            public Home(string? nodeName, double? latitude, double? longitude)
            {
                NodeName = nodeName;
                Latitude = latitude;
                Longitude = longitude;
            }

            public string? NodeName { get; }

            public double? Latitude { get; }

            public double? Longitude { get; }
        }

        /// <summary>The ids for <paramref name="homes"/>, index for index. Every home in the scene is passed, with a node or not, so a shared name earns the same suffix Gonogo gives it.</summary>
        public static string[] Mint(IReadOnlyList<Home> homes)
        {
            var names = homes.Select(h => h.NodeName ?? "unknown").ToArray();
            var reserved = new HashSet<string>(names, StringComparer.Ordinal);
            var taken = new HashSet<string>(StringComparer.Ordinal);
            var ids = new string[homes.Count];
            var order = Enumerable.Range(0, homes.Count)
                .OrderBy(i => names[i], StringComparer.Ordinal)
                .ThenBy(i => homes[i].Latitude ?? double.MaxValue)
                .ThenBy(i => homes[i].Longitude ?? double.MaxValue)
                .ThenBy(i => i);

            foreach (var i in order)
            {
                if (taken.Add(names[i]))
                {
                    ids[i] = names[i];
                    continue;
                }

                var n = 2;
                string candidate;
                do
                {
                    candidate = names[i] + "#" + n;
                    n++;
                }
                while (reserved.Contains(candidate) || taken.Contains(candidate));

                taken.Add(candidate);
                ids[i] = candidate;
            }

            return ids;
        }
    }
}
