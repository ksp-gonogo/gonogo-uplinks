using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroBuildGuardTests
    {
        [Fact]
        public void An_unchanged_craft_with_FAR_idle_keeps_building()
        {
            Assert.Equal(AeroBuildVerdict.Continue, AeroBuildGuard.Check("k1", "k1", false));
        }

        [Fact]
        public void A_craft_key_that_moved_abandons_the_build_without_restoring_the_old_snapshot()
        {
            Assert.Equal(AeroBuildVerdict.AbandonWithoutRestore, AeroBuildGuard.Check("k1", "k2", false));
        }

        [Fact]
        public void FAR_voxelising_its_own_instance_abandons_the_build()
        {
            Assert.Equal(AeroBuildVerdict.AbandonWithoutRestore, AeroBuildGuard.Check("k1", "k1", true));
        }

        [Fact]
        public void An_empty_editor_abandons_the_build()
        {
            Assert.Equal(AeroBuildVerdict.AbandonWithoutRestore, AeroBuildGuard.Check("k1", null, false));
        }
    }
}
