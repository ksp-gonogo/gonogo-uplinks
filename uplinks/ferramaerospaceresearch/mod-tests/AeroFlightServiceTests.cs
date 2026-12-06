using System;
using System.Collections.Generic;
using System.Linq;
using FerramAerospaceResearch;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroFlightServiceTests
    {
        private double _now;
        private readonly AeroFlightService _service;

        public AeroFlightServiceTests()
        {
            FARAPI.Next = new FARVesselSnapshot();
            FARAPI.Captures = 0;
            _service = new AeroFlightService(new FarFlightSim(), () => _now);
        }

        /*
         * The root part's frame lies turned in the world: its x is the world's
         * y, its y the world's z and its z the world's x. The craft is
         * controlled from the root, so its nose is the root's y.
         */
        private static FlightCraft Craft(params string[] ids)
        {
            double[] x = { 0, 1, 0 }, y = { 0, 0, 1 }, z = { 1, 0, 0 };
            return new FlightCraft
            {
                Vessel = new object(),
                Body = new object(),
                BodyName = "Kerbin",
                AtmosphereDepth = 70000,
                UnderPhysics = true,
                Parts = ids.Select((id, i) => new ConfigPart(id, null, 0, false, 0, -i, 0)).ToList(),
                CraftAxesInWorld = new[] { x, y, z },
                BodyAxesInWorld = new[] { y, x, new double[] { -1, 0, 0 } },
                CentreOfMass = new[] { 0.0, -0.5, 0 },
            };
        }

        private AeroTablesCaptured? Tick(FlightCraft? craft, double seconds)
        {
            _now += seconds;
            var answer = _service.Step(craft, _now);
            _service.Working?.Wait();
            return answer;
        }

        private AeroTablesCaptured? Build(FlightCraft craft, int ticks = 40)
        {
            for (var i = 0; i < ticks; i++)
            {
                if (Tick(craft, 0.5) is { } done)
                {
                    return done;
                }
            }

            return null;
        }

        private static Dictionary<string, object?> TableOf(AeroTablesCaptured built) =>
            ((IEnumerable<Dictionary<string, object?>>)built.Payload!["tables"]!).Single();

        private static double[] Entry(Dictionary<string, object?> table, string block, int index) =>
            AeroTablePacking.Unpack((string)table[block]!).Skip(index * 6).Take(6).Select(v => (double)v).ToArray();

        private static double[] Vec(Dictionary<string, object?> table, string name)
        {
            var v = (Dictionary<string, object?>)table[name]!;
            return new[] { (double)v["x"]!, (double)v["y"]!, (double)v["z"]! };
        }

        private static void Near(double[] expected, double[] actual)
        {
            for (var i = 0; i < expected.Length; i++)
            {
                Assert.Equal(expected[i], actual[i], 3);
            }
        }

        [Fact]
        public void ATableForTheFlyingCraftIsInTheRootPartsFrame()
        {
            var built = Build(Craft("20", "100"));

            Assert.NotNull(built);
            Assert.Equal("100@0,-1000,0;20@0,0,0", built!.Payload!["craftKey"]);
            var table = TableOf(built);
            Assert.Equal(new[] { "100", "20" }, (IEnumerable<string>)table["partIds"]!);
            Near(new double[] { 0, 1, 0 }, Vec(table, "noseAxis"));
            Near(new double[] { 1, 0, 0 }, Vec(table, "rightAxis"));
            Near(new double[] { 0, 0, -1 }, Vec(table, "upAxis"));
            Near(new[] { 0, -0.5, 0 }, Vec(table, "referencePoint"));

            var grid = new AeroTableGrid(0.85, new[] { 1.2, 0.6, 0.1 });
            var alpha = Array.IndexOf(grid.Alpha, 0d);
            var beta = Array.IndexOf(grid.Beta, 0d);
            var ahead = (((alpha * grid.Beta.Length) + beta) * grid.Mach.Length) + 3;
            Near(new double[] { 0, -FARAPI.Area, 0, 0, 0, 0 }, Entry(table, "base", ahead));
            /* A moment about the world's y is about the root's x. */
            var full = (((1 * grid.Alpha.Length) + alpha) * grid.Mach.Length) + 3;
            Near(new double[] { 0, 0, 0, FARAPI.PitchMoment, 0, 0 }, Entry(table, "pitch", full));
        }

        [Fact]
        public void ASnapshotThatMustStayOnTheMainThreadGivesTheSameTable()
        {
            var threaded = TableOf(Build(Craft("1"))!);
            FARAPI.Next = new FARVesselSnapshot { OffMainThread = false };
            var other = new AeroFlightService(new FarFlightSim(), () => _now);
            AeroTablesCaptured? built = null;
            for (var i = 0; i < 20000 && built == null; i++)
            {
                _now += 0.5;
                built = other.Step(Craft("1"), _now);
            }

            Assert.NotNull(built);
            Assert.Equal(threaded["base"], TableOf(built!)["base"]);
            Assert.Equal(threaded["pitch"], TableOf(built!)["pitch"]);
        }

        [Fact]
        public void ABuiltCraftIsNotBuiltAgainUntilFarReshapesIt()
        {
            var craft = Craft("1");
            Assert.NotNull(Build(craft));
            Assert.Null(Build(craft));
            Assert.Equal(1, FARAPI.Captures);

            FARAPI.Next!.IsCurrent = false;
            FARAPI.Next = new FARVesselSnapshot();
            Assert.NotNull(Build(craft));
            Assert.Equal(2, FARAPI.Captures);
        }

        [Fact]
        public void AStageSeparationBuildsTheCraftThatIsLeft()
        {
            Assert.NotNull(Build(Craft("1", "2")));

            var built = Build(Craft("1"));

            Assert.Equal("1@0,0,0", built!.Payload!["craftKey"]);
        }

        [Fact]
        public void NothingIsAskedOfACraftOnRailsOrInNoAtmosphere()
        {
            var packed = Craft("1");
            packed.UnderPhysics = false;
            var airless = Craft("1");
            airless.AtmosphereDepth = 0;

            Assert.Null(Build(packed));
            Assert.Null(Build(airless));
            Assert.Equal(0, FARAPI.Captures);
        }

        [Fact]
        public void ASnapshotFarDropsBeforeItIsSampledIsTakenAgain()
        {
            var craft = Craft("1");
            Tick(craft, 0);
            Tick(craft, 1.5);
            FARAPI.Next!.IsCurrent = false;
            Assert.Null(Tick(craft, 0.5));
            FARAPI.Next = new FARVesselSnapshot();

            Assert.NotNull(Build(craft));
        }

        [Fact]
        public void LeavingFlightWithdrawsTheTableOnce()
        {
            Assert.NotNull(Build(Craft("1")));

            var left = Tick(null, 0.5);

            Assert.NotNull(left);
            Assert.Null(left!.Payload);
            Assert.Null(Tick(null, 0.5));
        }
    }
}
