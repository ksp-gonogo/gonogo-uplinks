// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.
//
// The KSP/Unity/kOS-touching half of KosExtension. See KosExtension.cs's
// class doc comment for the full rationale: this file exists so
// GonogoKosUplink.Tests can Compile-Include KosExtension.cs's KSP-free half
// without ever needing kOS.dll/UnityEngine.dll reference assemblies (which
// don't exist in a headless/CI build), the GonogoKosUplink.Tests.csproj simply
// does not list this file. The production GonogoKosUplink.csproj compiles both
// halves together as usual (SDK-style wildcard globbing), so nothing here
// changes for a live-game build.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Threading;
using kOS.Module;
using kOS.Safe.Module;
using kOS.Safe.Compilation;
using kOS.Safe.Encapsulation;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using kOS.Safe.Screen;
using SafeHouse = kOS.Safe.Utilities.SafeHouse;
using Sitrep.Contract;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Gonogo.KosUplink
{
    public sealed partial class KosExtension
    {
        // Held so Register can attach the terminal poll once the manager
        // exists (the addon drives both the dispatcher drain and the
        // ~20 Hz terminal downlink on the main thread). KSP/Unity type, so
        // it lives in this half of the partial class.
        private KosMainThreadDispatcherAddon? _boundAddon;

        // kOSProcessor's private SharedObjects field, bound once the version guard
        // has checked its shape and the members a native run calls; null when it
        // has not, which refuses every kos.run.
        private FieldInfo? _sharedField;

        // CPUs whose run left its argument globals behind, with the CPU (a kOS
        // ICpu, held as object) and the names, removed once the CPU is back at
        // its prompt so they never show up in the operator's session.
        private readonly Dictionary<int, KeyValuePair<object, List<string>>> _globalsToClear = new Dictionary<int, KeyValuePair<object, List<string>>>();

        /// <summary>
        /// Implements the seam declared in KosExtension.cs: installs the real
        /// Debug.LogError sink and the real GameObject/addon binder for a
        /// production instance (the public parameterless ctor's path only: see
        /// the ctor's useProductionDefaults gate).
        /// </summary>
        partial void InstallProductionDefaults()
        {
            _bindDispatcherAddon = BindRealAddon;
            _logError = LogErrorToUnity;
        }

        // Named static helper (not an inline lambda) so ONLY this method's body
        // references UnityEngine: a headless test that never invokes it never
        // needs UnityEngine loaded.
        private static void LogErrorToUnity(string message) => Debug.LogError(message);

        partial void RegisterKspBindings(IUplinkHost host)
        {
            _bindDispatcherAddon(Dispatcher);
            CarryRevisionsOver();

            KosGuardResult guard;
            try
            {
                guard = KosVersionGuard.Probe(typeof(kOSProcessor).Assembly, typeof(ScreenBuffer).Assembly);
            }
            catch (Exception ex)
            {
                guard = KosGuardResult.Fail($"kOS version-guard probe threw: {ex.Message}");
            }

            if (!guard.IsAvailable)
            {
                host.SetAvailability(Availability.Unavailable(guard.Reason ?? "kOS unavailable"));
                // Mirrors KerbcastUplink's _unavailableReason: wins over
                // every other Health() state (see KosHealth.Evaluate) since
                // the uplink never samples past this point.
                _unavailableReason = guard.Reason ?? "kOS unavailable";
                PublishAvailability(host, false);
                // Still publish an empty CPU list so the client can render a
                // definite "no kOS" rather than a hang. Always empty on this
                // path, so the element type is nominal, kept as the same
                // flattened shape HandleProcessors publishes on the
                // kOS-available path (KosProcessorInfoBuilder), never the raw
                // POCO, so a reader of this file doesn't mistake it for a
                // second raw-POCO publish site.
                host.AddChannelSource(KosChannels.ProcessorsTopic, _ => new List<Dictionary<string, object?>>());
                host.AddChannelSource(KosChannels.ScriptsTopic, _ => new List<Dictionary<string, object?>>());
                return;
            }

            PublishAvailability(host, true);

            // kos.processors: capture AllInstances() on the main thread, hand
            // the plain list to the Courier to publish (spec §2/§5).
            _processorsPublisher = host.Publisher(KosChannels.ProcessorsTopic);
            host.AddSampledSource(
                CaptureProcessors,
                HandleProcessors,
                KosChannels.ProcessorsTopic);

            // kos.scripts: every frame looks at each CPU on the main thread, so a
            // screen that opens late still hears of what ran; the sample hands
            // the rows to the Courier to publish.
            _nowUt = host.NowUt;
            _scriptsField = KosVersionGuard.SharedObjectsField(typeof(kOSProcessor));
            var scripts = host.Publisher(KosChannels.ScriptsTopic);
            host.AddSampledSource(
                snapshot => snapshot == null ? null : new ScriptsCapture { Ut = snapshot.Ut, Rows = _scripts.Rows },
                captured => HandleScripts(scripts, captured),
                KosChannels.ScriptsTopic);

            // kos.editor.power and kos.vessel.power: each processor's draw, read on the main thread.
            var editorPower = host.Publisher(KosChannels.EditorPowerTopic);
            host.AddSampledSource(
                CaptureEditorPower,
                captured => PublishPower(editorPower, captured),
                KosChannels.EditorPowerTopic);
            var vesselPower = host.Publisher(KosChannels.VesselPowerTopic);
            host.AddSampledSource(
                CaptureVesselPower,
                captured => PublishPower(vesselPower, captured),
                KosChannels.VesselPowerTopic);

            _sharedField = guard.NativeRunAvailable ? KosVersionGuard.SharedObjectsField(typeof(kOSProcessor)) : null;
            if (_sharedField == null)
            {
                var missing = new List<string>(KosVersionGuard.MissingNativeRunMembers(typeof(ScreenBuffer).Assembly.GetTypes()));
                if (missing.Count == 0)
                {
                    missing.Add("kOSProcessor." + KosVersionGuard.SharedFieldName);
                }
                Debug.Log("[Gonogo.KosUplink] this kOS lacks what a native run needs, so kos.run is refused: " + string.Join(", ", missing));
            }
            KosGonogoAddon.Sink = (coreId, fields) => OnScriptReturn(coreId, fields);
            KosGonogoAddon.LogSink = (coreId, value) => OnScriptLog(coreId, value);
            KosReturnFields.ReferenceReader = KosReturnReferences.Read;
            try
            {
                KosGonogoAddon.Register();
            }
            catch (Exception ex)
            {
                Debug.LogError("[Gonogo.KosUplink] could not add ADDONS:GONOGO to kOS, so a script cannot hand a result back: " + ex);
            }

            // Interactive terminal: kos.terminal.<coreId> ReliableOrdered
            // screen downlink + single-owner keystroke/resize/open/close.
            // The mod reads the CPU screen in-process, no telnet/node-pty
            // anywhere in the path.
            _terminalSource = host.RegisterDynamicNamespace(KosChannels.TerminalPrefix, TerminalNamespace());

            _terminalManager = new KosTerminalManager(
                knownCoreIds: CurrentCoreIds,
                isSubscribed: coreId => host.IsAnyTopicSubscribed(KosChannels.TerminalTopic(coreId)),
                // Flattened here, at the actual publish boundary, via
                // KosTerminalFrameBuilder: KosTerminalManager itself stays
                // typed in terms of the KosTerminalFrame POCO (its own tests
                // assert on that shape), only the wire-facing value handed to
                // Publish is a self-flattened Dictionary<string, object?>. See
                // KosTerminalFrameBuilder's doc comment for why JsonWriter no
                // longer needs a hardcoded case for the raw POCO.
                publish: (coreId, frame, ut) =>
                    _terminalSource?.Publisher(KosChannels.TerminalSubTopic(coreId)).Publish(
                        KosTerminalFrameBuilder.Build(frame.CoreId, frame.Chunk, frame.FullRepaint), ut),
                createScreen: coreId => new KosProcessorScreen(coreId, FindProcessor),
                nowUt: host.NowUt);

            // Gap A (adversarial review): the full-repaint reseed decision
            // must come from a genuinely per-subscription-transition,
            // thread-safe signal (fired on the Courier thread for EVERY
            // individual session subscribe), not a main-thread poll of a
            // subscriber count sampled once per ~20Hz tick; see
            // KosTerminalManager.NotifySubscribed's doc comment.
            _terminalSource.OnSubscribed(topic =>
            {
                if (KosChannels.TryParseTerminalCoreId(topic, out var terminalCoreId))
                {
                    _terminalManager?.NotifySubscribed(terminalCoreId);
                }
            });

            // Drive the ~20 Hz downlink poll from the same main-thread addon
            // that drains the dispatcher (headless tests call Poll() directly).
            if (_boundAddon != null)
            {
                var terminalPoll = _terminalManager.Poll;
                _boundAddon.Poll = dt =>
                {
                    terminalPoll(dt);
                    WatchScripts();
                    PollRuns();
                    ClearRunGlobals();
                    PollOutside(dt);
                    PollLoadout(dt);
                    PollSim();
                };
            }

            host.AddCommandHandler<KosKeystrokeArgs, CommandResult>(KosChannels.KeystrokeCommand, Keystroke);
            host.AddCommandHandler<KosTerminalResizeArgs, CommandResult>(KosChannels.TerminalResizeCommand, TerminalResize);

            // kos.run, general-purpose ad-hoc RPC (replaces the standalone
            // telnet proxy's executeScript path, see
            // kos-uplink-full-migration.md). ReliableOrdered: a lost result
            // frame would strand the caller's promise until its own client-
            // side timeout, same posture as the terminal downlink.
            _runSource = host.RegisterDynamicNamespace(KosChannels.RunPrefix, RunNamespace());
            // Flattened here, at the actual publish boundary, via
            // KosRunResultBuilder: KosRunManager itself stays typed in terms
            // of the KosRunResult POCO (its own tests assert on that shape),
            // only the wire-facing value handed to Publish is a
            // self-flattened Dictionary<string, object?>. Fields is already a
            // Dictionary<string, object?> and passes through unchanged. See
            // KosRunResultBuilder's doc comment for why JsonWriter needs no
            // hardcoded case for the raw POCO.
            _runManager.SetPublisher((coreId, result) =>
                _runSource?.Publisher(KosChannels.RunSubTopic(coreId)).Publish(
                    KosRunResultBuilder.Build(result.CoreId, result.RequestId, result.Fields, result.Error, result.Ended, result.Logged, result.Dropped, result.Trace),
                    host.NowUt()));
            _logSource = host.RegisterDynamicNamespace(KosChannels.LogPrefix, RunNamespace());
            _runManager.SetLogPublisher((coreId, entry) =>
                _logSource?.Publisher(KosChannels.RunSubTopic(coreId)).Publish(
                    KosRunResultBuilder.BuildLog(entry.CoreId, entry.RequestId, entry.Seq, entry.Value),
                    host.NowUt()));
            CpuIsIdle = IsCpuIdle;
            ObserveCoreVessels = ObserveCoreVesselsNow;
            host.AddCommandHandler<KosRunArgs, CommandResult>(KosChannels.RunCommand, Run);
            host.AddCommandHandler<KosCancelArgs, CommandResult>(KosChannels.CancelCommand, Cancel);
            host.AddCommandHandler<KosFilesListArgs, CommandResult>(KosChannels.FilesListCommand, FilesList);
            host.AddCommandHandler<KosFilesReadArgs, CommandResult>(KosChannels.FilesReadCommand, FilesRead);
            host.AddCommandHandler<KosFilesWriteArgs, CommandResult>(KosChannels.FilesWriteCommand, FilesWrite);
            host.AddCommandHandler<KosFilesDeleteArgs, CommandResult>(KosChannels.FilesDeleteCommand, FilesDelete);
            host.AddCommandHandler<KosFilesRenameArgs, CommandResult>(KosChannels.FilesRenameCommand, FilesRename);
            host.AddCommandHandler<KosFilesHashesArgs, CommandResult>(KosChannels.FilesHashesCommand, FilesHashes);
            _filesPublish = (coreId, requestId, fields, error) =>
                _runSource?.Publisher(KosChannels.RunSubTopic(coreId)).Publish(
                    KosRunResultBuilder.Build(coreId, requestId, fields, error),
                    host.NowUt());

            var archiveResult = host.Publisher(KosChannels.ArchiveResultTopic);
            var archiveChanged = host.Publisher(KosChannels.ArchiveChangedTopic);
            _announce = changes =>
            {
                foreach (var change in changes)
                {
                    archiveChanged.Publish(KosArchiveWire.Change(change), host.NowUt());
                }
                if (changes.Count > 0)
                {
                    _filesStale = true;
                }
            };
            var archiveFiles = host.Publisher(KosChannels.ArchiveFilesTopic);
            _publishFiles = () =>
            {
                var outcome = Archive.Files();
                _announce(outcome.Changes);
                // This list already holds the changes it found, so they call for no second one.
                _filesStale = false;
                if (outcome.Fields != null)
                {
                    archiveFiles.Publish(outcome.Fields["files"], host.NowUt());
                }
                _sinceFilesPublished = 0;
            };
            _filesWanted = () => host.IsAnyTopicSubscribed(KosChannels.ArchiveFilesTopic);
            _archivePublish = (requestId, outcome) =>
            {
                _announce(outcome.Changes);
                if (outcome.Refusal == null)
                {
                    archiveResult.Publish(KosArchiveWire.Result(requestId, outcome.Fields, outcome.Error), host.NowUt());
                }
            };
            host.AddCommandHandler<KosArchiveReadArgs, CommandResult>(KosChannels.ArchiveReadCommand, a =>
                ArchiveCommand(a?.RequestId, () => Archive.Read(a!.Path, a.Rev)));
            host.AddCommandHandler<KosArchiveWriteArgs, CommandResult>(KosChannels.ArchiveWriteCommand, a =>
                ArchiveCommand(a?.RequestId, () => Archive.Write(a!.Path, a.Text, a.ExpectedHash, a.By)));
            host.AddCommandHandler<KosArchiveDeleteArgs, CommandResult>(KosChannels.ArchiveDeleteCommand, a =>
                ArchiveCommand(a?.RequestId, () =>
                {
                    var outcome = Archive.Delete(a!.Path, a.ExpectedHash, a.By);
                    if (outcome.Fields != null)
                    {
                        _docs?.Deleted(a.Path);
                    }
                    return outcome;
                }));
            host.AddCommandHandler<KosArchiveRenameArgs, CommandResult>(KosChannels.ArchiveRenameCommand, a =>
                ArchiveCommand(a?.RequestId, () =>
                {
                    var outcome = Archive.Rename(a!.Path, a.NewPath, a.ExpectedHash, a.By);
                    if (outcome.Fields != null)
                    {
                        _docs?.Renamed(a.Path, a.NewPath);
                    }
                    return outcome;
                }));
            host.AddCommandHandler<KosArchiveMkdirArgs, CommandResult>(KosChannels.ArchiveMkdirCommand, a =>
                ArchiveCommand(a?.RequestId, () => Archive.Mkdir(a!.Path, a.By)));
            host.AddCommandHandler<KosArchiveRevisionsArgs, CommandResult>(KosChannels.ArchiveRevisionsCommand, a =>
                ArchiveCommand(a?.RequestId, () => Archive.Revisions(a!.Path)));

            var docPublisher = host.Publisher(KosChannels.DocTopic);
            host.RegisterDynamicNamespace(KosChannels.DocHerePrefix, HereNamespace());
            _docs = new KosDocAuthority(
                e => docPublisher.Publish(e, host.NowUt()),
                isHere: clientId => host.IsAnyTopicSubscribed(KosChannels.DocHereTopic(clientId)));
            host.AddCommandHandler<KosDocOpenArgs, CommandResult>(KosChannels.DocOpenCommand, a =>
                a == null || string.IsNullOrEmpty(a.RequestId)
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : KosFileRules.PathRefusal(a.Path) ?? RunOnMainThread(() => _docs.Open(a.RequestId, a.Path, a.ClientId, a.Name, ReadForDoc)));
            host.AddCommandHandler<KosDocPushArgs, CommandResult>(KosChannels.DocPushCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : RunOnMainThread(() => _docs.Push(a.Path, a.ClientId, a.Name, a.Version, a.Changes ?? new List<string>())));
            host.AddCommandHandler<KosDocCursorArgs, CommandResult>(KosChannels.DocCursorCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : RunOnMainThread(() => _docs.Cursor(a.Path, a.ClientId, a.Name, a.Version, a.Head, a.Anchor)));
            host.AddCommandHandler<KosDocSaveArgs, CommandResult>(KosChannels.DocSaveCommand, a =>
                a == null || string.IsNullOrEmpty(a.RequestId)
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : RunOnMainThread(() =>
                    {
                        // An outside edit since the last check is merged in first, so the save holds it rather than being refused over it.
                        CheckOutside(a.Path);
                        return _docs.Save(a.RequestId, a.Path, a.By, WriteForDoc);
                    }));
            RegisterLoadout(host);
            RegisterSim(host);
            host.AddCommandHandler<KosDocCloseArgs, CommandResult>(KosChannels.DocCloseCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : RunOnMainThread(() => _docs.Close(a.Path, a.ClientId)));
        }

        private KosDocAuthority? _docs;

        /// <summary>Seconds between checks of the open files for an edit made outside Gonogo.</summary>
        private const double OutsideCheckSeconds = 1;

        private double _sinceOutsideCheck;

        /// <summary>Checks every open shared text's file for an edit made outside Gonogo, once a second. Main thread.</summary>
        private void PollOutside(double dt)
        {
            _sinceFilesPublished += dt;
            if (_publishFiles != null && _filesWanted != null && _filesWanted()
                && (_filesStale || _sinceFilesPublished >= FilesRefreshSeconds))
            {
                _filesStale = false;
                _publishFiles();
            }
            _sinceOutsideCheck += dt;
            if (_docs == null || _sinceOutsideCheck < OutsideCheckSeconds)
            {
                return;
            }
            _sinceOutsideCheck = 0;
            foreach (var path in _docs.OpenPaths())
            {
                CheckOutside(path);
            }
            _docs.ExpireQuietPeers();
        }

        /// <summary>Merges an edit made outside Gonogo into the file's open shared text, if there is one. Main thread.</summary>
        private void CheckOutside(string path)
        {
            if (_docs == null || !_docs.IsOpen(path))
            {
                return;
            }
            var edit = Archive.Outside(path, _docs.BaseHashOf(path));
            if (edit == null)
            {
                return;
            }
            _announce?.Invoke(edit.Changes);
            _docs.ApplyOutside(path, edit);
        }

        /// <summary>Reads a file to open its shared text, announcing any outside change the read found. Main thread.</summary>
        private KosArchiveOutcome ReadForDoc(string path)
        {
            var outcome = Archive.Read(path, null);
            _announce?.Invoke(outcome.Changes);
            return outcome;
        }

        /// <summary>Saves a shared text through the Archive service, so the save is a revision and is announced. Main thread.</summary>
        private KosDocSaved WriteForDoc(string path, string text, string? expectedHash, string by)
        {
            var outcome = Archive.Write(path, text, expectedHash, by);
            _announce?.Invoke(outcome.Changes);
            if (outcome.Refusal != null || outcome.Error != null)
            {
                return new KosDocSaved(outcome.Refusal, outcome.Error, 0, "", null);
            }
            var f = outcome.Fields!;
            return new KosDocSaved(null, null, (int)f["rev"]!, (string)f["hash"]!, f["ut"] as double?);
        }

        private Action<string, KosArchiveOutcome>? _archivePublish;

        private Action<IReadOnlyList<KosArchiveChange>>? _announce;

        private Action? _publishFiles;

        private Func<bool>? _filesWanted;

        /// <summary>Set when the Archive changed since the file list was last sent.</summary>
        private bool _filesStale = true;

        private double _sinceFilesPublished;

        /// <summary>Seconds between file lists sent while a screen listens and nothing changed, so a file added outside Gonogo appears.</summary>
        private const double FilesRefreshSeconds = 5;

        private KosArchiveService? _archive;

        /*
         * Beside the scripts, in Ships next to kOS's Script folder: every save
         * shares the one Archive, so its history belongs to no save, and a mod
         * folder is deleted when the mod is updated by hand. It is not inside
         * Script, where kOS would list every revision as a script.
         */
        private static string RevisionsFolder =>
            System.IO.Path.Combine(KSPUtil.ApplicationRootPath, "Ships", "GonogoScriptRevisions");

        /// <summary>Moves revisions kept in the mod's own folder to <see cref="RevisionsFolder"/>. What cannot be moved stays, and is tried again at the next start.</summary>
        private static void CarryRevisionsOver()
        {
            var old = System.IO.Path.Combine(KSPUtil.ApplicationRootPath, "GameData", "GonogoKosUplink", "PluginData", "archive-revisions");
            try
            {
                KosRevisionStore.CarryOver(old, RevisionsFolder);
            }
            catch (Exception ex)
            {
                Debug.LogError("[Gonogo.KosUplink] could not move the saved script versions from " + old + " to " + RevisionsFolder + ": " + ex);
            }
        }

        /// <summary>
        /// The Archive service, made on first use: kOS sets the Archive's folder
        /// when it starts, which may be after this Uplink registers. Main thread.
        /// </summary>
        private KosArchiveService Archive => _archive ??= new KosArchiveService(
            new kOS.Safe.Persistence.Archive(SafeHouse.ArchiveFolder),
            SafeHouse.ArchiveFolder,
            new KosRevisionStore(RevisionsFolder),
            () => HighLogic.LoadedSceneIsGame ? Planetarium.GetUniversalTime() : (double?)null,
            () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

        /// <summary>
        /// Runs one <c>kos.archive.*</c> command on the main thread. A refusal is
        /// the command's reply; anything else is answered on
        /// <c>kos.archive.result</c>, and every change it made or found is
        /// announced on <c>kos.archive.changed</c>, refusal or not.
        /// </summary>
        private CommandResult ArchiveCommand(string? requestId, Func<KosArchiveOutcome> work)
        {
            if (string.IsNullOrEmpty(requestId))
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            return RunOnMainThread(() =>
            {
                var outcome = work();
                _archivePublish?.Invoke(requestId!, outcome);
                return outcome.Refusal ?? CommandResult.Ok();
            });
        }

        private Action<int, string, Dictionary<string, object?>?, string?>? _filesPublish;

        /// <summary>
        /// <c>kos.files.list</c> command handler: reads the Archive (<c>0:</c>)
        /// or the CPU's own drive (<c>1:</c>) straight from the processor's
        /// volumes and answers on <c>kos.run.&lt;coreId&gt;</c>, so nothing is
        /// typed into the CPU's terminal. Only the top level of the volume is
        /// listed.
        /// The Archive is refused with <c>noConnection</c> when kOS itself would
        /// refuse it, so a craft with no link home cannot list it.
        ///
        /// <para><b>Unverified against live KSP</b>: this file has no
        /// reference DLLs to build against in a headless environment.</para>
        /// </summary>
        private CommandResult FilesList(KosFilesListArgs args)
        {
            if (args == null || string.IsNullOrEmpty(args.RequestId))
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }

            return RunOnMainThread(() =>
            {
                var proc = FindProcessor(args.CoreId);
                if (proc == null)
                {
                    return CommandResult.Fail(CommandErrorCode.NotFound);
                }

                var refusal = KosFileListing.Refusal(args.Volume, ArchiveReachable(proc));
                if (refusal != null)
                {
                    return refusal;
                }

                kOS.Safe.Persistence.Volume? volume =
                    args.Volume == "0:" ? (kOS.Safe.Persistence.Volume)proc.Archive
                    : args.Volume == "1:" ? (kOS.Safe.Persistence.Volume)proc.HardDisk
                    : null;
                if (volume == null)
                {
                    return CommandResult.Fail(CommandErrorCode.NotFound);
                }

                try
                {
                    var files = new List<KosListedFile>();
                    foreach (var item in volume.Root.List().Values)
                    {
                        files.Add(new KosListedFile(
                            item.Name,
                            item.Size,
                            item is kOS.Safe.VolumeDirectory ? true : item is kOS.Safe.Persistence.VolumeFile ? (bool?)false : null));
                    }
                    _filesPublish?.Invoke(args.CoreId, args.RequestId, KosFileListing.Fields(args.Volume, files), null);
                }
                catch (Exception e)
                {
                    _filesPublish?.Invoke(args.CoreId, args.RequestId, null, "could not read " + args.Volume + ": " + e.Message);
                }
                return CommandResult.Ok();
            });
        }

        /// <summary>
        /// <c>kos.files.hashes</c> command handler: every file on one of the
        /// CPU's volumes, at every depth, with its content hash, answered on
        /// <c>kos.run.&lt;coreId&gt;</c>. The Archive is refused as the listing
        /// refuses it.
        /// </summary>
        private CommandResult FilesHashes(KosFilesHashesArgs args) =>
            args == null || string.IsNullOrEmpty(args.RequestId)
                ? CommandResult.Fail(CommandErrorCode.NotFound)
                : KosFileRules.VolumeRefusal(args.Volume)
                    ?? RunOnMainThread(() => HashesOnCpu(args.CoreId, args.RequestId, args.Volume));

        private CommandResult HashesOnCpu(int coreId, string requestId, string volumeName)
        {
            var proc = FindProcessor(coreId);
            if (proc == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            var unreachable = KosFileListing.Refusal(volumeName, ArchiveReachable(proc));
            if (unreachable != null)
            {
                return unreachable;
            }
            Volume? volume = volumeName == KosFileListing.ArchiveVolume ? (Volume)proc.Archive : proc.HardDisk;
            if (volume == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound, "this CPU has no drive");
            }
            var outcome = KosFileOps.Hashes(volume, volumeName);
            _filesPublish?.Invoke(coreId, requestId, outcome.Fields, outcome.Error);
            return CommandResult.Ok();
        }

        private CommandResult FilesRead(KosFilesReadArgs args) =>
            args == null || string.IsNullOrEmpty(args.RequestId)
                ? CommandResult.Fail(CommandErrorCode.NotFound)
                : KosFileRules.VolumeRefusal(args.Volume)
                    ?? RunOnMainThread(() => FileCommand(KosChannels.FilesReadCommand, args.CoreId, args.RequestId, args.Volume, args.Path, null, null, null));

        private CommandResult FilesWrite(KosFilesWriteArgs args) =>
            args == null || string.IsNullOrEmpty(args.RequestId)
                ? CommandResult.Fail(CommandErrorCode.NotFound)
                : KosFileRules.VolumeRefusal(args.Volume)
                    ?? RunOnMainThread(() => FileCommand(KosChannels.FilesWriteCommand, args.CoreId, args.RequestId, args.Volume, args.Path, args.Text, null, args.ExpectedHash));

        private CommandResult FilesDelete(KosFilesDeleteArgs args) =>
            args == null || string.IsNullOrEmpty(args.RequestId)
                ? CommandResult.Fail(CommandErrorCode.NotFound)
                : KosFileRules.VolumeRefusal(args.Volume)
                    ?? RunOnMainThread(() => FileCommand(KosChannels.FilesDeleteCommand, args.CoreId, args.RequestId, args.Volume, args.Path, null, null, args.ExpectedHash));

        private CommandResult FilesRename(KosFilesRenameArgs args) =>
            args == null || string.IsNullOrEmpty(args.RequestId)
                ? CommandResult.Fail(CommandErrorCode.NotFound)
                : KosFileRules.VolumeRefusal(args.Volume)
                    ?? RunOnMainThread(() => FileCommand(KosChannels.FilesRenameCommand, args.CoreId, args.RequestId, args.Volume, args.Path, null, args.NewPath, args.ExpectedHash));

        /// <summary>
        /// The main-thread body of every <c>kos.files.*</c> command but the
        /// listing: finds the CPU and the volume, refuses the Archive exactly as
        /// the listing does when the craft has no link home, and answers on
        /// <c>kos.run.&lt;coreId&gt;</c>. A refusal is the command's reply and
        /// publishes nothing.
        /// </summary>
        private CommandResult FileCommand(
            string command, int coreId, string requestId, string volumeName, string path, string? text, string? newPath, string? expectedHash)
        {
            var proc = FindProcessor(coreId);
            if (proc == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            var unreachable = KosFileListing.Refusal(volumeName, ArchiveReachable(proc));
            if (unreachable != null)
            {
                return unreachable;
            }
            Volume? volume = volumeName == KosFileListing.ArchiveVolume ? (Volume)proc.Archive : proc.HardDisk;
            if (volume == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound, "this CPU has no drive");
            }

            KosFileOutcome outcome;
            switch (command)
            {
                case KosChannels.FilesReadCommand:
                    outcome = KosFileOps.Read(volume, volumeName, path);
                    break;
                case KosChannels.FilesWriteCommand:
                    outcome = KosFileOps.Write(volume, volumeName, path, text, expectedHash);
                    break;
                case KosChannels.FilesDeleteCommand:
                    outcome = KosFileOps.Delete(volume, volumeName, path, expectedHash);
                    break;
                default:
                    outcome = KosFileOps.Rename(volume, volumeName, path, newPath, expectedHash);
                    break;
            }
            if (outcome.Refusal != null)
            {
                return outcome.Refusal;
            }
            _filesPublish?.Invoke(coreId, requestId, outcome.Fields, outcome.Error);
            return CommandResult.Ok();
        }

        /// <summary>Current CPU <c>KOSCoreId</c>s (main thread): the terminal manager's discovery set.</summary>
        private static IReadOnlyList<int> CurrentCoreIds()
        {
            var ids = new List<int>();
            foreach (var p in kOSProcessor.AllInstances())
            {
                if (p != null)
                {
                    ids.Add(p.KOSCoreId);
                }
            }
            return ids;
        }

        /// <summary>
        /// MAIN-THREAD: every CPU's core id with the vessel id its part reports,
        /// or null when the part has none. Rebuilt whole each pass rather than
        /// patched, so a CPU that has gone (craft unloaded, part destroyed)
        /// leaves the map instead of keeping its topics routed at a craft that
        /// no longer carries it.
        /// </summary>
        private static IEnumerable<KeyValuePair<string, string?>> ObserveCoreVesselsNow()
        {
            var observed = new List<KeyValuePair<string, string?>>();
            foreach (var p in kOSProcessor.AllInstances())
            {
                if (p == null)
                {
                    continue;
                }
                var vesselId = p.part?.vessel?.id;
                observed.Add(new KeyValuePair<string, string?>(
                    p.KOSCoreId.ToString(CultureInfo.InvariantCulture),
                    vesselId != null && vesselId != Guid.Empty ? vesselId.Value.ToString() : null));
            }
            return observed;
        }

        /// <summary>MAIN-THREAD capture: read <c>AllInstances()</c> into a plain, KSP-handle-free list.</summary>
        internal object? CaptureProcessors(KspSnapshot? snapshot)
        {
            var list = new List<KosProcessorInfo>();
            foreach (var p in kOSProcessor.AllInstances())
            {
                if (p == null)
                {
                    continue;
                }
                list.Add(new KosProcessorInfo
                {
                    CoreId = p.KOSCoreId,
                    Tag = string.IsNullOrEmpty(p.Tag) ? null : p.Tag,
                    HasBooted = p.HasBooted,
                    BootFilePath = p.BootFilePath?.ToString(),
                    ProcessorMode = p.ProcessorMode.ToString(),
                    PartName = p.part?.partInfo?.title,
                    NoRoomAtLaunch = KosLoadout.Parse(p.part?.Modules.GetModule<GonogoKosLoadout>()?.noRoom),
                    MissingAtLaunch = KosLoadout.Parse(p.part?.Modules.GetModule<GonogoKosLoadout>()?.missing),
                    FailedAtLaunch = KosLoadout.Parse(p.part?.Modules.GetModule<GonogoKosLoadout>()?.failed),
                });
            }
            // Carry the capture UT alongside the list (mirrors
            // CommsCoreUplink.CommsCapture.Ut). Publishing at the real UT (not a
            // hardcoded 0.0) keeps this Delayed channel on the same UT-indexed
            // timeline as every other vessel-sourced channel, so its periodic
            // keyframe cadence and the server reveal gate both work; a fixed 0.0
            // froze the emitter's keyframe clock and made a "Delayed" channel
            // reveal as if TrueNow.
            //
            // No snapshot means no game clock to stamp, and there is no
            // honest substitute: a 0.0 would re-arm exactly the frozen
            // keyframe clock described above, on a fallback nothing
            // downstream can see. Return null instead, which HandleProcessors
            // already ignores (its `is ProcessorsCapture` pattern), so the
            // tick publishes nothing and the last good frame stands rather
            // than a real list arriving under a fabricated timestamp.
            if (snapshot == null)
            {
                return null;
            }
            return new ProcessorsCapture { Ut = snapshot.Ut, List = list };
        }

        /// <summary>A captured power payload and the game time it was read at, with no kOS references.</summary>
        private sealed class PowerCapture
        {
            public double Ut;
            public Dictionary<string, object?> Payload = new Dictionary<string, object?>();
        }

        /// <summary>The draw of each processor on the craft in the vehicle editor, by the editor's part id. Null outside the editor.</summary>
        internal object? CaptureEditorPower(KspSnapshot? snapshot)
        {
            var ship = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch?.ship : null;
            if (snapshot == null || ship == null)
            {
                return null;
            }

            return new PowerCapture
            {
                Ut = snapshot.Ut,
                Payload = KosPowerBuilder.Build(PowerRows(ship.parts, p => p.persistentId.ToString(CultureInfo.InvariantCulture), null)),
            };
        }

        /// <summary>The draw of each processor on the active vessel, by the vessel's part id. Null outside flight.</summary>
        internal object? CaptureVesselPower(KspSnapshot? snapshot)
        {
            var vessel = HighLogic.LoadedSceneIsFlight ? FlightGlobals.ActiveVessel : null;
            if (snapshot == null || vessel == null)
            {
                return null;
            }

            return new PowerCapture
            {
                Ut = snapshot.Ut,
                Payload = KosPowerBuilder.Build(PowerRows(vessel.parts, p => p.flightID.ToString(CultureInfo.InvariantCulture), snapshot.Ut)),
            };
        }

        private static void PublishPower(IChannelPublisher publisher, object? captured)
        {
            if (captured is PowerCapture capture)
            {
                publisher.Publish(capture.Payload, capture.Ut);
            }
        }

        private readonly Dictionary<string, KosDrawMeter> _drawMeters = new Dictionary<string, KosDrawMeter>();

        /*
         * The cost figures are read by name, as kOS keeps them as config fields
         * of its part module. In flight (a game time given) the draw is the one
         * kOS reports having charged, and the physics step is the one it charges
         * by, which physics time warp lengthens. In the editor nothing runs, so
         * the draw is the most the processor can draw, which is also the figure
         * kOS's own editor readout shows.
         */
        private List<Dictionary<string, object?>> PowerRows(IEnumerable<Part> parts, Func<Part, string> id, double? flightUt)
        {
            var rows = new List<Dictionary<string, object?>>();
            var step = flightUt == null ? Time.fixedDeltaTime : TimeWarp.fixedDeltaTime;
            HashSet<string>? metered = flightUt == null ? null : new HashSet<string>();
            foreach (var part in parts)
            {
                if (part?.Modules == null)
                {
                    continue;
                }

                var index = 0;
                foreach (var processor in part.Modules.GetModules<kOSProcessor>())
                {
                    var disk = Figure(processor, "diskSpace");
                    var perByte = Figure(processor, "ECPerBytePerSecond");
                    var perInstruction = Figure(processor, "ECPerInstruction");
                    var least = KosPowerBuilder.LeastDraw(disk, perByte, perInstruction, step);
                    var most = KosPowerBuilder.MostDraw(disk, perByte, perInstruction, SafeHouse.Config.InstructionsPerUpdate, step);
                    var key = id(part) + ":" + index++.ToString(CultureInfo.InvariantCulture);
                    if (least == null || most == null)
                    {
                        continue;
                    }

                    var mode = processor.ProcessorMode;
                    if (flightUt == null)
                    {
                        rows.Add(KosPowerBuilder.Row(id(part), most.Value, least.Value, most.Value, false, mode != ProcessorModes.OFF));
                        continue;
                    }

                    metered!.Add(key);
                    if (!_drawMeters.TryGetValue(key, out var meter))
                    {
                        _drawMeters[key] = meter = new KosDrawMeter();
                    }
                    var running = mode == ProcessorModes.READY && ProgramRunning(processor);
                    double rate;
                    if (mode == ProcessorModes.READY)
                    {
                        rate = meter.Read(flightUt.Value, processor.RequiredPower, running);
                    }
                    else
                    {
                        // Off it draws nothing, and starved kOS reports a figure that is not a rate.
                        meter.Reset();
                        rate = least.Value;
                    }
                    rows.Add(KosPowerBuilder.Row(id(part), KosPowerBuilder.Within(rate, least.Value, most.Value), least.Value, most.Value, running, mode != ProcessorModes.OFF));
                }
            }

            if (metered != null && _drawMeters.Count > metered.Count)
            {
                foreach (var gone in _drawMeters.Keys.Where(k => !metered.Contains(k)).ToList())
                {
                    _drawMeters.Remove(gone);
                }
            }

            return rows;
        }

        /* A program, as against the terminal's own prompt, which kOS also runs as a context of the CPU. */
        private bool ProgramRunning(kOSProcessor processor)
        {
            try
            {
                if (_scriptsField == null || !(_scriptsField.GetValue(processor) is kOS.SharedObjects shared) || !(shared.Cpu is kOS.Safe.Execution.CPU cpu))
                {
                    return false;
                }
                var context = cpu.GetCurrentContext();
                return context != null && context != cpu.GetInterpreterContext();
            }
            catch (Exception)
            {
                return false;
            }
        }

        private static double? Figure(PartModule module, string field)
        {
            var type = module.GetType();
            const BindingFlags any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            var value = type.GetField(field, any)?.GetValue(module) ?? type.GetProperty(field, any)?.GetValue(module);
            return value == null ? (double?)null : Convert.ToDouble(value, CultureInfo.InvariantCulture);
        }

        /// <summary>The most arguments a <c>kos.run</c> may pass, so the started line stays bounded.</summary>
        internal const int MaxRunArgs = 32;

        private const string PathGlobal = "gonogo_run_path";
        private const string ArgGlobalPrefix = "gonogo_run_arg";

        /// <summary>
        /// <c>kos.run</c> command handler: starts the script at
        /// <see cref="KosRunArgs.Path"/> on the CPU as a program, the way kOS's
        /// own boot sequence starts a boot script. The path and the arguments go
        /// in as kOS globals, and the line compiled to start the program is built
        /// only from fixed text and those globals' names, so nothing the caller
        /// sent is ever compiled. The run ends when the script calls
        /// <c>ADDONS:GONOGO:RETURN</c>, when kOS stops it on an error, or when
        /// the program finishes.
        /// </summary>
        private CommandResult Run(KosRunArgs args)
        {
            if (args == null || string.IsNullOrEmpty(args.RequestId) || string.IsNullOrEmpty(args.Path))
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            var runArgs = args.Args ?? new List<object?>();
            if (runArgs.Count > MaxRunArgs)
            {
                return CommandResult.Fail(CommandErrorCode.Range);
            }
            foreach (var value in runArgs)
            {
                if (!(value is double || value is bool || value is string))
                {
                    return CommandResult.Fail(CommandErrorCode.Range);
                }
            }

            return RunOnMainThread(() => RunOnCpu(args, runArgs));
        }

        /*
         * The kOS objects a run needs travel as object through every lambda here:
         * a captured local becomes a field of a compiler-generated class, and a
         * kOS-typed field in this assembly is what KSP cannot load before kOS.
         */
        private CommandResult RunOnCpu(KosRunArgs args, List<object?> runArgs)
        {
            var proc = FindProcessor(args.CoreId);
            if (proc == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            if (_sharedField == null || !(_sharedField.GetValue(proc) is kOS.SharedObjects shared) || shared.Cpu == null)
            {
                return CommandResult.Fail(KosErrorCodes.RunUnsupported);
            }
            if (!IsCpuIdle(args.CoreId) || !(proc.GetScreen() is IInterpreter interp) || !interp.IsAtStartOfCommand())
            {
                return CommandResult.Fail(KosErrorCodes.CpuBusy);
            }

            WatchErrors(proc, shared);
            _runStartedMs[args.CoreId] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            object procRef = proc;
            object sharedRef = shared;
            return _runManager.ArmAndStart(
                args.CoreId,
                args.RequestId,
                () => StartScript(procRef, sharedRef, args, runArgs));
        }

        /// <summary>
        /// Resolves the script, copies it to the CPU's drive when asked, and
        /// starts it. Returns null once the program is started, or the refusal
        /// to answer with; nothing has run when it refuses.
        /// </summary>
        private CommandResult? StartScript(object procRef, object sharedRef, KosRunArgs args, List<object?> runArgs)
        {
            var proc = (kOSProcessor)procRef;
            var shared = (kOS.SharedObjects)sharedRef;
            GlobalPath path;
            Volume volume;
            try
            {
                path = shared.VolumeMgr.GlobalPathFromObject(new StringValue(args.Path));
                volume = shared.VolumeMgr.GetVolumeFromPath(path);
            }
            catch (Exception)
            {
                return CommandResult.Fail(KosErrorCodes.ScriptNotFound);
            }
            if (args.Text != null)
            {
                if (!(volume is Harddisk))
                {
                    return CommandResult.Fail(KosErrorCodes.BadPath, "a run that carries its text must name a path on the CPU's own drive, 1:");
                }
                var notSaved = KosFileOps.SaveForRun(volume, path, args.Text, args.ExpectedHash);
                if (notSaved != null)
                {
                    return notSaved;
                }
            }
            if (volume is Archive && !ArchiveReachable(proc))
            {
                return CommandResult.Fail(CommandErrorCode.NoConnection);
            }
            if (!(volume?.Open(path) is VolumeFile file))
            {
                return CommandResult.Fail(KosErrorCodes.ScriptNotFound);
            }

            if (args.CopyToLocal && !(volume is Harddisk))
            {
                var local = proc.HardDisk;
                if (local == null)
                {
                    return CommandResult.Fail(KosErrorCodes.NoRoom);
                }
                var content = file.ReadAll();
                var root = shared.VolumeMgr.GlobalPathFromObject(local);
                var localPath = GlobalPath.FromVolumePath(VolumePath.FromString("/" + file.Name), root.VolumeId);
                if (!local.IsRoomFor(localPath, content) || local.SaveFile(localPath, content, true) == null)
                {
                    return CommandResult.Fail(KosErrorCodes.NoRoom);
                }
                path = localPath;
            }

            var cpu = shared.Cpu;
            var globals = new List<string> { PathGlobal };
            cpu.SetGlobal("$" + PathGlobal, new StringValue(path.ToString()));
            var line = new System.Text.StringBuilder("RUNPATH(").Append(PathGlobal);
            for (var i = 0; i < runArgs.Count; i++)
            {
                var name = ArgGlobalPrefix + i.ToString(CultureInfo.InvariantCulture);
                cpu.SetGlobal("$" + name, Structure.FromPrimitiveWithAssert(runArgs[i]!));
                globals.Add(name);
                line.Append(", ").Append(name);
            }
            line.Append(").");
            _globalsToClear[args.CoreId] = new KeyValuePair<object, List<string>>(cpu, globals);

            proc.GetScreen()?.Print("[gonogo] run " + path + Describe(runArgs));

            var text = line.ToString();
            var options = new CompilerOptions
            {
                LoadProgramsInSameAddressSpace = true,
                FuncManager = shared.FunctionManager,
                BindManager = shared.BindingMgr,
                AllowClobberBuiltins = SafeHouse.Config.AllowClobberBuiltIns,
                IsCalledFromRun = false,
            };
            shared.ScriptHandler.ClearContext("program");
            cpu.SwitchToProgramContext();
            cpu.YieldProgram(YieldFinishedCompile.RunScript(StartLinePath(), 1, text, "program", options));
            return null;
        }

        /// <summary>The volume id the started line is compiled under; no CPU has a volume by that name.</summary>
        internal const string StartLineVolume = "gonogo";

        /*
         * The started line is compiled under a path on a volume that does not
         * exist, so when kOS shows where an error happened it finds no source to
         * quote rather than quoting a line of some real file.
         */
        private static GlobalPath StartLinePath() => GlobalPath.FromVolumePath(VolumePath.FromString("/run"), StartLineVolume);

        private static string Describe(List<object?> runArgs)
        {
            var sb = new System.Text.StringBuilder();
            foreach (var value in runArgs)
            {
                sb.Append(' ').Append(value is bool b ? (b ? "true" : "false")
                    : value is double d ? d.ToString(CultureInfo.InvariantCulture)
                    : value);
            }
            return sb.ToString();
        }

        /// <summary>
        /// Removes the argument globals a finished run left behind, once its CPU
        /// is back at its prompt. Runs on the main thread.
        /// </summary>
        private void ClearRunGlobals()
        {
            if (_globalsToClear.Count == 0)
            {
                return;
            }
            List<int>? cleared = null;
            foreach (var kv in _globalsToClear)
            {
                if (_runManager.IsArmed(kv.Key) || !IsCpuIdle(kv.Key))
                {
                    continue;
                }
                try
                {
                    foreach (var name in kv.Value.Value)
                    {
                        ((ICpu)kv.Value.Key).RemoveVariable("$" + name);
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogError("[Gonogo.KosUplink] could not clear a run's globals on CPU " + kv.Key + ": " + ex.Message);
                }
                (cleared ??= new List<int>()).Add(kv.Key);
            }
            if (cleared != null)
            {
                foreach (var coreId in cleared)
                {
                    _globalsToClear.Remove(coreId);
                }
            }
        }

        /// <summary>
        /// The condition kOS's own volume manager refuses the Archive on
        /// (<c>ConnectivityVolumeManager.CheckRange</c>): reachable on the
        /// launchpad, or with a link home.
        /// </summary>
        private static bool ArchiveReachable(kOSProcessor proc)
        {
            var vessel = proc.vessel;
            return vessel != null
                && (vessel.situation == Vessel.Situations.PRELAUNCH
                    || kOS.Communication.ConnectivityManager.HasConnectionToHome(vessel));
        }

        /// <summary>
        /// Looks at what every CPU in flight is doing, once a frame. Outside the
        /// flight scene no CPU runs anything, so none has a row.
        /// </summary>
        private void WatchScripts()
        {
            if (_nowUt == null)
            {
                return;
            }
            _seenCores.Clear();
            if (HighLogic.LoadedSceneIsFlight)
            {
                var ut = _nowUt();
                foreach (var proc in kOSProcessor.AllInstances())
                {
                    if (proc == null)
                    {
                        continue;
                    }
                    var coreId = proc.KOSCoreId;
                    _seenCores.Add(coreId);
                    try
                    {
                        LookAt(proc, coreId, ut);
                    }
                    catch (Exception ex)
                    {
                        _scripts.Observe(coreId, null, ut);
                        if (!_lookFailed)
                        {
                            _lookFailed = true;
                            Debug.LogError("[Gonogo.KosUplink] could not read what a kOS CPU is running: " + ex);
                        }
                    }
                }
            }
            _scripts.Retain(_seenCores);
            _scriptReader.Retain(_seenCores);
        }

        private void LookAt(kOSProcessor proc, int coreId, double ut)
        {
            if (proc.ProcessorMode != ProcessorModes.READY)
            {
                _scripts.Observe(coreId, PoweredOffSample, ut);
                return;
            }
            if (_scriptsField == null || !(_scriptsField.GetValue(proc) is kOS.SharedObjects shared) || shared.Cpu == null)
            {
                _scripts.Observe(coreId, null, ut);
                return;
            }
            WatchErrors(proc, shared);
            _scripts.Observe(coreId, _scriptReader.Read(coreId, shared.Cpu), ut);
        }

        /// <summary>
        /// Hears the errors kOS stops this CPU's programs on, which end the run
        /// armed there with kOS's own message and mark the script as ended on one.
        /// kOS builds a new logger whenever it rebuilds the CPU's shared objects,
        /// so every look asks.
        /// </summary>
        private void WatchErrors(kOSProcessor proc, object sharedObjects)
        {
            if (_loggerWatchFailed || _loggerWatch.Watches(sharedObjects))
            {
                return;
            }
            try
            {
                Listen(proc.KOSCoreId, sharedObjects);
            }
            catch (Exception ex)
            {
                _loggerWatchFailed = true;
                Debug.LogError("[Gonogo.KosUplink] could not watch kOS CPUs for script errors, so a script that stops on an error reads as ended, without its message: " + ex);
            }
        }

        /* Apart from WatchErrors so that a CPU already heard builds no listener each frame. */
        private void Listen(int coreId, object sharedObjects) =>
            _loggerWatch.Watch(sharedObjects, error => HeardError(coreId, ((kOS.SharedObjects)sharedObjects).Cpu, error));

        /* Runs inside kOS's error logging, before it unwinds the program. */
        private void HeardError(int coreId, object? cpu, Exception error)
        {
            try
            {
                _runManager.Fail(coreId, DescribeError(error, cpu), TraceOf(cpu, coreId));
            }
            finally
            {
                if (cpu != null && _nowUt != null)
                {
                    _scriptReader.Failed(_scripts, coreId, cpu, error, _nowUt());
                }
            }
        }

        private static readonly KosScriptSample PoweredOffSample = new KosScriptSample { Powered = false };
        private readonly KosLoggerWatch _loggerWatch = new KosLoggerWatch();
        private readonly KosScriptReader _scriptReader = new KosScriptReader(StartLineVolume);
        private readonly HashSet<int> _seenCores = new HashSet<int>();
        private FieldInfo? _scriptsField;
        private Func<double>? _nowUt;
        private bool _loggerWatchFailed;
        private bool _lookFailed;

        /// <summary>
        /// The error as an operator reads it: kOS's own message, followed by the
        /// script and line it stopped at when the CPU can say. Read before kOS
        /// unwinds the program, while the call trace still points at the line.
        /// </summary>
        internal static string DescribeError(Exception e, object? cpu)
        {
            var message = string.IsNullOrEmpty(e.Message) ? e.GetType().Name : e.Message.Trim();
            var location = ErrorLocation(cpu);
            return location == null ? message : message + " (" + location + ")";
        }

        /// <summary>
        /// Each level of the call the CPU was in when kOS stopped it, innermost
        /// first, with the Archive revision of each Archive script. Read before
        /// kOS unwinds the program, like <see cref="DescribeError"/>.
        /// </summary>
        private List<KosTraceFrame> TraceOf(object? cpu, int coreId)
        {
            if (!(cpu is kOS.Safe.Execution.ICpu kosCpu))
            {
                return new List<KosTraceFrame>();
            }
            try
            {
                var started = _runStartedMs.TryGetValue(coreId, out var at) ? at : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                return KosTraceReader.Read(kosCpu, StartLineVolume, path => Archive.RevisionAt(path, started));
            }
            catch (Exception)
            {
                // A trace kOS cannot give is an empty trace; the message still names the line it can.
                return new List<KosTraceFrame>();
            }
        }

        /// <summary>When each CPU's armed run started, in real time, so a trace can name the revision then current.</summary>
        private readonly Dictionary<int, long> _runStartedMs = new Dictionary<int, long>();

        private static string? ErrorLocation(object? cpu)
        {
            if (!(cpu is kOS.Safe.Execution.ICpu kosCpu))
            {
                return null;
            }
            try
            {
                var trace = kosCpu.GetCallTrace();
                if (trace == null || trace.Count == 0)
                {
                    return null;
                }
                var opcode = kosCpu.GetOpcodeAt(trace[0]);
                if (opcode == null || opcode is kOS.Safe.Compilation.OpcodeEOF || opcode.SourcePath == null
                    || opcode.SourcePath is kOS.Safe.Execution.InternalPath
                    || Equals(opcode.SourcePath.VolumeId, StartLineVolume) || opcode.SourceLine <= 0)
                {
                    return null;
                }
                return opcode.SourcePath + " line " + opcode.SourceLine;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// True when the CPU's interpreter is waiting for a command and kOS's
        /// input queue holds nothing still to be typed into it.
        /// </summary>
        private static bool IsCpuIdle(int coreId)
        {
            var proc = FindProcessor(coreId);
            return proc != null
                && proc.HasBooted
                && proc.GetScreen() is IInterpreter interp
                && interp.IsWaitingForCommand()
                && proc.GetScreen().CharInputQueue.Count == 0;
        }

        /// <summary>
        /// <c>kos.cancel</c> command handler: disarms the named run and, only
        /// when it was still the run the CPU is armed for, presses kOS's own
        /// break key (the Ctrl-C of the terminal, which ends the program the
        /// interpreter is running). A run that has already ended is left alone.
        /// </summary>
        private CommandResult Cancel(KosCancelArgs args)
        {
            if (args == null || string.IsNullOrEmpty(args.RequestId))
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }

            return RunOnMainThread(() =>
            {
                if (_runManager.CancelRun(args.CoreId, args.RequestId)
                    && FindProcessor(args.CoreId)?.GetScreen() is IInterpreter interp)
                {
                    interp.SpecialKey(KosTerminalManager.KosBreakKey);
                }
                return CommandResult.Ok();
            });
        }

        private static kOSProcessor? FindProcessor(int coreId)
        {
            return kOSProcessor.AllInstances().FirstOrDefault(p => p != null && p.KOSCoreId == coreId);
        }

        private void BindRealAddon(MainThreadDispatcher dispatcher)
        {
            var go = new GameObject("Gonogo.KosUplink.Dispatcher");
            UnityEngine.Object.DontDestroyOnLoad(go);
            var addon = go.AddComponent<KosMainThreadDispatcherAddon>();
            addon.Dispatcher = dispatcher;
            dispatcher.ClaimDrainThread();
            // Held so Register can attach the terminal poll once the manager
            // exists (the addon drives both the dispatcher drain and the
            // ~20 Hz terminal downlink on the main thread).
            _boundAddon = addon;
        }
    }
}
