using System;
using System.Linq;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroFrameTests
    {
        private static readonly double[] Fwd = { 0, 0, 1 };
        private static readonly double[] Right = { 1, 0, 0 };
        private static readonly double[] Up = { 0, 1, 0 };

        [Fact]
        public void The_wind_axes_are_orthonormal_and_the_velocity_follows_alpha_and_beta()
        {
            var (v, l, s) = AeroFrame.WindAxes(10, 4, Fwd, Right, Up);
            Assert.Equal(1, AeroFrame.Dot(v, v), 9);
            Assert.Equal(1, AeroFrame.Dot(l, l), 9);
            Assert.Equal(1, AeroFrame.Dot(s, s), 9);
            Assert.Equal(0, AeroFrame.Dot(v, l), 9);
            Assert.Equal(0, AeroFrame.Dot(v, s), 9);
            Assert.Equal(0, AeroFrame.Dot(l, s), 9);
            /* Positive alpha has the craft moving down in its own axes, positive beta to its right. */
            Assert.True(AeroFrame.Dot(v, Up) < 0);
            Assert.True(AeroFrame.Dot(v, Right) > 0);
            Assert.True(AeroFrame.Dot(v, Fwd) > 0.9);
        }

        [Theory]
        [InlineData(-180)]
        [InlineData(-150)]
        [InlineData(-120)]
        [InlineData(-90)]
        [InlineData(0)]
        [InlineData(60)]
        [InlineData(120)]
        [InlineData(150)]
        [InlineData(180)]
        public void Drag_opposes_the_velocity_at_every_angle_of_attack_including_a_craft_moving_backward(double alpha)
        {
            var (v, l, s) = AeroFrame.WindAxes(alpha, 0, Fwd, Right, Up);
            var area = new AeroFrame.Reference(10, 2, 3);
            var entry = AeroFrame.ToWorld(0.3, 0.7, 0, 0, 0, 0, area, v, l, s);
            Assert.Equal(Math.Sign(Math.Cos(alpha * Math.PI / 180)), Math.Sign(AeroFrame.Dot(v, Fwd)));
            Assert.True((entry[0] * v[0]) + (entry[1] * v[1]) + (entry[2] * v[2]) < 0);
        }

        [Fact]
        public void Drag_opposes_the_velocity_and_lift_is_up_for_a_positive_lift_coefficient()
        {
            var (v, l, s) = AeroFrame.WindAxes(0, 0, Fwd, Right, Up);
            var area = new AeroFrame.Reference(10, 2, 3);
            var entry = AeroFrame.ToWorld(0.5, 0.1, 0, 0, 0, 0, area, v, l, s);
            Assert.Equal(-1.0, entry[2], 9);
            Assert.Equal(5.0, entry[1], 9);
            Assert.Equal(0, entry[0], 9);
        }

        [Fact]
        public void The_moment_is_the_negative_of_what_FAR_reports_and_is_scaled_by_chord_and_half_span()
        {
            var (v, l, s) = AeroFrame.WindAxes(0, 0, Fwd, Right, Up);
            var area = new AeroFrame.Reference(10, 2, 3);
            var entry = AeroFrame.ToWorld(0, 0, 0.1, 0, 0.2, 0.3, area, v, l, s);
            var expected = new[]
            {
                -((0.1 * 10 * 2 * s[0]) + (0.2 * 10 * 3 * l[0]) + (0.3 * 10 * 3 * v[0])),
                -((0.1 * 10 * 2 * s[1]) + (0.2 * 10 * 3 * l[1]) + (0.3 * 10 * 3 * v[1])),
                -((0.1 * 10 * 2 * s[2]) + (0.2 * 10 * 3 * l[2]) + (0.3 * 10 * 3 * v[2])),
            };
            for (var k = 0; k < 3; k++)
            {
                Assert.Equal(expected[k], entry[3 + k], 9);
            }
        }

        [Fact]
        public void The_reference_is_the_wing_sums_or_the_body_when_there_is_no_wing_area()
        {
            var wings = new[] { new AeroFrame.Wing(2, 1, 4), new AeroFrame.Wing(6, 3, 2) };
            var r = AeroFrame.ReferenceOf(wings, 99, 99);
            Assert.Equal(8, r.Area, 9);
            Assert.Equal((2 * 1 + 6 * 3) / 8.0, r.MeanChord, 9);
            Assert.Equal((2 * 4 + 6 * 2) / 8.0, r.HalfSpan, 9);

            var body = AeroFrame.ReferenceOf(Enumerable.Empty<AeroFrame.Wing>(), 12.5, 30);
            Assert.Equal(12.5, body.Area);
            Assert.Equal(30, body.MeanChord);
            Assert.Equal(1, body.HalfSpan);
        }

        [Fact]
        public void A_vector_moves_into_the_craft_axes_by_its_components_along_them()
        {
            var axes = new[] { new[] { 0.0, 0, 1 }, new[] { 1.0, 0, 0 }, new[] { 0.0, 1, 0 } };
            var local = AeroFrame.ToCraft(new[] { 1.0, 2, 3 }, axes);
            Assert.Equal(new[] { 3.0, 1, 2 }, local);
            var entry = AeroFrame.EntryToCraft(new[] { 1.0, 2, 3, 4, 5, 6 }, axes);
            Assert.Equal(new[] { 3.0, 1, 2, 6, 4, 5 }, entry);
        }
    }
}
