// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using kOS.Module;
using Sitrep.Contract;
using UnityEngine;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The CPUs of the craft being built in the VAB or SPH, on
    /// <c>kos.loadout</c>, and the <c>kos.loadout.*</c> commands that choose
    /// the files each one takes at launch, its boot file and its name tag.
    /// </summary>
    public sealed partial class KosExtension
    {
        /// <summary>Seconds between reads of the craft being built, which is how a part added, removed or renamed in the editor reaches the list.</summary>
        private const double LoadoutCheckSeconds = 1;

        private double _sinceLoadoutCheck = LoadoutCheckSeconds;
        private readonly KosLoadoutSend _loadoutSend = new KosLoadoutSend();
        private Func<bool>? _loadoutWanted;
        private Action<List<Dictionary<string, object?>>>? _publishLoadout;

        private void RegisterLoadout(IUplinkHost host)
        {
            var publisher = host.Publisher(KosChannels.LoadoutTopic);
            _publishLoadout = list => publisher.Publish(list, host.NowUt());
            _loadoutWanted = () => host.IsAnyTopicSubscribed(KosChannels.LoadoutTopic);
            host.AddCommandHandler<KosLoadoutFileArgs, CommandResult>(KosChannels.LoadoutFileCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : KosFileRules.LaunchFileRefusal(a.Path) ?? RunOnMainThread(() => OnLoadoutPart(a.PartId, file: a.Path, on: a.On, boot: null)));
            host.AddCommandHandler<KosLoadoutBootArgs, CommandResult>(KosChannels.LoadoutBootCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : KosLoadout.BootRefusal(a.Path) ?? RunOnMainThread(() => OnLoadoutPart(a.PartId, file: null, on: false, boot: KosLoadout.BootFileOf(a.Path))));
            host.AddCommandHandler<KosLoadoutTagArgs, CommandResult>(KosChannels.LoadoutTagCommand, a =>
                a == null
                    ? CommandResult.Fail(CommandErrorCode.NotFound)
                    : RunOnMainThread(() => OnLoadoutPart(a.PartId, file: null, on: false, boot: null, tag: KosLoadout.NameTagOf(a.Tag))));
        }

        /// <summary>
        /// Adds <paramref name="file"/> to one CPU part of the craft being
        /// built or takes it off, sets its kOS <c>bootFile</c> to
        /// <paramref name="boot"/>, or sets its name tag to
        /// <paramref name="tag"/>, then has the game take the craft as
        /// changed. Main thread.
        /// </summary>
        private CommandResult OnLoadoutPart(string partId, string? file, bool on, string? boot, string? tag = null)
        {
            var editor = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch : null;
            var ship = editor?.ship;
            if (editor == null || ship == null)
            {
                return CommandResult.Fail(KosErrorCodes.NotInEditor, "the game is not in the VAB or SPH");
            }
            foreach (var part in ship.parts)
            {
                if (part == null || part.persistentId.ToString(CultureInfo.InvariantCulture) != partId)
                {
                    continue;
                }
                var module = part.Modules.GetModule<GonogoKosLoadout>();
                var processor = part.Modules.GetModule<kOSProcessor>();
                var nameTag = part.Modules.GetModule<KOSNameTag>();
                if (module == null || processor == null || (tag != null && nameTag == null))
                {
                    break;
                }
                var (backupBefore, patchBackup) = EditorUndoOrder();
                if (backupBefore)
                {
                    if (patchBackup != null)
                    {
                        patchBackup.Invoke(null, null);
                    }
                    else
                    {
                        editor.SetBackup();
                    }
                }
                if (file != null)
                {
                    module.files = KosLoadout.With(module.files, file, on);
                }
                if (boot != null)
                {
                    processor.bootFile = boot;
                    RefreshBootMenu(processor);
                }
                if (tag != null)
                {
                    nameTag!.nameTag = tag;
                }
                /*
                 * The game launches the craft from a copy it keeps of the craft
                 * (ShipConstruction.ShipConfig), which a change to a part
                 * module's field does not refresh, so a craft launched straight
                 * after would leave without it. The copy is taken again here
                 * whichever way the undo step is taken.
                 */
                ShipConstruction.ShipConfig = ship.SaveShip();
                if (backupBefore)
                {
                    GameEvents.onEditorShipModified.Fire(ship);
                }
                else
                {
                    editor.SetBackup();
                }
                _sinceLoadoutCheck = LoadoutCheckSeconds;
                return CommandResult.Ok();
            }
            return CommandResult.Fail(KosErrorCodes.PartNotFound, "no kOS CPU on the craft has part id " + partId);
        }

        private static MethodInfo? _kosInitUi;

        /*
         * kOS builds the choices of its "Boot File" part menu when the part
         * starts in the editor, and adds a file outside boot/ (marked with a *)
         * only then, so a boot file set later reads "Not Found" in the menu
         * until the craft is reloaded. Its own InitUI is run again here, as the
         * part's start runs it. It is private, so it is found by name. The
         * menu itself is then marked to rebuild, below.
         */
        private static void RefreshBootMenu(kOSProcessor processor)
        {
            _kosInitUi ??= typeof(kOSProcessor).GetMethod("InitUI", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public, null, Type.EmptyTypes, null);
            if (_kosInitUi == null)
            {
                Debug.LogWarning("[Gonogo.KosUplink] this kOS has no InitUI, so its Boot File menu shows a boot file set from Gonogo only after the craft reloads");
                return;
            }
            try
            {
                _kosInitUi.Invoke(processor, null);
            }
            catch (Exception ex)
            {
                Debug.LogWarning("[Gonogo.KosUplink] kOS's InitUI threw while refreshing the Boot File menu: " + (ex.InnerException ?? ex).Message);
            }
            /*
             * A part menu reads each choice once, when its items are built, and a
             * closed menu is kept hidden and shown again as it was. InitUI rebuilds
             * only a menu that is open, so the part's hidden one is marked too, and
             * rebuilds with the new value the next time it opens.
             */
            var menus = UIPartActionController.Instance;
            if (menus == null)
            {
                return;
            }
            foreach (var window in (menus.windows ?? new List<UIPartActionWindow>()).Concat(menus.hiddenWindows ?? new List<UIPartActionWindow>()))
            {
                if (window != null && window.part == processor.part)
                {
                    window.displayDirty = true;
                }
            }
        }

        private static (bool BackupBefore, MethodInfo? PatchBackup)? _editorUndoOrder;

        /// <summary>
        /// Whether the editor takes its undo step before a change, as KSP
        /// Community Fixes' BetterEditorUndoRedo makes it, and that patch's own
        /// backup method when it has one. Read once, from Harmony's list of
        /// prefixes on <c>EditorLogic.RestoreState</c>, by reflection so this
        /// Uplink references neither Harmony nor the patch. See
        /// <see cref="KosEditorUndo"/>. Main thread.
        /// </summary>
        private static (bool BackupBefore, MethodInfo? PatchBackup) EditorUndoOrder()
        {
            if (_editorUndoOrder is { } known)
            {
                return known;
            }
            var types = new List<string>();
            MethodInfo? patchBackup = null;
            try
            {
                var restore = typeof(EditorLogic).GetMethod("RestoreState", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
                Type? harmony = null;
                foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
                {
                    try
                    {
                        harmony = assembly.GetType("HarmonyLib.Harmony", false);
                    }
                    catch (Exception)
                    {
                        // An assembly that cannot list its types holds no Harmony.
                    }
                    if (harmony != null)
                    {
                        break;
                    }
                }
                var info = restore == null ? null : harmony?.GetMethod("GetPatchInfo", BindingFlags.Public | BindingFlags.Static)?.Invoke(null, new object[] { restore });
                var prefixTypes = KosEditorUndo.PrefixTypes(info);
                if (prefixTypes == null)
                {
                    Debug.LogWarning("[Gonogo.KosUplink] Harmony's patch list for EditorLogic.RestoreState has no Prefixes member, so loadout changes back up as stock does");
                }
                foreach (var declaring in prefixTypes ?? new List<Type>())
                {
                    types.Add(declaring.Name);
                    if (declaring.Name == KosEditorUndo.BackupBeforePatch)
                    {
                        patchBackup = declaring.GetMethod("EditorLogicSetBackupNoShipModifiedEvent", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic, null, Type.EmptyTypes, null);
                    }
                }
                if (harmony == null)
                {
                    Debug.Log("[Gonogo.KosUplink] no Harmony is loaded, so no mod has patched the editor's undo");
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning("[Gonogo.KosUplink] could not read the editor's undo patches, so loadout changes back up as stock does: " + ex.Message);
            }
            var order = (KosEditorUndo.BacksUpBeforeChange(types), patchBackup);
            Debug.Log("[Gonogo.KosUplink] loadout changes back up " + (order.Item1 ? "before" : "after") + " the change"
                + (order.Item1 ? (patchBackup != null ? ", through BetterEditorUndoRedo's own backup" : ", through SetBackup") : ""));
            _editorUndoOrder = order;
            return order;
        }

        /// <summary>Sends the craft's CPUs as <see cref="KosLoadoutSend"/> says, read once a second in the editor and in flight, and once on leaving them. Main thread.</summary>
        private void PollLoadout(double dt)
        {
            _sinceLoadoutCheck += dt;
            if (_publishLoadout == null || _sinceLoadoutCheck < LoadoutCheckSeconds)
            {
                return;
            }
            var seconds = _sinceLoadoutCheck;
            _sinceLoadoutCheck = 0;
            var list = CaptureLoadout();
            if (_loadoutSend.Due(LoadoutKey(list), _loadoutWanted?.Invoke() ?? false, seconds))
            {
                _publishLoadout(list);
            }
        }

        /// <summary>
        /// Every CPU part of the craft being built that carries the loadout
        /// module, or every CPU part of the active craft in flight, so the boot
        /// file it flies with is still known there; empty in every other scene.
        /// Main thread.
        /// </summary>
        private static List<Dictionary<string, object?>> CaptureLoadout()
        {
            var list = new List<Dictionary<string, object?>>();
            var source = KosLoadout.SourceOf(HighLogic.LoadedSceneIsEditor, HighLogic.LoadedSceneIsFlight);
            var parts = source == KosLoadoutSource.Editor
                ? EditorLogic.fetch?.ship?.parts
                : source == KosLoadoutSource.Flight ? FlightGlobals.ActiveVessel?.parts : null;
            if (parts == null)
            {
                return list;
            }
            var inFlight = source == KosLoadoutSource.Flight;
            foreach (var part in parts)
            {
                var processor = part?.Modules.GetModule<kOSProcessor>();
                var module = part?.Modules.GetModule<GonogoKosLoadout>();
                if (part == null || processor == null || (module == null && !inFlight))
                {
                    continue;
                }
                list.Add(KosLoadout.Wire(
                    part.persistentId.ToString(CultureInfo.InvariantCulture),
                    part.partInfo?.title ?? part.name,
                    part.Modules.GetModule<KOSNameTag>()?.nameTag,
                    processor.bootFile,
                    processor.diskSpace,
                    module?.files,
                    inFlight));
            }
            return list;
        }

        /// <summary>A text standing for the whole list, to tell whether it changed since it was last sent.</summary>
        private static string LoadoutKey(List<Dictionary<string, object?>> list)
        {
            var parts = new List<string>(list.Count);
            foreach (var cpu in list)
            {
                parts.Add(string.Join("\u0001", cpu["partId"], cpu["part"], cpu["tag"], cpu["bootFile"], cpu["capacity"], string.Join(";", (string[])cpu["files"]!), cpu["inFlight"]));
            }
            return string.Join("\u0002", parts);
        }
    }
}
