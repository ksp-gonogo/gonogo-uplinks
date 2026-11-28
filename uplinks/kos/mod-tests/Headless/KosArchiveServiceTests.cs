// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Gonogo.KosUplink;
using kOS.Safe.Persistence;
using Xunit;

namespace GonogoKosUplink.Tests.Headless
{
    /// <summary>
    /// The <c>kos.archive.*</c> commands against a real kOS <see cref="Archive"/>
    /// on a temp folder, with no CPU: what each answers, the revision each save
    /// keeps, and an edit made outside Gonogo kept as a revision of its own.
    /// </summary>
    [Collection(KosArchiveCollection.Name)]
    public sealed class KosArchiveServiceTests : IDisposable
    {
        private readonly string _root;
        private readonly string _folder;
        private readonly KosArchiveService _service;
        private double? _ut = 1000;
        private long _ms = 1700000000000;

        public KosArchiveServiceTests()
        {
            _root = Path.Combine(Path.GetTempPath(), "gonogo-kos-archive-" + Guid.NewGuid().ToString("N"));
            _folder = Path.Combine(_root, "Script");
            _service = new KosArchiveService(
                new Archive(_folder),
                _folder,
                new KosRevisionStore(Path.Combine(_root, "revisions")),
                () => _ut,
                () => _ms);
        }

        public void Dispose() => Directory.Delete(_root, true);

        private string Hash(string text) => KosFileRules.Hash(Encoding.UTF8.GetBytes(text));

        [Fact]
        public void Write_KeepsARevisionWithTheGameTimeAndTheScreen()
        {
            var outcome = _service.Write("lib/a.ks", "print 1.\n", null, "Guidance");

            Assert.Null(outcome.Refusal);
            Assert.Equal("write", outcome.Fields!["op"]);
            Assert.Equal(1, outcome.Fields["rev"]);
            Assert.Equal(1000.0, outcome.Fields["ut"]);
            Assert.Equal("Guidance", outcome.Fields["by"]);
            Assert.Equal(_ms, outcome.Fields["at"]);
            Assert.False(outcome.Fields.ContainsKey("volume"));
            var change = Assert.Single(outcome.Changes);
            Assert.Equal("write", change.Op);
            Assert.Equal(1, change.Rev);
            Assert.Equal("Guidance", change.By);
            Assert.Equal("print 1.\n", File.ReadAllText(Path.Combine(_folder, "lib", "a.ks")));
        }

        [Fact]
        public void SecondSave_IsTheNextRevision_AndAStaleHashIsRefused()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            _ut = 1060;
            var second = _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Flight Director");
            var stale = _service.Write("a.ks", "print 3.\n", Hash("print 1.\n"), "Guidance");

            Assert.Equal(2, second.Fields!["rev"]);
            Assert.Equal(1060.0, second.Fields["ut"]);
            Assert.Equal(KosErrorCodes.FileChanged, stale.Refusal!.ErrorCode);
            Assert.Empty(stale.Changes);
            Assert.Equal("print 2.\n", File.ReadAllText(Path.Combine(_folder, "a.ks")));
        }

        [Fact]
        public void Read_AnswersTheNewestRevision_AndAnOlderOneByNumber()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Flight Director");

            var now = _service.Read("a.ks", null);
            var old = _service.Read("a.ks", 1);
            var gone = _service.Read("a.ks", 9);

            Assert.Equal("print 2.\n", now.Fields!["text"]);
            Assert.Equal(2, now.Fields["rev"]);
            Assert.Equal(Hash("print 2.\n"), now.Fields["hash"]);
            Assert.Empty(now.Changes);
            Assert.Equal("print 1.\n", old.Fields!["text"]);
            Assert.Equal(1, old.Fields["rev"]);
            Assert.Equal("Guidance", old.Fields["by"]);
            Assert.Equal(KosErrorCodes.RevisionNotFound, gone.Refusal!.ErrorCode);
        }

        [Fact]
        public void AnEditOutsideGonogo_IsKeptAsARevisionWithNoName_BeforeTheRead()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            File.WriteAllText(Path.Combine(_folder, "a.ks"), "print 1.\nprint \"from a text editor\".\n");
            _ut = 1200;

            var read = _service.Read("a.ks", null);

            Assert.Equal(2, read.Fields!["rev"]);
            Assert.Null(read.Fields["by"]);
            Assert.Equal(1200.0, read.Fields["ut"]);
            var change = Assert.Single(read.Changes);
            Assert.Equal(2, change.Rev);
            Assert.Null(change.By);
            Assert.Equal("print 1.\n", _service.Read("a.ks", 1).Fields!["text"]);
        }

        [Fact]
        public void ASaveOverAnOutsideEdit_IsRefused_ButTheOutsideTextIsKept()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            File.WriteAllText(Path.Combine(_folder, "a.ks"), "print \"outside\".\n");

            var save = _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Guidance");

            Assert.Equal(KosErrorCodes.FileChanged, save.Refusal!.ErrorCode);
            var change = Assert.Single(save.Changes);
            Assert.Null(change.By);
            Assert.Equal("print \"outside\".\n", _service.Read("a.ks", change.Rev).Fields!["text"]);
        }

        [Fact]
        public void Files_WalksEveryFolder_WithTheNewestRevision()
        {
            _service.Mkdir("lib/ascent", "Guidance");
            _service.Write("lib/ascent/turn.ks", "print 1.\n", null, "Guidance");
            _service.Write("launch.ks", "print 0.\n", null, "Guidance");
            File.WriteAllText(Path.Combine(_folder, "boot.ks"), "print \"boot\".\n");
            File.WriteAllText(Path.Combine(_folder, "my notes.txt"), "x");

            var outcome = _service.Files();

            var files = (List<Dictionary<string, object?>>)outcome.Fields!["files"]!;
            string Row(Dictionary<string, object?> f) => $"{f["path"]}|{f["isDir"]}|{f["size"]}|{f["rev"]}|{(f["hash"] == null ? "" : "h")}";
            Assert.Equal(
                new[]
                {
                    "boot.ks|False|14|1|h",
                    "launch.ks|False|9|1|h",
                    "lib|True|||",
                    "lib/ascent|True|||",
                    "lib/ascent/turn.ks|False|9|1|h",
                    "my notes.txt|False|1||",
                },
                files.Select(Row));
            var outside = Assert.Single(outcome.Changes);
            Assert.Equal("boot.ks", outside.Path);
            Assert.Null(outside.By);
            Assert.Equal(
                typeof(KosArchiveEntry).GetProperties().Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name.Substring(1)).OrderBy(n => n),
                files[0].Keys.OrderBy(n => n));
        }

        [Fact]
        public void Files_DoesNotRereadAFileWhoseSizeAndTimeAreUnchanged()
        {
            var disk = Path.Combine(_folder, "flightlog.txt");
            var then = DateTime.UtcNow.AddMinutes(-5);
            Directory.CreateDirectory(_folder);
            File.WriteAllText(disk, "alt 100\n");
            File.SetLastWriteTimeUtc(disk, then);
            Assert.Single(_service.Files().Changes);

            File.WriteAllText(disk, "alt 200\n");
            File.SetLastWriteTimeUtc(disk, then);
            Assert.Empty(_service.Files().Changes);

            File.SetLastWriteTimeUtc(disk, then.AddSeconds(10));
            var change = Assert.Single(_service.Files().Changes);
            Assert.Equal(2, change.Rev);
        }

        [Fact]
        public void Files_LeavesAFileStillBeingWrittenAlone_UntilItHoldsStill()
        {
            var disk = Path.Combine(_folder, "flightlog.txt");
            var start = DateTime.UtcNow.AddMinutes(-5);
            Directory.CreateDirectory(_folder);
            void Append(int seconds)
            {
                File.AppendAllText(disk, $"alt {seconds}\n");
                File.SetLastWriteTimeUtc(disk, start.AddSeconds(seconds));
            }

            Append(0);
            Assert.Single(_service.Files().Changes);
            Append(1);
            Append(2);
            Assert.Empty(_service.Files().Changes);
            Append(3);
            Append(4);
            Assert.Empty(_service.Files().Changes);

            var settled = Assert.Single(_service.Files().Changes);
            Assert.Equal(2, settled.Rev);
            Assert.Equal(File.ReadAllText(disk), _service.Read("flightlog.txt", settled.Rev).Fields!["text"]);
            Assert.Empty(_service.Files().Changes);
        }

        [Fact]
        public void Files_DoesNotSettleAHeldFileThatWasModifiedAMomentAgo()
        {
            var disk = Path.Combine(_folder, "flightlog.txt");
            Directory.CreateDirectory(_folder);
            File.WriteAllText(disk, "alt 1\n");
            Assert.Single(_service.Files().Changes);
            File.AppendAllText(disk, "alt 2\n");
            Assert.Empty(_service.Files().Changes);

            Assert.Empty(_service.Files().Changes);

            File.SetLastWriteTimeUtc(disk, DateTime.UtcNow.AddMinutes(-1));
            Assert.Empty(_service.Files().Changes);
            Assert.Single(_service.Files().Changes);
        }

        [Fact]
        public void Files_KeepsNoRevisionOfAFileTooLargeToOpen()
        {
            Directory.CreateDirectory(_folder);
            File.WriteAllText(Path.Combine(_folder, "big.txt"), new string('x', KosFileRules.MaxFileBytes + 1));

            var outcome = _service.Files();

            Assert.Empty(outcome.Changes);
            var row = Assert.Single((List<Dictionary<string, object?>>)outcome.Fields!["files"]!);
            Assert.Null(row["rev"]);
            Assert.Null(row["hash"]);
        }

        [Fact]
        public void Rename_MovesTheFileAndItsRevisions()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Guidance");

            var outcome = _service.Rename("a.ks", "lib/b.ks", Hash("print 2.\n"), "Flight Director");

            Assert.Null(outcome.Refusal);
            var change = Assert.Single(outcome.Changes);
            Assert.Equal("rename", change.Op);
            Assert.Equal("lib/b.ks", change.NewPath);
            Assert.Equal("Flight Director", change.By);
            Assert.Equal(2, _service.Read("lib/b.ks", null).Fields!["rev"]);
            Assert.Equal("print 1.\n", _service.Read("lib/b.ks", 1).Fields!["text"]);
        }

        [Fact]
        public void Delete_KeepsTheRevisions()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");

            var outcome = _service.Delete("a.ks", Hash("print 1.\n"), "Guidance");

            Assert.Null(outcome.Refusal);
            Assert.Equal("delete", Assert.Single(outcome.Changes).Op);
            Assert.False(File.Exists(Path.Combine(_folder, "a.ks")));
            Assert.Equal("print 1.\n", _service.Read("a.ks", 1).Fields!["text"]);
        }

        [Fact]
        public void Mkdir_RefusesANameThatLooksLikeAFile_AndAFileInTheWay()
        {
            _service.Write("lib.txt", "x", null, "Guidance");

            Assert.Equal(KosErrorCodes.BadPath, _service.Mkdir("lib.ks", "Guidance").Refusal!.ErrorCode);
            Assert.Equal(KosErrorCodes.BadPath, _service.Mkdir("../out", "Guidance").Refusal!.ErrorCode);
            var made = _service.Mkdir("a/b", "Guidance");
            Assert.Null(made.Refusal);
            Assert.True(Directory.Exists(Path.Combine(_folder, "a", "b")));
            Assert.Empty(_service.Mkdir("a/b", "Guidance").Changes);
        }

        [Fact]
        public void Revisions_ListsNewestFirst_AsJson()
        {
            _service.Write("a.ks", "print 1.\n", null, "Guidance");
            _ut = null;
            _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Flight \"FD\"");

            var json = (string)_service.Revisions("a.ks").Fields!["revisions"]!;

            Assert.StartsWith("[{\"rev\":2,", json);
            Assert.Contains("\"ut\":null,\"by\":\"Flight \\\"FD\\\"\"", json);
            Assert.Contains("\"rev\":1,", json);
            Assert.Contains("\"ut\":1000,\"by\":\"Guidance\"", json);
        }

        [Fact]
        public void AScreenWithNoName_IsNeverTakenForAnOutsideEdit()
        {
            var outcome = _service.Write("a.ks", "print 1.\n", null, "  ");

            Assert.Equal("Unnamed screen", outcome.Fields!["by"]);
        }

        [Fact]
        public void ABadPath_IsRefusedBeforeTheArchiveIsTouched()
        {
            Assert.Equal(KosErrorCodes.BadPath, _service.Write("../x.ks", "x", null, "Guidance").Refusal!.ErrorCode);
            Assert.Equal(KosErrorCodes.BadPath, _service.Read("/x.ks", null).Refusal!.ErrorCode);
            Assert.False(Directory.Exists(Path.Combine(_root, "revisions")));
        }

        [Fact]
        public void Outside_FindsAFileChangedOnDisk_KeepsIt_AndOffersTheEarlierRevisions()
        {
            var one = _service.Write("a.ks", "print 1.\n", null, "Guidance");
            _service.Write("a.ks", "print 2.\n", Hash("print 1.\n"), "Guidance");

            Assert.Null(_service.Outside("a.ks", Hash("print 2.\n")));

            File.WriteAllText(Path.Combine(_folder, "a.ks"), "print 2.\nprint 3.\n");
            var edit = _service.Outside("a.ks", Hash("print 2.\n"))!;

            Assert.Equal("print 2.\nprint 3.\n", edit.Text);
            Assert.Equal(3, edit.Rev);
            Assert.Null(Assert.Single(edit.Changes).By);
            Assert.Equal(new[] { 2, 1 }, edit.Bases.Select(b => b.Rev));
            Assert.Equal("print 2.\n", edit.Bases[0].Text);
        }

        [Fact]
        public void RevisionAt_NamesTheRevisionNewestWhenTheRunStarted_AndOneSavedSince()
        {
            _ms = 1000;
            _service.Write("lib/s.ks", "a", null, "Guidance");
            _ms = 2000;
            _service.Write("lib/s.ks", "b", Hash("a"), "Guidance");
            _ms = 3000;
            _service.Write("lib/s.ks", "c", Hash("b"), "Guidance");

            Assert.Equal((2, 3), _service.RevisionAt("lib/s.ks", 2500));
            Assert.Equal((3, (int?)null), _service.RevisionAt("lib/s.ks", 3500));
            Assert.Equal(((int?)null, (int?)null), _service.RevisionAt("missing.ks", 3500));
        }

        [Fact]
        public void RevisionAt_AnOutsideEditMadeBeforeTheRunButKeptAfterIt_IsTheRevisionThatRan()
        {
            var start = DateTimeOffset.UtcNow.AddMinutes(-10).ToUnixTimeMilliseconds();
            _ms = start;
            _service.Write("lib/s.ks", "print 1.\n", null, "Guidance");
            var disk = Path.Combine(_folder, "lib", "s.ks");
            File.WriteAllText(disk, "print 2.\n");
            File.SetLastWriteTimeUtc(disk, DateTimeOffset.FromUnixTimeMilliseconds(start + 1000).UtcDateTime);

            _ms = start + 5000;
            var at = _service.RevisionAt("lib/s.ks", start + 2000);

            Assert.Equal((2, (int?)null), at);
        }
    }
}

