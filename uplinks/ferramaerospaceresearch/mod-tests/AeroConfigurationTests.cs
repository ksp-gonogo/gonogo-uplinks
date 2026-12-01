using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroConfigurationTests
    {
        private static (List<ConfigPart> Parts, List<List<string>> Configurations) Fixture()
        {
            var path = Path.Combine(AppContext.BaseDirectory, "fixtures", "part-sets.json");
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            var parts = doc.RootElement.GetProperty("parts").EnumerateArray().Select(p => new ConfigPart(
                p.GetProperty("id").GetString()!,
                p.GetProperty("parentId").ValueKind == JsonValueKind.Null ? null : p.GetProperty("parentId").GetString(),
                p.GetProperty("stage").GetInt32(),
                p.TryGetProperty("decoupler", out var d) && d.GetBoolean())).ToList();
            var configurations = doc.RootElement.GetProperty("configurations").EnumerateArray()
                .Select(c => c.EnumerateArray().Select(x => x.GetString()!).ToList()).ToList();
            return (parts, configurations);
        }

        [Fact]
        public void The_walk_gives_the_part_sets_of_the_shared_fixture_which_the_prediction_staging_must_also_give()
        {
            var (parts, expected) = Fixture();
            var walked = AeroConfigurations.Walk(parts);
            Assert.Equal(expected.Count, walked.Count);
            for (var i = 0; i < expected.Count; i++)
            {
                Assert.Equal(expected[i], walked[i]);
            }
        }

        [Fact]
        public void A_part_leaves_at_the_highest_staged_separator_between_it_and_the_root()
        {
            var parts = new List<ConfigPart>
            {
                new ConfigPart("root", null, 0, false),
                new ConfigPart("low", "root", 1, true),
                new ConfigPart("high", "low", 3, true),
                new ConfigPart("tail", "high", -1, false),
            };
            var walked = AeroConfigurations.Walk(parts);
            Assert.Equal(new[] { "high", "low", "root", "tail" }, walked[0]);
            Assert.Equal(new[] { "low", "root" }, walked[1]);
            Assert.Equal(new[] { "root" }, walked[2]);
            Assert.Equal(3, walked.Count);
        }

        [Fact]
        public void A_craft_with_no_staging_has_one_configuration()
        {
            var parts = new List<ConfigPart> { new ConfigPart("a", null, -1, false), new ConfigPart("b", "a", -1, false) };
            Assert.Single(AeroConfigurations.Walk(parts));
        }

        [Fact]
        public void Ids_are_sorted_in_ordinal_order()
        {
            var parts = new List<ConfigPart> { new ConfigPart("b", null, -1, false), new ConfigPart("B", "b", -1, false), new ConfigPart("a", "b", -1, false) };
            Assert.Equal(new[] { "B", "a", "b" }, AeroConfigurations.Walk(parts).Single());
        }

        [Fact]
        public void The_craft_key_names_parts_and_positions_in_whole_millimetres()
        {
            var parts = new[]
            {
                new ConfigPart("2", null, -1, false, 0.0004, -1.2345, 10),
                new ConfigPart("1", "2", -1, false, -0.0005, 0, 0.0015),
            };
            Assert.Equal("1@0,0,2;2@0,-1234,10000", AeroConfigurations.CraftKey(parts));
        }

        [Fact]
        public void The_craft_key_changes_when_a_part_moves_a_millimetre()
        {
            var before = AeroConfigurations.CraftKey(new[] { new ConfigPart("1", null, -1, false, 0, 1, 0) });
            var after = AeroConfigurations.CraftKey(new[] { new ConfigPart("1", null, -1, false, 0, 1.001, 0) });
            Assert.NotEqual(before, after);
        }
    }
}
