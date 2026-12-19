using System;
using System.IO;
using System.Runtime.CompilerServices;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class SimCoverageTests
    {
        /// <summary>Set to 1 to write the coverage the bindings give into the Script Editor's file instead of comparing.</summary>
        const string UpdateSwitch = "GONOGO_KOS_COVERAGE_UPDATE";

        public SimCoverageTests() => HeadlessKos.Start();

        static string EditorFile([CallerFilePath] string here = "") =>
            Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "client", "src", "ScriptEditor", "kosCoverage.g.ts"));

        [Fact]
        public void The_Script_Editor_marks_the_reads_the_bindings_leave_out()
        {
            var made = SimCoverage.Module();
            if (Environment.GetEnvironmentVariable(UpdateSwitch) == "1")
            {
                File.WriteAllText(EditorFile(), made);
                return;
            }
            Assert.True(File.Exists(EditorFile()), $"{EditorFile()} is missing; run this test with {UpdateSwitch}=1");
            Assert.True(File.ReadAllText(EditorFile()) == made, $"{EditorFile()} no longer matches the bindings; run this test with {UpdateSwitch}=1");
        }

        [Fact]
        public void The_coverage_names_what_the_prediction_answers_and_what_it_does_not()
        {
            var made = SimCoverage.Module();

            Assert.Contains("    SHIP: \"Vessel\",", made);
            Assert.Contains("    ALT: \"Altitudes\",", made);
            Assert.Contains("\"KUNIVERSE\"", made);
            Assert.Contains("      ORBIT: \"ShipOrbit\",", made);
            Assert.Contains("      LIQUIDFUEL: null,", made);
            Assert.Contains("\"VESSEL\"", made);
            Assert.DoesNotContain("\"HEADING\"", made.Substring(made.IndexOf("gameOnlyFunctions", StringComparison.Ordinal)));
            Assert.DoesNotContain("SENSORS", made);
        }
    }
}
