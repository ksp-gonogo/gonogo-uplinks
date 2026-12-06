// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Text;
using kOS.Module;
using kOS.Safe.Persistence;
using Sitrep.Contract;
using SafeHouse = kOS.Safe.Utilities.SafeHouse;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The <c>kos.sim</c> and <c>kos.sim.session</c> commands: the player's own kOS flying predicted runs of
    /// the craft in the VAB or SPH, on threads of its own, answered on
    /// <c>kos.sim.result</c>.
    /// </summary>
    public sealed partial class KosExtension
    {
        private const string SimResource = "GonogoKosUplink.Sim.dll";

        private KosSimHost? _sim;
        private volatile bool _simOpen;

        private void RegisterSim(IUplinkHost host)
        {
            var results = host.Publisher(KosChannels.SimResultTopic);
            host.AddCommandHandler<KosSimArgs, CommandResult>(KosChannels.SimCommand, a =>
            {
                if (a == null || string.IsNullOrEmpty(a.RequestId))
                {
                    return CommandResult.Fail(CommandErrorCode.NotFound);
                }
                /* Built at the first request, since the game has not read its config files when this registers. */
                _sim ??= new KosSimHost(LoadSim, (requestId, body) =>
                    results.Publish(new Dictionary<string, object?> { ["requestId"] = requestId, ["body"] = body }, host.NowUt()),
                    SimSettings().ThreadsOn(Environment.ProcessorCount));
                if (!KosSimHost.AsksToOpen(a.Body))
                {
                    _sim.Submit(a.RequestId, a.Body);
                    return CommandResult.Ok();
                }
                var open = OpenRequest();
                if (open == null)
                {
                    return CommandResult.Fail(KosErrorCodes.NotInEditor, "the game is not in the VAB or SPH");
                }
                _simOpen = true;
                /* The open queued is the game's own, which carries nothing of what was asked. */
                _sim.Submit(a.RequestId, open, taken: KosSimHost.AsksWhenTaken(a.Body));
                return CommandResult.Ok();
            });
            host.AddCommandHandler<KosSimSessionArgs, CommandResult>(KosChannels.SimSessionCommand, StepSim);
        }

        /// <summary>
        /// The <c>kos.sim.session</c> command: queues requests for simulations
        /// already open in this visit to the editor. It reads one flag and
        /// queues for the simulation's thread, so it is safe on any thread.
        /// </summary>
        private CommandResult StepSim(KosSimSessionArgs a)
        {
            if (a == null || string.IsNullOrEmpty(a.RequestId) || !_simOpen || _sim == null)
            {
                return CommandResult.Fail(CommandErrorCode.NotFound);
            }
            _sim.Submit(a.RequestId, a.Body, sessionOnly: true);
            return CommandResult.Ok();
        }

        private static KosSimSettings SimSettings()
        {
            var nodes = GameDatabase.Instance?.GetConfigNodes(KosSimSettings.NodeName);
            return KosSimSettings.Read(name => nodes != null && nodes.Length > 0 ? nodes[nodes.Length - 1].GetValue(name) : null);
        }

        /// <summary>Closes every simulation once the game has left the editor, since what they fly is the craft that was in it.</summary>
        private void PollSim()
        {
            if (_simOpen && !HighLogic.LoadedSceneIsEditor)
            {
                _simOpen = false;
                _sim?.Submit("", "{\"op\":\"closeAll\"}");
            }
        }

        /*
         * The simulation is carried inside this assembly and loaded from bytes
         * here, after kOS has walked the assemblies the game loaded. Its stand-in
         * Vessel, Body and Direction structures are then never seen by that walk,
         * which registers every Structure it finds into the player's own kOS.
         */
        private static Action<string, string, bool, Action<string, string>> LoadSim()
        {
            using var stream = typeof(KosExtension).Assembly.GetManifestResourceStream(SimResource)
                ?? throw new InvalidOperationException("the kOS simulation is missing from GonogoKosUplink.dll");
            var bytes = new byte[stream.Length];
            var read = 0;
            while (read < bytes.Length)
            {
                read += stream.Read(bytes, read, bytes.Length - read);
            }
            var entry = Assembly.Load(bytes).GetType("Gonogo.KosUplink.Sim.KosSimEntry", throwOnError: true)!;
            var answer = entry.GetMethod("Answer", BindingFlags.Public | BindingFlags.Static)!;
            return (Action<string, string, bool, Action<string, string>>)Delegate.CreateDelegate(typeof(Action<string, string, bool, Action<string, string>>), answer);
        }

        /// <summary>
        /// The <c>open</c> request for the craft in the editor: each kOS CPU's
        /// name tag, drive size, boot file and the Archive files chosen for it,
        /// read now, as the game copies them at launch. Null outside the editor.
        /// Main thread.
        /// </summary>
        private static string? OpenRequest()
        {
            var ship = HighLogic.LoadedSceneIsEditor ? EditorLogic.fetch?.ship : null;
            if (ship == null)
            {
                return null;
            }
            var archive = new Archive(SafeHouse.ArchiveFolder);
            var cpus = new List<string>();
            foreach (var part in ship.parts)
            {
                var processor = part?.Modules.GetModule<kOSProcessor>();
                if (part == null || processor == null)
                {
                    continue;
                }
                var boot = KosLoadout.ArchivePathOfBoot(processor.bootFile);
                var paths = new List<string>(KosLoadout.Parse(part.Modules.GetModule<GonogoKosLoadout>()?.files));
                if (boot != null && !paths.Contains(boot))
                {
                    paths.Insert(0, boot);
                }
                var files = new List<KeyValuePair<string, FileContent>>();
                foreach (var path in paths)
                {
                    if (archive.Open(VolumePath.FromString("/" + path)) is VolumeFile file)
                    {
                        files.Add(new KeyValuePair<string, FileContent>(path, file.ReadAll()));
                    }
                }
                var tag = part.Modules.GetModule<KOSNameTag>()?.nameTag ?? "";
                cpus.Add(new StringBuilder("{")
                    .Append("\"tag\":").Append(KosSimHost.Quote(tag))
                    .Append(",\"boot\":").Append(boot == null ? "null" : KosSimHost.Quote(boot))
                    .Append(",\"capacity\":").Append(processor.diskSpace.ToString(CultureInfo.InvariantCulture))
                    .Append(',').Append(KosSimFiles.Members(files)).Append('}')
                    .ToString());
            }
            return "{\"op\":\"open\",\"archive\":" + KosSimHost.Quote(SafeHouse.ArchiveFolder) + ",\"cpus\":[" + string.Join(",", cpus) + "]}";
        }
    }
}
