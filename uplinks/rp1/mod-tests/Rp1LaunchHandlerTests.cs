using System;
using System.Collections.Generic;
using System.Linq;
using GonogoRp1Uplink;
using RP0;
using RP0.Programs;
using Sitrep.Contract;
using Xunit;

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// <c>ksp.launch</c> performed through RP-1's own <c>VesselProject.Launch</c>,
    /// against the stand-in object graph. A launch that loads the craft file
    /// instead leaves the vehicle in the warehouse and on its pad after it has
    /// flown, writes no backup and seats nobody RP-1 would.
    /// </summary>
    [Collection("rp0-static-graph")]
    public class Rp1LaunchHandlerTests : IDisposable
    {
        private readonly Rp1LaunchHandler _handler = new Rp1LaunchHandler();

        public Rp1LaunchHandlerTests() => Reset();

        public void Dispose() => Reset();

        private static void Reset()
        {
            SpaceCenterManagement.Instance = null;
            LaunchLog.Reset();
            StrategyCallLog.Reset();
            UnlockWorld.Reset();
            HighLogic.Reset();
        }

        private static LaunchRequest Request(string shipName = "Gemini", string facility = "VAB", params string[] crew) =>
            new LaunchRequest(shipName, facility, "LaunchPad", crew);

        /// <summary>A managed career whose one pad complex holds <paramref name="vehicle"/> in its warehouse.</summary>
        private static SpaceCenterManagement CareerHolding(VesselProject vehicle)
        {
            var lc = new LaunchComplex { Name = "LC-1", LcTypeValue = LaunchComplexType.Pad };
            lc.LaunchPads.Add(new LCLaunchPad { name = "Pad A" });
            lc.Warehouse.Add(vehicle);
            var ksc = new LCSpaceCenter { KSCName = "Cape Canaveral" };
            ksc.LaunchComplexes.Add(lc);
            var scm = new SpaceCenterManagement { ActiveSC = ksc };
            scm.KSCs.Add(ksc);
            SpaceCenterManagement.Instance = scm;
            return scm;
        }

        /// <summary>A two-seat capsule on a tank, as its ship node lists them.</summary>
        private static VesselProject Gemini()
        {
            UnlockWorld.Parts["capsule"] = new AvailablePart("capsule") { partPrefab = new Part { CrewCapacity = 2 } };
            UnlockWorld.Parts["tank"] = new AvailablePart("tank") { partPrefab = new Part { CrewCapacity = 0 } };
            var vehicle = new VesselProject { shipName = "Gemini", Type = ProjectType.VAB };
            vehicle.PseudoParts.Add(new PseudoPart("capsule", 4001u));
            vehicle.PseudoParts.Add(new PseudoPart("tank", 4002u));
            return vehicle;
        }

        private static ProtoCrewMember Kerbal(string name, ProtoCrewMember.RosterStatus status = ProtoCrewMember.RosterStatus.Available) =>
            new ProtoCrewMember(name) { rosterStatus = status, type = ProtoCrewMember.KerbalType.Crew };

        [Fact]
        public void Launches_the_vehicle_through_RP1s_own_Launch_which_writes_the_backup_before_the_tanks_and_the_flight()
        {
            var vehicle = Gemini();
            CareerHolding(vehicle);

            var result = _handler.TryLaunch(Request());

            Assert.NotNull(result);
            Assert.True(result!.Success, result.Detail);
            var launched = Assert.Single(LaunchLog.Launched);
            Assert.Same(vehicle, launched.Vessel);
            Assert.False(launched.FillFuel);
            Assert.Equal(new[] { "Backup Launch Gemini", "UpdateRFTanks Gemini", "StartWithNewLaunch Gemini" }, StrategyCallLog.Calls);
        }

        [Fact]
        public void Names_the_vehicle_to_RP1_before_launching_it_so_RP1_retires_it_from_the_warehouse()
        {
            CareerHolding(Gemini());

            _handler.TryLaunch(Request());

            Assert.True(Assert.Single(LaunchLog.Launched).WasLaunchedVessel);
        }

        [Fact]
        public void Seats_the_named_crew_in_the_crewed_part_by_its_craft_id_before_launching()
        {
            var scm = CareerHolding(Gemini());
            HighLogic.CurrentGame.CrewRoster = new KerbalRoster().With(Kerbal("Gus Grissom"), Kerbal("John Young"));

            var result = _handler.TryLaunch(Request("Gemini", "VAB", "Gus Grissom", "John Young"));

            Assert.True(result!.Success, result.Detail);
            var seats = Assert.Single(Assert.Single(LaunchLog.Launched).Crew);
            Assert.Equal(4001u, seats.PartID);
            Assert.Equal(new[] { "Gus Grissom", "John Young" }, seats.CrewList.Select(c => c.PCM!.name));
        }

        [Fact]
        public void An_unmanned_launch_clears_any_crew_left_from_an_earlier_one()
        {
            var scm = CareerHolding(Gemini());
            scm.LaunchedCrew.Add(new PartCrewAssignment(4001u, new List<CrewMemberAssignment>()));

            _handler.TryLaunch(Request());

            Assert.Empty(Assert.Single(LaunchLog.Launched).Crew);
        }

        [Theory]
        [InlineData(true, ProtoCrewMember.RosterStatus.Available, "Gus Grissom (in training) could not be seated")]
        [InlineData(false, ProtoCrewMember.RosterStatus.Assigned, "Gus Grissom (Assigned) could not be seated")]
        public void Refuses_a_kerbal_who_cannot_fly_rather_than_launching_without_them(
            bool inTraining, ProtoCrewMember.RosterStatus status, string detail)
        {
            CareerHolding(Gemini());
            var gus = Kerbal("Gus Grissom", status);
            gus.inactive = inTraining;
            HighLogic.CurrentGame.CrewRoster = new KerbalRoster().With(gus);

            var result = _handler.TryLaunch(Request("Gemini", "VAB", "Gus Grissom"));

            Assert.False(result!.Success);
            Assert.Equal(CommandErrorCode.NotClearToProceed, result.ErrorCode);
            Assert.Equal(detail, result.Detail);
            Assert.Empty(LaunchLog.Launched);
        }

        [Fact]
        public void Refuses_a_kerbal_not_on_the_roster()
        {
            CareerHolding(Gemini());

            var result = _handler.TryLaunch(Request("Gemini", "VAB", "Nobody Kerman"));

            Assert.Equal("Nobody Kerman (not on the roster) could not be seated", result!.Detail);
            Assert.Empty(LaunchLog.Launched);
        }

        [Fact]
        public void Refuses_more_crew_than_the_vehicle_seats()
        {
            CareerHolding(Gemini());
            HighLogic.CurrentGame.CrewRoster = new KerbalRoster().With(Kerbal("A"), Kerbal("B"), Kerbal("C"));

            var result = _handler.TryLaunch(Request("Gemini", "VAB", "A", "B", "C"));

            Assert.Equal(CommandErrorCode.Range, result!.ErrorCode);
            Assert.Equal("the vehicle seats 2 and the crew list names 3", result.Detail);
            Assert.Empty(LaunchLog.Launched);
        }

        [Fact]
        public void Refuses_a_vehicle_still_being_integrated_rather_than_flying_its_craft_file()
        {
            var scm = CareerHolding(Gemini());
            var lc = scm.KSCs[0].LaunchComplexes[0];
            lc.BuildList.Add(lc.Warehouse[0]);
            lc.Warehouse.Clear();

            var result = _handler.TryLaunch(Request());

            Assert.NotNull(result);
            Assert.Equal(Rp1ErrorCodes.NotReady, result!.ErrorCode);
            Assert.Empty(LaunchLog.Launched);
        }

        [Fact]
        public void Leaves_a_save_RP1_does_not_manage_to_the_stock_launch()
        {
            var scm = CareerHolding(Gemini());
            scm.enabledForSave = false;

            Assert.Null(_handler.TryLaunch(Request()));
            Assert.Empty(LaunchLog.Launched);
        }

        [Fact]
        public void Refuses_rather_than_declines_when_RP1s_space_centre_is_not_loaded()
        {
            var result = _handler.TryLaunch(Request());

            Assert.NotNull(result);
            Assert.Equal(CommandErrorCode.Unreadable, result!.ErrorCode);
        }

        [Fact]
        public void A_throw_from_RP1s_Launch_is_quoted_to_the_operator()
        {
            CareerHolding(Gemini());
            LaunchLog.ThrowOnLaunch = true;

            var result = _handler.TryLaunch(Request());

            Assert.Equal(CommandErrorCode.ModeUnavailable, result!.ErrorCode);
            Assert.Equal("RP-1 could not launch: the launch site is blocked", result.Detail);
        }
    }
}
