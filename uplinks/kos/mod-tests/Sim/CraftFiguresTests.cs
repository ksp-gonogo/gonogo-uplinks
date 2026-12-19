using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>The craft's orbit, Δv, parts and engines, and where it is over the body, read the way a flight script reads them.</summary>
    public class CraftFiguresTests
    {
        public CraftFiguresTests() => HeadlessKos.Start();

        static KosSession Session(string script) => new(new[]
        {
            new CpuSetup { Tag = "flight", Boot = "boot/s.ks", Files = new Dictionary<string, string> { ["boot/s.ks"] = script } },
        }, null);

        /// <summary>A craft burning on its lower stage over Kerbin's equator, 10 km up, ticked every 0.02 s.</summary>
        static CraftState At(int tick)
        {
            var t = tick * 0.02;
            return new CraftState
            {
                T = t,
                Body = "Kerbin",
                BodyMu = 3.5316e12,
                BodyRadius = 600_000,
                AtmosphereDepth = 70_000,
                Altitude = 10_000,
                Radar = 9_000,
                Latitude = 0,
                Longitude = 0,
                Position = new Vec(610_000, 0, 0),
                Velocity = new Vec(0, 1_000, 0),
                SurfaceVelocity = new Vec(0, 825, 0),
                Apoapsis = 80_000,
                TimeToApoapsis = 120,
                Periapsis = -400_000,
                Stage = 3,
                Status = "FLYING",
                WetMass = 12,
                Orbit = new ShipOrbitState
                {
                    SemiMajorAxis = 440_000,
                    Eccentricity = 0.5,
                    Inclination = 0.25,
                    Lan = 10,
                    ArgumentOfPeriapsis = 20,
                    TrueAnomaly = 150 + t,
                    MeanAnomaly = 120 + t,
                    Period = 1_555,
                },
                StageDeltaV = new List<StageDeltaVState>
                {
                    new() { Stage = 3, Vacuum = 1_200, Current = 1_100, SeaLevel = 1_000, Duration = 60 },
                    new() { Stage = 1, Vacuum = 2_400, Current = 2_300, SeaLevel = 2_100, Duration = 120 },
                },
                Parts = Parts(Math.Max(0, 50 - t * 5)),
            };
        }

        static List<PartState> Parts(double fuel) => new()
        {
            new PartState { Id = "1", Name = "probeCoreOcto", Title = "Probodobodyne OKTO", Stage = -1, DecoupledIn = -1, Mass = 0.1, DryMass = 0.1, WetMass = 0.1 },
            new PartState
            {
                Id = "2", Name = "fuelTankSmall", Title = "FL-T200 Fuel Tank", ParentId = "1", Stage = -1, DecoupledIn = 2,
                Mass = 0.125 + fuel * 0.005, DryMass = 0.125, WetMass = 0.375,
                Resources = { ["LiquidFuel"] = (fuel, 50) },
            },
            new PartState
            {
                Id = "3", Name = "liquidEngine2", Title = "LV-T45 \"Swivel\"", ParentId = "2", Stage = 3, DecoupledIn = 2, Mass = 1.5, DryMass = 1.5, WetMass = 1.5,
                Engine = new EngineState
                {
                    State = fuel > 0 ? "active" : "flamed-out", Thrust = fuel > 0 ? 160 : 0, AvailableThrust = fuel > 0 ? 160 : 0, MaxThrust = fuel > 0 ? 167 : 0,
                    MassFlow = fuel > 0 ? 0.06 : 0, Isp = 270, IspVacuum = 320, IspSeaLevel = 250,
                },
            },
            new PartState
            {
                Id = "4", Name = "solidBooster", Title = "RT-5 \"Flea\"", ParentId = "1", Stage = 1, DecoupledIn = 0, Mass = 1.5, DryMass = 0.45, WetMass = 1.5,
                Resources = { ["SolidFuel"] = (140, 140) },
                Engine = new EngineState { State = "inactive", AvailableThrust = 0, MaxThrust = 192, Isp = 120, IspVacuum = 140, IspSeaLevel = 100 },
            },
        };

        static List<SimEvent> Fly(KosSession session, int ticks, Func<int, CraftState>? at = null)
        {
            for (var i = 0; i < ticks; i++)
            {
                session.Step((at ?? At)(i));
            }
            return session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0).Events;
        }

        static List<string> Printed(List<SimEvent> events) => events.Where(e => e.Kind == "print").Select(e => e.Text).ToList();

        [Fact]
        public void A_script_reads_the_craft_s_own_orbit()
        {
            var events = Fly(Session(
                "print ship:orbit:semimajoraxis + \" \" + obt:eccentricity + \" \" + orbit:inclination.\n" +
                "print ship:obt:lan + \" \" + ship:orbit:longitudeofascendingnode + \" \" + ship:orbit:argumentofperiapsis.\n" +
                "print floor(ship:orbit:trueanomaly) + \" \" + floor(ship:orbit:meananomalyatepoch) + \" \" + ship:orbit:period.\n" +
                "print ship:orbit:apoapsis + \" \" + ship:orbit:periapsis + \" \" + ship:orbit:body:name.\n" +
                "print round(ship:orbit:semiminoraxis) + \" \" + round(ship:orbit:eta:apoapsis).\n"), 20);

            var printed = Printed(events);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("440000 0.5 0.25", printed);
            Assert.Contains("10 10 20", printed);
            Assert.Contains("150 120 1555", printed);
            Assert.Contains("80000 -400000 Kerbin", printed);
            Assert.Contains("381051 120", printed);
        }

        [Fact]
        public void An_orbit_kept_in_a_variable_moves_on_with_the_craft()
        {
            var events = Fly(Session("set o to ship:orbit.\nwait until o:trueanomaly > 151.\nprint \"past \" + round(time:seconds, 1).\n"), 100);

            Assert.Contains("past 1", Printed(events));
        }

        [Fact]
        public void A_path_that_does_not_close_has_no_period_to_read()
        {
            var events = Fly(Session("print ship:orbit:eccentricity.\nprint ship:orbit:period.\n"), 20, i =>
            {
                var state = At(i);
                state.Orbit!.Eccentricity = 1.2;
                state.Orbit.Period = null;
                return state;
            });

            Assert.Contains("1.2", Printed(events));
            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal("SHIP:ORBIT:PERIOD on a path that does not close is not in the prediction", stop.Text);
        }

        [Fact]
        public void A_script_reads_the_dv_of_each_stage_the_current_one_and_the_whole_craft()
        {
            var events = Fly(Session(
                "print stage:deltav:current + \" \" + stage:deltav:vacuum + \" \" + stage:deltav:asl + \" \" + stage:deltav:duration.\n" +
                "print ship:stagedeltav(ship:stagenum):current + \" \" + ship:stagedeltav(1):vacuum + \" \" + ship:stagedeltav(2):vacuum.\n" +
                "print ship:deltav:current + \" \" + ship:deltav:vacuum + \" \" + ship:deltav:asl + \" \" + ship:deltav:duration.\n" +
                "ship:deltav:forcecalc().\n"), 20);

            var printed = Printed(events);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("1100 1200 1000 60", printed);
            Assert.Contains("1100 2400 0", printed);
            Assert.Contains("3400 3600 3100 180", printed);
        }

        [Fact]
        public void A_script_lists_the_craft_s_parts_and_engines_with_their_figures()
        {
            var events = Fly(Session(
                "print ship:parts:length + \" \" + ship:rootpart:name + \" \" + ship:rootpart:hasparent + \" \" + ship:wetmass.\n" +
                "list engines in es.\nfor e in es { print e:name + \" \" + e:stage + \" \" + e:ignition + \" \" + e:thrust + \" \" + e:availablethrust + \" \" + e:maxthrust + \" \" + e:isp + \" \" + e:visp + \" \" + e:slisp. }\n" +
                "list parts in ps.\nprint ps:length + \" \" + ps[1]:parent:name + \" \" + ps[0]:children:length.\n" +
                "set tank to ship:partsnamed(\"fuelTankSmall\")[0].\nprint tank:title + \" \" + tank:decoupledin + \" \" + tank:drymass + \" \" + tank:wetmass.\n" +
                "for r in tank:resources { print r:name + \" \" + r:capacity + \" \" + (r:amount < 50). }\n" +
                "print ship:partstitledpattern(\"flea\"):length + \" \" + ship:engines[1]:massflow + \" \" + ship:engines[1]:flameout.\n"), 20);

            var printed = Printed(events);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("4 probeCoreOcto False 12", printed);
            Assert.Contains("liquidEngine2 3 True 160 160 167 270 320 250", printed);
            Assert.Contains("solidBooster 1 False 0 0 192 120 140 100", printed);
            Assert.Contains("4 probeCoreOcto 2", printed);
            Assert.Contains("FL-T200 Fuel Tank 2 0.125 0.375", printed);
            Assert.Contains("LiquidFuel 50 True", printed);
            Assert.Contains("1 0 False", printed);
        }

        [Fact]
        public void An_engine_kept_in_a_variable_flames_out_when_its_tank_runs_dry()
        {
            var events = Fly(Session(
                "lock throttle to 1.\nset e to ship:partsnamed(\"liquidEngine2\")[0].\nwait until e:flameout.\nprint \"out \" + round(time:seconds) + \" \" + e:thrust.\n"), 600);

            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("out 10 0", Printed(events));
        }

        [Fact]
        public void A_part_the_craft_has_dropped_stops_the_script_where_it_is_read()
        {
            var events = Fly(Session("set b to ship:partsnamed(\"solidBooster\")[0].\nwait 0.5.\nprint b:mass.\n"), 50, i =>
            {
                var state = At(i);
                if (state.T > 0.2)
                {
                    state.Parts!.RemoveAll(p => p.Id == "4");
                }
                return state;
            });

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal("ENGINE of a part the craft has dropped is not in the prediction", stop.Text);
        }

        [Theory]
        [InlineData("ship:parts", "SHIP:PARTS")]
        [InlineData("ship:wetmass", "SHIP:WETMASS")]
        [InlineData("ship:orbit", "SHIP:ORBIT")]
        [InlineData("ship:deltav:current", "SHIP:DELTAV")]
        [InlineData("stage:deltav:vacuum", "STAGE:DELTAV")]
        public void A_figure_the_prediction_did_not_give_stops_the_script_naming_it(string read, string named)
        {
            var events = Fly(Session($"print {read}.\n"), 20, i => new CraftState { T = i * 0.02, Body = "Kerbin", BodyRadius = 600_000, Stage = 2, Status = "FLYING" });

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal($"{named} is not in the prediction", stop.Text);
        }

        [Fact]
        public void A_list_kind_the_prediction_does_not_hold_stops_the_script_naming_it()
        {
            var stop = Assert.Single(Fly(Session("list sensors in s.\n"), 20), e => e.Kind == "error");
            Assert.Equal("LIST SENSORS is not in the prediction", stop.Text);
        }

        [Fact]
        public void A_script_reads_where_the_craft_is_over_the_body_and_the_ground_under_it()
        {
            var events = Fly(Session(
                "print ship:geoposition:lat + \" \" + geoposition:lng + \" \" + ship:geoposition:terrainheight + \" \" + round(ship:geoposition:position:mag).\n" +
                "print round(ship:geoposition:altitudeposition(10000):mag) + \" \" + ship:geoposition:body:name.\n" +
                "set ksc to latlng(-0.0972, -74.5577).\nprint round(ksc:heading) + \" \" + round(ksc:altitudeposition(0):mag / 1000).\n" +
                "print round(latlng(10, 0):heading).\nprint ksc:terrainheight.\n"), 20);

            var printed = Printed(events);
            Assert.Contains("0 0 1000 9000", printed);
            Assert.Contains("0 Kerbin", printed);
            Assert.Contains("270 733", printed);
            Assert.Contains("0", printed);
            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal("GEOPOSITION:TERRAINHEIGHT away from the craft is not in the prediction", stop.Text);
        }

        [Fact]
        public void A_script_reads_the_body_s_air_and_mass()
        {
            var events = Fly(Session("print body:atm:exists + \" \" + body:atm:height + \" \" + ship:body:atm:body.\nprint round(body:mass / 1e22, 4).\n"), 20);

            var printed = Printed(events);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("True 70000 Kerbin", printed);
            Assert.Contains("5.2915", printed);
        }

        [Fact]
        public void A_script_reads_the_craft_s_prograde_and_velocity_as_ship_suffixes_and_globals()
        {
            var events = Fly(Session(
                "print round(vang(ship:prograde:vector, ship:velocity:orbit)) + \" \" + round(vang(ship:srfretrograde:vector, velocity:surface)).\n" +
                "print round(velocity:orbit:mag) + \" \" + round(ship:srfprograde:vector:mag).\n"), 20);

            var printed = Printed(events);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains("0 180", printed);
            Assert.Contains("1000 1", printed);
        }
    }
}
