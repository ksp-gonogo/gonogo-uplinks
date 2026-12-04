// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKosUplink.Tests
{
    public class KosChangeSetTests
    {
        [Theory]
        [InlineData("abc", "[3]", "abc")]
        [InlineData("abc", "[1,[1,\"X\"],1]", "aXc")]
        [InlineData("abc", "[3,[0,\"\",\"d\"]]", "abc\nd")]
        [InlineData("a\nb", "[[2],1]", "b")]
        [InlineData("", "[[0,\"PARAMETER x.\"]]", "PARAMETER x.")]
        [InlineData("café", "[4,[0,\"!\"]]", "café!")]
        public void Apply_FollowsCodeMirrorsJson(string text, string json, string expected)
        {
            Assert.Equal(expected, KosChangeSet.Apply(text, json));
        }

        [Theory]
        [InlineData("abc", "[2]")]
        [InlineData("abc", "[4]")]
        [InlineData("abc", "[[5]]")]
        [InlineData("abc", "{\"x\":1}")]
        [InlineData("abc", "[3,[0,1]]")]
        [InlineData("abc", "not json")]
        public void Apply_RefusesAChangeMadeAgainstAnotherText(string text, string json)
        {
            Assert.Null(KosChangeSet.Apply(text, json));
        }
    }

    public class KosDocAuthorityTests
    {
        private readonly List<Dictionary<string, object?>> _events = new List<Dictionary<string, object?>>();
        private readonly KosDocAuthority _docs;
        private long _now = 1_000_000;
        private readonly HashSet<string> _here = new HashSet<string>(StringComparer.Ordinal);
        private readonly List<(string Path, string Text, string? Hash, string By)> _writes = new List<(string, string, string?, string)>();

        public KosDocAuthorityTests()
        {
            _docs = new KosDocAuthority(_events.Add, () => _now, clientId => _here.Contains(clientId));
        }

        private static KosArchiveOutcome File(string text, string hash = "h1", int rev = 1) =>
            KosArchiveOutcome.Answered(new Dictionary<string, object?> { ["text"] = text, ["hash"] = hash, ["rev"] = rev });

        private KosDocSaved Write(string path, string text, string? hash, string by)
        {
            _writes.Add((path, text, hash, by));
            return new KosDocSaved(null, null, 2, "h2", 1234);
        }

        private Dictionary<string, object?> Last(string kind) => _events.Last(e => (string)e["kind"]! == kind);

        [Fact]
        public void Open_AnswersASnapshotFromTheArchive_ThenPresence()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("PARAMETER x."));

            var snapshot = Last("snapshot");
            Assert.Equal("r1", snapshot["requestId"]);
            Assert.Equal("PARAMETER x.", snapshot["text"]);
            Assert.Equal(0, snapshot["version"]);
            Assert.Equal(1, snapshot["rev"]);
            var peers = (List<Dictionary<string, object?>>)Last("presence")["peers"]!;
            Assert.Equal("Guidance", Assert.Single(peers)["name"]);
        }

        [Fact]
        public void ASecondScreen_GetsTheLiveText_NotTheArchives()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"d\"]]" });

            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("never read"));

            var snapshot = Last("snapshot");
            Assert.Equal("abcd", snapshot["text"]);
            Assert.Equal(1, snapshot["version"]);
            Assert.Equal(new[] { "Guidance" }, (string[])snapshot["editedBy"]!);
        }

        [Fact]
        public void AFileNotThereYet_OpensEmpty()
        {
            var result = _docs.Open("r1", "new.ks", "c1", "Guidance", _ => KosArchiveOutcome.Refused(CommandResult.Fail(KosErrorCodes.FileNotFound)));

            Assert.True(result.Success);
            Assert.Equal("", Last("snapshot")["text"]);
            Assert.Null(Last("snapshot")["rev"]);
        }

        [Fact]
        public void Push_AtTheCurrentVersion_IsAppliedAndSentToEveryScreen()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            var result = _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[1,[1,\"X\"],1]", "[3,[0,\"!\"]]" });

            Assert.True(result.Success);
            Assert.Equal("aXc!", _docs.TextOf("a.ks"));
            var updates = Last("updates");
            Assert.Equal(0, updates["version"]);
            Assert.Equal("c1", updates["clientId"]);
            Assert.Equal(2, ((string[])updates["changes"]!).Length);
        }

        [Fact]
        public void Push_ThatBringsTheTextBackToTheSavedText_ClearsWhoEditedAndMarksItSaved()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"d\"]]" });
            Assert.Equal(new[] { "Guidance" }, (string[])Last("updates")["editedBy"]!);

            _docs.Push("a.ks", "c1", "Guidance", 1, new[] { "[3,[1]]" });

            var updates = Last("updates");
            Assert.Equal("abc", _docs.TextOf("a.ks"));
            Assert.Empty((string[])updates["editedBy"]!);
            Assert.Equal(2, updates["savedVersion"]);
        }

        [Fact]
        public void Push_ThatLeavesTheTextDifferentFromTheSavedText_KeepsTheEditorsAndTheSavedVersion()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"d\"]]" });

            var updates = Last("updates");
            Assert.Equal(new[] { "Guidance" }, (string[])updates["editedBy"]!);
            Assert.Equal(0, updates["savedVersion"]);
        }

        [Fact]
        public void Push_AgainstAnOlderVersion_IsRefusedAndChangesNothing()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"1\"]]" });
            var before = _events.Count;

            var result = _docs.Push("a.ks", "c2", "Flight Director", 0, new[] { "[3,[0,\"2\"]]" });

            Assert.Equal(KosErrorCodes.DocBehind, result.ErrorCode);
            Assert.Equal("abc1", _docs.TextOf("a.ks"));
            Assert.Equal(before, _events.Count);
        }

        [Fact]
        public void Push_WithAChangeThatDoesNotFit_AppliesNoneOfIt()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            var result = _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"1\"]]", "[3]" });

            Assert.Equal(KosErrorCodes.BadChange, result.ErrorCode);
            Assert.Equal("abc", _docs.TextOf("a.ks"));
        }

        [Fact]
        public void Save_WritesTheSharedTextOverTheHashItWasOpenedWith_AndTellsEveryScreen()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc", "h1"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });

            _docs.Save("s1", "a.ks", "Guidance", Write);

            var write = Assert.Single(_writes);
            Assert.Equal("abc!", write.Text);
            Assert.Equal("h1", write.Hash);
            var saved = Last("saved");
            Assert.Equal(2, saved["rev"]);
            Assert.Equal(1, saved["version"]);
            Assert.Equal(1234.0, saved["ut"]);

            _docs.Push("a.ks", "c1", "Guidance", 1, new[] { "[4,[0,\"?\"]]" });
            _docs.Save("s2", "a.ks", "Guidance", Write);
            Assert.Equal("h2", _writes[1].Hash);
        }

        [Fact]
        public void Save_RefusedByTheArchive_LeavesTheTextUnsaved()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });

            var result = _docs.Save("s1", "a.ks", "Guidance", (_, _, _, _) =>
                new KosDocSaved(CommandResult.Fail(KosErrorCodes.FileChanged), null, 0, "", null));

            Assert.Equal(KosErrorCodes.FileChanged, result.ErrorCode);
            Assert.DoesNotContain(_events, e => (string)e["kind"]! == "saved");
            _docs.Close("a.ks", "c1");
            Assert.True(_docs.IsOpen("a.ks"));
        }

        [Fact]
        public void Close_KeepsUnsavedText_AndDropsASavedOne()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });

            _docs.Close("a.ks", "c1");
            Assert.True(_docs.IsOpen("a.ks"));

            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("never read"));
            Assert.Equal("abc!", Last("snapshot")["text"]);
            _docs.Save("s1", "a.ks", "Flight Director", Write);
            _docs.Close("a.ks", "c2");
            Assert.False(_docs.IsOpen("a.ks"));
        }

        [Fact]
        public void Cursor_IsSentWithTheScreensName()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            _docs.Cursor("a.ks", "c1", "Guidance", 0, 2, 1);

            var peer = Assert.Single((List<Dictionary<string, object?>>)Last("presence")["peers"]!);
            Assert.Equal(2, peer["head"]);
            Assert.Equal(1, peer["anchor"]);
            Assert.Equal("Guidance", peer["name"]);
        }

        [Fact]
        public void Cursor_FromARenamedScreen_ShowsItsNewName()
        {
            _docs.Open("r1", "a.ks", "c1", "Station ABCD", _ => File("abc"));

            _docs.Cursor("a.ks", "c1", "Flight Director", 0, 0, 0);

            Assert.Equal(new[] { "Flight Director" }, Names(Last("presence")));
        }

        [Fact]
        public void Renamed_CarriesTheOpenTextToTheNewPath()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            _docs.Renamed("a.ks", "lib/b.ks");

            Assert.False(_docs.IsOpen("a.ks"));
            Assert.Equal("abc", _docs.TextOf("lib/b.ks"));
            Assert.Equal("lib/b.ks", Last("renamed")["newPath"]);
        }

        private static KosOutsideEdit Outside(string text, string hash, int rev, params (int Rev, string Text)[] bases) =>
            new KosOutsideEdit(text, hash, rev, new List<KosArchiveChange>(), bases);

        [Fact]
        public void AnOutsideEdit_WithNothingTyped_BecomesTheText_AndNothingIsUnsaved()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("one\ntwo", "h1", 1));

            _docs.ApplyOutside("a.ks", Outside("one\ntwo\nthree", "h2", 2, (1, "one\ntwo")));

            Assert.Equal("one\ntwo\nthree", _docs.TextOf("a.ks"));
            var updates = Last("updates");
            Assert.Equal(KosDocAuthority.OutsideClient, updates["clientId"]);
            Assert.Null(updates["by"]);
            var outside = Last("outside");
            Assert.Equal(2, outside["rev"]);
            Assert.Equal(1, outside["baseRev"]);
            Assert.Equal(outside["version"], outside["savedVersion"]);
            Assert.Equal("h2", _docs.BaseHashOf("a.ks"));
        }

        [Fact]
        public void AnOutsideEdit_IsMergedWithTyping_AndTheNextSaveWritesBoth()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("one\ntwo\nthree", "h1", 1));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { KosLineMerge.ChangeJson("one\ntwo\nthree", "ONE\ntwo\nthree") });

            _docs.ApplyOutside("a.ks", Outside("one\ntwo\nthree\nfour", "h2", 2, (1, "one\ntwo\nthree")));
            _docs.Save("s1", "a.ks", "Guidance", Write);

            Assert.Equal("ONE\ntwo\nthree\nfour", _writes.Single().Text);
            Assert.Equal("h2", _writes.Single().Hash);
            var regions = (List<Dictionary<string, object?>>)Last("outside")["regions"]!;
            var region = Assert.Single(regions);
            Assert.Equal(false, region["clash"]);
        }

        [Fact]
        public void AnOutsideEdit_StartedFromAnOlderRevision_IsMergedFromThatOne()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("a\nb\nc\nd", "h3", 3));

            _docs.ApplyOutside("a.ks", Outside("a\nb\nX\nd", "h4", 4, (3, "a\nb\nc\nd"), (2, "a\nb\nc"), (1, "a")));

            Assert.Equal(3, Last("outside")["baseRev"]);
            Assert.Equal("a\nb\nX\nd", _docs.TextOf("a.ks"));
        }

        [Fact]
        public void TheOutsideBase_IsTheRevisionClosestToWhatWasSaved()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("a\nb\nc\nd\ne", "h3", 3));

            _docs.ApplyOutside("a.ks", Outside("a\nb\nc!", "h4", 4, (3, "a\nb\nc\nd\ne"), (2, "a\nb\nc")));

            Assert.Equal(2, Last("outside")["baseRev"]);
        }

        [Fact]
        public void AnOutsideCreate_OfAFileOpenAsNewAndTyped_KeepsBothTexts()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => KosArchiveOutcome.Refused(CommandResult.Fail(KosErrorCodes.FileNotFound)));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { KosLineMerge.ChangeJson("", "typed here") });

            _docs.ApplyOutside("a.ks", Outside("made outside", "h1", 1));

            Assert.Contains("typed here", _docs.TextOf("a.ks"));
            Assert.Contains("made outside", _docs.TextOf("a.ks"));
            var outside = Last("outside");
            Assert.Null(outside["baseRev"]);
            Assert.NotEqual(outside["version"], outside["savedVersion"]);
        }

        [Fact]
        public void AnOutsideCreate_NeverTakesARevisionKeptBeforeTheFileWasGone_AsItsBase()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => KosArchiveOutcome.Refused(CommandResult.Fail(KosErrorCodes.FileNotFound)));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { KosLineMerge.ChangeJson("", "typed here") });

            _docs.ApplyOutside("a.ks", Outside("typed", "h3", 3, (2, "typed here")));

            Assert.Contains("typed here", _docs.TextOf("a.ks"));
            Assert.Null(Last("outside")["baseRev"]);
        }

        [Fact]
        public void Deleted_WithUnsavedTyping_KeepsItForTheScreensOpen_AndTheNextSaveMakesTheFileAgain()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });

            _docs.Deleted("a.ks");
            _docs.Save("s1", "a.ks", "Guidance", Write);

            var write = Assert.Single(_writes);
            Assert.Equal("abc!", write.Text);
            Assert.Null(write.Hash);
        }

        [Fact]
        public void Deleted_WithNothingUnsaved_CanStillBeSavedByAScreenThatHasItOpen()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));

            _docs.Deleted("a.ks");

            Assert.Equal("abc", _docs.TextOf("a.ks"));
            Assert.Null(_docs.BaseHashOf("a.ks"));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void ADeletedFilesText_IsDroppedWhenTheLastScreenLeaves(bool typed)
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            if (typed)
            {
                _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });
            }

            _docs.Deleted("a.ks");
            _docs.Close("a.ks", "c1");
            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("new file", "h9", 9));

            Assert.Equal("new file", _docs.TextOf("a.ks"));
        }

        [Fact]
        public void Deleted_WithNoScreenInTheText_DropsItAtOnce()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });
            _docs.Close("a.ks", "c1");

            _docs.Deleted("a.ks");

            Assert.False(_docs.IsOpen("a.ks"));
        }

        [Fact]
        public void ASaveAfterADelete_MakesTheTextKeptAgainWhenTheScreenLeavesUnsaved()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Deleted("a.ks");
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });
            _docs.Save("s1", "a.ks", "Guidance", Write);
            _docs.Push("a.ks", "c1", "Guidance", 1, new[] { "[4,[0,\"?\"]]" });

            _docs.Close("a.ks", "c1");

            Assert.True(_docs.IsOpen("a.ks"));
        }

        private static List<string> Names(Dictionary<string, object?> presence) =>
            ((List<Dictionary<string, object?>>)presence["peers"]!).Select(p => (string)p["name"]!).ToList();

        [Fact]
        public void AScreenNotHeardFrom_IsTakenOut_AndTheOthersAreTold()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });

            _now += KosDocAuthority.PeerTimeoutMs - 1000;
            _docs.Cursor("a.ks", "c2", "Flight Director", 1, 0, 0);
            _now += 2000;
            _docs.ExpireQuietPeers();

            Assert.Equal(new[] { "Flight Director" }, Names(Last("presence")));
            Assert.True(_docs.IsOpen("a.ks"));
        }

        [Fact]
        public void AScreenThatLetsGoOfItsTopic_IsTakenOutAtTheNextCheck_WithNoCloseAndNoWait()
        {
            _here.Add("c1");
            _here.Add("c2");
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("abc"));
            _docs.ExpireQuietPeers();

            _here.Remove("c1");
            _now += 1000;
            _docs.ExpireQuietPeers();

            Assert.Equal(new[] { "Flight Director" }, Names(Last("presence")));
        }

        [Fact]
        public void AScreenNotYetSeenHoldingItsTopic_IsLeftToTheTimeout()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Open("r2", "a.ks", "c2", "Flight Director", _ => File("abc"));
            var before = _events.Count;

            _now += 1000;
            _docs.ExpireQuietPeers();

            Assert.Equal(before, _events.Count);
        }

        [Fact]
        public void AQuietScreenThatSpeaksAgain_IsPutBack()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Push("a.ks", "c1", "Guidance", 0, new[] { "[3,[0,\"!\"]]" });
            _now += KosDocAuthority.PeerTimeoutMs + 1;
            _docs.ExpireQuietPeers();
            Assert.Empty(Names(Last("presence")));

            Assert.True(_docs.Cursor("a.ks", "c1", "Guidance", 0, 1, 1).Success);

            Assert.Equal(new[] { "Guidance" }, Names(Last("presence")));
        }

        [Fact]
        public void ATextNobodyIsInAndNothingUnsaved_IsDropped_SoAQuietScreenMustOpenItAgain()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _now += KosDocAuthority.PeerTimeoutMs + 1;
            _docs.ExpireQuietPeers();

            Assert.False(_docs.IsOpen("a.ks"));
            Assert.Equal(KosErrorCodes.DocNotOpen, _docs.Cursor("a.ks", "c1", "Guidance", 0, 1, 1).ErrorCode);
        }

        [Fact]
        public void ACursorThatDidNotMove_SendsNoPresence()
        {
            _docs.Open("r1", "a.ks", "c1", "Guidance", _ => File("abc"));
            _docs.Cursor("a.ks", "c1", "Guidance", 0, 2, 2);
            var count = _events.Count;

            _docs.Cursor("a.ks", "c1", "Guidance", 0, 2, 2);

            Assert.Equal(count, _events.Count);
        }
    }
}
