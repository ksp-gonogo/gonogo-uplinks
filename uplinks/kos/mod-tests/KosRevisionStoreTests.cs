// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.IO;
using System.Linq;
using System.Text;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    public sealed class KosRevisionStoreTests : IDisposable
    {
        private readonly string _root = Path.Combine(Path.GetTempPath(), "gonogo-kos-revs-" + Guid.NewGuid().ToString("N"));

        public void Dispose()
        {
            if (Directory.Exists(_root))
            {
                Directory.Delete(_root, true);
            }
        }

        private static byte[] B(string s) => Encoding.UTF8.GetBytes(s);

        [Fact]
        public void Add_CountsUpFromOne_AndKeepsTimeAndName()
        {
            var store = new KosRevisionStore(_root);

            var first = store.Add("lib/a.ks", B("print 1."), 1234.5, "Guidance", 1700000000000);
            var second = store.Add("lib/a.ks", B("print 2."), null, null, 1700000000001);

            Assert.Equal(1, first.Rev);
            Assert.Equal(2, second.Rev);
            var listed = store.List("lib/a.ks");
            Assert.Equal(new[] { 2, 1 }, listed.Select(r => r.Rev));
            Assert.Equal(1234.5, listed[1].Ut);
            Assert.Equal("Guidance", listed[1].By);
            Assert.Null(listed[0].Ut);
            Assert.Null(listed[0].By);
            Assert.Equal(1700000000001, listed[0].At);
            Assert.Equal("print 1.", Encoding.UTF8.GetString(store.Bytes("lib/a.ks", 1)!));
            Assert.Equal(KosFileRules.Hash(B("print 2.")), store.Newest("lib/a.ks")!.Hash);
        }

        [Fact]
        public void Add_KeepsOnlyTheNewest()
        {
            var store = new KosRevisionStore(_root);
            for (var i = 0; i < KosRevisionStore.Kept + 3; i++)
            {
                store.Add("a.ks", B("print " + i + "."), i, "Guidance", i);
            }

            var listed = store.List("a.ks");
            Assert.Equal(KosRevisionStore.Kept, listed.Count);
            Assert.Equal(KosRevisionStore.Kept + 3, listed[0].Rev);
            Assert.Equal(4, listed.Last().Rev);
            Assert.Null(store.Get("a.ks", 3));
        }

        [Fact]
        public void Move_ToAFreePath_CarriesEveryRevision()
        {
            var store = new KosRevisionStore(_root);
            store.Add("a.ks", B("one"), 1, "Guidance", 1);
            store.Add("a.ks", B("two"), 2, "Guidance", 2);

            store.Move("a.ks", "lib/b.ks");

            Assert.Empty(store.List("a.ks"));
            Assert.Equal(new[] { 2, 1 }, store.List("lib/b.ks").Select(r => r.Rev));
        }

        [Fact]
        public void Move_OntoAPathWithHistory_AppendsAfterIt()
        {
            var store = new KosRevisionStore(_root);
            store.Add("b.ks", B("old b"), 1, "Guidance", 1);
            store.Add("a.ks", B("a one"), 2, "Flight", 2);
            store.Add("a.ks", B("a two"), 3, "Flight", 3);

            store.Move("a.ks", "b.ks");

            var listed = store.List("b.ks");
            Assert.Equal(new[] { 3, 2, 1 }, listed.Select(r => r.Rev));
            Assert.Equal("a two", Encoding.UTF8.GetString(store.Bytes("b.ks", 3)!));
            Assert.Equal("Flight", listed[0].By);
        }

        [Fact]
        public void ANameWithAnEqualsSign_RoundTrips()
        {
            var store = new KosRevisionStore(_root);
            store.Add("a.ks", B("x"), null, "Ops = Guidance", 1);

            Assert.Equal("Ops = Guidance", store.Newest("a.ks")!.By);
        }
    }
}
