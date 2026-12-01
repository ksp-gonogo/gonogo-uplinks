using System;
using System.Collections.Generic;
using System.Linq;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroTableTests
    {
        private static readonly double[] Densities = { 1.2, 0.4, 0.05 };

        /// <summary>A smooth made-up coefficient field: separable pieces, so interpolation can reproduce it.</summary>
        private static double[] Field(SamplePoint p)
        {
            var a = Math.Sin(p.Alpha * Math.PI / 180);
            var rho = Math.Log(Densities[p.Density]);
            return new[]
            {
                (0.4 * a) + (0.1 * p.Mach),
                1 + (0.02 * p.Beta) + (0.01 * p.Mach),
                (0.3 * Math.Cos(p.Alpha * Math.PI / 90)) + (0.05 * p.Pitch),
                0.5 * p.Pitch,
                a * 2,
                (0.01 * rho) + 3,
            };
        }

        private static AeroTableData Sample(AeroTableGrid grid) =>
            AeroTableData.Assemble(grid, grid.Points().Select(Field).ToList());

        [Fact]
        public void The_grid_has_the_sizes_the_design_gives()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            Assert.Equal(42, grid.Alpha.Length);
            Assert.Equal(11, grid.Beta.Length);
            Assert.Equal(19, grid.Mach.Length);
            Assert.Equal(8778, grid.BaseCount);
            Assert.Equal(1596, grid.PitchCount);
            Assert.Equal(1596, grid.DensityCount);
            Assert.Equal(11970, grid.PointCount);
            Assert.Equal(11970, grid.Points().Count);
        }

        [Fact]
        public void The_mach_axis_holds_the_critical_mach_and_FARs_knots_and_stays_ascending()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            Assert.Contains(0.72, grid.Mach);
            foreach (var knot in new[] { 0.8, 1, 2, 5, 10, 35 })
            {
                Assert.Contains(knot, grid.Mach);
            }

            Assert.Equal(grid.Mach.OrderBy(v => v), grid.Mach);
        }

        [Theory]
        [InlineData(double.NaN)]
        [InlineData(0.8)]
        [InlineData(1.3)]
        public void A_critical_mach_that_is_missing_or_already_a_knot_leaves_the_axis_sixteen_long(double critical)
        {
            var grid = new AeroTableGrid(critical, Densities);
            Assert.Equal(19, grid.Mach.Length);
            Assert.Equal(grid.Mach.Distinct().Count(), grid.Mach.Length);
        }

        [Fact]
        public void The_angle_axis_covers_the_circle_with_180_once()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            Assert.Equal(-165, grid.Alpha.First());
            Assert.Equal(180, grid.Alpha.Last());
            Assert.Contains(0, grid.Alpha);
            Assert.DoesNotContain(-180, grid.Alpha);
        }

        [Fact]
        public void Packing_round_trips_and_is_little_endian_float32()
        {
            var values = new[] { 0f, 1f, -2.5f, 1e-7f, 123456.78f };
            Assert.Equal(values, AeroTablePacking.Unpack(AeroTablePacking.Pack(values)));
            var bytes = Convert.FromBase64String(AeroTablePacking.Pack(new[] { 1f }));
            Assert.Equal(new byte[] { 0x00, 0x00, 0x80, 0x3F }, bytes);
        }

        [Fact]
        public void Unpacking_a_ragged_block_is_refused()
        {
            Assert.Throws<FormatException>(() => AeroTablePacking.Unpack(Convert.ToBase64String(new byte[] { 1, 2, 3 })));
        }

        [Fact]
        public void Grid_points_are_reproduced_exactly()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var a = grid.Alpha[10];
            var b = grid.Beta[2];
            var m = grid.Mach[5];
            var got = data.Evaluate(a, b, m, 0, Densities[0]);
            var want = Field(new SamplePoint(a, b, m, 0, 0));
            for (var k = 0; k < 6; k++)
            {
                Assert.Equal(want[k], got[k], 5);
            }
        }

        [Fact]
        public void The_pitch_increment_scales_with_the_command_and_is_zero_at_zero()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var a = grid.Alpha[12];
            var m = grid.Mach[7];
            var zero = data.Evaluate(a, 0, m, 0, Densities[0]);
            var full = data.Evaluate(a, 0, m, 1, Densities[0]);
            var half = data.Evaluate(a, 0, m, 0.5, Densities[0]);
            var down = data.Evaluate(a, 0, m, -1, Densities[0]);
            Assert.Equal(zero[3] + 0.5, full[3], 5);
            Assert.Equal(zero[3] + 0.25, half[3], 5);
            Assert.Equal(zero[3] - 0.5, down[3], 5);
        }

        [Fact]
        public void Density_increments_hold_at_the_base_above_it_and_at_the_last_beyond_it()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var a = grid.Alpha[3];
            var m = grid.Mach[4];
            double Component5(double rho) => data.Evaluate(a, 0, m, 0, rho)[5];
            Assert.Equal(Field(new SamplePoint(a, 0, m, 0, 0))[5], Component5(5), 5);
            Assert.Equal(Field(new SamplePoint(a, 0, m, 0, 2))[5], Component5(0.001), 5);
            Assert.Equal(Field(new SamplePoint(a, 0, m, 0, 1))[5], Component5(0.4), 5);
            var between = Component5(Math.Sqrt(1.2 * 0.4));
            Assert.Equal((Field(new SamplePoint(a, 0, m, 0, 0))[5] + Field(new SamplePoint(a, 0, m, 0, 1))[5]) / 2, between, 5);
        }

        [Fact]
        public void The_angle_of_attack_wraps_through_180()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var m = grid.Mach[4];
            var below = data.Evaluate(-170, 0, m, 0, Densities[0]);
            var above = data.Evaluate(190, 0, m, 0, Densities[0]);
            for (var k = 0; k < 6; k++)
            {
                Assert.Equal(below[k], above[k], 9);
            }

            var onNode = data.Evaluate(180, 0, m, 0, Densities[0]);
            var wrapped = data.Evaluate(-180, 0, m, 0, Densities[0]);
            for (var k = 0; k < 6; k++)
            {
                Assert.Equal(onNode[k], wrapped[k], 9);
            }
        }

        [Fact]
        public void The_hold_out_points_are_off_the_grid_and_repeat_for_a_seed()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var first = grid.HoldOutPoints(64, 7);
            var again = grid.HoldOutPoints(64, 7);
            var other = grid.HoldOutPoints(64, 8);
            Assert.Equal(first.Select(p => (p.Alpha, p.Beta, p.Mach, p.Pitch, p.Density)), again.Select(p => (p.Alpha, p.Beta, p.Mach, p.Pitch, p.Density)));
            Assert.NotEqual(first.Select(p => p.Alpha), other.Select(p => p.Alpha));
            Assert.All(first, p => Assert.DoesNotContain(p.Alpha, grid.Alpha));
        }

        [Fact]
        public void The_hold_out_error_is_measured_and_zero_for_what_the_table_reproduces()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var pts = grid.HoldOutPoints(128, 3).Select(p => (p, data.Evaluate(p.Alpha, p.Beta, p.Mach, p.Pitch, Densities[p.Density]))).ToList();
            Assert.Equal(0, data.HoldOutError(pts), 9);

            var bumped = pts.Select(x => (x.p, x.Item2.Select((v, i) => i == 0 ? v + 0.3 : v).ToArray())).ToList();
            Assert.True(data.HoldOutError(bumped) > 0.05);
        }

        [Fact]
        public void The_hold_out_error_of_a_smooth_field_is_small()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var data = Sample(grid);
            var truth = grid.HoldOutPoints(256, 42).Select(p => (p, Field(p))).ToList();
            var error = data.HoldOutError(truth);
            Assert.InRange(error, 0, 0.2);
        }

        [Fact]
        public void Assembling_the_wrong_number_of_points_is_refused()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            Assert.Throws<ArgumentException>(() => AeroTableData.Assemble(grid, new List<double[]>()));
        }

        [Fact]
        public void The_wire_carries_the_contract_fields_and_the_pressure_in_kilopascals()
        {
            var grid = new AeroTableGrid(0.72, Densities);
            var table = new BuiltTable(new[] { "a", "b" }, new[] { 0.0, 1, 2 }, new[] { 0.0, 1, 0 }, new[] { 1.0, 0, 0 }, new[] { 0.0, 0, -1 }, Sample(grid), 0.01);
            var wire = AeroTableWire.Build("key", "0.17.0.0", 1.4, new[] { table }, new[] { new BuiltParachute("a", 0.04, 700, 0.785, 490.625) });
            Assert.Equal("key", wire["craftKey"]);
            var tables = (List<Dictionary<string, object?>>)wire["tables"]!;
            var t = tables.Single();
            foreach (var name in new[] { "partIds", "referencePoint", "noseAxis", "rightAxis", "upAxis", "machAxis", "angleOfAttackAxis", "sideslipAxis", "commandAxis", "densityAxis", "base", "pitch", "densityIncrement", "holdOutError" })
            {
                Assert.True(t.ContainsKey(name), name);
            }

            Assert.Equal(8778 * 6, AeroTablePacking.Unpack((string)t["base"]!).Length);
            Assert.Equal(1596 * 6, AeroTablePacking.Unpack((string)t["pitch"]!).Length);
            Assert.Equal(1596 * 6, AeroTablePacking.Unpack((string)t["densityIncrement"]!).Length);
            var chute = ((List<Dictionary<string, object?>>)wire["parachutes"]!).Single();
            Assert.Equal(0.04 * 101.325, (double)chute["minPressure"]!, 9);
        }
    }
}
