using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>A part of the editor craft, as far as staging is concerned.</summary>
    internal sealed class ConfigPart
    {
        public ConfigPart(string id, string? parentId, int stage, bool separator, double x = 0, double y = 0, double z = 0)
        {
            Id = id;
            ParentId = parentId;
            Stage = stage;
            Separator = separator;
            X = x;
            Y = y;
            Z = z;
        }

        /// <summary>The part's id on <c>editor.parts</c>.</summary>
        public string Id { get; }

        public string? ParentId { get; }

        /// <summary>The stage that activates the part, as the staging list numbers it, or -1.</summary>
        public int Stage { get; }

        /// <summary>True for a decoupler, separator or launch clamp: what takes the parts beyond it away when its stage fires.</summary>
        public bool Separator { get; }

        /// <summary>Where the part sits in the craft's frame, in metres.</summary>
        public double X { get; }
        public double Y { get; }
        public double Z { get; }
    }

    /// <summary>
    /// The arrangements of parts a craft flies in as its stages fire, worked out
    /// the way the prediction's own staging does: a part leaves when the
    /// highest-staged separator between it and the root fires.
    /// </summary>
    internal static class AeroConfigurations
    {
        /// <summary>
        /// Each distinct arrangement, the whole craft first and then the craft
        /// after each stage that takes parts away, in the order the stages fire.
        /// Each is the part ids sorted in ordinal order.
        /// </summary>
        public static List<List<string>> Walk(IReadOnlyList<ConfigPart> parts)
        {
            var byId = parts.ToDictionary(p => p.Id);
            var dropStage = new Dictionary<string, int>();
            foreach (var part in parts)
            {
                var drop = -1;
                var seen = 0;
                for (var q = part; q != null && seen <= parts.Count; seen++)
                {
                    if (q.Separator)
                    {
                        drop = Math.Max(drop, q.Stage);
                    }

                    q = q.ParentId != null && byId.TryGetValue(q.ParentId, out var up) ? up : null;
                }

                dropStage[part.Id] = drop;
            }

            var configurations = new List<List<string>>();
            void Add(IEnumerable<string> ids)
            {
                var sorted = ids.OrderBy(i => i, StringComparer.Ordinal).ToList();
                if (sorted.Count > 0 && !configurations.Any(c => c.SequenceEqual(sorted)))
                {
                    configurations.Add(sorted);
                }
            }

            Add(parts.Select(p => p.Id));
            var first = Math.Max(-1, parts.Select(p => p.Stage).DefaultIfEmpty(-1).Max());
            for (var fired = first; fired >= 0; fired--)
            {
                Add(parts.Where(p => dropStage[p.Id] < fired).Select(p => p.Id));
            }

            return configurations;
        }

        /// <summary>
        /// The key that names the craft, from its parts and where they sit: each
        /// part sorted by id in ordinal order as <c>id@x,y,z</c> in whole
        /// millimetres, rounded as <c>floor(metres * 1000 + 0.5)</c>, joined with
        /// <c>;</c>.
        /// </summary>
        public static string CraftKey(IEnumerable<ConfigPart> parts)
        {
            string Mm(double metres) => Math.Floor((metres * 1000) + 0.5).ToString("0", CultureInfo.InvariantCulture);
            var text = new StringBuilder();
            foreach (var p in parts.OrderBy(p => p.Id, StringComparer.Ordinal))
            {
                if (text.Length > 0)
                {
                    text.Append(';');
                }

                text.Append(p.Id).Append('@').Append(Mm(p.X)).Append(',').Append(Mm(p.Y)).Append(',').Append(Mm(p.Z));
            }

            return text.ToString();
        }
    }
}
