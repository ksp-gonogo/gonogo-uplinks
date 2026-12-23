using System;
using System.Threading.Tasks;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroSweepHoldTests
    {
        private static readonly TimeSpan Patience = TimeSpan.FromSeconds(5);

        /// <summary>A simulator that refuses to end a sweep it has already ended.</summary>
        private sealed class OneEndSim
        {
            public int Ends { get; private set; }

            public void EndSweep()
            {
                Ends++;
                if (Ends > 1)
                {
                    throw new InvalidOperationException("no sweep is running");
                }
            }
        }

        /// <summary>A part's shield flag as a build left it, and the restore that puts it back.</summary>
        private sealed class ShieldedPart
        {
            private readonly AeroStateRestore _restore = new AeroStateRestore();

            public ShieldedPart()
            {
                _restore.Remember(() => Shielded, v => Shielded = (bool)v!);
                Shielded = true;
            }

            public bool Shielded { get; private set; }

            public void PutBack() => _restore.Run(() => { });
        }

        [Fact]
        public void A_build_that_fails_after_its_sweep_ended_puts_the_part_state_back()
        {
            var sim = new OneEndSim();
            var part = new ShieldedPart();
            var hold = new AeroSweepHold();
            hold.Take(Task.CompletedTask, sim.EndSweep);
            hold.End();

            Record.Exception(() => hold.Unwind(Patience, () => { }, part.PutBack));

            Assert.False(part.Shielded);
            Assert.Equal(1, sim.Ends);
        }

        [Fact]
        public void A_build_whose_sweep_threw_puts_the_part_state_back()
        {
            var sim = new OneEndSim();
            var part = new ShieldedPart();
            var hold = new AeroSweepHold();
            hold.Take(Task.FromException(new InvalidOperationException("the solve threw")), sim.EndSweep);
            hold.End();

            Record.Exception(() => hold.Unwind(Patience, () => { }, part.PutBack));

            Assert.False(part.Shielded);
        }

        [Fact]
        public void A_sweep_that_cannot_be_ended_still_leaves_the_part_state_put_back()
        {
            var part = new ShieldedPart();
            var hold = new AeroSweepHold();
            hold.Take(Task.CompletedTask, () => throw new InvalidOperationException());

            Record.Exception(() => hold.Unwind(Patience, () => { }, part.PutBack));

            Assert.False(part.Shielded);
        }

        [Fact]
        public void A_cleanup_that_throws_still_leaves_the_part_state_put_back()
        {
            var part = new ShieldedPart();

            Record.Exception(() => new AeroSweepHold().Unwind(Patience, () => throw new InvalidOperationException(), part.PutBack));

            Assert.False(part.Shielded);
        }

        [Fact]
        public void A_build_dropped_during_its_sweep_ends_it_once_before_the_part_state_goes_back()
        {
            var sim = new OneEndSim();
            var hold = new AeroSweepHold();
            hold.Take(Task.CompletedTask, sim.EndSweep);
            var endsAtRestore = -1;

            hold.Unwind(Patience, () => { }, () => endsAtRestore = sim.Ends);

            Assert.Equal(1, endsAtRestore);
            Assert.False(hold.Held);
        }
    }
}
