using System.Linq;
using System.Text.RegularExpressions;
using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismPartTitleTests
    {
        [Fact]
        public void A_transparent_sort_key_is_dropped_with_its_content()
        {
            Assert.Equal(
                "Gravity Ring",
                KerbalismPartTitle.Plain("<size=1><color=#00000000>19</color></size>Gravity Ring"));
        }

        [Fact]
        public void A_visible_colour_keeps_its_text_and_loses_its_tags()
        {
            Assert.Equal(
                "Gravity Ring Reliability",
                KerbalismPartTitle.Plain("Gravity Ring <color=#CCCCCC>Reliability</color>"));
        }

        [Fact]
        public void Bold_italic_and_size_tags_are_stripped()
        {
            Assert.Equal("Mk1 Pod", KerbalismPartTitle.Plain("<b><i>Mk1</i></b> <size=12>Pod</size>"));
        }

        [Fact]
        public void A_plain_title_is_unchanged()
        {
            Assert.Equal("Mk1-3 Command Pod", KerbalismPartTitle.Plain("Mk1-3 Command Pod"));
        }

        [Fact]
        public void Null_stays_null()
        {
            Assert.Null(KerbalismPartTitle.Plain(null));
        }

        /// <summary>
        /// The sites that read a part's title off a live <c>Part</c> cannot load here, so their
        /// source is read: every one must hand the title through <see cref="KerbalismPartTitle.Plain"/>.
        /// </summary>
        [Theory]
        [InlineData("KerbalismReflection.cs")]
        [InlineData("KerbalismIsruBackend.cs")]
        public void Every_part_title_read_off_a_part_is_made_plain(string file)
        {
            var reads = UplinkSource.Read(file)
                .Split('\n')
                .Where(line => Regex.IsMatch(line, @"partInfo\s*(\?\.|\.)\s*title"))
                .ToList();
            Assert.NotEmpty(reads);
            Assert.All(reads, line => Assert.Contains("KerbalismPartTitle.Plain(", line));
        }
    }
}
