using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink.Sim;
using kOS.Safe.Function;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class KosSessionTests
    {
        public KosSessionTests() => HeadlessKos.Start();

        static CpuSetup Cpu(string tag, string? boot, params (string path, string text)[] files) => new()
        {
            Tag = tag,
            Boot = boot,
            Files = files.ToDictionary(f => f.path, f => f.text),
        };

        /// <summary>A craft climbing at 50 m/s from the pad, ticked every 0.02 s.</summary>
        static CraftState At(int tick) => new()
        {
            T = tick * 0.02,
            Body = "Kerbin",
            BodyMu = 3.5316e12,
            BodyRadius = 600_000,
            Altitude = 70 + tick * 0.02 * 50,
            Stage = 2,
            Status = tick == 0 ? "PRELAUNCH" : "FLYING",
        };

        /// <summary>The craft held on the pad, ticked every 0.02 s.</summary>
        static CraftState Pad(int tick)
        {
            var state = At(tick);
            state.Altitude = 70;
            state.Radar = 1;
            state.Status = "PRELAUNCH";
            return state;
        }

        static List<SimEvent> Fly(KosSession session, int ticks, Func<int, CraftState>? at = null)
        {
            var events = new List<SimEvent>();
            for (var i = 0; i < ticks; i++)
            {
                session.Step((at ?? At)(i));
            }
            var result = session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0);
            events.AddRange(result.Events);
            return events;
        }

        [Theory]
        /* Running or in a timed wait, with a stage in its code: it is going to stage, whether or not it has locked anything. */
        [InlineData("lock throttle to 1.\nwait 3.\nstage.\n", true)]
        [InlineData("wait 3.\nstage.\n", true)]
        [InlineData("until false {\n  wait 0.1.\n  if altitude < 0 { stage. }\n}\n", true)]
        [InlineData("function go { stage. }\nwait 3.\ngo().\n", true)]
        /* No stage in its code. */
        [InlineData("lock throttle to 1.\nwait 3.\nprint \"stage\".\n", false)]
        /* Held on a condition, parked or ended, whatever it would do afterwards. */
        [InlineData("lock throttle to 1.\nwait until ag1.\nstage.\n", false)]
        [InlineData("wait until altitude > 100000.\nstage.\n", false)]
        [InlineData("when altitude > 100000 then { stage. }\nwait until false.\n", false)]
        [InlineData("print \"done\".\n", false)]
        /* A function of the script's own whose name ends in stage is no STAGE. */
        [InlineData("function nextstage { print 1. }\nwait 3.\nnextstage().\n", false)]
        [InlineData("function stage_check { parameter n. return n. }\nfunction sub_stage { return 1. }\nwait 3.\nprint sub_stage().\n", false)]
        public void A_script_that_is_going_to_stage_says_so_while_it_runs(string script, bool will)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", script)) }, null);
            var command = new CraftCommand();

            for (var i = 0; i < 20; i++)
            {
                command = session.Step(Pad(i));
                if (i == 0)
                {
                    /* A program just started has run none of its own code yet, so it may be going to stage. */
                    Assert.True(command.WillStage);
                }
            }

            Assert.Equal(will, command.WillStage);
        }

        [Fact]
        public void Until_a_program_has_run_some_of_its_own_code_it_may_be_going_to_stage()
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", "wait 3.\n")) }, null);

            var told = Enumerable.Range(0, 12).Select(i => (session.Step(Pad(i)).WillStage, Heard: session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0).Events.Count)).ToList();

            /* Held off from the first tick until the file, which has no stage in it, is the code running, however long that takes. */
            Assert.True(told[0].WillStage);
            Assert.False(told[^1].WillStage);
            Assert.True(told.FindIndex(t => !t.WillStage) <= told.FindIndex(t => t.Heard > 0));
        }

        /* The operator's own launch script: it takes the steering, then waits for whoever flies the craft to stage. */
        const string WaitsForStaging = "lock steering to heading (90,90).\nrcs on.\nlocal stagesCount to STAGE:NUMBER.\nwait until stagesCount <> STAGE:NUMBER.\nprint \"Launched.\".\nwait until ship:solidfuel < 0.1.\nstage.\n";

        [Theory]
        [InlineData(WaitsForStaging, "stage")]
        [InlineData("wait until ship:altitude > 1000.\n", "launch")]
        [InlineData("wait until alt:radar > 20 or ship:velocity:surface:mag > 5.\n", "launch")]
        [InlineData("lock climb to round(ship:verticalspeed).\nwait until climb > 5 and altitude > 100.\n", "launch")]
        [InlineData("lock throttle to min(1, time:seconds).\nwait until apoapsis > 10000.\n", "launch")]
        [InlineData("when ship:altitude > 1000 then { print 1. }\nwait until stage:number < 2.\n", "stage")]
        [InlineData("on stage:number { print 1. }\nwait until false.\n", "launch")]
        public void A_program_that_only_a_craft_that_moves_or_stages_can_move_on_says_it_stands_once(string script, string what)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", script)) }, null);

            var stands = Assert.Single(Fly(session, 200, Pad), e => e.Kind == "stands");

            Assert.Equal(what, stands.Text);
            Assert.EndsWith("boot/s.ks", stands.File);
            Assert.True(stands.T < 1);
            Assert.Equal(new[] { "flight" }, session.Running);
        }

        [Theory]
        /* Time goes on by itself, read in the wait, in a trigger, through a lock or held in a variable. */
        [InlineData("wait 60.\n")]
        [InlineData("wait until time:seconds > 1000.\n")]
        [InlineData("wait until altitude > 1000 or missiontime > 1000.\n")]
        [InlineData("lock late to time:seconds > 1000.\nwait until late.\n")]
        [InlineData("set t to time.\nwait until t:seconds > 1000.\n")]
        [InlineData("when time:seconds > 1000 then { stage. }\nwait until altitude > 1000.\n")]
        [InlineData("when time:seconds > 1000 then { stage. }\nwait until false.\n")]
        /* The plan or the player can turn an action group on. */
        [InlineData("wait until ag1 or altitude > 1000.\n")]
        [InlineData("when ag1 then { stage. }\nwait until altitude > 1000.\n")]
        /* A craft's charge moves by itself. */
        [InlineData("wait until stage:electriccharge < 0 or altitude > 1000.\n")]
        /* The script's own code moves what the wait reads. */
        [InlineData("set n to 0.\nfunction more { set n to n + 1. return n > 100000. }\nwait until more().\n")]
        [InlineData("set n to 0.\nfunction aim { set n to n + 1. return up. }\nlock steering to aim().\nwait until n > 100000.\n")]
        [InlineData("set n to 0.\nwhen altitude < 1000 then { set n to n + 1. preserve. }\nwait until n > 100000.\n")]
        [InlineData("set n to 0.\nwhen altitude < 1000 then { set n to n + 1. return true. }\nwait until n > 100000.\n")]
        /* No wait at all. */
        [InlineData("until altitude > 1000 { wait 0.1. }\n")]
        [InlineData("wait until random() > 2.\n")]
        public void A_program_something_else_may_move_on_does_not_say_it_stands(string script)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", script)) }, null);

            var events = Fly(session, 200, Pad);

            Assert.DoesNotContain(events, e => e.Kind is "stands" or "error");
        }

        [Theory]
        [InlineData("FLYING", 0)]
        [InlineData("PRELAUNCH", 100)]
        public void A_craft_off_the_ground_or_with_an_engine_lit_is_not_one_that_stands(string status, double thrust)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", WaitsForStaging)) }, null);

            var events = Fly(session, 200, i =>
            {
                var state = Pad(i);
                state.Status = status;
                state.AvailableThrust = thrust;
                return state;
            });

            Assert.DoesNotContain(events, e => e.Kind == "stands");
        }

        [Fact]
        public void A_program_that_stands_goes_on_once_the_craft_stages_and_says_so_again_at_its_next_such_wait()
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", "wait until stage:number < 2.\nprint \"on\".\nwait until altitude > 1000.\n")) }, null);

            var events = Fly(session, 200, i =>
            {
                var state = Pad(i);
                state.Stage = i < 100 ? 2 : 1;
                state.Radar = 1;
                return state;
            });

            Assert.Equal(new[] { "stage", "launch" }, events.Where(e => e.Kind == "stands").Select(e => e.Text));
            Assert.Single(events, e => e.Kind == "print");
        }

        [Theory]
        /* One timed wait the script sits in is said once it has lasted a second, and its end after it. */
        [InlineData("wait 3.\nprint \"on\".\nwait 60.\n", "sleeps@1 wakes@3 sleeps@4")]
        /* A loop of short waits says nothing, however long it runs. */
        [InlineData("until false {\n  wait 0.1.\n}\n", "")]
        /* A wait on a condition is no timed wait. */
        [InlineData("wait until altitude > 100000.\n", "")]
        public void A_script_in_a_timed_wait_says_when_it_sleeps_and_when_it_goes_on(string script, string said)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", script)) }, null);

            var events = Fly(session, 250);

            var told = events.Where(e => e.Kind is "sleeps" or "wakes").Select(e => $"{e.Kind}@{Math.Round(e.T)}");
            Assert.Equal(said, string.Join(" ", told));
        }

        [Theory]
        /* Run by a plan step or booted, the file and line are the ones kOS's own message is about. */
        [InlineData(false, "print 1.\nPRINT (.\n", "x.ks", 2, true)]
        [InlineData(true, "print 1.\nPRINT (.\n", "x.ks", 2, true)]
        [InlineData(false, "print 1.\r\nprint 2.\r\nPRINT (.\r\n", "x.ks", 3, true)]
        [InlineData(false, "print 1.\nprint 2.\nbreak.\n", "x.ks", 3, true)]
        [InlineData(true, "print 1.\nprint 2.\nbreak.\n", "x.ks", 3, true)]
        /* A file the script runs is the one named, and the script itself did compile. */
        [InlineData(false, "print 1.\nwait 0.1.\nrunpath(\"/y.ks\").\n", "y.ks", 2, false)]
        [InlineData(true, "print 1.\nwait 0.1.\nrunpath(\"/y.ks\").\n", "y.ks", 2, false)]
        public void A_file_that_will_not_compile_is_named_with_the_line_and_the_first_line_of_what_kOS_says(bool boot, string script, string file, int line, bool unrun)
        {
            var session = new KosSession(new[] { Cpu("flight", boot ? "x.ks" : null, ("x.ks", script), ("y.ks", "print 1.\nPRINT (.\n")) }, null);

            var events = Fly(session, 100, tick =>
            {
                var state = Pad(tick);
                if (tick == 0 && !boot)
                {
                    state.Start = new ProgramStart { Cpu = "flight", File = "x.ks" };
                }
                return state;
            });

            var error = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal(file, error.File.Replace("0:/", "").Replace("1:/", "").TrimStart('/'));
            Assert.Equal(line, error.Line);
            Assert.DoesNotContain('\n', error.Text);
            Assert.DoesNotContain('\r', error.Text);
            Assert.Equal(unrun, error.Unrun);
        }

        [Fact]
        public void A_file_run_by_a_script_counts_from_when_it_loads()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks",
                    ("boot/s.ks", "wait 0.4.\nrunpath(\"/later.ks\").\n"),
                    ("later.ks", "wait 3.\nstage.\n")),
            }, null);
            var told = new List<bool>();

            for (var i = 0; i < 40; i++)
            {
                told.Add(session.Step(Pad(i)).WillStage);
            }

            Assert.False(told[15]);
            Assert.True(told[39]);
        }

        [Fact]
        public void A_stage_after_a_file_the_script_runs_counts_while_that_file_runs()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks",
                    ("boot/s.ks", "runpath(\"/first.ks\").\nstage.\n"),
                    ("first.ks", "wait 3.\n")),
            }, null);
            var told = new List<bool>();

            for (var i = 0; i < 100; i++)
            {
                told.Add(session.Step(Pad(i)).WillStage);
            }

            Assert.DoesNotContain(false, told);
        }

        [Fact]
        public void A_review_stops_where_a_script_starts_being_held_on_a_condition()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "wait 0.4.\nwait until ag1.\nstage.\n")),
            }, null);
            var held = new CraftCommand();
            for (var i = 0; i < 10; i++)
            {
                held = session.Step(Pad(i));
            }
            Assert.True(held.WillStage);

            var ticks = Enumerable.Range(10, 100).Select(Pad).ToList();
            var result = session.Review(ticks, held.Carried(), 0.01, 0.5);

            Assert.True(result.Held < 20);
            Assert.False(result.Command!.WillStage);
        }

        [Fact]
        public void Nothing_says_it_is_going_to_stage_once_the_craft_has_left_the_pad()
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/s.ks", ("boot/s.ks", "wait 3.\nstage.\n")) }, null);

            Assert.True(session.Step(At(0)).WillStage);
            Assert.False(session.Step(At(1)).WillStage);
        }

        [Fact]
        public void A_boot_file_flies_the_craft_from_the_pad()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/launch.ks", ("boot/launch.ks",
                    "lock throttle to 1.\nstage.\nwait until ship:altitude > 200.\nlock steering to heading(90, 80).\nwait until ship:altitude > 300.\nunlock throttle.\nwait 10.\n")),
            }, null);

            var first = session.Step(At(0));
            var events = new List<SimEvent>();
            var command = first;
            for (var i = 1; i < 400 && command.HoldsThrottle | i < 10; i++)
            {
                command = session.Step(At(i));
            }
            events.AddRange(session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0).Events);

            var kinds = events.Select(e => $"{e.Kind}:{e.Text}").ToList();
            Assert.Contains("lock:throttle", kinds);
            Assert.Contains("stage:stage 1", kinds);
            Assert.Contains("lock:steering", kinds);
            Assert.Contains("unlock:throttle", kinds);
            var steer = events.First(e => e.Kind == "lock" && e.Text == "steering");
            Assert.InRange(At(0).Altitude + steer.T * 50, 200, 202);
            Assert.False(command.HoldsThrottle);
            Assert.True(command.HoldsSteering);
            Assert.Equal(80, command.Steering!.Pitch);
        }

        [Fact]
        public void A_review_stops_at_the_tick_the_command_changes_and_steps_nothing_after_it()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/b.ks", ("boot/b.ks", "lock throttle to 1.\nwait until ship:altitude > 100.\nlock throttle to 0.5.\nprint \"half\".\nwait 5.\n")),
            }, null);
            var held = new CraftCommand();
            for (var i = 0; i < 5; i++)
            {
                held = session.Step(At(i));
            }
            Assert.True(held.HoldsThrottle);
            Assert.Equal(1, held.Throttle);

            var ticks = Enumerable.Range(5, 200).Select(At).ToList();
            var result = session.Review(ticks, held.Carried(), 0.01, 0.5);

            var crossing = ticks.FindIndex(s => s.Altitude > 100);
            Assert.InRange(result.Held, crossing, crossing + 1);
            Assert.Equal(0.5, result.Command!.Throttle);
            Assert.DoesNotContain(result.Events, e => e.Kind == "print" && e.T > ticks[result.Held].T);
        }

        /// <summary>A session whose boot file is <paramref name="script"/>, stepped to tick 4, with the command it gave there.</summary>
        static (KosSession session, CraftCommand held) Flying(string script)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/b.ks", ("boot/b.ks", script)) }, null);
            var held = new CraftCommand();
            for (var i = 0; i < 5; i++)
            {
                held = session.Step(At(i));
            }
            return (session, held);
        }

        [Fact]
        public void A_review_of_a_command_that_moves_at_the_scripts_rate_holds_where_one_held_still_does_not()
        {
            const string script = "lock throttle to max(0.2, 1 - ship:altitude / 1000).\nlock steering to heading(90, 90 - ship:altitude / 100).\nwait 100.\n";
            var ticks = Enumerable.Range(5, 500).Select(At).ToList();

            var (still, heldStill) = Flying(script);
            var stopped = still.Review(ticks, heldStill.Carried(), 0.01, 0.5);
            var (moving, held) = Flying(script);
            var rate = new CommandRate { From = At(4).T, Throttle = -0.05, Pitch = -0.5 };
            var kept = moving.Review(ticks, held.Carried(), 0.01, 0.5, rate);

            Assert.InRange(stopped.Held, 1, 20);
            Assert.Equal(ticks.Count, kept.Held);
            Assert.Null(kept.Command);
        }

        [Fact]
        public void A_review_of_a_moving_command_stops_at_the_tick_the_script_steps_away_from_it()
        {
            var (session, held) = Flying("lock steering to heading(choose 90 if ship:altitude < 200 else 120, 90 - ship:altitude / 100).\nwait 100.\n");
            var ticks = Enumerable.Range(5, 500).Select(At).ToList();

            var result = session.Review(ticks, held.Carried(), 0.01, 0.5, new CommandRate { From = At(4).T, Pitch = -0.5 });

            var crossing = ticks.FindIndex(s => s.Altitude >= 200);
            Assert.InRange(result.Held, crossing, crossing + 1);
            Assert.Equal(120, result.Command!.Steering!.Heading, 6);
        }

        [Fact]
        public void A_review_of_a_moving_command_stops_where_the_script_stops_moving()
        {
            var (session, held) = Flying("lock steering to heading(90, max(80, 90 - ship:altitude / 100)).\nwait 100.\n");
            var ticks = Enumerable.Range(5, 2000).Select(At).ToList();

            var result = session.Review(ticks, held.Carried(), 0.01, 0.5, new CommandRate { From = At(4).T, Pitch = -0.5 });

            /* The pitch stops at 80 where the craft passes 1,000 m, and the moving command is half a degree past it a second later. */
            var levelled = ticks.FindIndex(s => s.Altitude >= 1000);
            Assert.InRange(result.Held, levelled + 49, levelled + 52);
            Assert.Equal(80, result.Command!.Steering!.Pitch, 6);
        }

        [Fact]
        public void A_moving_command_turns_through_north_with_the_script()
        {
            var (session, held) = Flying("lock steering to heading(mod(340 + ship:altitude / 10, 360), 60).\nwait 100.\n");
            var ticks = Enumerable.Range(5, 500).Select(At).ToList();

            var result = session.Review(ticks, held.Carried(), 0.01, 0.5, new CommandRate { From = At(4).T, Heading = 5 });

            Assert.InRange(held.Steering!.Heading, 340, 350);
            Assert.Equal(ticks.Count, result.Held);
        }

        [Fact]
        public void A_moving_throttle_stops_at_closed_and_at_full()
        {
            var held = new CraftCommand { Throttle = 0.5, HoldsThrottle = true, HoldsSteering = true, Steering = new Steering { Heading = 10, Pitch = 80 } };

            var closed = held.MovedTo(new CommandRate { From = 0, Throttle = -1, Heading = -3, Pitch = 4 }, 5);
            var full = held.MovedTo(new CommandRate { From = 0, Throttle = 1, Pitch = -40 }, 5);

            Assert.Equal(0, closed.Throttle);
            Assert.Equal(355, closed.Steering!.Heading, 9);
            Assert.Equal(90, closed.Steering.Pitch);
            Assert.Equal(1, full.Throttle);
            Assert.Equal(-90, full.Steering!.Pitch);
            Assert.Equal(0.5, held.Throttle);
            Assert.Equal(80, held.Steering.Pitch);
        }

        [Fact]
        public void A_value_the_prediction_does_not_carry_stops_the_script_there_as_a_gap_naming_the_file_and_line()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/r.ks", ("boot/r.ks", "lock throttle to 1.\nprint ship:partsnamed(\"x\").\nprint \"never\".\n")),
            }, null);

            var events = Fly(session, 20);

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal("SHIP:PARTSNAMED is not in the prediction", stop.Text);
            Assert.True(stop.Gap);
            Assert.EndsWith("boot/r.ks", stop.File);
            Assert.Equal(2, stop.Line);
            Assert.DoesNotContain(events, e => e.Kind == "print" && e.Text.Contains("never"));
        }

        /// <summary>A craft burning `name` out of its lit tanks at 5 units a second from 20 units, with 50 units of the other fuel still to light.</summary>
        static CraftState Burning(int tick, string name)
        {
            var state = At(tick);
            var other = name == "LiquidFuel" ? "SolidFuel" : "LiquidFuel";
            state.CraftResources = new Dictionary<string, double>
            {
                [name] = Math.Max(0, 20 - state.T * 5),
                [other] = 50,
                ["ElectricCharge"] = 100,
            };
            return state;
        }

        [Theory]
        [InlineData("LiquidFuel", "liquidfuel")]
        [InlineData("SolidFuel", "solidfuel")]
        public void A_script_waiting_on_the_craft_running_out_of_a_fuel_stages_at_its_burnout(string name, string suffix)
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", $"lock throttle to 1.\nwait until ship:{suffix} < 0.01.\nstage.\n")),
            }, null);

            var events = Fly(session, 300, i => Burning(i, name));

            var staged = Assert.Single(events, e => e.Kind == "stage");
            Assert.InRange(staged.T, 4.0, 4.1);
        }

        [Fact]
        public void A_script_reads_the_whole_craft_s_resources_the_stage_number_and_the_figures_beside_them()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks",
                    "print \"lf \" + ship:liquidfuel.\nprint \"ox \" + ship:oxidizer.\nprint \"ec \" + ship:electriccharge.\n" +
                    "print \"num \" + stage:number + \" \" + ship:stagenum.\nprint \"thrust \" + ship:thrust.\n" +
                    "print \"dry \" + ship:drymass.\nprint \"radar \" + alt:radar.\nprint \"ap \" + alt:apoapsis.\n")),
            }, null);

            var events = Fly(session, 5, i =>
            {
                var state = At(i);
                state.CraftResources = new Dictionary<string, double> { ["LiquidFuel"] = 20, ["ElectricCharge"] = 100 };
                state.Thrust = 167.5;
                state.DryMass = 1.25;
                state.Radar = 12.5;
                state.Apoapsis = 9000;
                return state;
            });

            var printed = events.Where(e => e.Kind == "print").Select(e => e.Text).ToList();
            Assert.Contains(printed, t => t.Contains("lf 20"));
            Assert.Contains(printed, t => t.Contains("ox 0"));
            Assert.Contains(printed, t => t.Contains("ec 100"));
            Assert.Contains(printed, t => t.Contains("num 2 2"));
            Assert.Contains(printed, t => t.Contains("thrust 167.5"));
            Assert.Contains(printed, t => t.Contains("dry 1.25"));
            Assert.Contains(printed, t => t.Contains("radar 12.5"));
            Assert.Contains(printed, t => t.Contains("ap 9000"));
            Assert.DoesNotContain(events, e => e.Kind == "error");
        }

        [Fact]
        public void A_script_waiting_on_a_resources_entry_and_on_the_stage_lexicon_stages_at_burnout()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks",
                    "lock throttle to 1.\n" +
                    "function lfamount { for r in ship:resources { if r:name = \"LiquidFuel\" { return r:amount. } } return -1. }\n" +
                    "wait until lfamount() < 0.01.\nprint \"shipout\".\nstage.\n" +
                    "wait until stage:resourceslex[\"LiquidFuel\"]:amount < 0.01.\nprint \"stageout \" + stage:resources:length.\n")),
            }, null);

            var events = Fly(session, 300, i =>
            {
                var state = Burning(i, "LiquidFuel");
                state.StageResources["LiquidFuel"] = Math.Max(0, 10 - state.T * 5);
                return state;
            });

            var staged = Assert.Single(events, e => e.Kind == "stage");
            Assert.InRange(staged.T, 4.0, 4.1);
            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("stageout 1"));
            Assert.DoesNotContain(events, e => e.Kind == "error");
        }

        [Theory]
        [InlineData("set held to stage:resourceslex[\"LiquidFuel\"].")]
        [InlineData("set held to ship:resources[0].")]
        public void A_script_holding_a_resource_entry_in_a_variable_stages_when_it_burns_out(string hold)
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", $"lock throttle to 1.\n{hold}\nwait until held:amount < 0.01.\nstage.\n")),
            }, null);

            var events = Fly(session, 300, i =>
            {
                var state = Burning(i, "LiquidFuel");
                state.CraftResources = new Dictionary<string, double> { ["LiquidFuel"] = Math.Max(0, 20 - state.T * 5) };
                state.StageResources["LiquidFuel"] = Math.Max(0, 20 - state.T * 5);
                return state;
            });

            Assert.DoesNotContain(events, e => e.Kind == "error");
            var staged = Assert.Single(events, e => e.Kind == "stage");
            Assert.InRange(staged.T, 4.0, 4.1);
            Assert.DoesNotContain(events, e => e.Kind == "error");
        }

        [Fact]
        public void Reading_the_capacity_of_a_resources_entry_stops_the_script_naming_it()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/r.ks", ("boot/r.ks", "print ship:resources[0]:amount.\nprint ship:resources[0]:capacity.\n")),
            }, null);

            var events = Fly(session, 5, i => Burning(i, "LiquidFuel"));

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal("RESOURCE:CAPACITY is not in the prediction", stop.Text);
        }

        [Fact]
        public void The_craft_s_resources_list_stops_the_script_when_the_prediction_sent_none()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/r.ks", ("boot/r.ks", "print ship:resources:length.\n")),
            }, null);

            var stop = Assert.Single(Fly(session, 5), e => e.Kind == "error");
            Assert.Equal("SHIP:RESOURCES is not in the prediction", stop.Text);
        }

        [Theory]
        [InlineData("ship:liquidfuel", "SHIP:LIQUIDFUEL")]
        [InlineData("ship:thrust", "SHIP:THRUST")]
        [InlineData("alt:radar", "ALT:RADAR")]
        public void A_craft_figure_the_prediction_did_not_give_stops_the_script_naming_it(string read, string named)
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/r.ks", ("boot/r.ks", $"print {read}.\n")),
            }, null);

            var events = Fly(session, 5);

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Equal($"{named} is not in the prediction", stop.Text);
        }

        [Fact]
        public void Each_lock_of_the_steering_is_counted_whether_or_not_one_stood_before_it()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "lock steering to heading(90, 90).\nlock throttle to 1.\nwait 1.\nlock steering to heading(90, 80).\nwait 1.\nlock throttle to 0.5.\nwait 1.\nlock steering to srfprograde.\nwait 60.\n")),
            }, null);

            var counts = new List<int>();
            for (var i = 0; i < 400; i++)
            {
                var command = session.Step(At(i));
                if (command.HoldsSteering && (counts.Count == 0 || counts[^1] != command.SteeringLocks))
                {
                    counts.Add(command.SteeringLocks);
                }
            }

            Assert.Equal(new[] { 1, 2, 3 }, counts);
        }

        [Fact]
        public void A_script_that_locks_the_same_steering_over_and_over_is_still_flown_ahead()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "until false {\n  lock steering to heading(90, 80).\n  wait 0.1.\n}\n")),
            }, null);
            CraftCommand held = new();
            for (var i = 0; i < 60; i++)
            {
                held = session.Step(At(i));
            }
            session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0);
            var ticks = Enumerable.Range(60, 40).Select(At).ToList();

            Assert.True(held.HoldsSteering);
            Assert.Equal(ticks.Count, session.Review(ticks, held.Carried(), 0.01, 0.5).Held);
        }

        [Fact]
        public void A_script_that_shows_the_steering_figures_flies_on_with_nothing_said()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "set steeringmanager:showsteeringstats to true.\nprint steeringmanager:showsteeringstats.\nprint \"on\".\n")),
            }, null);

            var events = Fly(session, 20);

            Assert.DoesNotContain(events, e => e.Kind == "error" || e.Text.Contains("STEERINGMANAGER"));
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("True"));
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("on"));
        }

        [Fact]
        public void A_steering_setting_reads_back_as_set_and_is_noted_as_not_predicted()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "set steeringmanager:maxstoppingtime to 5.\nprint \"stop \" + steeringmanager:maxstoppingtime.\nset steeringmanager:pitchpid:kp to 3.\nsteeringmanager:resettodefault().\nprint \"reset \" + steeringmanager:maxstoppingtime + \" \" + steeringmanager:rollcontrolanglerange.\n")),
            }, null);

            var events = Fly(session, 20);

            Assert.DoesNotContain(events, e => e.Kind == "error");
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("stop 5"));
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("reset 2 5"));
            Assert.Equal(
                new[] { "STEERINGMANAGER:MAXSTOPPINGTIME 5, not predicted", "STEERINGMANAGER:PITCHPID, not predicted" },
                events.Where(e => e.Kind == "note").Select(e => e.Text));
        }

        [Fact]
        public void What_kOS_measures_of_the_steering_still_stops_the_script()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/s.ks", ("boot/s.ks", "wait until steeringmanager:angleerror < 1.\n")),
            }, null);

            var stop = Assert.Single(Fly(session, 10), e => e.Kind == "error");

            Assert.Equal("STEERINGMANAGER:ANGLEERROR is not in the prediction", stop.Text);
            Assert.True(stop.Gap);
        }

        [Fact]
        public void Reading_TARGET_with_none_picked_is_the_scripts_own_fault_as_in_the_game()
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/t.ks", ("boot/t.ks", "print target:name.\n")) }, null);

            var stop = Assert.Single(Fly(session, 10), e => e.Kind == "error");

            Assert.Equal("No target set", stop.Text);
            Assert.False(stop.Gap);
        }

        [Fact]
        public void A_script_waiting_for_a_target_says_so_and_reads_the_one_the_plan_picks()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/w.ks", ("boot/w.ks", "wait until hastarget.\nprint target:name + \" \" + round(target:distance).\nwait 5.\n")),
            }, null);

            var waiting = Fly(session, 10);
            var picked = Fly(session, 10, i =>
            {
                var s = At(i + 10);
                s.Target = new TargetState { Name = "Mun", Position = new Vec(3000, 4000, 0), Velocity = new Vec(0, 0, 0) };
                return s;
            });

            Assert.Contains(waiting, e => e.Kind == "waits" && e.Text == "target");
            Assert.Contains(picked, e => e.Kind == "print" && e.Text.Contains("Mun 5000"));
        }

        [Fact]
        public void A_craft_as_the_target_answers_its_orbit_and_the_suffixes_a_rendezvous_script_reads()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/r.ks", ("boot/r.ks",
                    "print target:shipname + \" \" + target:apoapsis + \" \" + target:periapsis.\n" +
                    "print target:orbit:inclination + \" \" + target:obt:lan + \" \" + round(target:orbit:period) + \" \" + target:orbit:body:name.\n" +
                    "print round(target:position:mag).\nwait 5.\n")),
            }, null);

            var events = Fly(session, 10, i =>
            {
                var s = At(i);
                s.Target = new TargetState
                {
                    Name = "Station",
                    Vessel = true,
                    Position = new Vec(3000, 4000, 0),
                    Orbit = new OrbitState { Body = "Kerbin", SemiMajorAxis = 700_000, Inclination = 5, Lan = 40, Apoapsis = 100_000, Periapsis = 100_000, Period = 1958.2 },
                };
                return s;
            });

            var printed = events.Where(e => e.Kind == "print").Select(e => e.Text).ToList();
            Assert.Contains("Station 100000 100000", printed);
            Assert.Contains("5 40 1958 Kerbin", printed);
            Assert.Contains("5000", printed);
            Assert.DoesNotContain(events, e => e.Kind == "error");
        }

        [Fact]
        public void A_body_as_the_target_has_no_craft_suffixes()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/b.ks", ("boot/b.ks", "print target:orbit:apoapsis.\nprint target:shipname.\n")),
            }, null);

            var events = Fly(session, 10, i =>
            {
                var s = At(i);
                s.Target = new TargetState { Name = "Mun", Orbit = new OrbitState { Body = "Kerbin", Apoapsis = 11_400_000 } };
                return s;
            });

            Assert.Contains(events, e => e.Kind == "print" && e.Text == "11400000");
            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.True(stop.Gap);
            Assert.Contains("TARGET:SHIPNAME", stop.Text);
        }

        [Fact]
        public void A_node_answers_its_eta_and_the_dv_it_still_asks_for_as_it_is_at_each_tick()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/n.ks", ("boot/n.ks",
                    "wait until hasnode.\nset nd to nextnode.\nwarpto(time:seconds + nd:eta - 1).\n" +
                    "print round(nd:eta) + \" \" + nd:prograde + \" \" + round(nd:deltav:mag) + \" \" + allnodes:length.\n" +
                    "wait 0.2.\nprint round(nd:burnvector:mag).\nwait 5.\n")),
            }, null);

            var events = Fly(session, 20, i =>
            {
                var s = At(i);
                var left = 100.0 - 2 * i;
                s.Nodes.Add(new NodeState { Id = "node:a", At = 600, BurnVector = new Vec(left, 0, 0), Prograde = left });
                return s;
            });

            var printed = events.Where(e => e.Kind == "print").Select(e => e.Text.Split(' ')).ToList();
            Assert.Equal(2, printed.Count);
            var (eta, prograde, dv, count) = (double.Parse(printed[0][0]), double.Parse(printed[0][1]), double.Parse(printed[0][2]), printed[0][3]);
            Assert.InRange(eta, 599, 600);
            Assert.Equal(prograde, dv);
            Assert.Equal("1", count);
            Assert.True(double.Parse(printed[1][0]) < dv, "a node kept in a variable did not show the Δv it asks for now");
            Assert.DoesNotContain(events, e => e.Kind == "error");
        }

        [Fact]
        public void A_node_the_plan_has_flown_keeps_asking_for_what_is_left_of_it_as_the_craft_burns_on()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/n.ks", ("boot/n.ks",
                    "wait until hasnode.\nset nd to nextnode.\nwait until nd:deltav:mag < 0.5.\n" +
                    "print round(nd:prograde, 1) + \" \" + round(nd:deltav:mag, 1).\n")),
            }, null);

            var events = Fly(session, 20, i =>
            {
                var s = At(i);
                s.Position = new Vec(700_000, 0, 0);
                s.Velocity = new Vec(0, 2_000 + i, 0);
                if (i < 5)
                {
                    s.Nodes.Add(new NodeState { Id = "node:a", At = 0.1, BurnVector = new Vec(0, 10 - i, 0), Prograde = 10 - i });
                }
                return s;
            });

            var printed = Assert.Single(events, e => e.Kind == "print").Text.Split(' ');
            Assert.InRange(double.Parse(printed[0]), 0, 0.5);
            Assert.InRange(double.Parse(printed[1]), 0, 0.5);
        }

        [Fact]
        public void REMOVE_takes_a_node_out_of_the_flight_plan_as_in_the_game()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/n.ks", ("boot/n.ks",
                    "wait until hasnode.\nset nd to nextnode.\nremove nd.\nwait 0.\nprint hasnode + \" \" + allnodes:length + \" \" + nd:prograde.\n" +
                    "print nd:deltav.\n")),
            }, null);

            var events = Fly(session, 10, i =>
            {
                var s = At(i);
                s.Nodes.Add(new NodeState { Id = "node:a", At = 600, BurnVector = new Vec(0, 10, 0), Prograde = 10 });
                return s;
            });

            Assert.Equal("False 0 10", Assert.Single(events, e => e.Kind == "print").Text.Trim());
            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.False(stop.Gap);
            Assert.Equal("Must attach node first", stop.Text);
        }

        [Fact]
        public void With_no_node_a_script_waits_for_one_and_NEXTNODE_is_the_games_own_error()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/n.ks", ("boot/n.ks", "print hasnode.\nprint nextnode:eta.\n")),
            }, null);

            var events = Fly(session, 10);

            Assert.Contains(events, e => e.Kind == "waits" && e.Text == "node");
            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.False(stop.Gap);
            Assert.Equal("No maneuver nodes present!", stop.Text);
        }

        /// <summary>The craft of <see cref="At"/>, with the action groups the plan fires and those that are on.</summary>
        static Func<int, CraftState> Groups(int from, int[] plan, params int[] on) => i =>
        {
            var s = At(i + from);
            s.PlanGroups = new List<int>(plan);
            s.ActionGroups = new HashSet<int>(on);
            return s;
        };

        [Fact]
        public void A_script_waiting_for_an_action_group_a_plan_step_fires_says_so_and_runs_on_once_it_is_on()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/g.ks", ("boot/g.ks", "lock throttle to 1.\nwait until ag1.\nstage.\nwait 5.\n")),
            }, null);

            var waiting = Fly(session, 10, Groups(0, new[] { 1 }));
            var fired = Fly(session, 10, Groups(10, new[] { 1 }, 1));

            var waits = Assert.Single(waiting, e => e.Kind == "waits");
            Assert.Equal("AG1", waits.Text);
            Assert.Equal(2, waits.Line);
            Assert.DoesNotContain(waiting, e => e.Kind == "waiting" || e.Kind == "stage");
            Assert.Contains(fired, e => e.Kind == "stage");
        }

        /// <summary>A condition, the groups the plan fires, in its order, and the groups it waits for in turn as they come on.</summary>
        public static TheoryData<string, int[], string[]> Given => new()
        {
            { "ag1 or ag2", new[] { 1, 2 }, new[] { "AG1" } },
            { "ag1 or ag2", new[] { 2, 1 }, new[] { "AG2" } },
            { "ag1 or ag2", new[] { 2 }, new[] { "AG2" } },
            { "ag1 and ag2", new[] { 1, 2 }, new[] { "AG1", "AG2" } },
            { "ag1 and (ag2 or ag3)", new[] { 1, 3 }, new[] { "AG1", "AG3" } },
            { "ag1 and not ag3", new[] { 1 }, new[] { "AG1" } },
        };

        [Theory]
        [MemberData(nameof(Given))]
        public void A_wait_on_several_groups_waits_once_for_each_the_plan_still_has_to_give(string condition, int[] plan, string[] waits)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/g.ks", ("boot/g.ks", "wait until " + condition + ".\nprint \"on\".\nwait 5.\n")) }, null);
            var on = new List<int>();
            for (var k = 0; k < waits.Length; k++)
            {
                var events = Fly(session, 20, Groups(20 * k, plan, on.ToArray()));
                Assert.Equal(waits[k], Assert.Single(events, e => e.Kind == "waits").Text);
                Assert.DoesNotContain(events, e => e.Kind == "waiting" || (e.Kind == "print" && e.Text.Contains("on")));
                on.Add(int.Parse(waits[k].Substring(2)));
            }

            var last = Fly(session, 20, Groups(20 * waits.Length, plan, on.ToArray()));

            Assert.Contains(last, e => e.Kind == "print" && e.Text.Contains("on"));
            Assert.Single(last, e => e.Kind == "resumes");
        }

        [Theory]
        [InlineData("ag1 and ag2", new[] { 1 }, "AG2")]
        [InlineData("ag1 and ag2", new[] { 2 }, "AG1")]
        [InlineData("ag1 or ag2", new[] { 3 }, "AG1")]
        [InlineData("(ag1 or ag2) and ag3", new[] { 1, 2 }, "AG3")]
        public void A_wait_on_several_groups_the_plan_cannot_satisfy_ends_there_naming_one_it_does_not_fire(string condition, int[] plan, string missing)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/g.ks", ("boot/g.ks", "wait until " + condition + ".\nwait 5.\n")) }, null);

            var events = Fly(session, 20, Groups(0, plan));

            Assert.Equal(missing, Assert.Single(events, e => e.Kind == "waiting").Text);
            Assert.DoesNotContain(events, e => e.Kind == "waits");
            Assert.Empty(session.Running);
        }

        [Fact]
        public void A_program_that_can_never_act_again_is_parked_once_and_no_longer_counts_as_running()
        {
            foreach (var script in new[] { "wait until false.\n", "lock throttle to 1.\nwait 0.1.\nunlock throttle.\nwait until false.\n", "when ag1 then { print 1. }\nwait until false.\n" })
            {
                var session = new KosSession(new[] { Cpu("flight", "boot/p.ks", ("boot/p.ks", script)) }, null);

                var events = Fly(session, 30, Groups(0, new[] { 1 }, 1));

                Assert.EndsWith("boot/p.ks", Assert.Single(events, e => e.Kind == "parked").File);
                Assert.DoesNotContain(events, e => e.Kind is "end" or "waiting");
                Assert.Empty(session.Running);
            }
        }

        [Theory]
        [InlineData("when ag2 then { stage. }\nwait until false.\n")]
        [InlineData("on ag2 { stage. }\nwait until false.\n")]
        [InlineData("lock steering to prograde.\nwait until false.\n")]
        [InlineData("lock throttle to 0.5.\nwhen ag2 then { stage. }\nwait until false.\n")]
        [InlineData("wait until ship:altitude > 1000000.\n")]
        [InlineData("until false { wait 0.1. }\n")]
        [InlineData("wait 60.\n")]
        public void A_program_that_may_still_act_is_not_parked(string script)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/p.ks", ("boot/p.ks", script)) }, null);

            var events = Fly(session, 60, Groups(0, new[] { 2 }));

            Assert.DoesNotContain(events, e => e.Kind == "parked");
            Assert.Equal(new[] { "flight" }, session.Running);
        }

        [Theory]
        [InlineData("lock steering to prograde.\nwait until false.\n", true)]
        [InlineData("lock throttle to 0.\nlock steering to prograde.\nwait until false.\n", true)]
        [InlineData("lock steering to prograde.\nwhen ag2 then { unlock steering. }\nwait until false.\n", false)]
        [InlineData("lock steering to prograde.\nwait 60.\n", false)]
        [InlineData("lock steering to prograde.\nwait until ship:altitude > 1000000.\n", false)]
        public void A_program_left_holding_a_control_for_good_says_so_once_and_goes_on_holding_it(string script, bool holds)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/p.ks", ("boot/p.ks", script)) }, null);

            var events = Fly(session, 60, Groups(0, new[] { 2 }));

            Assert.Equal(holds ? 1 : 0, events.Count(e => e.Kind == "keeps"));
            Assert.DoesNotContain(events, e => e.Kind is "parked" or "unlock" or "end");
            Assert.Equal(new[] { "flight" }, session.Running);
            Assert.True(session.Step(Groups(60, new[] { 2 })(0)).HoldsSteering);
        }

        public static TheoryData<string, string, string> Waits => new()
        {
            { "wait until ag1.", "AG1", "group" },
            { "wait until hasnode.", "node", "node" },
            { "wait until hastarget.", "target", "target" },
            { "wait until ag1 or ship:altitude > 100000.", "AG1", "altitude" },
            { "wait until hasnode or ship:altitude > 100000.", "node", "altitude" },
        };

        [Theory]
        [MemberData(nameof(Waits))]
        public void A_script_says_once_when_what_it_waited_for_comes_though_it_then_does_nothing(string wait, string what, string given)
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/w.ks", ("boot/w.ks", wait + "\nwait until false.\n")) }, null);

            var waiting = Fly(session, 10, Groups(0, new[] { 1 }));
            var came = Fly(session, 10, i =>
            {
                var s = Groups(10, new[] { 1 }, given == "group" ? new[] { 1 } : Array.Empty<int>())(i);
                if (given == "node")
                {
                    s.Nodes.Add(new NodeState { Id = "n", At = 600, BurnVector = new Vec(50, 0, 0), Prograde = 50 });
                }
                if (given == "target")
                {
                    s.Target = new TargetState { Name = "Mun", Position = new Vec(3000, 4000, 0), Velocity = new Vec(0, 0, 0) };
                }
                if (given == "altitude")
                {
                    s.Altitude = 200_000;
                }
                return s;
            });

            Assert.Equal(what, Assert.Single(waiting, e => e.Kind == "waits").Text);
            Assert.DoesNotContain(waiting, e => e.Kind == "resumes");
            var resumes = Assert.Single(came, e => e.Kind == "resumes");
            Assert.Equal(what, resumes.Text);
            Assert.EndsWith("boot/w.ks", resumes.File);
            Assert.DoesNotContain(came, e => e.Kind == "waits");
        }

        [Fact]
        public void A_script_waiting_for_an_action_group_no_plan_step_fires_ends_there_and_lets_go_of_the_craft()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/g.ks", ("boot/g.ks", "lock throttle to 1.\nwait until ag3.\nstage.\nwait 5.\n")),
            }, null);

            var events = Fly(session, 10, Groups(0, new[] { 1 }));
            var command = session.Step(Groups(10, new[] { 1 }, 3)(0));
            var after = Fly(session, 10, Groups(11, new[] { 1 }, 3));

            var end = Assert.Single(events, e => e.Kind == "waiting");
            Assert.Equal("AG3", end.Text);
            Assert.EndsWith("boot/g.ks", end.File);
            Assert.Equal(2, end.Line);
            Assert.DoesNotContain(events, e => e.Kind is "waits" or "end" or "unlock" or "error");
            Assert.Empty(session.Running);
            Assert.False(command.HoldsThrottle);
            Assert.Empty(after);
        }

        [Fact]
        public void An_ON_trigger_or_an_IF_on_an_action_group_is_not_a_wait()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/o.ks", ("boot/o.ks", "on ag1 { stage. }\nlock throttle to 1.\nif ag2 { print \"no\". }\nwait 0.2.\nprint \"done\".\nwait 5.\n")),
            }, null);

            var events = Fly(session, 30, Groups(0, Array.Empty<int>()));

            Assert.DoesNotContain(events, e => e.Kind is "waits" or "waiting");
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("done"));
        }

        [Fact]
        public void A_wait_on_an_action_group_or_another_reading_is_left_to_kOS_when_no_plan_step_fires_the_group()
        {
            const string script = "wait until ag1 or ship:altitude > 75.\nprint \"up\".\nwait 5.\n";
            var unplanned = new KosSession(new[] { Cpu("flight", "boot/c.ks", ("boot/c.ks", script)) }, null);
            var planned = new KosSession(new[] { Cpu("flight", "boot/c.ks", ("boot/c.ks", script)) }, null);

            var alone = Fly(unplanned, 20, Groups(0, Array.Empty<int>()));
            var stepped = Fly(planned, 5, Groups(0, new[] { 1 }));

            Assert.DoesNotContain(alone, e => e.Kind is "waits" or "waiting");
            Assert.Contains(alone, e => e.Kind == "print" && e.Text.Contains("up"));
            Assert.Contains(stepped, e => e.Kind == "waits" && e.Text == "AG1");
        }

        [Fact]
        public void Vectors_work_as_in_kOS_and_a_script_can_steer_along_one()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/v.ks", ("boot/v.ks",
                    "print vdot(v(1,2,3), v(4,5,6)).\nprint vang(v(1,0,0), v(0,1,0)).\nprint round((v(1,0,0) + v(0,2,0) * 2):mag, 3).\nprint vcrs(v(1,0,0), v(0,1,0)):z.\nlock steering to v(0,0,1).\nwait 5.\n")),
            }, null);

            CraftCommand command = new();
            for (var i = 0; i < 10; i++)
            {
                command = session.Step(At(i));
            }
            var prints = session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0).Events.Where(e => e.Kind == "print").Select(e => e.Text.Trim()).ToList();

            Assert.Equal(new[] { "32", "90", "4.123", "1" }, prints.Take(4));
            Assert.Equal("direction", command.Steering!.Kind);
            Assert.Equal(1, command.Steering.Vector.Z, 6);
        }

        [Fact]
        public void A_script_running_while_holding_nothing_says_so_once_it_has_started()
        {
            var session = new KosSession(new[] { Cpu("flight", "boot/i.ks", ("boot/i.ks", "wait until ag1.\n")) }, null);

            var idle = Assert.Single(Fly(session, 10), e => e.Kind == "idle");

            Assert.EndsWith("boot/i.ks", idle.File);
        }

        [Fact]
        public void A_CPU_gets_a_message_another_sends_it_on_the_same_tick()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/send.ks", ("boot/send.ks", "wait 0.1.\nprocessor(\"lander\"):connection:sendmessage(\"go\").\n")),
                Cpu("lander", "boot/wait.ks", ("boot/wait.ks", "wait until not core:messages:empty.\nprint core:messages:pop:content.\n")),
            }, null);

            var events = Fly(session, 40);

            var sent = events.First(e => e.Kind == "note" && e.Text == "message to lander");
            var heard = events.Single(e => e.Kind == "print" && e.Text.Contains("go"));
            Assert.Equal("lander", heard.Cpu);
            Assert.InRange(heard.T - sent.T, 0, 0.041);
        }

        [Fact]
        public void Two_scripts_holding_one_control_are_a_conflict_and_the_later_CPU_flies_it()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/a.ks", ("boot/a.ks", "lock throttle to 1.\nwait 5.\n")),
                Cpu("lander", "boot/b.ks", ("boot/b.ks", "lock throttle to 0.25.\nwait 5.\n")),
            }, null);

            CraftCommand command = new();
            for (var i = 0; i < 10; i++)
            {
                command = session.Step(At(i));
            }
            var events = session.Review(Array.Empty<CraftState>(), new CraftCommand(), 0, 0).Events;

            var conflict = Assert.Single(events, e => e.Kind == "conflict");
            Assert.Equal("throttle", conflict.Text);
            Assert.Equal("flight,lander", conflict.Cpu);
            Assert.Equal(0.25, command.Throttle);
        }

        [Fact]
        public void A_program_started_from_the_plan_runs_on_its_CPU_and_says_when_it_ends()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", null, ("rendezvous.ks", "parameter name.\nprint \"to \" + name.\n")),
            }, null);

            session.Step(At(0));
            var start = At(1);
            start.Start = new ProgramStart { Cpu = "flight", File = "rendezvous.ks", Args = new List<object> { "Station" } };
            session.Step(start);
            var events = Fly(session, 20, i => At(i + 2));

            Assert.Contains(events, e => e.Kind == "start" && e.Text == "rendezvous.ks");
            Assert.Contains(events, e => e.Kind == "print" && e.Text.Contains("to Station"));
            Assert.Contains(events, e => e.Kind == "end" && e.Cpu == "flight" && e.File == "rendezvous.ks");
        }

        [Fact]
        public void A_script_hiding_a_kOS_builtin_is_refused_as_the_game_refuses_it()
        {
            var session = new KosSession(new[]
            {
                Cpu("flight", "boot/c.ks", ("boot/c.ks", "print 1.\nfunction note { print 2. }\n")),
            }, null);

            var events = Fly(session, 10);

            var stop = Assert.Single(events, e => e.Kind == "error");
            Assert.Contains("clobber", stop.Text);
        }

        [Fact]
        public void Booting_a_simulated_CPU_leaves_the_players_kOS_messages_alone()
        {
            kOS.Safe.Utilities.Debug.AddNagMessage(kOS.Safe.Utilities.Debug.NagType.NAGONCE, "player's nag");
            var session = new KosSession(new[] { Cpu("flight", "boot/n.ks", ("boot/n.ks", "print 1.\n")) }, null);

            Fly(session, 3);

            Assert.Contains("player's nag", kOS.Safe.Utilities.Debug.GetPendingNags());
        }

        [Fact]
        public void The_session_takes_kOS_Safe_builtins_only_never_another_assembly_s_functions()
        {
            FunctionManager.RegisterMethod(new FunctionAttribute("gamestage"), typeof(GameStage));

            var names = SimFunctionManager.SafeBuiltins().Select(b => b.name).ToList();

            Assert.Contains("print", names);
            Assert.DoesNotContain("gamestage", names);
        }

        /// <summary>Stands in for one of kOS.dll's functions, which act on the real craft.</summary>
        sealed class GameStage : SafeFunctionBase
        {
            public override void Execute(kOS.Safe.SafeSharedObjects shared) => throw new InvalidOperationException("a game function ran");
        }
    }
}
