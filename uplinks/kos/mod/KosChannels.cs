// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Pure (kOS/KSP-type-free) channel/command topic conventions for the
    /// kOS Uplink: the exact wire strings the client consumes,
    /// kept in one place so both the manifest wiring
    /// (<see cref="KosExtension"/>) and the headless tests reference the same
    /// constants.
    /// </summary>
    public static class KosChannels
    {
        /// <summary>
        /// Static channel: whether this Uplink bound to the installed kOS. The
        /// presence gate a client part declares <c>requires: "kos"</c> against,
        /// so it is answered on the ground, needs no processor, and says false
        /// rather than nothing when kOS is absent. Payload = <c>bool</c>.
        /// </summary>
        public const string AvailableTopic = "kos.available";

        /// <summary>Static channel: the list of live CPUs (was the telnet menu-scrape). Payload = <c>List&lt;KosProcessorInfo&gt;</c>.</summary>
        public const string ProcessorsTopic = "kos.processors";

        /// <summary>Static channel: what each CPU is running and the scripts that ended on it lately. Payload = <c>List&lt;KosCpuScripts&gt;</c>.</summary>
        public const string ScriptsTopic = "kos.scripts";

        /// <summary>Static channel: the charge each kOS processor on the craft in the vehicle editor draws. Payload = <c>KosEditorPower</c>.</summary>
        public const string EditorPowerTopic = "kos.editor.power";

        /// <summary>Static channel: the charge each kOS processor on the active vessel draws. Payload = <c>KosVesselPower</c>.</summary>
        public const string VesselPowerTopic = "kos.vessel.power";

        /// <summary>
        /// Dynamic namespace prefix for the interactive terminal screen
        /// downlink: <c>kos.terminal.&lt;coreId&gt;</c>
        /// (<c>Delivery.ReliableOrdered</c>, <c>DelayRole.Delayed</c>). Payload
        /// = <see cref="Sitrep.Contract.KosTerminalFrame"/>. Replaces the
        /// standalone telnet proxy's byte stream: the mod reads the CPU screen
        /// in-process and publishes xterm-ready diffs.
        /// </summary>
        public const string TerminalPrefix = "kos.terminal.";

        /// <summary>Command: acquire the single-owner write lease on a CPU terminal (<see cref="Sitrep.Contract.KosTerminalOpenArgs"/>).</summary>
        public const string TerminalOpenCommand = "kos.terminal.open";

        /// <summary>Command: type input into a leased CPU terminal (<see cref="Sitrep.Contract.KosKeystrokeArgs"/>).</summary>
        public const string KeystrokeCommand = "kos.keystroke";

        /// <summary>Command: resize a leased CPU terminal (<see cref="Sitrep.Contract.KosTerminalResizeArgs"/>).</summary>
        public const string TerminalResizeCommand = "kos.terminal.resize";

        /// <summary>Command: release the write lease on a CPU terminal (<see cref="Sitrep.Contract.KosTerminalCloseArgs"/>).</summary>
        public const string TerminalCloseCommand = "kos.terminal.close";

        /// <summary>The concrete downlink sub-topic (relative to <see cref="TerminalPrefix"/>) for one CPU: the <c>KOSCoreId</c> as a string.</summary>
        public static string TerminalSubTopic(int coreId) => coreId.ToString(System.Globalization.CultureInfo.InvariantCulture);

        /// <summary>The full downlink topic for one CPU: <c>kos.terminal.&lt;coreId&gt;</c>.</summary>
        public static string TerminalTopic(int coreId) => TerminalPrefix + TerminalSubTopic(coreId);

        /// <summary>
        /// The reverse of <see cref="TerminalTopic"/>: recovers the
        /// <c>coreId</c> from a concrete <c>kos.terminal.&lt;coreId&gt;</c>
        /// topic string. Used by the <see cref="TerminalPrefix"/> dynamic
        /// namespace's <c>IDynamicChannelSource.OnSubscribed</c> listener to
        /// translate the subscribed topic the engine hands back into the
        /// coreId <c>KosTerminalManager.NotifySubscribed</c> expects: see
        /// Gap A of the terminal-integrity adversarial review. Returns false for
        /// anything not under <see cref="TerminalPrefix"/> or whose
        /// sub-topic isn't a plain integer.
        /// </summary>
        public static bool TryParseTerminalCoreId(string topic, out int coreId)
        {
            coreId = 0;
            if (string.IsNullOrEmpty(topic) || !topic.StartsWith(TerminalPrefix, System.StringComparison.Ordinal))
            {
                return false;
            }
            var subTopic = topic.Substring(TerminalPrefix.Length);
            return int.TryParse(
                subTopic,
                System.Globalization.NumberStyles.Integer,
                System.Globalization.CultureInfo.InvariantCulture,
                out coreId);
        }

        /// <summary>
        /// Command: run the script at a path on a CPU, with arguments, and answer
        /// on <see cref="RunTopic"/> when it returns, fails or ends
        /// (<see cref="Sitrep.Contract.KosRunArgs"/>).
        /// </summary>
        public const string RunCommand = "kos.run";

        /// <summary>Command: abandon a <see cref="RunCommand"/> the caller stopped waiting for (<see cref="Sitrep.Contract.KosCancelArgs"/>).</summary>
        public const string CancelCommand = "kos.cancel";

        /// <summary>Command: list a CPU volume's files without typing into its terminal (<see cref="Sitrep.Contract.KosFilesListArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesListCommand = "kos.files.list";

        /// <summary>Command: read one file's text and content hash (<see cref="Sitrep.Contract.KosFilesReadArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesReadCommand = "kos.files.read";

        /// <summary>Command: save one file's text, compare-and-set on its hash (<see cref="Sitrep.Contract.KosFilesWriteArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesWriteCommand = "kos.files.write";

        /// <summary>Command: delete one file, compare-and-set on its hash (<see cref="Sitrep.Contract.KosFilesDeleteArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesDeleteCommand = "kos.files.delete";

        /// <summary>Command: every file on a CPU volume at every depth, with its content hash (<see cref="Sitrep.Contract.KosFilesHashesArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesHashesCommand = "kos.files.hashes";

        /// <summary>Command: rename one file within its volume, compare-and-set on its hash (<see cref="Sitrep.Contract.KosFilesRenameArgs"/>); the answer rides <see cref="RunPrefix"/>.</summary>
        public const string FilesRenameCommand = "kos.files.rename";

        /// <summary>
        /// Dynamic namespace prefix for the <c>kos.run</c> result channel:
        /// <c>kos.run.&lt;coreId&gt;</c> (<c>Delivery.ReliableOrdered</c>,
        /// <c>DelayRole.Delayed</c>). Payload = <see cref="Sitrep.Contract.KosRunResult"/>.
        /// </summary>
        public const string RunPrefix = "kos.run.";

        /// <summary>The concrete result sub-topic (relative to <see cref="RunPrefix"/>) for one CPU: the <c>KOSCoreId</c> as a string.</summary>
        public static string RunSubTopic(int coreId) => coreId.ToString(System.Globalization.CultureInfo.InvariantCulture);

        /// <summary>The full result topic for one CPU: <c>kos.run.&lt;coreId&gt;</c>.</summary>
        public static string RunTopic(int coreId) => RunPrefix + RunSubTopic(coreId);

        /// <summary>
        /// Dynamic namespace prefix for the log channel: <c>kos.log.&lt;coreId&gt;</c>
        /// (<c>Delivery.ReliableOrdered</c>, <c>DelayRole.Delayed</c>). Payload =
        /// <see cref="Sitrep.Contract.KosLogEntry"/>.
        /// </summary>
        public const string LogPrefix = "kos.log.";

        /// <summary>The full log topic for one CPU: <c>kos.log.&lt;coreId&gt;</c>.</summary>
        public static string LogTopic(int coreId) => LogPrefix + RunSubTopic(coreId);

        /// <summary>Static channel: every file and folder in the Archive. Payload = <c>List&lt;KosArchiveEntry&gt;</c>.</summary>
        public const string ArchiveFilesTopic = "kos.archive.files";

        /// <summary>Command: read one Archive file as it is now or as a saved revision (<see cref="Sitrep.Contract.KosArchiveReadArgs"/>).</summary>
        public const string ArchiveReadCommand = "kos.archive.read";

        /// <summary>Command: one request to the kOS flying a predicted run of the craft in the editor (<see cref="KosSimArgs"/>).</summary>
        public const string SimCommand = "kos.sim";

        /// <summary>Command: requests to simulations <see cref="SimCommand"/> has opened, with no check of the save's research (<see cref="KosSimSessionArgs"/>).</summary>
        public const string SimSessionCommand = "kos.sim.session";

        /// <summary>Static channel: the answers to <see cref="SimCommand"/>. Payload = <c>KosSimResult</c>.</summary>
        public const string SimResultTopic = "kos.sim.result";

        /// <summary>Command: save one Archive file and keep it as a revision, compare-and-set on its hash (<see cref="Sitrep.Contract.KosArchiveWriteArgs"/>).</summary>
        public const string ArchiveWriteCommand = "kos.archive.write";

        /// <summary>Command: delete one Archive file, compare-and-set on its hash (<see cref="Sitrep.Contract.KosArchiveDeleteArgs"/>).</summary>
        public const string ArchiveDeleteCommand = "kos.archive.delete";

        /// <summary>Command: rename one Archive file, compare-and-set on its hash (<see cref="Sitrep.Contract.KosArchiveRenameArgs"/>).</summary>
        public const string ArchiveRenameCommand = "kos.archive.rename";

        /// <summary>Command: make a folder in the Archive (<see cref="Sitrep.Contract.KosArchiveMkdirArgs"/>).</summary>
        public const string ArchiveMkdirCommand = "kos.archive.mkdir";

        /// <summary>Command: list one Archive file's saved revisions (<see cref="Sitrep.Contract.KosArchiveRevisionsArgs"/>).</summary>
        public const string ArchiveRevisionsCommand = "kos.archive.revisions";

        /// <summary>Static channel: the answer to each <c>kos.archive.*</c> command. Payload = <see cref="Sitrep.Contract.KosArchiveResult"/>.</summary>
        public const string ArchiveResultTopic = "kos.archive.result";

        /// <summary>Static channel: each change to the Archive, for every screen. Payload = <see cref="Sitrep.Contract.KosArchiveChange"/>.</summary>
        public const string ArchiveChangedTopic = "kos.archive.changed";

        /// <summary>Command: join one Archive file's shared text (<see cref="Sitrep.Contract.KosDocOpenArgs"/>); the snapshot rides <see cref="DocTopic"/>.</summary>
        public const string DocOpenCommand = "kos.doc.open";

        /// <summary>Command: push an editor's changes to a shared text (<see cref="Sitrep.Contract.KosDocPushArgs"/>).</summary>
        public const string DocPushCommand = "kos.doc.push";

        /// <summary>Command: move an editor's cursor in a shared text (<see cref="Sitrep.Contract.KosDocCursorArgs"/>).</summary>
        public const string DocCursorCommand = "kos.doc.cursor";

        /// <summary>Command: save a shared text to the Archive (<see cref="Sitrep.Contract.KosDocSaveArgs"/>).</summary>
        public const string DocSaveCommand = "kos.doc.save";

        /// <summary>Command: leave a shared text (<see cref="Sitrep.Contract.KosDocCloseArgs"/>).</summary>
        public const string DocCloseCommand = "kos.doc.close";

        /// <summary>Static channel: every event in every shared text. Payload = <see cref="Sitrep.Contract.KosDocEvent"/>.</summary>
        public const string DocTopic = "kos.doc";

        /// <summary>
        /// Dynamic namespace prefix: <c>kos.doc.here.&lt;clientId&gt;</c>, a
        /// topic each Script Editor holds while it has a shared text open.
        /// Nothing is published on it; letting go of it, as a closed tab or a
        /// lost link does, takes the screen out of every shared text.
        /// </summary>
        public const string DocHerePrefix = "kos.doc.here.";

        /// <summary>Static channel: the kOS CPUs of the craft being built in the VAB or SPH, with the files each takes at launch. Payload = <c>List&lt;KosLoadoutCpu&gt;</c>.</summary>
        public const string LoadoutTopic = "kos.loadout";

        /// <summary>Command: add an Archive file to the files a CPU takes at launch, or take it off (<see cref="Sitrep.Contract.KosLoadoutFileArgs"/>).</summary>
        public const string LoadoutFileCommand = "kos.loadout.file";

        /// <summary>Command: set a CPU's boot file in the VAB or SPH (<see cref="Sitrep.Contract.KosLoadoutBootArgs"/>).</summary>
        public const string LoadoutBootCommand = "kos.loadout.boot";

        /// <summary>Command: set a CPU's name tag in the VAB or SPH (<see cref="Sitrep.Contract.KosLoadoutTagArgs"/>).</summary>
        public const string LoadoutTagCommand = "kos.loadout.tag";

        /// <summary>The topic one screen holds while it has a shared text open.</summary>
        public static string DocHereTopic(string clientId) => DocHerePrefix + clientId;
    }
}
