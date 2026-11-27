#if SITREP_CODEGEN
using System;
using Reinforced.Typings.Fluent;

namespace Gonogo.RealAntennasUplink;

/// <summary>
/// This Uplink's own codegen configuration: mirrors
/// <c>Sitrep.Contract.RtConfig.Configure</c>'s shape exactly, scoped to just
/// this assembly's wire types, and reuses
/// <c>RtConfig.ApplyUnitValueTypes</c> the same way each earlier relocated
/// Uplink's own <c>Configure</c> does (the uplink-types-out-of-core plan's
/// mechanism, unchanged here; the plan doc names the six earlier steps, this
/// file does not, since naming a sibling Uplink would trip its own frontend
/// uplink-boundary token).
///
/// <para>The link channels are <c>comms.dataRate</c> and
/// <c>comms.linkMargin</c>; the rest of the slice is the targeting surface
/// (channels, commands and their nested step types), so <c>EmitUnitMap</c>'s
/// field -&gt; nested-type shape half has entries to emit. The one nested shape
/// in the comms family proper, <c>CommsHop</c>, hangs off <c>CommsPath</c> and
/// stays in core with it.</para>
///
/// <para>Every declared quantity on the link channels names a dimension the
/// unit model resolves: <see cref="CommsLinkMargin.Quality"/>
/// (<c>Units.Ratio</c>), <see cref="CommsDataRate.UpBitsPerSec"/> and
/// <see cref="CommsDataRate.DownBitsPerSec"/> (<c>Units.BitsPerSecond</c>), and
/// <see cref="CommsLinkMargin.DecibelMargin"/> (<c>Units.Decibels</c>).
/// <see cref="CommsLinkMargin.ClosesLink"/> is a non-quantity
/// (<c>Units.Flag</c>), and it is a bool.</para>
///
/// <para>Invoked by <c>mod/codegen.sh</c>'s per-uplink codegen step, writing
/// into <c>mod/GonogoRealAntennasUplink/client/src/__generated__/</c>, never
/// into <c>sitrep-sdk</c>.</para>
///
/// <para><b>Runtime hydration, not just codegen.</b> A relocated Topic's
/// declared units also have to reach <c>wrapTopicPayload</c>'s runtime lookup
/// (<c>sitrep-sdk</c>'s <c>unitsForTopic</c>/<c>shapesForTopic</c>), which used
/// to read these three straight out of the SDK's own generated map because the
/// types lived in <c>Sitrep.Contract</c>. It does not any more, so this Uplink's
/// client package (<c>topics.ts</c>) calls the SDK's <c>registerTopicUnits</c>
/// and <c>registerTypeUnits</c> at module load, feeding them the maps this
/// Configure emits below. Both halves were wired before anything in this slice
/// nested, on the grounds that the loop form would need no new call site when
/// something did, and the fallback chain's entries are what did.</para>
/// </summary>
public static class RealAntennasRtConfig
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

        // Held in a local for the same reason RtConfig.wirePayloadTypes is:
        // ApplyUnitValueTypes re-enters this exact set, only a type
        // registered with rtcli may have its properties retyped.
        var wireTypes = new[]
        {
            // comms.dataRate: bidirectional throughput off the RA graph
            typeof(CommsDataRate),
            // comms.linkMargin: re-derived link budget, dB, does-it-close, quality 0..1
            typeof(CommsLinkMargin),
            // The RealAntennas namespace of CommsHop's provider extension bag. No
            // [SitrepTopic] (it is a nested bag type, reached through comms.path's
            // hops, not a channel of its own), so EmitTopicMap ignores it while
            // ApplyUnitValueTypes still retypes its annotated quantities and the
            // TYPE unit/shape maps carry it for the client's hydration walk.
            typeof(RealAntennasHopExt),
            // The element type of realantennas.hopRates. Like the bag above it
            // carries no [SitrepTopic] (the channel value is a bare ARRAY of these,
            // registered client-side as a bare-primitive topic + a declare-module
            // augmentation to RealAntennasHopRate[]), but it MUST be listed so
            // AutoI(false) keeps its generated name and ApplyUnitValueTypes retypes
            // BitsPerSec to Value<"bit/s"> instead of leaving it a bare number.
            typeof(RealAntennasHopRate),
            // realantennas.antennas: the per-antenna targeting state. Like
            // RealAntennasHopRate the channel value is a bare ARRAY of these, and
            // it carries [SitrepTopic] so EmitTopicMap names it with the `[]`
            // suffix the IsArray flag produces.
            typeof(RealAntennasAntennaState),
            // realantennas.editor.power and its row: the idle draw of each antenna
            // on the craft in the vehicle editor.
            typeof(RealAntennasEditorPower),
            typeof(RealAntennasEditorAntenna),
            // The antenna link figures: one row type, and the three Topics that carry rows of it.
            typeof(RealAntennasPlanAntenna),
            typeof(RealAntennasEditorAntennaFigures),
            typeof(RealAntennasVesselAntennaFigures),
            typeof(RealAntennasStationFigures),
            typeof(RealAntennasStationAntennaFigures),
            // realantennas.commsModel: the link model's whole input, with the rows nested in it.
            typeof(RealAntennasModelAntenna),
            typeof(RealAntennasModelNode),
            typeof(RealAntennasModelThermal),
            typeof(RealAntennasModelBody),
            typeof(RealAntennasCommsModel),
            // The two targeting commands' args. No [SitrepTopic] (they are write
            // shapes, not channels) but they carry [SitrepCommand], so
            // EmitCommandMap names them and ApplyUnitValueTypes retypes their
            // angles and distances rather than leaving them bare numbers.
            typeof(RealAntennasTargetArgs),
            typeof(RealAntennasAntennaArgs),
            // The fallback chain. RealAntennasAntennaChain carries
            // [SitrepTopic] (realantennas.antennaChains, a bare ARRAY again) and
            // RealAntennasTargetChainArgs carries [SitrepCommand]; the two STEP
            // types are neither, being nested elements of one each, and they are
            // the first types in this slice to nest rather than be channel roots,
            // so they are what finally gives EmitUnitMap's field -> nested-type
            // SHAPE half something to emit.
            //
            // Two step types rather than one, and ApplyUnitValueTypes is exactly
            // why: it skips a type whose name ends in "Args", because a Value
            // serialises as { magnitude, unit } and the mod's command binder
            // rejects that where it wants a number. So a chain entry the client
            // SENDS has to stay bare and a chain entry the client READS has to
            // carry its units, and no one type can be both. It is the same split
            // RealAntennasTargetArgs already has against the antenna channel's
            // target fields.
            typeof(RealAntennasTargetStepArgs),
            typeof(RealAntennasTargetStep),
            typeof(RealAntennasTargetChainArgs),
            typeof(RealAntennasAntennaChain),
            // Dish turning. The command's args stay bare (they end in "Args"), and
            // the channel's entry nests two small shapes, neither a channel root.
            typeof(RealAntennasSetAutoRetargetArgs),
            typeof(RealAntennasBorrowedDish),
            typeof(RealAntennasLastBorrow),
            typeof(RealAntennasVesselRetargeting),
            // The bag on a comms.groundStations entry, typed here like the hop bag
            // above: no [SitrepTopic] of its own, listed so its counts are retyped.
            typeof(RealAntennasStationExt),
            // realantennas.fleet: one comms summary per craft, a bare ARRAY again.
            typeof(RealAntennasFleetRow),
        };

        builder.ExportAsInterfaces(wireTypes, c => c.AutoI(false).WithPublicProperties());

        // Same call core's own Configure makes, just against THIS assembly's
        // types and pointed at the npm package this Uplink's generated file
        // actually imports from (a relative "../value" path, core's default,
        // would not resolve from
        // mod/GonogoRealAntennasUplink/client/src/__generated__/).
        Sitrep.Contract.RtConfig.ApplyUnitValueTypes(builder, wireTypes, valueImportFrom: "@ksp-gonogo/sitrep-sdk");

        // PayloadMeta is a CORE type these payloads carry, and this is the first
        // relocated slice to carry one at all: every earlier Uplink's types were
        // either flat DTOs or command args with no envelope-adjacent field. rtcli
        // only knows the types this run exports, so a property whose type lives in
        // Sitrep.Contract resolves to `any` with a RT0003 warning, which would
        // hand the client an untyped `meta` on every channel and lose the
        // source/quality pair every consumer reads. Pointing it at the SDK's
        // already-generated PayloadMeta is the same move ApplyUnitValueTypes makes
        // for Value/Vec3Of just above: the core shape is imported, never
        // re-declared, so there is exactly one definition of it on the client.
        builder.AddImport("{ PayloadMeta }", "@ksp-gonogo/sitrep-sdk");
        foreach (var type in wireTypes)
        {
            var meta = type.GetProperty("Meta");
            if (meta == null)
            {
                continue;
            }

            builder.ExportAsInterfaces(
                new[] { type },
                c => c.WithProperties(new[] { meta }, p => p.Type("PayloadMeta")));
        }

        var topicMapOut = Environment.GetEnvironmentVariable("SITREP_REALANTENNAS_TOPICMAP_OUT");
        if (!string.IsNullOrEmpty(topicMapOut))
        {
            Sitrep.Contract.RtConfig.EmitTopicMap(
                topicMapOut!,
                typeof(RealAntennasRtConfig).Assembly);
        }

        // This slice declares commands as of the targeting surface, so it emits
        // its own command map beside the topic map. `CommandResult` is core's and
        // is not in this slice's contract.ts, so it comes from the published
        // package rather than a relative path that would not resolve out of
        // client/src/__generated__/.
        var commandMapOut = Environment.GetEnvironmentVariable("SITREP_REALANTENNAS_COMMANDMAP_OUT");
        if (!string.IsNullOrEmpty(commandMapOut))
        {
            Sitrep.Contract.RtConfig.EmitCommandMap(
                commandMapOut!,
                typeof(RealAntennasRtConfig).Assembly,
                resultImportFrom: "@ksp-gonogo/sitrep-sdk");
        }

        var unitMapOut = Environment.GetEnvironmentVariable("SITREP_REALANTENNAS_UNITMAP_OUT");
        if (!string.IsNullOrEmpty(unitMapOut))
        {
            Sitrep.Contract.RtConfig.EmitUnitMap(
                unitMapOut!,
                Environment.GetEnvironmentVariable("SITREP_REALANTENNAS_UNITJSON_OUT"),
                typeof(RealAntennasRtConfig).Assembly);
        }
    }
}
#endif
