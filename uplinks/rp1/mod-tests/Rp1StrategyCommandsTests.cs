// What rp1.program.accept and rp1.leader.appoint must do, and the two things
// they must not.
//
// The valuable tests here are the two ORDERING ones. Both defects the command
// was written around are invisible in a return value: performing the program
// half second mints a KAC alarm against a deadline Accept() has not assigned
// yet, and performing it at all while the Administration screen is open
// performs it twice. Both leave a career wrong and report success, so they are
// asserted on the call log rather than on the result.
//
// What these cannot prove is what every fixture-backed test here cannot prove,
// and Rp0Fixture's header says it: these stand-ins carry RP-1's names, so a
// rename stops production resolving while they go on passing. That is
// Rp1ReflectionTargets' job, against the shipped binary.
using System;
using GonogoRp1Uplink;
using RP0.Programs;
using Sitrep.Contract;
using Xunit;

namespace GonogoRp1Uplink.Tests
{
    public class Rp1StrategyCommandsTests : IDisposable
    {
        private readonly Rp1StrategyCommands _commands = new Rp1StrategyCommands();

        public Rp1StrategyCommandsTests() => Reset();

        public void Dispose() => Reset();

        private static void Reset()
        {
            Strategies.StrategySystem.Instance = null;
            RP0.SpaceCenterManagement.Instance = null;
            ProgramHandler.Instance = null;
            StrategyCallLog.Reset();
            // The commit ceiling reads off KSP's own difficulty table, so a test
            // that stands one up must not leave it standing for the next.
            GameVariables.Instance = null;
        }

        /// <summary>A career with one leader on the roster and both singletons live.</summary>
        private static RP0.StrategyRP0 Leader(string name = "leaderKorolevAdmin")
        {
            // Named through Config, because that is where the game keeps a
            // strategy's id and where the command looks for it.
            var leader = new RP0.StrategyRP0
            {
                Config = new RP0.StrategyConfigRP0 { Name = name, Title = name },
            };
            Seed(leader);
            return leader;
        }

        /// <summary>The same, with a program whose template deadline is unassigned.</summary>
        private static ProgramStrategy ProgramFor(string name = "earlyOrbital", bool inAdmin = false)
        {
            var strategy = new ProgramStrategy
            {
                Config = new Strategies.StrategyConfig { Name = name, Title = name },
                Program = new Program { name = name },
            };
            Seed(strategy);
            ProgramHandler.Instance!.IsInAdmin = inAdmin;
            return strategy;
        }

        private static void Seed(Strategies.Strategy strategy)
        {
            var system = new Strategies.StrategySystem();
            system.Strategies.Add(strategy);
            Strategies.StrategySystem.Instance = system;
            RP0.SpaceCenterManagement.Instance = new RP0.SpaceCenterManagement();
            ProgramHandler.Instance = new ProgramHandler();
        }

        private CommandResult Accept(string id, string? speed = "Normal") =>
            _commands.Accept(new Rp1ProgramAcceptArgs { StrategyId = id, Speed = speed });

        private CommandResult Appoint(string id, double? factor = null) =>
            _commands.Appoint(new Rp1LeaderAppointArgs { StrategyId = id, Factor = factor });

        /// <summary>A Program priced 0, 350 and 700 Confidence at Slow, Normal and Fast.</summary>
        private static ProgramStrategy PricedProgram(Program.Speed selected, double held)
        {
            var strategy = ProgramFor();
            strategy.Program!.confidenceCosts[Program.Speed.Slow] = 0f;
            strategy.Program.confidenceCosts[Program.Speed.Normal] = 350f;
            strategy.Program.confidenceCosts[Program.Speed.Fast] = 700f;
            strategy.Program.SetSpeed(selected);
            strategy.ConfidenceHeld = held;
            return strategy;
        }

        // ── The two orderings, which are the point of this file ──────────────

        /// <summary>
        /// The program half runs first. In-screen it runs inside Register(),
        /// which is step 2 of PerformActivate and before its alarm block, so
        /// running it second leaves the template in place and the alarm is minted
        /// against a deadline of zero, silently.
        /// </summary>
        [Fact]
        public void Accepts_the_program_before_performing_the_activation()
        {
            var program = ProgramFor();

            var result = Accept(program.Config.Name);

            Assert.True(result.Success);
            Assert.Equal(new[] { "Backup Program earlyOrbital", "ActivateProgram", "PerformActivate" }, StrategyCallLog.Calls);
        }

        /// <summary>
        /// RP-1's own accept writes a backup save named for the Program once the
        /// Program can be activated and before it is, so an accept made here
        /// leaves the same save to go back to.
        /// </summary>
        [Fact]
        public void Writes_rp1s_program_backup_save_before_accepting()
        {
            var program = ProgramFor();

            var result = Accept(program.Config.Name);

            Assert.True(result.Success);
            Assert.Equal("Backup Program earlyOrbital", StrategyCallLog.Calls[0]);
        }

        /// <summary>A Program RP-1 would not activate gets no backup, as in RP-1's own screen.</summary>
        [Fact]
        public void Writes_no_backup_save_for_an_accept_it_refuses()
        {
            var program = ProgramFor();
            program.RefuseWith = "Program slots are full.";

            var result = Accept(program.Config.Name);

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        /// <summary>
        /// The consequence of getting that order wrong, asserted directly rather
        /// than only as a sequence: the alarm block must see the accepted
        /// deadline, never the template's unassigned zero.
        /// </summary>
        [Fact]
        public void The_alarm_sees_the_accepted_deadline_and_never_a_zero()
        {
            var program = ProgramFor();

            Accept(program.Config.Name);

            Assert.Equal(12345.0, StrategyCallLog.AlarmDeadline);
            Assert.NotEqual(0.0, StrategyCallLog.AlarmDeadline);
        }

        /// <summary>
        /// With the Administration screen open, RP-1's own OnRegister performs
        /// the program half inside PerformActivate. Performing it here as well
        /// accepts twice: two Accept()s, two Confidence charges, a duplicate
        /// ActivePrograms entry and a restarted funding schedule.
        ///
        /// <para>The remote console is exactly the case where the screen may be
        /// open, so this is the live path rather than an edge case.</para>
        /// </summary>
        [Fact]
        public void Never_accepts_the_program_itself_when_the_screen_is_open()
        {
            var program = ProgramFor(inAdmin: true);

            var result = Accept(program.Config.Name);

            Assert.True(result.Success);
            Assert.Equal(new[] { "Backup Program earlyOrbital", "PerformActivate" }, StrategyCallLog.Calls);
            Assert.DoesNotContain("ActivateProgram", StrategyCallLog.Calls);
        }

        /// <summary>A leader has no program half at all, whatever the screen is doing.</summary>
        [Fact]
        public void A_leader_is_one_call()
        {
            var leader = Leader();

            var result = Appoint(leader.Config.Name);

            Assert.True(result.Success);
            Assert.Equal(new[] { "PerformActivate" }, StrategyCallLog.Calls);
        }

        // ── The speed, which is the operator's and the price's ──────────────

        /// <summary>
        /// The speed is written before RP-1 is asked, because RP-1 prices the
        /// Confidence threshold at the Program's current speed. Asked first, a
        /// Program RP-1 had at Fast would be refused at Normal for a price the
        /// operator did not choose.
        /// </summary>
        [Fact]
        public void Prices_the_threshold_at_the_chosen_speed_rather_than_the_selected_one()
        {
            var strategy = PricedProgram(Program.Speed.Fast, held: 400);

            var result = Accept(strategy.Config.Name, "Normal");

            Assert.True(result.Success, result.Detail);
            Assert.Equal(Program.Speed.Normal, strategy.Program!.ProgramSpeed);
            Assert.Equal(new[] { "Backup Program earlyOrbital", "ActivateProgram", "PerformActivate" }, StrategyCallLog.Calls);
        }

        /// <summary>
        /// And refused at the chosen speed's price, in RP-1's words, with the
        /// speed put back: it is persisted on the save, and a refusal must not
        /// change it.
        /// </summary>
        [Fact]
        public void Puts_the_speed_back_when_RP1_refuses_the_chosen_one()
        {
            var strategy = PricedProgram(Program.Speed.Normal, held: 400);

            var result = Accept(strategy.Config.Name, "Fast");

            Assert.False(result.Success);
            Assert.Equal("This Program requires 700 to accept at this speed.", result.Detail);
            Assert.Equal(Program.Speed.Normal, strategy.Program!.ProgramSpeed);
            Assert.Empty(StrategyCallLog.Calls);
        }

        /// <summary>
        /// With the screen open RP-1's own OnRegister accepts, and it accepts
        /// whatever speed the Program holds, so the chosen one has to be on it
        /// by then.
        /// </summary>
        [Fact]
        public void An_accept_with_the_screen_open_carries_the_chosen_speed()
        {
            var strategy = PricedProgram(Program.Speed.Normal, held: 1000);
            ProgramHandler.Instance!.IsInAdmin = true;

            var result = Accept(strategy.Config.Name, "Slow");

            Assert.True(result.Success, result.Detail);
            Assert.Equal(Program.Speed.Slow, strategy.Program!.ProgramSpeed);
            Assert.Equal(new[] { "Backup Program earlyOrbital", "PerformActivate" }, StrategyCallLog.Calls);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("MAX")]
        [InlineData("Breakneck")]
        public void Refuses_a_speed_that_is_not_one_of_RP1s_three(string? speed)
        {
            var strategy = PricedProgram(Program.Speed.Normal, held: 1000);

            var result = Accept(strategy.Config.Name, speed);

            Assert.False(result.Success);
            Assert.Equal(CommandErrorCode.NotClearToProceed, result.ErrorCode);
            Assert.Equal(Program.Speed.Normal, strategy.Program!.ProgramSpeed);
            Assert.Empty(StrategyCallLog.Calls);
        }

        // ── Each command takes its own kind ──────────────────────────────────

        [Fact]
        public void Accept_refuses_a_leader_and_names_the_command_that_appoints_one()
        {
            var leader = Leader();

            var result = Accept(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Equal(CommandErrorCode.WrongState, result.ErrorCode);
            Assert.Contains(Rp1StrategyCommands.AppointCommand, result.Detail);
            Assert.Empty(StrategyCallLog.Calls);
        }

        [Fact]
        public void Appoint_refuses_a_Program_and_names_the_command_that_accepts_one()
        {
            var program = ProgramFor();

            var result = Appoint(program.Config.Name);

            Assert.False(result.Success);
            Assert.Equal(CommandErrorCode.WrongState, result.ErrorCode);
            Assert.Contains(Rp1StrategyCommands.AcceptCommand, result.Detail);
            Assert.Empty(StrategyCallLog.Calls);
        }

        // ── Refusals, none of which may reach the procedure ──────────────────

        /// <summary>
        /// Arm 8, where RP-1 puts the real program slot cap. Its words are the
        /// game's, quoted rather than replaced.
        /// </summary>
        [Fact]
        public void Refuses_with_the_games_own_reason_when_the_strategy_refuses()
        {
            var leader = Leader();
            leader.RefuseWith = "Program slots are full.";

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Equal("Program slots are full.", result.Detail);
            Assert.Empty(StrategyCallLog.Calls);
        }

        /// <summary>
        /// Arm 9, and the reason it matters: <c>StrategyEffect.CanActivate</c> is
        /// virtual, so a mod's effect refuses for reasons we cannot enumerate.
        /// The semantics are "refuse if ANY effect refuses", which is not what
        /// the decompiler renders for that loop.
        /// </summary>
        [Fact]
        public void Refuses_when_any_effect_refuses()
        {
            var leader = Leader();
            leader.Effects.Add(new Strategies.StrategyEffect());
            leader.Effects.Add(new Strategies.StrategyEffect { RefuseWith = "Requires an orbital rendezvous first." });

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Equal("Requires an orbital rendezvous first.", result.Detail);
            Assert.Empty(StrategyCallLog.Calls);
        }

        /// <summary>Effects that all permit must not block the commitment.</summary>
        [Fact]
        public void Proceeds_when_every_effect_permits()
        {
            var leader = Leader();
            leader.Effects.Add(new Strategies.StrategyEffect());
            leader.Effects.Add(new Strategies.StrategyEffect());

            var result = Appoint(leader.Config.Name);

            Assert.True(result.Success);
            Assert.Equal(new[] { "PerformActivate" }, StrategyCallLog.Calls);
        }

        /// <summary>Arm 2, on the system rather than the strategy.</summary>
        [Fact]
        public void Refuses_a_strategy_that_conflicts_with_an_active_one()
        {
            var leader = Leader();
            Strategies.StrategySystem.Instance!.Conflicts = true;

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        [Fact]
        public void Refuses_a_strategy_that_is_already_active()
        {
            var leader = Leader();
            leader.IsActive = true;

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        [Fact]
        public void Refuses_a_strategy_it_cannot_find()
        {
            Leader();

            var result = Appoint("leaderNobody");

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        /// <summary>
        /// PerformActivate dereferences the space centre unguarded, after the
        /// currency charge. So it is checked before anything is written and
        /// refused on, rather than discovered part-way through.
        /// </summary>
        [Fact]
        public void Refuses_when_the_space_centre_is_not_loaded()
        {
            var leader = Leader();
            RP0.SpaceCenterManagement.Instance = null;

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        [Fact]
        public void Refuses_when_the_program_handler_is_not_loaded()
        {
            var leader = Leader();
            ProgramHandler.Instance = null;

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Empty(StrategyCallLog.Calls);
        }

        // ── Factor, which is persisted and must not survive a refusal ────────

        /// <summary>
        /// Strategy.Factor is a plain persisted setter, so a refused activation
        /// that left it written would change the commitment level on the save
        /// with nothing to show for it. That was the second defect in c82fa8af2
        /// and it must not come back through this path.
        /// </summary>
        [Fact]
        public void Puts_the_commitment_level_back_when_the_game_refuses()
        {
            var leader = Leader();
            leader.Factor = 0.05;
            leader.RefuseWith = "Not eligible.";

            var result = Appoint(leader.Config.Name, factor: 0.75);

            Assert.False(result.Success);
            Assert.Equal(0.05, leader.Factor);
        }

        [Fact]
        public void Keeps_the_commitment_level_when_the_game_accepts()
        {
            var leader = Leader();
            leader.Factor = 0.05;

            var result = Appoint(leader.Config.Name, factor: 0.5);

            Assert.True(result.Success);
            Assert.Equal(0.5, leader.Factor);
        }

        /// <summary>
        /// The Administration Building's cap is the one arm of
        /// <c>CanBeActivated</c> this path reproduces by comparing numbers rather
        /// than asking RP-1, so it is the one arm a missing number can walk
        /// through. Substituted at zero the strategy cleared every ceiling there
        /// is, and the commitment was made at a level nobody had read.
        /// </summary>
        [Fact]
        public void Refuses_a_strategy_that_will_not_say_what_level_it_is_committed_at()
        {
            var leader = new RP0.StrategyRP0WithUnreadableFactor
            {
                Config = new RP0.StrategyConfigRP0 { Name = "leaderKorolev", Title = "Korolev" },
            };
            Seed(leader);
            GameVariables.Instance = new GameVariables { StrategyCommitRange = 0.5f };

            var result = Appoint(leader.Config.Name);

            Assert.False(result.Success);
            Assert.Equal(CommandErrorCode.NotClearToProceed, result.ErrorCode);
            // The clause only this arm produces. A bare failure would also be
            // satisfied by the catch around the whole eligibility walk, which is
            // a different refusal about a different thing.
            Assert.Contains("commitment level", result.Detail);
            Assert.Empty(RP0.Programs.StrategyCallLog.Calls);
        }

        /// <summary>
        /// And the ceiling still permits when it is the unreadable half. That is
        /// no known limit rather than a known limit with nothing to check against
        /// it, and refusing there would refuse every activation on a save whose
        /// Administration level cannot be read.
        /// </summary>
        [Fact]
        public void Appoints_when_the_ceiling_itself_cannot_be_read()
        {
            var leader = new RP0.StrategyRP0WithUnreadableFactor
            {
                Config = new RP0.StrategyConfigRP0 { Name = "leaderKorolev", Title = "Korolev" },
            };
            Seed(leader);
            GameVariables.Instance = null;

            Assert.True(Appoint(leader.Config.Name).Success);
        }
    }
}
