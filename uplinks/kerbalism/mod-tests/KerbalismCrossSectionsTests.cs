using System;
using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace Gonogo.KerbalismUplink.Tests;

public class KerbalismCrossSectionsTests
{
    private static CrossSectionPart Cube(double y = 0, double face = 1, double absorptivity = 1) =>
        new()
        {
            Y = y,
            Faces = new[] { face, face, face, face, face, face },
            BoundsSize = new[] { Math.Sqrt(face), Math.Sqrt(face), Math.Sqrt(face) },
            Absorptivity = absorptivity,
        };

    [Fact]
    public void A_cube_shows_one_face_at_the_least_and_three_at_the_most()
    {
        var range = KerbalismCrossSections.Measure(new[] { Cube() })!;
        /* A unit cube shows |x| + |y| + |z| of its faces: 1 face on, the root of 3 corner on and 1.5 over every direction. */
        Assert.InRange(range.Least, 1, 1.06);
        Assert.InRange(range.Most, Math.Sqrt(3) * 0.99, Math.Sqrt(3));
        Assert.InRange(range.Mean, 1.49, 1.51);
    }

    [Fact]
    public void The_area_counts_by_what_each_part_absorbs()
    {
        var range = KerbalismCrossSections.Measure(new[] { Cube(absorptivity: 0.5) })!;
        Assert.InRange(range.Mean, 0.745, 0.755);
    }

    [Fact]
    public void A_part_behind_another_is_shaded_in_the_least_and_the_mean_and_never_in_the_most()
    {
        var one = KerbalismCrossSections.Measure(new[] { Cube() })!;
        var stack = KerbalismCrossSections.Measure(new[] { Cube(), Cube(y: 1) })!;
        /* End on, the far cube is wholly behind the near one. */
        Assert.InRange(stack.Least, 1, 1.3);
        Assert.InRange(stack.Most, 2 * one.Most * 0.999, 2 * one.Most * 1.001);
        Assert.InRange(stack.Mean, one.Mean * 1.05, 2 * one.Mean * 0.95);
    }

    [Fact]
    public void A_part_turned_on_its_side_shows_its_faces_along_its_own_axes()
    {
        /* A plate with 4 m2 on its two y faces and nothing else, turned so its y axis lies along x. */
        var plate = new CrossSectionPart
        {
            Faces = new double[] { 0, 0, 4, 4, 0, 0 },
            Absorptivity = 1,
            Right = new double[] { 0, -1, 0 },
            Up = new double[] { 1, 0, 0 },
        };
        var range = KerbalismCrossSections.Measure(new[] { plate })!;
        Assert.InRange(range.Least, 0, 0.3);
        Assert.InRange(range.Most, 3.96, 4);
        Assert.InRange(range.Mean, 1.98, 2.02);
    }

    [Fact]
    public void A_part_is_shaded_by_the_share_of_its_bounds_that_nearer_bounds_cover_as_the_game_shades_it()
    {
        /* Two unit cubes seen along y, the far one half a metre to the side: half of its bounds is covered. */
        var near = Cube(y: 2);
        var far = Cube();
        far.X = 0.5;
        Assert.Equal(1.5, KerbalismCrossSections.Seen(new[] { near, far }, 0, 1, 0, 0), 9);
        /* Rolled an eighth of a turn about the line of sight, both bounds are the root of 2 wide and more is covered. */
        var wide = Math.Sqrt(2);
        var covered = (wide - 0.5 / wide) * (wide - 0.5 / wide) / 2;
        Assert.Equal(2 - covered, KerbalismCrossSections.Seen(new[] { near, far }, 0, 1, 0, Math.PI / 4), 9);
        /* From the other side the far cube is the near one. */
        Assert.Equal(1.5, KerbalismCrossSections.Seen(new[] { near, far }, 0, -1, 0, 0), 9);
    }

    [Fact]
    public void Bounds_that_cover_a_part_shade_it_whole_however_little_area_the_nearer_part_shows()
    {
        /* A wide frame of little area in front of a cube: the game shades by the frame's bounds, not its area. */
        var frame = new CrossSectionPart
        {
            Y = 3,
            Faces = new[] { 0.1, 0.1, 0.1, 0.1, 0.1, 0.1 },
            BoundsSize = new double[] { 2, 2, 2 },
            Absorptivity = 1,
        };
        Assert.Equal(0.1, KerbalismCrossSections.Seen(new[] { frame, Cube() }, 0, 1, 0, 0), 9);
        var range = KerbalismCrossSections.Measure(new[] { frame, Cube() })!;
        Assert.InRange(range.Least, 0.1, 0.2);
    }

    [Fact]
    public void A_part_that_absorbs_nothing_still_shades_the_parts_behind_it()
    {
        var shield = Cube(y: 2, absorptivity: 0);
        Assert.Equal(0, KerbalismCrossSections.Seen(new[] { shield, Cube() }, 0, 1, 0, 0), 9);
        Assert.Equal(1, KerbalismCrossSections.Seen(new[] { shield, Cube() }, 0, -1, 0, 0), 9);
    }

    [Fact]
    public void A_part_wholly_shaded_shades_nothing_behind_it()
    {
        /* The middle cube is covered by the wide one, so the last is shaded by the wide one alone. */
        var wide = Cube(y: 4, face: 4);
        var last = Cube();
        last.X = 0.75;
        Assert.Equal(4 + 0.25, KerbalismCrossSections.Seen(new[] { wide, Cube(y: 2), last }, 0, 1, 0, 0), 9);
    }

    [Fact]
    public void The_least_is_no_more_than_a_fiftieth_above_the_least_a_far_denser_look_finds()
    {
        /* The sampled directions alone leave these craft showing 7 to 9 hundredths less between them. */
        var random = new Random(7);
        for (var craft = 0; craft < 3; craft++)
        {
            var parts = new List<CrossSectionPart>();
            var count = 3 + random.Next(20);
            for (var i = 0; i < count; i++)
            {
                double w = 0.3 + random.NextDouble() * 2, h = 0.3 + random.NextDouble() * 3, d = 0.3 + random.NextDouble() * 2;
                var fill = 0.3 + random.NextDouble() * 0.7;
                parts.Add(new CrossSectionPart
                {
                    X = random.NextDouble() * 4 - 2, Y = random.NextDouble() * 8 - 4, Z = random.NextDouble() * 4 - 2,
                    Faces = new[] { h * d * fill, h * d * fill, w * d * fill, w * d * fill, w * h * fill, w * h * fill },
                    BoundsSize = new[] { w, h, d },
                    Absorptivity = 0.3 + random.NextDouble() * 0.7,
                });
            }
            var least = KerbalismCrossSections.Measure(parts)!.Least;
            var dense = double.PositiveInfinity;
            for (var k = 0; k < 60000; k++)
            {
                double x = random.NextDouble() * 2 - 1, y = random.NextDouble() * 2 - 1, z = random.NextDouble() * 2 - 1;
                var l = Math.Sqrt(x * x + y * y + z * z);
                if (l < 0.1 || l > 1) continue;
                var seen = KerbalismCrossSections.Seen(parts, x / l, y / l, z / l, random.NextDouble() * Math.PI / 2);
                if (seen < dense) dense = seen;
            }
            Assert.True(least <= dense * 1.02, $"craft {craft}: least {least}, a denser look {dense}");
        }
    }

    [Fact]
    public void The_least_is_never_above_the_mean_or_the_most()
    {
        var range = KerbalismCrossSections.Measure(new[] { Cube(), Cube(y: 1), Cube(y: 3, face: 4) })!;
        Assert.True(range.Least <= range.Mean);
        Assert.True(range.Mean <= range.Most);
    }

    [Fact]
    public void A_craft_that_shows_no_absorbing_area_has_no_range()
    {
        Assert.Null(KerbalismCrossSections.Measure(new List<CrossSectionPart>()));
        Assert.Null(KerbalismCrossSections.Measure(new[] { Cube(absorptivity: 0) }));
        Assert.Null(KerbalismCrossSections.Measure(new[] { Cube(face: 0) }));
    }
}
