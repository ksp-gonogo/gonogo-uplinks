#if SITREP_CODEGEN
using System;
using Reinforced.Typings.Fluent;

namespace GonogoRp1Uplink;

/// <summary>
/// This Uplink's own codegen configuration, scoped to its own contract slice and
/// writing into its own client, never into sitrep-sdk.
///
/// <para>Seventy-five wire types, sixteen of which are array Topics and
/// twenty-six of which are a command's args, and two unit tokens core has never heard of
/// (<c>bp</c> and <c>confidence</c>, declared in <see cref="Contract.Units"/>).
/// The catalog check judges this assembly against core's tokens plus that class,
/// so a typo in either still stops the build.</para>
/// </summary>
public static class Rp1RtConfig
{
    public static void Configure(ConfigurationBuilder builder)
    {
        builder.Global(g => g
            .CamelCaseForProperties()
            .UseModules(true)
            .AutoOptionalProperties()
            // The doc comments on the wire types, carried into the generated TypeScript without anything inside an <internal> element.
            .GenerateDocumentation()
            .UseVisitor<Sitrep.Contract.RtDocVisitor>()
            // Carry this slice's `///` prose onto its generated declarations, the
            // same way core does. See Sitrep.Contract.RtDocVisitor.
            .GenerateDocumentation()
            .UseVisitor<Sitrep.Contract.RtDocVisitor>());

        Sitrep.Contract.RtDocText.MergeIntoSummaries(builder);

        // Held in a local for the same reason core's own wirePayloadTypes is:
        // ApplyUnitValueTypes re-enters this exact set, and only a type
        // registered with rtcli may have its properties retyped.
        var wireTypes = new[]
        {
            typeof(Rp1CentreEntry),
            typeof(Rp1ComplexEntry),
            typeof(Rp1BuildItemEntry),
            typeof(Rp1WarehouseItemEntry),
            typeof(Rp1BuildableCraftEntry),
            typeof(Rp1BuildableComplex),
            typeof(Rp1PadEntry),
            typeof(Rp1OperationEntry),
            typeof(Rp1ConstructionEntry),
            typeof(Rp1FacilityEntry),
            typeof(Rp1ResearchEntry),
            typeof(Rp1Personnel),
            typeof(Rp1HireTarget),
            typeof(Rp1FundTarget),
            typeof(Rp1TargetCancelArgs),
            typeof(Rp1TrainingCourseEntry),
            typeof(Rp1TrainingTemplateEntry),
            typeof(Rp1TrainingEnrolArgs),
            typeof(Rp1TrainingLeaveArgs),
            typeof(Rp1Tooling),
            typeof(Rp1ToolingEntry),
            typeof(Rp1ToolingRefitTarget),
            typeof(Rp1ToolAllArgs),
            typeof(Rp1ToolingRefitArgs),
            typeof(Rp1BuildCost),
            typeof(Rp1RequiredTechEntry),
            typeof(Rp1CareerEvents),
            typeof(Rp1CareerEventEntry),
            typeof(Rp1CareerLedger),
            typeof(Rp1LedgerPeriodEntry),
            typeof(Rp1Avionics),
            typeof(Rp1EditorAvionics),
            typeof(Rp1EditorAvionicsUnit),
            typeof(Rp1Simulation),
            typeof(Rp1HireTargetSetArgs),
            typeof(Rp1RushTerms),
            typeof(Rp1LcPricing),
            typeof(Rp1LcResourcePrice),
            typeof(Rp1Confidence),
            typeof(Rp1NextCompletion),
            typeof(Rp1ProgramEntry),
            typeof(Rp1ProgramSlots),
            typeof(Rp1ProgramSpeedOption),
            typeof(Rp1ProgramPaymentEntry),
            typeof(Rp1FundingCurveEntry),
            typeof(Rp1FundingCurveKey),
            typeof(Rp1BuildRepeatArgs),
            typeof(Rp1RolloutArgs),
            typeof(Rp1VehicleArgs),
            typeof(Rp1ComplexRushArgs),
            typeof(Rp1PersonnelAssignArgs),
            typeof(Rp1PersonnelHeadcountArgs),
            typeof(Rp1BuildStartArgs),
            typeof(Rp1BuildQuoteArgs),
            typeof(Rp1BuildQuote),
            typeof(Rp1PartUnlockArgs),
            typeof(Rp1PartUnlockQuoteArgs),
            typeof(Rp1PartUnlockQuote),
            typeof(Rp1ProgramAcceptArgs),
            typeof(Rp1LeaderAppointArgs),
            typeof(Rp1ProgramCompleteArgs),
            typeof(Rp1LeaderEntry),
            typeof(Rp1FacilityUpgradeArgs),
            typeof(Rp1TechResearchArgs),
            typeof(Rp1CrewEntry),
            typeof(Rp1CrewProgram),
            typeof(Rp1ComplexSizeArgs),
            typeof(Rp1ComplexNewArgs),
            typeof(Rp1ComplexModifyArgs),
            typeof(Rp1ComplexRenameArgs),
            typeof(Rp1ComplexDismantleArgs),
            typeof(Rp1PadNewArgs),
            typeof(Rp1PadRenameArgs),
            typeof(Rp1PadDismantleArgs),
            typeof(Rp1ContractPayloadArgs),
            typeof(Rp1Budget),
            typeof(Rp1BudgetPeriod),
            typeof(Rp1BudgetForecastSample),
            typeof(Rp1BudgetBreakdown),
            typeof(Rp1BudgetHorizons),
            typeof(Rp1BuildingUpkeepEntry),
            typeof(Rp1ComplexUpkeepEntry),
            typeof(Rp1CrewCostEntry),
            typeof(Rp1CourseCostEntry),
            typeof(Rp1TrainingFeeEntry),
            typeof(Rp1ProgramFundingEntry),
            typeof(Rp1IntegrationTeamCostEntry),
            typeof(Rp1RolloutCostEntry),
            typeof(Rp1ConstructionCostEntry),
            typeof(Rp1ConstructionRateArgs),
            typeof(Rp1ConstructionCancelArgs),
            typeof(Rp1ConstructionRates),
            typeof(Rp1ConstructionRateTable),
            typeof(Rp1ConstructionRateStep),
            typeof(Rp1FacilityUpgradeRate),
            typeof(Rp1NewComplexRate),
            typeof(Rp1ResearchRateArgs),
            typeof(Rp1ResearchRates),
            typeof(Rp1ResearchRateStep),
        };

        builder.ExportAsInterfaces(wireTypes, c => c.AutoI(false).WithPublicProperties());

        Sitrep.Contract.RtConfig.ApplyUnitValueTypes(builder, wireTypes, valueImportFrom: "@ksp-gonogo/sitrep-sdk");

        var topicMapOut = Environment.GetEnvironmentVariable("SITREP_RP1_TOPICMAP_OUT");
        if (!string.IsNullOrEmpty(topicMapOut))
        {
            Sitrep.Contract.RtConfig.EmitTopicMap(topicMapOut!, typeof(Rp1RtConfig).Assembly);
        }

        var unitMapOut = Environment.GetEnvironmentVariable("SITREP_RP1_UNITMAP_OUT");
        if (!string.IsNullOrEmpty(unitMapOut))
        {
            Sitrep.Contract.RtConfig.EmitUnitMap(
                unitMapOut!,
                Environment.GetEnvironmentVariable("SITREP_RP1_UNITJSON_OUT"),
                typeof(Rp1RtConfig).Assembly);
        }

        // This slice declares commands of its own, so it emits its own command
        // map beside the topic map above. `CommandResult`/`CommandResultOf` are
        // core's and are not in this slice's contract.ts, so they come from the
        // published package rather than from a relative path that would not
        // resolve out of client/src/__generated__/.
        var commandMapOut = Environment.GetEnvironmentVariable("SITREP_RP1_COMMANDMAP_OUT");
        if (!string.IsNullOrEmpty(commandMapOut))
        {
            Sitrep.Contract.RtConfig.EmitCommandMap(
                commandMapOut!,
                typeof(Rp1RtConfig).Assembly,
                resultImportFrom: "@ksp-gonogo/sitrep-sdk");
        }

        // The refinements in Rp1ErrorCodes, with each one's sentence and meaning,
        // for the client to register so a refusal reads as RP-1 said it.
        var errorCodesOut = Environment.GetEnvironmentVariable("SITREP_RP1_ERRORCODES_OUT");
        if (!string.IsNullOrEmpty(errorCodesOut))
        {
            Sitrep.Contract.RtConfig.EmitErrorCodeMap(
                errorCodesOut!,
                builder.Context.DocumentationFilePath,
                typeof(Rp1RtConfig).Assembly,
                declarationImportFrom: "@ksp-gonogo/sitrep-sdk",
                tableName: "RP1_ERROR_CODES");
        }
    }
}
#endif
