#if SITREP_CODEGEN
using System;
using Reinforced.Typings.Fluent;

namespace Gonogo.KosUplink;

/// <summary>
/// This Uplink's own codegen configuration: mirrors
/// <c>Sitrep.Contract.RtConfig.Configure</c>'s shape exactly, scoped to just
/// this assembly's thirteen wire types, and reuses
/// <c>RtConfig.ApplyUnitValueTypes</c> the same way every Uplink's own
/// <c>Configure</c> does. Deliberately names no sibling Uplink: doing so would
/// trip that Uplink's own frontend uplink-boundary token.
///
/// <para><b>Three Topic-tagged roots out of thirteen types.</b>
/// <see cref="KosProcessorInfo"/> carries <c>[SitrepTopic]</c>
/// (<c>kos.processors</c>, <c>isArray</c>), and <see cref="KosEditorPower"/>
/// and <see cref="KosVesselPower"/> carry <c>kos.editor.power</c> and
/// <c>kos.vessel.power</c>. <see cref="KosProcessorDraw"/> is their row. The
/// other nine are the payloads of dynamic channels and commands, which by
/// construction cannot carry a static <c>[SitrepTopic]</c> name.
/// <list type="bullet">
/// <item><see cref="KosTerminalFrame"/> rides
/// <c>kos.terminal.&lt;coreId&gt;</c> and <see cref="KosRunResult"/> rides
/// <c>kos.run.&lt;coreId&gt;</c>: one channel per CPU, the id known only at
/// runtime, so there is no fixed Topic string to tag.</item>
/// <item>The remaining seven are command args, inbound-only by definition.</item>
/// </list>
/// </para>
///
/// <para><b>No declared quantity reaches a <c>Value&lt;&gt;</c> here.</b> The
/// <c>"Args"</c> suffix rule in <c>ApplyUnitValueTypes</c> keeps every command
/// arg bare, and every annotated property on the three outbound types declares
/// a non-quantity token (<c>Id</c>, <c>Text</c>, <c>Flag</c>), which it leaves
/// bare by design. A kOS CPU list is identifiers and state names, so this
/// slice's generated <c>units.ts</c> is correct and has almost no decode-time
/// effect.</para>
///
/// <para><b>No nested payload types at all.</b> No property on any of the ten
/// holds another contract shape, so <c>EmitUnitMap</c>'s field -&gt;
/// nested-type shape half comes out empty here. <see cref="KosRunResult.Fields"/>
/// is the closest thing and is deliberately not a shape: it is a
/// <c>Dictionary&lt;string, object?&gt;</c> carrying whatever a script handed
/// back, which is why it declares no unit.</para>
///
/// <para>Invoked by <c>mod/codegen.sh</c>'s per-uplink codegen step, writing
/// into <c>mod/GonogoKosUplink/client/src/__generated__/</c>, never into
/// <c>sitrep-sdk</c>.</para>
///
/// <para><b>Runtime hydration, not just codegen.</b> This Topic's declared
/// units also have to reach <c>wrapTopicPayload</c>'s runtime lookup
/// (<c>sitrep-sdk</c>'s <c>unitsForTopic</c>/<c>shapesForTopic</c>), and the
/// SDK's own generated map has nothing for a type declared outside
/// <c>Sitrep.Contract</c>. So this Uplink's client package (<c>topics.ts</c>)
/// calls the SDK's
/// <c>registerTopicUnits</c> and <c>registerTypeUnits</c> at module load, feeding
/// them the maps this Configure emits below. Both halves are wired for the same
/// reason the loop form was chosen over naming entries: what needs registering
/// follows from the generated maps, so the next annotated field on this contract
/// is covered without a new call site. What they carry today is the accounting
/// above, and the Uplink's own <c>topics.test.ts</c> asserts the registry
/// contents rather than a decode-time hydration this slice cannot yet
/// demonstrate.</para>
/// </summary>
public static class KosRtConfig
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
            // kos.processors (the CPU discovery channel) and the two power channels: the [SitrepTopic] types
            typeof(KosProcessorInfo),
            typeof(KosEditorPower),
            typeof(KosVesselPower),
            typeof(KosProcessorDraw),
            // kos.terminal.<coreId> interactive terminal, downlink frame + command args
            typeof(KosTerminalFrame),
            typeof(KosTerminalOpenArgs),
            typeof(KosKeystrokeArgs),
            typeof(KosTerminalResizeArgs),
            typeof(KosTerminalCloseArgs),
            // kos.run.<coreId> ad-hoc RPC, command args + result
            typeof(KosRunArgs),
            typeof(KosRunResult),
            typeof(KosCancelArgs),
            // kos.log.<coreId> values a running script hands back mid-run
            typeof(KosLogEntry),
            // kos.files.list: a volume's file list read without the terminal
            typeof(KosFilesListArgs),
            typeof(KosFilesReadArgs),
            typeof(KosFilesWriteArgs),
            typeof(KosFilesDeleteArgs),
            typeof(KosFilesRenameArgs),
            typeof(KosFilesHashesArgs),
            typeof(KosTraceFrame),
            // kos.archive.*: the Archive itself, no CPU, every save a revision
            typeof(KosArchiveEntry),
            typeof(KosArchiveReadArgs),
            typeof(KosArchiveWriteArgs),
            typeof(KosArchiveDeleteArgs),
            typeof(KosArchiveRenameArgs),
            typeof(KosArchiveMkdirArgs),
            typeof(KosArchiveRevisionsArgs),
            typeof(KosArchiveResult),
            typeof(KosArchiveChange),
            // kos.doc.*: the shared text of a file open in a Script Editor
            typeof(KosDocOpenArgs),
            typeof(KosDocPushArgs),
            typeof(KosDocCursorArgs),
            typeof(KosDocSaveArgs),
            typeof(KosDocCloseArgs),
            typeof(KosDocPeer),
            typeof(KosDocRegion),
            typeof(KosDocEvent),
            // kos.sim: the player's kOS flying a predicted run of the craft in the editor
            typeof(KosSimArgs),
            typeof(KosSimSessionArgs),
            typeof(KosSimResult),
            // kos.loadout: the CPUs of a craft being built and the files each takes at launch
            typeof(KosLoadoutCpu),
            typeof(KosLoadoutFileArgs),
            typeof(KosLoadoutBootArgs),
            typeof(KosLoadoutTagArgs),
            // kos.scripts: what each CPU runs and the scripts that ended on it
            typeof(KosCpuScripts),
            typeof(KosScriptWait),
            typeof(KosScriptEnd),
        };

        builder.ExportAsInterfaces(wireTypes, c => c.AutoI(false).WithPublicProperties());

        // Same call core's own Configure makes, just against THIS assembly's
        // types and pointed at the npm package this Uplink's generated file
        // actually imports from (a relative "../value" path, core's default,
        // would not resolve from
        // mod/GonogoKosUplink/client/src/__generated__/).
        Sitrep.Contract.RtConfig.ApplyUnitValueTypes(builder, wireTypes, valueImportFrom: "@ksp-gonogo/sitrep-sdk");

        // One of the ten carries [SitrepTopic], so there IS a topic to name
        // here, unlike a command-arg-only slice.
        var topicMapOut = Environment.GetEnvironmentVariable("SITREP_KOS_TOPICMAP_OUT");
        if (!string.IsNullOrEmpty(topicMapOut))
        {
            Sitrep.Contract.RtConfig.EmitTopicMap(topicMapOut!, typeof(KosRtConfig).Assembly);
        }

        var unitMapOut = Environment.GetEnvironmentVariable("SITREP_KOS_UNITMAP_OUT");
        if (!string.IsNullOrEmpty(unitMapOut))
        {
            Sitrep.Contract.RtConfig.EmitUnitMap(
                unitMapOut!,
                Environment.GetEnvironmentVariable("SITREP_KOS_UNITJSON_OUT"),
                typeof(KosRtConfig).Assembly);
        }

        // This slice declares commands of its own, so it emits its own command
        // map beside the topic map above. `CommandResult`/`CommandResultOf` are
        // core's and are not in this slice's contract.ts, so they come from the
        // published package rather than from a relative path that would not
        // resolve out of client/src/__generated__/.
        var commandMapOut = Environment.GetEnvironmentVariable("SITREP_KOS_COMMANDMAP_OUT");
        if (!string.IsNullOrEmpty(commandMapOut))
        {
            Sitrep.Contract.RtConfig.EmitCommandMap(
                commandMapOut!,
                typeof(KosRtConfig).Assembly,
                resultImportFrom: "@ksp-gonogo/sitrep-sdk");
        }

        // The refinements in KosErrorCodes, for the client to register.
        var errorCodesOut = Environment.GetEnvironmentVariable("SITREP_KOS_ERRORCODES_OUT");
        if (!string.IsNullOrEmpty(errorCodesOut))
        {
            Sitrep.Contract.RtConfig.EmitErrorCodeMap(
                errorCodesOut!,
                builder.Context.DocumentationFilePath,
                typeof(KosRtConfig).Assembly,
                declarationImportFrom: "@ksp-gonogo/sitrep-sdk",
                tableName: "KOS_ERROR_CODES");
        }
    }
}
#endif
