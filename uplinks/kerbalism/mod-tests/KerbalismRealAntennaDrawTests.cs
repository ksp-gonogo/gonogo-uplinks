using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismRealAntennaDrawTests
    {
        private enum AntennaCondition { Enabled, Disabled, PermanentShutdown, Broken }

        private class RealAntenna
        {
            public RealAntenna(float idle, float linear) { Idle = idle; Linear = linear; }
            private float Idle { get; }
            private float Linear { get; }
            public virtual float IdlePowerDraw => Idle;
            public virtual float PowerDrawLinear => Linear;
        }

        private sealed class RealAntennaDigital : RealAntenna
        {
            public RealAntennaDigital(float idle, float linear) : base(idle, linear) { }
        }

        private sealed class ModuleRealAntenna
        {
            public AntennaCondition Condition = AntennaCondition.Enabled;
            public RealAntenna? RAAntenna;
        }

        private sealed class NoCondition
        {
            public RealAntenna RAAntenna = new RealAntenna(0.01f, 1000f);
        }

        private sealed class NoLinear
        {
            public sealed class Antenna { public float IdlePowerDraw => 0.01f; }
            public AntennaCondition Condition = AntennaCondition.Enabled;
            public Antenna RAAntenna = new Antenna();
        }

        [Fact]
        public void Enabled_antennas_sum_their_idle_draw_and_span_their_sending_draw()
        {
            var raw = new AntennaRaw();
            KerbalismRealAntennaDraw.Add(raw, new ModuleRealAntenna { RAAntenna = new RealAntennaDigital(0.025f, 2_000_000f) });
            KerbalismRealAntennaDraw.Add(raw, new ModuleRealAntenna { RAAntenna = new RealAntennaDigital(0.005f, 50_000f) });

            Assert.Null(raw.NotRead);
            Assert.Equal(0.03, raw.RealAntennasIdleDraw!.Value, 6);
            Assert.Equal(0.05, raw.RealAntennasSendingLeast!.Value, 6);
            Assert.Equal(2.0, raw.RealAntennasSendingMost!.Value, 6);
            Assert.Equal(0.0, raw.SendingDraw);
            Assert.Equal(0.0, raw.InternalDraw);
        }

        [Fact]
        public void An_antenna_that_is_not_enabled_adds_nothing_but_still_marks_the_craft()
        {
            var raw = new AntennaRaw();
            KerbalismRealAntennaDraw.Add(raw, new ModuleRealAntenna
            {
                Condition = AntennaCondition.Disabled,
                RAAntenna = new RealAntenna(0.025f, 2_000_000f),
            });

            Assert.Null(raw.NotRead);
            Assert.Equal(0.0, raw.RealAntennasIdleDraw);
            Assert.Null(raw.RealAntennasSendingLeast);
            Assert.Null(raw.RealAntennasSendingMost);
        }

        [Fact]
        public void A_member_that_cannot_be_read_is_named()
        {
            var noCondition = new AntennaRaw();
            KerbalismRealAntennaDraw.Add(noCondition, new NoCondition());
            Assert.Equal("a RealAntennas antenna's Condition could not be read", noCondition.NotRead);

            var noAntenna = new AntennaRaw();
            KerbalismRealAntennaDraw.Add(noAntenna, new ModuleRealAntenna());
            Assert.Equal("a RealAntennas antenna's RAAntenna could not be read", noAntenna.NotRead);

            var noLinear = new AntennaRaw();
            KerbalismRealAntennaDraw.Add(noLinear, new NoLinear());
            Assert.Equal("a RealAntennas antenna's RAAntenna.PowerDrawLinear could not be read", noLinear.NotRead);
            Assert.Null(noLinear.RealAntennasSendingMost);
        }
    }
}
