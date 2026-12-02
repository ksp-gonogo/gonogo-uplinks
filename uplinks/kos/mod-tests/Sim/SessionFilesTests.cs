using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>
    /// What a predicted run can write: nothing of it reaches the player's
    /// Archive folder, another run, or the player's own CPUs.
    /// </summary>
    [Collection(GonogoKosUplink.Tests.Headless.KosArchiveCollection.Name)]
    public sealed class SessionFilesTests : IDisposable
    {
        readonly string archive = Directory.CreateTempSubdirectory("kos-session-files").FullName;

        public SessionFilesTests()
        {
            HeadlessKos.Start();
            Directory.CreateDirectory(Path.Combine(archive, "lib"));
            File.WriteAllText(Path.Combine(archive, "seed.txt"), "seeded\n");
            File.WriteAllText(Path.Combine(archive, "doomed.txt"), "kept\n");
            File.WriteAllText(Path.Combine(archive, "lib", "twice.ks"), "function twice { parameter x. return x * 2. }\nprint \"twice \" + twice(21).\n");
        }

        public void Dispose() => Directory.Delete(archive, recursive: true);

        KosSession Open(string boot) => new(new[]
        {
            new CpuSetup
            {
                Tag = "flight",
                Boot = "boot/a.ks",
                Capacity = 100_000,
                Files = new Dictionary<string, string> { ["boot/a.ks"] = boot + "\nprint \"done\".\nwait until false.\n" },
            },
        }, archive);

        /* Every print of the script up to its "done", or its error. */
        static List<string> Run(KosSession session)
        {
            var said = new List<string>();
            for (var tick = 0; tick < 400; tick++)
            {
                var events = session.Review(new[] { new CraftState { T = tick * 0.02, Stage = 2, Status = "FLYING" } }, new CraftCommand(), 0.01, 0.5).Events;
                var error = events.FirstOrDefault(e => e.Kind == "error");
                Assert.True(error == null, error?.Text);
                said.AddRange(events.Where(e => e.Kind == "print").Select(e => e.Text));
                if (said.Contains("done"))
                {
                    said.Remove("done");
                    return said;
                }
            }
            throw new InvalidOperationException("no done in 400 ticks: " + string.Join(" | ", said));
        }

        /* Every file and folder under the Archive, with each file's bytes. */
        Dictionary<string, string> OnDisk() => Directory.EnumerateFileSystemEntries(archive, "*", SearchOption.AllDirectories)
            .ToDictionary(
                p => Path.GetRelativePath(archive, p),
                p => Directory.Exists(p) ? "<folder>" : Convert.ToBase64String(File.ReadAllBytes(p)));

        const string WritesEverywhere =
            "log \"line\" to \"0:/new.log\".\n" +
            "log \"more\" to \"0:/seed.txt\".\n" +
            "writejson(list(1, 2), \"0:/data/state.json\").\n" +
            "create(\"0:/made.txt\"):write(\"x\").\n" +
            "createdir(\"0:/folder\").\n" +
            "deletepath(\"0:/doomed.txt\").\n" +
            "copypath(\"0:/lib/twice.ks\", \"0:/lib/copy.ks\").\n" +
            "movepath(\"0:/lib/twice.ks\", \"0:/moved.ks\").\n" +
            "open(\"0:/seed.txt\"):clear().\n";

        [Fact]
        public void A_script_that_writes_to_the_Archive_leaves_the_players_folder_as_it_was()
        {
            var before = OnDisk();

            Run(Open(WritesEverywhere));

            Assert.Equal(before, OnDisk());
        }

        [Fact]
        public void A_script_reads_the_players_files_and_reads_back_what_it_wrote_itself()
        {
            var said = Run(Open(
                "print open(\"0:/seed.txt\"):readall:string:trim.\n" +
                "runpath(\"0:/lib/twice.ks\").\n" +
                "print exists(\"0:/doomed.txt\") + \" \" + exists(\"0:/nothing.txt\").\n" +
                WritesEverywhere +
                "print open(\"0:/new.log\"):readall:string:trim.\n" +
                "print readjson(\"0:/data/state.json\"):length.\n" +
                "print open(\"0:/made.txt\"):readall:string.\n" +
                "print exists(\"0:/folder\") + \" \" + exists(\"0:/doomed.txt\") + \" \" + exists(\"0:/lib/twice.ks\").\n" +
                "print open(\"0:/seed.txt\"):size.\n" +
                "runpath(\"0:/moved.ks\").\n" +
                "runpath(\"0:/lib/copy\").\n" +
                "cd(\"0:/lib\"). print open(\"copy.ks\"):name.\n" +
                "print volume(0):name + \" \" + volume(0):files:keys:join(\",\").\n"));

            Assert.Equal(new[]
            {
                "seeded", "twice 42", "True False",
                "line", "2", "x", "True False False", "0", "twice 42", "twice 42", "copy.ks",
                "Archive data,folder,lib,made.txt,moved.ks,new.log,seed.txt",
            }, said);
        }

        [Fact]
        public void A_second_run_sees_nothing_the_first_wrote_to_the_Archive()
        {
            const string script =
                "print exists(\"0:/new.log\") + \" \" + exists(\"0:/doomed.txt\").\n" +
                "log \"line\" to \"0:/seed.txt\".\n" +
                "print open(\"0:/seed.txt\"):readall:string:length.\n";

            var first = Run(Open(script + WritesEverywhere));
            var second = Run(Open(script + WritesEverywhere));

            Assert.Equal(new[] { "False True", "12" }, first);
            Assert.Equal(first, second);
        }

        [Fact]
        public void Two_runs_open_at_once_do_not_see_each_others_Archive_writes()
        {
            var one = Open("log \"one\" to \"0:/both.txt\". wait 1. print open(\"0:/both.txt\"):readall:string:trim.");
            var two = Open("log \"two\" to \"0:/both.txt\". wait 1. print open(\"0:/both.txt\"):readall:string:trim.");
            var said = new List<string>[] { new(), new() };
            for (var tick = 0; tick < 100; tick++)
            {
                var state = new[] { new CraftState { T = tick * 0.02, Stage = 2, Status = "FLYING" } };
                said[0].AddRange(one.Review(state, new CraftCommand(), 0.01, 0.5).Events.Where(e => e.Kind is "print" or "error").Select(e => e.Text));
                said[1].AddRange(two.Review(state, new CraftCommand(), 0.01, 0.5).Events.Where(e => e.Kind is "print" or "error").Select(e => e.Text));
            }

            Assert.Equal(new[] { "one", "done" }, said[0]);
            Assert.Equal(new[] { "two", "done" }, said[1]);
        }

        [Fact]
        public void Two_runs_do_not_see_each_others_writes_to_the_CPUs_own_drive()
        {
            const string script = "print exists(\"1:/mine.txt\"). log \"x\" to \"1:/mine.txt\". print open(\"1:/mine.txt\"):readall:string:length.";

            Assert.Equal(new[] { "False", "2" }, Run(Open(script)));
            Assert.Equal(new[] { "False", "2" }, Run(Open(script)));
        }

        [PacksCompiledFilesFact]
        public void A_file_compiled_to_the_Archive_stays_in_the_run_that_compiled_it()
        {
            var before = OnDisk();
            const string script = "print exists(\"0:/lib/twice.ksm\"). compile \"0:/lib/twice.ks\" to \"0:/lib/twice.ksm\". runpath(\"0:/lib/twice.ksm\").";

            Assert.Equal(new[] { "False", "twice 42" }, Run(Open(script)));
            Assert.Equal(new[] { "False", "twice 42" }, Run(Open(script)));
            Assert.Equal(before, OnDisk());
        }

        [Fact]
        public void A_seeded_generator_draws_the_same_whatever_another_run_does_with_its_name()
        {
            const string draws = "randomseed(\"k\", 4). wait 0.5. print round(random(\"k\"), 12). print round(random(\"k\"), 12).";
            var alone = Run(Open(draws));

            var beside = Open(draws);
            var other = Open("randomseed(\"k\", 99). print random(\"k\"). wait 0.2. print random(\"k\"). randomseed(\"k\", 7).");
            var said = new List<string>();
            for (var tick = 0; tick < 100; tick++)
            {
                var state = new[] { new CraftState { T = tick * 0.02, Stage = 2, Status = "FLYING" } };
                said.AddRange(beside.Review(state, new CraftCommand(), 0.01, 0.5).Events.Where(e => e.Kind is "print" or "error").Select(e => e.Text));
                other.Review(state, new CraftCommand(), 0.01, 0.5);
            }

            Assert.Equal(2, alone.Count);
            Assert.NotEqual(alone[0], alone[1]);
            Assert.Equal(alone.Append("done"), said);
        }

        [Fact]
        public void A_run_leaves_the_generators_of_the_players_own_CPUs_alone()
        {
            kOS.Safe.Utilities.KOSMath.StartRandomFromSeed("players", 11);
            var expected = new Random(11).NextDouble();

            Run(Open("randomseed(\"players\", 5). print random(\"players\"). print random()."));

            Assert.Equal(expected, kOS.Safe.Utilities.KOSMath.GetRandom("players"));
        }
    }
}
