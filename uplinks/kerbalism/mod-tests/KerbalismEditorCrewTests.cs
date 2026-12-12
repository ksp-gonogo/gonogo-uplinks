using System.Collections.Generic;
using System.Text.RegularExpressions;
using GonogoKerbalismUplink.Tests;
using Xunit;

namespace Gonogo.KerbalismUplink.Tests
{
    public class KerbalismEditorCrewTests
    {
        private sealed class FakeManifest : IEditorCrewManifest<string>
        {
            public bool IsRead { get; set; } = true;
            public int Seated = 2;
            public int Seats = 5;
            public int Reads;

            public int SeatedCount() { Reads++; return Seated; }
            public int SeatCount() { Reads++; return Seats; }
            public IReadOnlyList<string> PartCrew(uint craftId) { Reads++; return new[] { "Jeb" }; }
        }

        [Fact]
        public void Repeated_plan_samples_read_only_through_the_seam()
        {
            var fake = new FakeManifest();
            for (var i = 0; i < 10; i++)
            {
                var counts = EditorCrewCounts.Read(fake);
                Assert.Equal(2, counts!.Value.Crew);
                Assert.Equal(5, counts.Value.Capacity);
            }
            Assert.Equal(20, fake.Reads);
        }

        [Fact]
        public void No_manifest_is_no_counts()
        {
            Assert.Null(EditorCrewCounts.Read(new FakeManifest { IsRead = false }));
            Assert.Null(EditorCrewCounts.Read<string>(null));
        }

        [Fact]
        public void The_real_seam_reads_ShipConstruction_ShipManifest_only()
        {
            var seam = UplinkSource.Read("KerbalismShipManifest.cs");
            Assert.Contains("ShipConstruction.ShipManifest", seam);
            Assert.DoesNotContain("CrewAssignmentDialog", seam);
            Assert.DoesNotMatch(new Regex(@"GetManifest\s*\("), seam);
        }

        [Theory]
        [InlineData("KerbalismUplink.cs")]
        [InlineData("KerbalismReflection.cs")]
        public void No_plan_read_goes_through_the_cloning_getter(string file)
        {
            Assert.DoesNotMatch(new Regex(@"\bGetManifest\s*\("), UplinkSource.Read(file));
        }
    }
}
