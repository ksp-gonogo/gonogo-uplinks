using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public sealed class KerbalismSubjectCacheTests
    {
        private static List<string> Rows(params string[] rows) => new List<string>(rows);

        [Fact]
        public void An_unchanged_plan_reads_nothing_again()
        {
            var cache = new SubjectCache<string, List<string>>();
            var scope = new object();
            var first = cache.Get("goo", 7, scope, () => Rows("a"));
            var again = cache.Get("goo", 7, scope, () => Rows("b"));
            Assert.Same(first, again);
            Assert.Equal(1, cache.Reads);
        }

        [Fact]
        public void A_change_of_version_reads_again_and_keeps_the_new_reading()
        {
            var cache = new SubjectCache<string, List<string>>();
            var scope = new object();
            cache.Get("goo", 7, scope, () => Rows("a"));
            var moved = cache.Get("goo", 8, scope, () => Rows("b"));
            Assert.Equal("b", Assert.Single(moved!));
            cache.Get("goo", 8, scope, () => Rows("c"));
            Assert.Equal(2, cache.Reads);
        }

        [Fact]
        public void Each_key_is_kept_apart()
        {
            var cache = new SubjectCache<string, List<string>>();
            var scope = new object();
            cache.Get("goo", 1, scope, () => Rows("a"));
            cache.Get("report", 1, scope, () => Rows("b"));
            cache.Get("goo", 1, scope, () => Rows("x"));
            cache.Get("report", 1, scope, () => Rows("y"));
            Assert.Equal(2, cache.Reads);
        }

        [Fact]
        public void A_new_scope_empties_it()
        {
            var cache = new SubjectCache<string, List<string>>();
            cache.Get("goo", 1, new object(), () => Rows("a"));
            cache.Get("goo", 1, new object(), () => Rows("a"));
            Assert.Equal(2, cache.Reads);
        }

        [Fact]
        public void A_reading_that_failed_is_tried_again()
        {
            var cache = new SubjectCache<string, List<string>>();
            var scope = new object();
            Assert.Null(cache.Get("goo", 1, scope, () => null));
            Assert.Null(cache.Get("goo", 1, scope, () => null));
            Assert.Equal(2, cache.Reads);
            Assert.NotNull(cache.Get("goo", 1, scope, () => Rows("a")));
            cache.Get("goo", 1, scope, () => Rows("b"));
            Assert.Equal(3, cache.Reads);
        }
    }
}
