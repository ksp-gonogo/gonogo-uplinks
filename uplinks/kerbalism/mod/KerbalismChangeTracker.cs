using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Tells whether any of a set of subjects ended up with a different figure than it began with,
    /// whatever it did on the way. Kerbalism changes a subject's collected science in many small
    /// steps each tick, often adding an amount and taking it off again, so a count of the steps
    /// moves every tick while the figures do not. A subject is noted with its figure from before its
    /// first step since the last <see cref="Settle"/>, and settled by comparing that figure with what
    /// it holds now. No KSP access.
    /// </summary>
    internal sealed class ChangeTracker
    {
        private readonly Dictionary<object, double> _before =
            new Dictionary<object, double>(ReferenceComparer.Instance);

        private readonly object _gate = new object();

        /// <summary>Notes that <paramref name="subject"/> is about to change from <paramref name="figure"/>. Only the first note since the last settle counts.</summary>
        public void Touch(object subject, double figure)
        {
            lock (_gate)
            {
                if (!_before.ContainsKey(subject)) _before[subject] = figure;
            }
        }

        /// <summary>Lets go of every noted subject without reading it, for when the game that held them is gone.</summary>
        public void Forget()
        {
            lock (_gate) _before.Clear();
        }

        /// <summary>
        /// True if any noted subject now holds a figure other than the one noted, or one that cannot be
        /// read; forgets them all either way.
        /// </summary>
        public bool Settle(Func<object, double> read)
        {
            lock (_gate)
            {
                var changed = false;
                foreach (var pair in _before)
                {
                    var now = read(pair.Key);
                    if (double.IsNaN(now) || double.IsNaN(pair.Value) || now != pair.Value) changed = true;
                }
                _before.Clear();
                return changed;
            }
        }

        private sealed class ReferenceComparer : IEqualityComparer<object>
        {
            public static readonly ReferenceComparer Instance = new ReferenceComparer();

            public new bool Equals(object? x, object? y) => ReferenceEquals(x, y);

            public int GetHashCode(object obj) => RuntimeHelpers.GetHashCode(obj);
        }
    }
}
