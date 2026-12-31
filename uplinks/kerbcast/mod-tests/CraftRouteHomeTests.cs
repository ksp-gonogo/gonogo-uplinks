using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbcastUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

public class CraftRouteHomeTests
{
    private static readonly CommsNodeHandle Near = CommsNodeHandle.Of(new object())!;
    private static readonly CommsNodeHandle Far = CommsNodeHandle.Of(new object())!;

    private static CommsRouteHop Hop(double metres, CommsDirection carries = CommsDirection.Both, CommsDirection unread = CommsDirection.None) =>
        new CommsRouteHop(metres, false, null, null, carries, unread);

    private static CraftRouteHome Solve(params (CommsNodeHandle Home, CommsRouteHop[]? Hops)[] routes) =>
        CraftRouteHome.Solve(routes.Select(r => r.Home).ToArray(), home => routes.Single(r => r.Home.Equals(home)).Hops);

    [Fact]
    public void A_craft_with_a_route_to_any_home_is_linked_over_its_shortest_one()
    {
        var route = Solve((Far, new[] { Hop(500.0), Hop(400.0) }), (Near, new[] { Hop(300.0), Hop(200.0) }));

        Assert.True(route.Stands);
        Assert.Equal(500.0, route.Metres);
    }

    [Fact]
    public void One_home_out_of_reach_leaves_the_route_to_the_other()
    {
        var route = Solve((Far, null), (Near, new[] { Hop(300.0) }));

        Assert.True(route.Stands);
        Assert.Equal(300.0, route.Metres);
    }

    [Fact]
    public void A_craft_with_no_route_to_any_home_is_out_of_contact()
    {
        var route = Solve((Far, null), (Near, null));

        Assert.False(route.Stands);
        Assert.Null(route.Metres);
    }

    [Fact]
    public void A_route_that_carries_commands_but_nothing_back_does_not_bring_the_picture_home()
    {
        var route = Solve((Near, new[] { Hop(300.0), Hop(200.0, CommsDirection.Reverse) }));

        Assert.False(route.Stands);
        Assert.Null(route.Metres);
    }

    [Fact]
    public void Nothing_is_said_with_no_home_to_ask_or_a_direction_that_cannot_be_read()
    {
        Assert.Null(Solve().Stands);
        Assert.Null(Solve((Near, new[] { Hop(300.0, CommsDirection.Reverse, CommsDirection.Forward) })).Stands);
        Assert.True(Solve((Near, new[] { Hop(300.0, CommsDirection.Reverse, CommsDirection.Forward) }), (Far, new[] { Hop(900.0) })).Stands);
    }
}
