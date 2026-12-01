using System;
using System.Collections.Generic;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// The shared part state a voxelisation on a separate instance writes onto
    /// FAR's own part modules, kept so it can be put back without asking FAR to
    /// voxelise its own instance again. A second voxelisation of an unchanged
    /// craft is not repeatable, because FAR's threads decide which part owns a
    /// shared voxel by timing, so the restore writes the values back instead.
    /// </summary>
    internal sealed class AeroStateRestore
    {
        private readonly List<Action> _writes = new List<Action>();
        private readonly List<Func<bool>> _shields = new List<Func<bool>>();

        /// <summary>Records a value and how to write it back.</summary>
        public void Remember(Func<object?> get, Action<object?> set)
        {
            var value = get();
            _writes.Add(() => set(value));
        }

        /// <summary>
        /// Records a part's shield flag. The write returns true when it had to
        /// move the flag, which FAR does through <c>SetShielded</c> because that
        /// also reworks the module's force fields.
        /// </summary>
        public void RememberShield(Func<bool> putBack) => _shields.Add(putBack);

        public int Count => _writes.Count + _shields.Count;

        /// <summary>
        /// Puts everything back, in the order that holds: shields first, because
        /// <c>SetShielded</c> rewrites force fields the value writes then restore,
        /// and wing groups last, because they cache the exposure factors the
        /// value writes restore.
        /// </summary>
        public Result Run(Action invalidateWingGroups)
        {
            var moved = 0;
            foreach (var shield in _shields)
            {
                if (shield())
                {
                    moved++;
                }
            }

            var failed = 0;
            foreach (var write in _writes)
            {
                try
                {
                    write();
                }
                catch (Exception)
                {
                    failed++;
                }
            }

            invalidateWingGroups();
            return new Result(failed, moved);
        }

        public readonly struct Result
        {
            public Result(int failedWrites, int shieldsMoved)
            {
                FailedWrites = failedWrites;
                ShieldsMoved = shieldsMoved;
            }

            public int FailedWrites { get; }
            public int ShieldsMoved { get; }
        }
    }
}
