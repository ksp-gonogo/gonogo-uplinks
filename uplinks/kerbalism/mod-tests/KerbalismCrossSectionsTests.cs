using System;
using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace Gonogo.KerbalismUplink.Tests;

public class KerbalismCrossSectionsTests
{
    private static CrossSectionPart Cube(double y = 0, double face = 1, double absorptivity = 1) =>
        new() { Y = y, Faces = new[] { face, face, face, face, face, face }, Absorptivity = absorptivity };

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
    public void A_craft_that_shows_no_absorbing_area_has_no_range()
    {
        Assert.Null(KerbalismCrossSections.Measure(new List<CrossSectionPart>()));
        Assert.Null(KerbalismCrossSections.Measure(new[] { Cube(absorptivity: 0) }));
        Assert.Null(KerbalismCrossSections.Measure(new[] { Cube(face: 0) }));
    }
}
