using GonogoRp1Uplink;
using Sitrep.Contract.TestSupport;
using Xunit;

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// Every scalar on this Uplink's own wire types declares a unit. Nothing
    /// outside the type itself forces that once a payload lives in its own
    /// assembly, and a number with no declared unit reaches the client as a bare
    /// magnitude with no ladder and no screen-reader wording.
    ///
    /// <para>The second assertion is the one that can catch what the first
    /// cannot: an exhaustiveness sweep passes vacuously over an empty set, which
    /// is exactly what a type quietly losing <c>[SitrepContract]</c> leaves
    /// behind.</para>
    /// </summary>
    public class Rp1UnitCoverageTests
    {
        [Fact]
        public void EveryScalarWirePropertyDeclaresAUnit() =>
            UnitCoverageAssertion.AssertExhaustive(
                typeof(Rp1CentreEntry).Assembly,
                "Units.BuildPoints");

        [Fact]
        public void TheContractTypesAreExactlyTheDeclaredWireShapes() =>
            UnitCoverageAssertion.AssertContractTypesAreExactly(
                typeof(Rp1CentreEntry).Assembly,
                nameof(Rp1CentreEntry),
                nameof(Rp1Simulation),
                nameof(Rp1ComplexEntry),
                nameof(Rp1BuildItemEntry),
                nameof(Rp1WarehouseItemEntry),
                nameof(Rp1BuildableCraftEntry),
                nameof(Rp1BuildableComplex),
                nameof(Rp1PadEntry),
                nameof(Rp1OperationEntry),
                nameof(Rp1ConstructionEntry),
                nameof(Rp1FacilityEntry),
                nameof(Rp1ResearchEntry),
                nameof(Rp1Personnel),
                nameof(Rp1RushTerms),
                nameof(Rp1LcPricing),
                nameof(Rp1LcResourcePrice),
                nameof(Rp1Confidence),
                nameof(Rp1NextCompletion),
                nameof(Rp1ProgramEntry),
                nameof(Rp1ProgramSlots),
                nameof(Rp1ProgramSpeedOption),
                nameof(Rp1ProgramPaymentEntry),
                nameof(Rp1FundingCurveEntry),
                nameof(Rp1FundingCurveKey),
                nameof(Rp1CrewEntry),
                nameof(Rp1CrewProgram),
                nameof(Rp1LeaderEntry),
                nameof(Rp1HireTarget),
                nameof(Rp1FundTarget),
                nameof(Rp1TargetCancelArgs),
                nameof(Rp1TrainingCourseEntry),
                nameof(Rp1TrainingTemplateEntry),
                nameof(Rp1TrainingEnrolArgs),
                nameof(Rp1TrainingLeaveArgs),
                nameof(Rp1Tooling),
                nameof(Rp1ToolingEntry),
                nameof(Rp1ToolAllArgs),
                nameof(Rp1ToolingRefitArgs),
                nameof(Rp1BuildCost),
                nameof(Rp1RequiredTechEntry),
                nameof(Rp1CareerEvents),
                nameof(Rp1CareerLedger),
                nameof(Rp1LedgerPeriodEntry),
                nameof(Rp1CareerEventEntry),
                nameof(Rp1Avionics),
                nameof(Rp1EditorAvionics),
                nameof(Rp1EditorAvionicsUnit),
                nameof(Rp1Budget),
                nameof(Rp1BudgetPeriod),
                nameof(Rp1BudgetForecastSample),
                nameof(Rp1BudgetBreakdown),
                nameof(Rp1BudgetHorizons),
                nameof(Rp1BuildingUpkeepEntry),
                nameof(Rp1ComplexUpkeepEntry),
                nameof(Rp1CrewCostEntry),
                nameof(Rp1CourseCostEntry),
                nameof(Rp1TrainingFeeEntry),
                nameof(Rp1ProgramFundingEntry),
                nameof(Rp1IntegrationTeamCostEntry),
                nameof(Rp1RolloutCostEntry),
                nameof(Rp1ConstructionCostEntry),
                nameof(Rp1ConstructionRates),
                nameof(Rp1ConstructionRateTable),
                nameof(Rp1ConstructionRateStep),
                nameof(Rp1FacilityUpgradeRate),
                nameof(Rp1NewComplexRate),
                nameof(Rp1ConstructionRateArgs),
                nameof(Rp1ConstructionCancelArgs),
                nameof(Rp1ResearchRates),
                nameof(Rp1ResearchRateStep),
                nameof(Rp1ResearchRateArgs),
                nameof(Rp1HireTargetSetArgs),
                // The shapes here that are not Topic payloads: the command
                // args. They are held to the same rule because they cross the
                // same wire, and an id with no declared unit reads to a client as
                // a number nobody labelled.
                nameof(Rp1BuildRepeatArgs),
                nameof(Rp1RolloutArgs),
                nameof(Rp1VehicleArgs),
                nameof(Rp1ComplexRushArgs),
                nameof(Rp1PersonnelAssignArgs),
                nameof(Rp1PersonnelHeadcountArgs),
                nameof(Rp1BuildStartArgs),
                nameof(Rp1BuildQuoteArgs),
                nameof(Rp1BuildQuote),
                nameof(Rp1PartUnlockArgs),
                nameof(Rp1PartUnlockQuoteArgs),
                nameof(Rp1PartUnlockQuote),
                nameof(Rp1FacilityUpgradeArgs),
                nameof(Rp1TechResearchArgs),
                nameof(Rp1ProgramAcceptArgs),
                nameof(Rp1LeaderAppointArgs),
                nameof(Rp1ProgramCompleteArgs),
                // The launch-complex lifecycle's own eight. The size envelope is a
                // nested shape rather than three fields on each of the two commands
                // that carry it, so the two cannot drift about which axis is which
                // and a client reads one type back off the wire and sends it on.
                nameof(Rp1ComplexSizeArgs),
                nameof(Rp1ComplexNewArgs),
                nameof(Rp1ComplexModifyArgs),
                nameof(Rp1ComplexRenameArgs),
                nameof(Rp1ComplexDismantleArgs),
                nameof(Rp1PadNewArgs),
                nameof(Rp1PadRenameArgs),
                nameof(Rp1PadDismantleArgs),
                nameof(Rp1ContractPayloadArgs));
    }
}
