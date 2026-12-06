using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using Gonogo.KosUplink.Sim;
using kOS.Safe;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>A compiled file a CPU takes at launch, from the player's Archive folder to the simulated CPU's drive.</summary>
    [Collection(GonogoKosUplink.Tests.Headless.KosArchiveCollection.Name)]
    public sealed class SimCompiledFilesTests : IDisposable
    {
        const string Source = "lock throttle to 0.5. wait 100.";

        readonly string root = Directory.CreateTempSubdirectory("kos-sim-compiled").FullName;

        public SimCompiledFilesTests() => HeadlessKos.Start();

        public void Dispose() => Directory.Delete(root, recursive: true);

        sealed class Named : InternalPath
        {
            public override string Line(int line) => Source;
            public override string ToString() => "node.ks";
        }

        static byte[] Compiled()
        {
            var shared = new SimShared { ScriptHandler = new SimScript() };
            var functions = new SimFunctionManager(shared);
            functions.Load();
            var options = new CompilerOptions
            {
                LoadProgramsInSameAddressSpace = false,
                FuncManager = functions,
                BindManager = new SimBindingManager(shared),
                IsCalledFromRun = true,
            };
            return new FileContent(shared.ScriptHandler.Compile(new Named(), 1, Source, "program", options)).Bytes;
        }

        /* What the CPU's drive holds at `path` in the session an open answered. */
        static byte[] OnDrive(double session, string path)
        {
            var sessions = (IDictionary)typeof(KosSimEntry).GetField("Sessions", BindingFlags.NonPublic | BindingFlags.Static)!.GetValue(null)!;
            var cpu = ((KosSession)sessions[(int)session]!).Cpu("flight")!;
            var shared = (SimShared)typeof(SimCpu).GetField("shared", BindingFlags.NonPublic | BindingFlags.Instance)!.GetValue(cpu)!;
            var drive = shared.VolumeMgr.CurrentVolume;
            return ((VolumeFile)drive.Open(VolumePath.FromString("/" + path))!).ReadAll().Bytes;
        }

        [PacksCompiledFilesTheory]
        [InlineData("node.ksm", "boot/a.ks", "runpath(\"node.ksm\").")]
        [InlineData("boot/node.ksm", "boot/node.ksm", null)]
        [InlineData("node.ksm", "boot/a.ks", "runpath(\"0:/node.ksm\").")]
        public void A_compiled_file_reaches_the_simulated_drive_byte_for_byte_and_runs(string path, string boot, string? bootScript)
        {
            var compiled = Compiled();
            var folder = Path.Combine(root, "Script");
            var archive = new Archive(folder);
            Directory.CreateDirectory(Path.Combine(folder, "boot"));
            File.WriteAllBytes(Path.Combine(folder, path), compiled);
            if (bootScript != null)
            {
                File.WriteAllText(Path.Combine(folder, boot), bootScript);
            }
            var files = new[] { boot, path }.Distinct()
                .Select(p => new KeyValuePair<string, FileContent>(p, ((VolumeFile)archive.Open(VolumePath.FromString("/" + p))!).ReadAll()))
                .ToList();

            var opened = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"open\",\"archive\":" + KosSimHost.Quote(folder) + ",\"cpus\":[{\"tag\":\"flight\",\"boot\":" + KosSimHost.Quote(boot) + "," + KosSimFiles.Members(files) + "}]}")!)!;
            var session = (double)opened["session"]!;
            try
            {
                Assert.Equal(compiled, OnDrive(session, path));

                var events = new List<Dictionary<string, object?>>();
                var throttle = 0.0;
                for (var tick = 0; tick < 50 && throttle == 0; tick++)
                {
                    var t = (tick * 0.02).ToString(CultureInfo.InvariantCulture);
                    var review = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                        $"{{\"op\":\"review\",\"session\":{session},\"states\":[{{\"t\":{t},\"stage\":2,\"status\":\"FLYING\"}}],\"held\":{{\"throttle\":0}}}}")!)!;
                    events.AddRange(((List<object?>)review["events"]!).Select(e => (Dictionary<string, object?>)e!));
                    if (review["command"] is Dictionary<string, object?> command)
                    {
                        throttle = (double)command["throttle"]!;
                    }
                }

                Assert.DoesNotContain(events, e => (string?)e["kind"] == "error");
                Assert.Equal(0.5, throttle);
            }
            finally
            {
                KosSimEntry.Handle($"{{\"op\":\"close\",\"session\":{session}}}");
            }
        }
    }
}
