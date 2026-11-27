using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public sealed class KerbalismChangeTrackerTests
    {
        private static double Read(Dictionary<object, double> figures, object subject) => figures[subject];

        [Fact]
        public void Steps_that_end_where_they_began_are_no_change()
        {
            var a = new object();
            var figures = new Dictionary<object, double> { [a] = 4.0 };
            var tracker = new ChangeTracker();
            tracker.Touch(a, 4.0);
            figures[a] = 4.5; // added
            tracker.Touch(a, 4.5); // a second step does not move the figure noted first
            figures[a] = 4.0; // and taken off again
            Assert.False(tracker.Settle(s => Read(figures, s)));
        }

        [Fact]
        public void A_subject_that_ends_elsewhere_is_a_change_and_is_then_forgotten()
        {
            var a = new object();
            var figures = new Dictionary<object, double> { [a] = 4.0 };
            var tracker = new ChangeTracker();
            tracker.Touch(a, 4.0);
            figures[a] = 5.0;
            Assert.True(tracker.Settle(s => Read(figures, s)));
            Assert.False(tracker.Settle(s => Read(figures, s)));
        }

        [Fact]
        public void One_unchanged_subject_does_not_hide_a_changed_one()
        {
            var a = new object();
            var b = new object();
            var figures = new Dictionary<object, double> { [a] = 1.0, [b] = 2.0 };
            var tracker = new ChangeTracker();
            tracker.Touch(a, 1.0);
            tracker.Touch(b, 2.0);
            figures[b] = 2.25;
            Assert.True(tracker.Settle(s => Read(figures, s)));
        }

        [Fact]
        public void A_figure_that_cannot_be_read_counts_as_a_change()
        {
            var a = new object();
            var tracker = new ChangeTracker();
            tracker.Touch(a, 1.0);
            Assert.True(tracker.Settle(_ => double.NaN));
            tracker.Touch(a, double.NaN);
            Assert.True(tracker.Settle(_ => 1.0));
        }

        [Fact]
        public void Forgetting_lets_go_of_every_noted_subject_unread()
        {
            var tracker = new ChangeTracker();
            tracker.Touch(new object(), 1.0);

            tracker.Forget();

            var read = 0;
            Assert.False(tracker.Settle(_ => { read++; return 2.0; }));
            Assert.Equal(0, read);
        }

        [Fact]
        public void Nothing_touched_is_no_change()
        {
            Assert.False(new ChangeTracker().Settle(_ => 0.0));
        }
    }
}
