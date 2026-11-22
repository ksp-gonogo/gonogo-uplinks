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
