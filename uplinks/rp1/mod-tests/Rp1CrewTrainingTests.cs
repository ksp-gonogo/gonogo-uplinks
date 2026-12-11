using System;
using System.Collections.Generic;
using System.Linq;
using GonogoRp1Uplink;
using RP0;
using RP0.Crew;
using Sitrep.Contract;
using Sitrep.Contract.TestSupport;
using Xunit;

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// The launch gate's crew-training advice and the launch handler's price,
    /// against the stand-in object graph and RP-1's two training checks as
    /// stand-ins that answer from a table.
    /// </summary>
    [Collection("rp0-static-graph")]
    public class Rp1CrewTrainingTests : IDisposable
    {
        private readonly Rp1LaunchGate _gate = new Rp1LaunchGate();

        public Rp1CrewTrainingTests() => Reset();

        public void Dispose() => Reset();

        private static void Reset()
        {
            SpaceCenterManagement.Instance = null;
            UnlockWorld.Reset();
            HighLogic.Reset();
            CrewHandler.ResetTraining();
            TrainingDatabase.Synonyms.Clear();
        }

        private sealed class Args : IGateArguments
        {
            private readonly Dictionary<string, object> _values = new Dictionary<string, object>(StringComparer.Ordinal);

            public static Args Of(string shipName, params string[]? crew) => From("VAB", shipName, crew);

            public static Args From(string facility, string shipName, params string[]? crew)
            {
                var args = new Args();
                args._values["shipName"] = shipName;
                args._values["facility"] = facility;
                if (crew != null) args._values["crew"] = crew.Cast<object>().ToList();
                return args;
            }

            public bool TryGet(string path, out object value) => _values.TryGetValue(path, out value!);
        }

        /// <summary>
        /// A finished Mercury-style vehicle in the warehouse: a one-seat capsule,
        /// a two-seat lab and a tank, listed in that order.
        /// </summary>
        private static VesselProject FinishedInWarehouse(string name = "Mun Hopper I")
        {
            UnlockWorld.Parts["mk1pod"] = new AvailablePart("mk1pod") { title = "Mk1 Command Pod", partPrefab = new Part { CrewCapacity = 1 } };
            UnlockWorld.Parts["lab"] = new AvailablePart("lab") { title = "Science Lab", partPrefab = new Part { CrewCapacity = 2 } };
            UnlockWorld.Parts["tank"] = new AvailablePart("tank") { title = "Tank", partPrefab = new Part { CrewCapacity = 0 } };
            var vehicle = new VesselProject { shipName = name, Type = ProjectType.VAB };
            vehicle.PseudoParts.Add(new PseudoPart("mk1pod", 1u));
            vehicle.PseudoParts.Add(new PseudoPart("lab", 2u));
            vehicle.PseudoParts.Add(new PseudoPart("tank", 3u));

            var lc = new LaunchComplex { Name = "LC-1", LcTypeValue = LaunchComplexType.Pad };
            lc.LaunchPads.Add(new LCLaunchPad { name = "Pad A" });
            lc.Warehouse.Add(vehicle);
            var ksc = new LCSpaceCenter { KSCName = "Cape Canaveral" };
            ksc.LaunchComplexes.Add(lc);
            SpaceCenterManagement.Instance = new SpaceCenterManagement { ActiveSC = ksc };
            SpaceCenterManagement.Instance.KSCs.Add(ksc);
            return vehicle;
        }

        private static void Roster(params string[] names) =>
            HighLogic.CurrentGame.CrewRoster = new KerbalRoster().With(names.Select(n => new ProtoCrewMember(n)).ToArray());

        private GateVerdict Ask(IGateArguments args) =>
            _gate.Evaluate(Rp1LaunchGate.Requirements().Single(r => r.Quantity == Rp1LaunchGate.CrewTrained), args);

        [Fact]
        public void The_crew_requirement_is_advisory_and_every_other_is_not()
        {
            var requirements = Rp1LaunchGate.Requirements().ToList();

            Assert.True(requirements.Single(r => r.Quantity == Rp1LaunchGate.CrewTrained).Advisory);
            Assert.All(requirements.Where(r => r.Quantity != Rp1LaunchGate.CrewTrained), r => Assert.False(r.Advisory));
        }

        [Fact]
        public void A_kerbal_without_proficiency_is_named_with_the_training_family()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman");
            TrainingDatabase.Synonyms["mk1pod"] = "Mercury";
            CrewHandler.LacksProficiency.Add(("Jebediah Kerman", "mk1pod"));

            var verdict = Ask(Args.Of("Mun Hopper I", "Jebediah Kerman"));

            Assert.Equal(GateOutcome.Fail, verdict.Outcome);
            Assert.Equal("Jebediah Kerman has not completed Proficiency: Mercury", verdict.Detail);
        }

        [Fact]
        public void A_part_with_no_training_family_is_named_by_its_title()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman");
            CrewHandler.LacksProficiency.Add(("Jebediah Kerman", "mk1pod"));

            Assert.Equal(
                "Jebediah Kerman has not completed Proficiency: Mk1 Command Pod",
                Ask(Args.Of("Mun Hopper I", "Jebediah Kerman")).Detail);
        }

        /// <summary>
        /// Proficiency is asked of every crewed part, as RP-1's crew window asks
        /// it, so a kerbal seated in the pod still needs the lab's.
        /// </summary>
        [Fact]
        public void Proficiency_is_asked_of_every_crewed_part_and_never_of_an_uncrewed_one()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman");
            TrainingDatabase.Synonyms["lab"] = "Skylab";
            CrewHandler.LacksProficiency.Add(("Jebediah Kerman", "lab"));

            Assert.Equal(
                "Jebediah Kerman has not completed Proficiency: Skylab",
                Ask(Args.Of("Mun Hopper I", "Jebediah Kerman")).Detail);
            Assert.DoesNotContain(CrewHandler.TrainingChecks, c => c.Contains(" tank "));
        }

        /// <summary>
        /// Mission training is asked of the kerbal's own seat only: crew are
        /// seated in order into the crewed parts as the ship node lists them, so
        /// the second kerbal sits in the lab, not the pod.
        /// </summary>
        [Fact]
        public void Mission_training_is_asked_of_the_seat_the_launch_puts_the_kerbal_in()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman", "Bill Kerman");
            TrainingDatabase.Synonyms["lab"] = "Skylab";
            CrewHandler.LacksMission.Add(("Bill Kerman", "mk1pod"));
            CrewHandler.LacksMission.Add(("Bill Kerman", "lab"));

            Assert.Equal(
                "Bill Kerman has not completed Mission: Skylab",
                Ask(Args.Of("Mun Hopper I", "Jebediah Kerman", "Bill Kerman")).Detail);
            Assert.Contains("Bill Kerman lab False True", CrewHandler.TrainingChecks);
            Assert.DoesNotContain("Bill Kerman mk1pod False True", CrewHandler.TrainingChecks);
        }

        /// <summary>
        /// The names a 4.9 career holds: a one-part hangar plane whose cockpit is
        /// the part <c>SXTke111</c>, which RP-1's training table files under
        /// GeneralAviation, flown by a pilot whose only record is that
        /// proficiency. RP-1's crew window leaves the pilot out for want of the
        /// mission course.
        /// </summary>
        [Fact]
        public void A_proficient_pilot_without_the_mission_course_is_named_for_a_hangar_plane()
        {
            UnlockWorld.Parts["SXTke111"] = new AvailablePart("SXTke111") { title = "Heinkel He 111 cockpit", partPrefab = new Part { CrewCapacity = 2 } };
            var hawk = new VesselProject { shipName = "Hawk", Type = ProjectType.SPH };
            hawk.PseudoParts.Add(new PseudoPart("SXTke111", 4292323756u));
            var hangar = new LaunchComplex { Name = "Hangar", LcTypeValue = LaunchComplexType.Hangar };
            hangar.Warehouse.Add(hawk);
            var ksc = new LCSpaceCenter { KSCName = "US - Cape Canaveral" };
            ksc.LaunchComplexes.Add(hangar);
            SpaceCenterManagement.Instance = new SpaceCenterManagement { ActiveSC = ksc };
            SpaceCenterManagement.Instance.KSCs.Add(ksc);
            Roster("Gergard Kerman");
            TrainingDatabase.Synonyms["SXTke111"] = "GeneralAviation";
            CrewHandler.LacksMission.Add(("Gergard Kerman", "SXTke111"));

            var verdict = Ask(Args.From("SPH", "Hawk", "Gergard Kerman"));

            Assert.Equal(GateOutcome.Fail, verdict.Outcome);
            Assert.Equal("Gergard Kerman has not completed Mission: GeneralAviation", verdict.Detail);
            Assert.Contains("Hawk", _gate.Items(Rp1LaunchGate.Requirements().First()));
        }

        [Fact]
        public void Several_untrained_kerbals_name_the_first_and_count_the_rest()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman", "Bill Kerman", "Bob Kerman");
            TrainingDatabase.Synonyms["mk1pod"] = "Mercury";
            CrewHandler.LacksProficiency.Add(("Jebediah Kerman", "mk1pod"));
            CrewHandler.LacksProficiency.Add(("Bill Kerman", "mk1pod"));
            CrewHandler.LacksProficiency.Add(("Bob Kerman", "mk1pod"));

            Assert.Equal(
                "Jebediah Kerman has not completed Proficiency: Mercury, and 2 more",
                Ask(Args.Of("Mun Hopper I", "Jebediah Kerman", "Bill Kerman", "Bob Kerman")).Detail);
        }

        [Fact]
        public void Trained_crew_pass()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman", "Bill Kerman");

            Assert.Equal(GateOutcome.Pass, Ask(Args.Of("Mun Hopper I", "Jebediah Kerman", "Bill Kerman")).Outcome);
        }

        /// <summary>
        /// A launch with no crew, a name not on the roster and a name with no seat
        /// left are each for the launch itself to answer, never advice here.
        /// </summary>
        [Fact]
        public void No_crew_an_unknown_name_and_a_name_with_no_seat_are_not_advice()
        {
            FinishedInWarehouse();
            Roster("Jebediah Kerman", "Bill Kerman", "Bob Kerman", "Val Kerman");
            CrewHandler.LacksProficiency.Add(("Val Kerman", "mk1pod"));

            Assert.Equal(GateOutcome.Pass, Ask(Args.Of("Mun Hopper I", null)).Outcome);
            Assert.Equal(GateOutcome.Pass, Ask(Args.Of("Mun Hopper I", "Nobody Kerman")).Outcome);
            Assert.Equal(
                GateOutcome.Pass,
                Ask(Args.Of("Mun Hopper I", "Jebediah Kerman", "Bill Kerman", "Bob Kerman", "Val Kerman")).Outcome);
        }

        [Fact]
        public void A_vehicle_still_integrating_is_left_to_the_integration_requirement()
        {
            var vehicle = FinishedInWarehouse();
            var lc = SpaceCenterManagement.Instance!.KSCs[0].LaunchComplexes[0];
            lc.Warehouse.Remove(vehicle);
            lc.BuildList.Add(vehicle);
            Roster("Jebediah Kerman");
            CrewHandler.LacksProficiency.Add(("Jebediah Kerman", "mk1pod"));

            Assert.Equal(GateOutcome.Pass, Ask(Args.Of("Mun Hopper I", "Jebediah Kerman")).Outcome);
        }

        [Fact]
        public void A_finished_vehicle_in_the_warehouse_launches_for_nothing()
        {
            FinishedInWarehouse();

            Assert.Equal(0.0, LaunchCostQuoteConformance.AssertQuoteContract(new Rp1LaunchHandler(), "Mun Hopper I", "VAB"));
        }

        [Fact]
        public void Any_other_craft_and_an_unmanaged_save_keep_the_craft_files_cost()
        {
            var handler = new Rp1LaunchHandler();

            Assert.Null(LaunchCostQuoteConformance.AssertQuoteContract(handler, "Mun Hopper I", "VAB"));

            FinishedInWarehouse();
            Assert.Null(LaunchCostQuoteConformance.AssertQuoteContract(handler, "Something Else", "VAB"));
            Assert.Null(LaunchCostQuoteConformance.AssertQuoteContract(handler, "Mun Hopper I", "SPH"));

            SpaceCenterManagement.Instance!.enabledForSave = false;
            Assert.Null(LaunchCostQuoteConformance.AssertQuoteContract(handler, "Mun Hopper I", "VAB"));
        }
    }
}
