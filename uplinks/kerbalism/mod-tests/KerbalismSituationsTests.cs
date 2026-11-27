using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismSituationsTests
    {
        /* A star or a gas giant: air and no ground. */
        [Theory]
        [InlineData("SrfLanded")]
        [InlineData("Surface")]
        [InlineData("SrfSplashed")]
        public void A_body_with_no_solid_surface_has_no_situation_on_the_ground(string situation)
        {
            Assert.False(KerbalismSituations.OnBody(situation, hasSolidSurface: false, ocean: false, atmosphere: true));
            Assert.False(KerbalismSituations.OnBody(situation, hasSolidSurface: false, ocean: true, atmosphere: true));
        }

        [Fact]
        public void A_splash_needs_an_ocean_as_well_as_ground()
        {
            Assert.True(KerbalismSituations.OnBody("SrfSplashed", hasSolidSurface: true, ocean: true, atmosphere: true));
            Assert.False(KerbalismSituations.OnBody("SrfSplashed", hasSolidSurface: true, ocean: false, atmosphere: true));
            Assert.True(KerbalismSituations.OnBody("SrfLanded", hasSolidSurface: true, ocean: false, atmosphere: false));
        }

        [Theory]
        [InlineData("FlyingLow")]
        [InlineData("FlyingHigh")]
        [InlineData("Flying")]
        public void Flying_needs_air(string situation)
        {
            Assert.True(KerbalismSituations.OnBody(situation, hasSolidSurface: false, ocean: false, atmosphere: true));
            Assert.False(KerbalismSituations.OnBody(situation, hasSolidSurface: true, ocean: false, atmosphere: false));
        }

        [Theory]
        [InlineData("InSpaceLow")]
        [InlineData("InSpaceHigh")]
        [InlineData("Space")]
        [InlineData("BodyGlobal")]
        public void Space_is_there_about_every_body(string situation)
        {
            Assert.True(KerbalismSituations.OnBody(situation, hasSolidSurface: false, ocean: false, atmosphere: false));
        }

        [Theory]
        [InlineData(null, false)]
        [InlineData(0, false)]
        [InlineData(1, false)]
        [InlineData(2, true)]
        [InlineData(9, true)]
        public void A_body_splits_a_subject_by_its_map_only_with_more_than_one_biome(int? biomes, bool split)
        {
            Assert.Equal(split, KerbalismSituations.SplitsByMap(biomes));
        }

        [Fact]
        public void A_situation_this_does_not_know_is_kept_so_nothing_is_dropped_by_guesswork()
        {
            Assert.True(KerbalismSituations.OnBody("SomethingNew", hasSolidSurface: false, ocean: false, atmosphere: false));
        }
    }
}
