// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// The outside-edit merge, on the four cases checked when live editing was
    /// approved: an edit outside Gonogo landing while two screens type.
    /// </summary>
    public class KosLineMergeTests
    {
        private const string Base =
            "PARAMETER min_fuel.\n" +
            "// stage when a tank runs dry\n" +
            "FUNCTION stage_when_empty {\n" +
            "  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }\n" +
            "}";

        [Fact]
        public void EditsOnOtherLines_AllKept_TheOutsideOneMarked()
        {
            var live = Base.Replace("PARAMETER min_fuel.", "PARAMETER threshold.").Replace("< min_fuel", "< threshold");
            var disk = Base.Replace("runs dry", "runs dry (edited in VS Code)");

            var merged = KosLineMerge.Merge(Base, live, disk, out var regions);

            Assert.Equal(
                "PARAMETER threshold.\n" +
                "// stage when a tank runs dry (edited in VS Code)\n" +
                "FUNCTION stage_when_empty {\n" +
                "  IF STAGE:LIQUIDFUEL < threshold { STAGE. }\n" +
                "}",
                merged);
            var region = Assert.Single(regions);
            Assert.False(region.Clash);
            Assert.Equal("// stage when a tank runs dry (edited in VS Code)", merged.Substring(region.From, region.To - region.From));
        }

        [Fact]
        public void BothOnOneLine_DifferentWords_MergeByCharacter()
        {
            var live = Base.Replace("< min_fuel", "< threshold");
            var disk = Base.Replace("< min_fuel {", "< min_fuel * 2 {");

            var merged = KosLineMerge.Merge(Base, live, disk, out var regions);

            Assert.Contains("  IF STAGE:LIQUIDFUEL < threshold * 2 { STAGE. }", merged);
            Assert.False(Assert.Single(regions).Clash);
        }

        [Fact]
        public void BothAddAfterTheSamePoint_BothKept()
        {
            var live = Base.Replace("STAGE. }", "STAGE. PRINT \"staged\". }");
            var disk = Base.Replace("STAGE. }", "STAGE. WAIT 0.5. }");

            var merged = KosLineMerge.Merge(Base, live, disk, out var regions);

            Assert.Contains("  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. PRINT \"staged\". WAIT 0.5. }", merged);
            Assert.False(Assert.Single(regions).Clash);
        }

        [Fact]
        public void BothReplaceTheSameWord_KeepsBothLines_AsAClash()
        {
            var live = Base.Replace("< min_fuel {", "< threshold {");
            var disk = Base.Replace("< min_fuel {", "< 0.1 {");

            var merged = KosLineMerge.Merge(Base, live, disk, out var regions);

            Assert.Contains("  IF STAGE:LIQUIDFUEL < threshold { STAGE. }\n  IF STAGE:LIQUIDFUEL < 0.1 { STAGE. }", merged);
            var region = Assert.Single(regions);
            Assert.True(region.Clash);
            Assert.Equal(
                "  IF STAGE:LIQUIDFUEL < threshold { STAGE. }\n  IF STAGE:LIQUIDFUEL < 0.1 { STAGE. }",
                merged.Substring(region.From, region.To - region.From));
        }

        [Fact]
        public void TypingAtTheEndOfALineRewrittenOutside_KeepsBothLines_AsAClash()
        {
            var live = Base.Replace("runs dry", "runs dry// typed here");
            var disk = Base.Replace("// stage when a tank runs dry", "// edited on disk");

            var merged = KosLineMerge.Merge(Base, live, disk, out var regions);

            Assert.Contains("// stage when a tank runs dry// typed here\n// edited on disk\n", merged);
            Assert.True(Assert.Single(regions).Clash);
        }

        [Fact]
        public void NothingTypedLive_IsTheOutsideTextExactly()
        {
            var disk = Base + "\nPRINT \"done\".";

            Assert.Equal(disk, KosLineMerge.Merge(Base, Base, disk, out var regions));
            Assert.Single(regions);
        }

        [Fact]
        public void NothingChangedOutside_IsTheLiveText_Unmarked()
        {
            var live = "// mine\n" + Base;

            Assert.Equal(live, KosLineMerge.Merge(Base, live, Base, out var regions));
            Assert.Empty(regions);
        }

        [Fact]
        public void LinesDeletedOutside_AreDeleted()
        {
            var disk = Base.Replace("// stage when a tank runs dry\n", "");

            Assert.Equal(disk, KosLineMerge.Merge(Base, Base, disk, out _));
        }

        [Fact]
        public void Distance_CountsChangedLines()
        {
            Assert.Equal(0, KosLineMerge.Distance(Base, Base));
            Assert.Equal(2, KosLineMerge.Distance(Base, Base.Replace("runs dry", "runs out")));
        }

        [Theory]
        [InlineData("abc", "abc")]
        [InlineData("abc", "abXc")]
        [InlineData("abc", "")]
        [InlineData("", "a\nb")]
        [InlineData("line one\nline two", "line one\nline 2\nline three")]
        public void ChangeJson_TakesOneTextToTheOther(string from, string to)
        {
            Assert.Equal(to, KosChangeSet.Apply(from, KosLineMerge.ChangeJson(from, to)));
        }
    
        [Fact]
        public void BothSidesRewritingEveryLineOfALargeFile_KeepsBoth_WithBoundedMemory()
        {
            var lines = new string[400];
            for (var k = 0; k < lines.Length; k++)
            {
                lines[k] = "SET value" + k + " TO " + k + " * 2.";
            }
            var baseText = string.Join("\n", lines);
            var live = string.Join("\n", System.Array.ConvertAll(lines, l => l + " // checked"));
            var disk = string.Join("\n", System.Array.ConvertAll(lines, l => "    " + l.ToLowerInvariant()));

            var before = System.GC.GetAllocatedBytesForCurrentThread();
            var merged = KosLineMerge.Merge(baseText, live, disk, out var regions);
            var allocated = System.GC.GetAllocatedBytesForCurrentThread() - before;

            Assert.True(allocated < 64L * 1024 * 1024, "the merge allocated " + allocated + " bytes");
            Assert.Contains(live, merged);
            Assert.Contains(disk, merged);
            Assert.Contains(regions, r => r.Clash);
        }

        [Fact]
        public void Distance_OnLargeTextsThatShareNothing_HasBoundedMemory()
        {
            var a = new string[3000];
            var b = new string[3000];
            for (var k = 0; k < a.Length; k++)
            {
                a[k] = "a" + k;
                b[k] = "b" + k;
            }

            var before = System.GC.GetAllocatedBytesForCurrentThread();
            var distance = KosLineMerge.Distance(string.Join("\n", a), string.Join("\n", b));
            var allocated = System.GC.GetAllocatedBytesForCurrentThread() - before;

            Assert.Equal(6000, distance);
            Assert.True(allocated < 24L * 1024 * 1024, "Distance allocated " + allocated + " bytes");
        }
    }
}
