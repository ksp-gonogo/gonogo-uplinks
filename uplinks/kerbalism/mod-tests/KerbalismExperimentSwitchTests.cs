using System.Linq;
using Gonogo.KerbalismUplink;
using Sitrep.Contract;
using GonogoKerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismExperimentSwitchTests
    {
        private sealed class Module
        {
            public string Id = "";
            public bool Enabled;
        }

        [Fact]
        public void An_experiment_the_parts_configuration_has_switched_off_is_not_one_of_the_crafts_instruments()
        {
            var modules = new[]
            {
                new Module { Id = "goo", Enabled = true },
                new Module { Id = "magnetometer", Enabled = false },
                new Module { Id = "thermometer", Enabled = true },
            };
            var fitted = KerbalismExperimentSwitch.Fitted(modules, m => m.Enabled).Select(m => m.Id);
            Assert.Equal(new[] { "goo", "thermometer" }, fitted);
        }

        [Fact]
        public void Switching_one_the_configuration_has_switched_off_is_refused_with_the_reason()
        {
            var refusal = KerbalismExperimentSwitch.RefusalFor(moduleEnabled: false);
            Assert.NotNull(refusal);
            Assert.Equal(RunSwitchOutcome.Unavailable, refusal!.Outcome);
            Assert.Equal(KerbalismExperimentSwitch.NotFitted, refusal.Reason);
            var answer = KerbalismRunAnswer.From(refusal);
            Assert.False(answer.Success);
        }

        [Fact]
        public void One_the_configuration_has_left_on_is_switched_as_before()
        {
            Assert.Null(KerbalismExperimentSwitch.RefusalFor(moduleEnabled: true));
        }
    }
}
