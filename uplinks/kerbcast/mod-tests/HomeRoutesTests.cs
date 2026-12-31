using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

public class HomeRoutesTests
{
    private readonly HomeRoutes _routes = new();
    private readonly List<CommsNodeHandle> _homes = new();
    /* Which homes a craft reaches, each with the hops of its route. */
    private readonly Dictionary<Guid, Dictionary<CommsNodeHandle, CommsRouteHop[]>> _reach = new();
    private int _solves;

    private static CommsRouteHop Hop(double metres, CommsDirection carries = CommsDirection.Both, CommsDirection unread = CommsDirection.None) =>
        new(metres, false, null, null, carries, unread);

    private void Homes(int count)
    {
        for (var i = 0; i < count; i++) _homes.Add(CommsNodeHandle.Of(new object())!);
    }

    private Guid Craft(params (int Home, CommsRouteHop[] Hops)[] routes)
    {
        var craft = Guid.NewGuid();
        _reach[craft] = routes.ToDictionary(r => _homes[r.Home], r => r.Hops);
        return craft;
    }

    private CraftRouteHome Read(Guid craft, double real) => _routes.Read(craft, real, () => _homes, home =>
    {
        _solves++;
        return _reach[craft].TryGetValue(home, out var hops) ? hops : null;
    });

    [Fact]
    public void A_craft_is_linked_over_the_shortest_route_to_any_home()
    {
        Homes(3);
        var craft = Craft((1, new[] { Hop(500.0), Hop(400.0) }), (2, new[] { Hop(300.0), Hop(200.0) }));

        var route = Read(craft, 0.0);

        Assert.True(route.Stands);
        Assert.Equal(500.0, route.Metres);
    }

    [Fact]
    public void A_craft_with_no_route_to_any_home_is_out_of_contact_and_one_with_no_home_to_ask_is_not_known()
    {
        var craft = Guid.NewGuid();
        _reach[craft] = new();
        Assert.Null(Read(craft, 0.0).Stands);

        Homes(2);
        Assert.False(Read(craft, 1.0).Stands);
    }

    [Fact]
    public void A_route_brings_a_picture_home_only_in_the_direction_it_carries()
    {
        Homes(1);
        Assert.False(Read(Craft((0, new[] { Hop(300.0), Hop(200.0, CommsDirection.Reverse) })), 0.0).Stands);
        Assert.True(Read(Craft((0, new[] { Hop(300.0, CommsDirection.Forward) })), 0.0).Stands);
        Assert.Null(Read(Craft((0, new[] { Hop(300.0, CommsDirection.Reverse, CommsDirection.Forward) })), 0.0).Stands);
    }

    [Theory]
    [InlineData(7)]
    [InlineData(36)]
    public void A_loss_and_a_return_are_found_within_half_a_second(int homes)
    {
        Homes(homes);
        var craft = Craft((homes - 1, new[] { Hop(300.0) }));
        var reach = _reach[craft];
        Assert.True(Read(craft, 0.0).Stands);

        _reach[craft] = new();
        Assert.False(Read(craft, 0.5).Stands);

        _reach[craft] = reach;
        Assert.True(Read(craft, 1.0).Stands);
    }

    [Fact]
    public void A_craft_that_moves_to_another_home_is_never_said_to_be_lost()
    {
        Homes(36);
        var craft = Craft((3, new[] { Hop(300.0) }));
        Read(craft, 0.0);

        _reach[craft] = new() { [_homes[30]] = new[] { Hop(250.0) } };

        for (var real = 0.1; real < 3.0; real += 0.1) Assert.True(Read(craft, real).Stands);
        Assert.Equal(250.0, Read(craft, 3.0).Metres);
    }

    /* Ten samples a real second, as under time warp. */
    [Theory]
    [InlineData(1, 1.0)]
    [InlineData(10, 0.1)]
    public void Craft_in_contact_cost_about_one_route_a_check_each_however_many_homes_there_are(int samplesPerSecond, double step)
    {
        Homes(40);
        var craft = Enumerable.Range(0, 8).Select(i => Craft((i * 4, new[] { Hop(300.0) }), (i * 4 + 1, new[] { Hop(400.0) }))).ToList();
        for (var i = 0; i < 20 * samplesPerSecond; i++) craft.ForEach(c => Read(c, i * step));
        _solves = 0;

        for (var i = 20 * samplesPerSecond; i < 28 * samplesPerSecond; i++) craft.ForEach(c => Assert.True(Read(c, i * step).Stands));

        Assert.InRange(_solves, 8, 8 * 8 * 2);
    }

    [Theory]
    [InlineData(1.0)]
    [InlineData(0.1)]
    [InlineData(0.02)]
    public void However_many_craft_are_lost_the_solves_stay_within_the_allowance_and_every_craft_gets_its_answer(double step)
    {
        Homes(40);
        var craft = Enumerable.Range(0, 12).Select(_ => Craft()).ToList();

        for (var i = 0; i * step < 60.0; i++)
        {
            var before = _solves;
            craft.ForEach(c => Read(c, i * step));
            Assert.InRange(_solves - before, 0, HomeRoutes.SolvesPerCheck);
        }

        Assert.InRange(_solves, 1, (int)(60.0 / HomeRoutes.CheckSeconds + 1) * HomeRoutes.SolvesPerCheck);
        Assert.All(craft, c => Assert.False(Read(c, 60.0).Stands));
    }
}
