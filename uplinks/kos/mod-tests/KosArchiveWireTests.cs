// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// The Archive and shared-text payloads are flattened to dictionaries before
    /// they are published, so these hold each dictionary to every field of the
    /// contract type a client reads it as.
    /// </summary>
    public class KosArchiveWireTests
    {
        private static string[] FieldsOf(Type type) =>
            type.GetProperties().Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name.Substring(1)).OrderBy(n => n, StringComparer.Ordinal).ToArray();

        private static string[] KeysOf(IEnumerable<string> keys) => keys.OrderBy(n => n, StringComparer.Ordinal).ToArray();

        [Fact]
        public void TheResult_CarriesEveryFieldOfKosArchiveResult()
        {
            Assert.Equal(FieldsOf(typeof(KosArchiveResult)), KeysOf(KosArchiveWire.Result("r", null, null).Keys));
        }

        [Fact]
        public void TheChange_CarriesEveryFieldOfKosArchiveChange()
        {
            Assert.Equal(FieldsOf(typeof(KosArchiveChange)), KeysOf(KosArchiveWire.Change(new KosArchiveChange()).Keys));
        }

        [Fact]
        public void EveryDocEvent_IsMadeOfKosDocEventsFields_AndTogetherTheyUseThemAll()
        {
            var events = new List<Dictionary<string, object?>>();
            var docs = new KosDocAuthority(events.Add);
            KosArchiveOutcome File(string _) => KosArchiveOutcome.Answered(new Dictionary<string, object?> { ["text"] = "a", ["hash"] = "h", ["rev"] = 1 });
            docs.Open("r", "a.ks", "c", "Guidance", File);
            docs.Push("a.ks", "c", "Guidance", 0, new[] { "[1,[0,\"b\"]]" });
            docs.Cursor("a.ks", "c", "Guidance", 1, 1, 1);
            docs.ApplyOutside("a.ks", new KosOutsideEdit("a\nc", "h2", 2, new List<KosArchiveChange>(), new[] { (1, "a") }));
            docs.Save("s", "a.ks", "Guidance", (_, _, _, _) => new KosDocSaved(null, null, 3, "h3", 1.0));
            docs.Renamed("a.ks", "b.ks");

            var fields = FieldsOf(typeof(KosDocEvent));
            foreach (var e in events)
            {
                Assert.All(e.Keys, k => Assert.Contains(k, fields));
            }
            Assert.Equal(fields, KeysOf(events.SelectMany(e => e.Keys).Distinct()));
            Assert.Equal(new[] { "outside", "presence", "renamed", "saved", "snapshot", "updates" }, KeysOf(events.Select(e => (string)e["kind"]!).Distinct()));
        }
    }
}
