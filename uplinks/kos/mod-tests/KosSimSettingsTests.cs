using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using Gonogo.KosUplink;
using Xunit;

namespace Gonogo.KosUplink.Tests
{
    public class KosSimSettingsTests
    {
        [Theory]
        [InlineData(null, 8, 3)]
        [InlineData("auto", 8, 3)]
        [InlineData("", 4, 1)]
        [InlineData("2.5", 16, 3)]
        [InlineData("1", 8, 1)]
        [InlineData("2", 8, 2)]
        [InlineData("5", 4, 5)]
        [InlineData("0", 8, 1)]
        [InlineData("-3", 8, 1)]
        [InlineData("99", 8, 8)]
        public void The_threads_are_the_number_asked_for_kept_in_range_or_the_mods_own_choice(string? threads, int processors, int expected)
        {
            var settings = KosSimSettings.Read(name => name == "threads" ? threads : null);

            Assert.Equal(expected, settings.ThreadsOn(processors));
        }

        [Fact]
        public void The_shipped_file_names_every_setting_and_leaves_the_choice_to_the_mod()
        {
            var lines = File.ReadAllLines(Path.Combine(ModDir(), "GonogoKosUplink.cfg")).Select(l => l.Trim())
                .SkipWhile(l => l != KosSimSettings.NodeName).ToList();
            var asked = new List<string>();
            var settings = KosSimSettings.Read(name =>
            {
                asked.Add(name);
                return lines.Single(l => l.StartsWith(name + " =")).Split('=')[1].Trim();
            });

            Assert.Equal(new[] { "threads" }, asked);
            Assert.Null(settings.Threads);
        }

        static string ModDir([CallerFilePath] string here = "") => Path.Combine(Path.GetDirectoryName(here)!, "..", "mod");
    }
}
