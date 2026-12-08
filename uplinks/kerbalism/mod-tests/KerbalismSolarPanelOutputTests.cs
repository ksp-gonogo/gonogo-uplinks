using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismSolarPanelOutputTests
    {
        private sealed class SolarPanelFixer
        {
            public double currentOutput;
            public double nominalRate = 1.4;
            public string resourceName = "ElectricCharge";
        }

        private sealed class ModuleDeployableSolarPanel
        {
            public float flowRate;
        }

        [Fact]
        public void A_fixer_reports_the_rate_the_craft_is_charged_at()
        {
            var sum = KerbalismSolarPanelOutput.Sum(new object[] { new ModuleDeployableSolarPanel { flowRate = 0 }, new SolarPanelFixer { currentOutput = 0.35 } });

            Assert.NotNull(sum);
            Assert.Equal(0.35, sum!.Rate, 6);
            Assert.Equal(1.4, sum.Nominal, 6);
            Assert.Equal("ElectricCharge", sum.Resource);
        }

        [Fact]
        public void A_shaded_fixer_reports_zero_which_is_a_figure_not_an_absence()
        {
            var sum = KerbalismSolarPanelOutput.Sum(new object[] { new SolarPanelFixer { currentOutput = 0 } });

            Assert.NotNull(sum);
            Assert.Equal(0, sum!.Rate);
        }

        [Fact]
        public void Two_fixers_on_one_part_add()
        {
            var sum = KerbalismSolarPanelOutput.Sum(new object[] { new SolarPanelFixer { currentOutput = 0.2 }, new SolarPanelFixer { currentOutput = 0.3 } });

            Assert.Equal(0.5, sum!.Rate, 6);
            Assert.Equal(2.8, sum.Nominal, 6);
        }

        [Fact]
        public void A_part_with_no_fixer_answers_nothing_so_stock_stands()
        {
            Assert.Null(KerbalismSolarPanelOutput.Sum(new object[] { new ModuleDeployableSolarPanel { flowRate = 1.2f } }));
            Assert.Null(KerbalismSolarPanelOutput.Sum(new List<object?>()));
        }

        [Fact]
        public void A_fixer_that_cannot_be_read_answers_nothing_rather_than_zero()
        {
            Assert.Null(KerbalismSolarPanelOutput.Sum(new object[] { new SolarPanelFixer { currentOutput = double.NaN } }));
        }

        [Fact]
        public void A_fixer_charging_another_resource_is_not_added_to_charge()
        {
            var sum = KerbalismSolarPanelOutput.Sum(new object[]
            {
                new SolarPanelFixer { currentOutput = 0.4 },
                new SolarPanelFixer { currentOutput = 9, resourceName = "Other" },
            });

            Assert.Equal(0.4, sum!.Rate, 6);
        }
    }
}
