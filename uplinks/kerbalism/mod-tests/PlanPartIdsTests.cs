using System;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    /// <summary>
    /// A plan names each part by the id its scene's parts Topic uses: <c>editor.parts</c>
    /// keys by persistent id, <c>vessel.parts</c> and every other flight Topic by flight id.
    /// A flight plan keyed by persistent id joins to no part, and every process and device
    /// drops out of the prediction. Read as source, because the readers take live parts.
    /// </summary>
    public class PlanPartIdsTests
    {
        [Fact]
        public void a_part_is_named_by_its_flight_id_in_flight_and_its_persistent_id_in_the_editor()
        {
            var source = UplinkSource.Read("KerbalismReflection.cs");
            Assert.Contains("(inFlight ? part.flightID : part.persistentId)", source);
        }

        [Theory]
        [InlineData("EditorProcesses")]
        [InlineData("EditorDevices")]
        [InlineData("EditorExperiments")]
        public void every_plan_reader_names_parts_through_the_scene_s_id(string reader)
        {
            var source = UplinkSource.Read("KerbalismReflection.cs");
            var start = source.IndexOf(" " + reader + "(IEnumerable<Part>? parts, bool inFlight = false)", StringComparison.Ordinal);
            Assert.True(start >= 0, reader + " must take inFlight");
            var body = source.Substring(start, 600);
            Assert.Contains("PlanPartId(part, inFlight)", body);
            Assert.DoesNotContain("persistentId", body);
        }

        [Fact]
        public void the_flight_capture_reads_every_part_by_its_flight_id()
        {
            var source = UplinkSource.Read("KerbalismUplink.cs");
            Assert.Contains("EditorProcesses(vessel.parts, inFlight: true)", source);
            Assert.Contains("EditorDevices(vessel.parts, inFlight: true)", source);
            Assert.Contains("EditorExperiments(vessel.parts, inFlight: true)", source);
        }
    }
}
