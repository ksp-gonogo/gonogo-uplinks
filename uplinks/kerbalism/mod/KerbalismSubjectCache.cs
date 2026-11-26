using System;
using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Keeps what was read of a Kerbalism science subject until the subject's state is said to have
    /// changed, so a plan whose subjects have not changed reads none of them again. A reading is
    /// kept under the version it was made at and used again only at that version; one that failed
    /// (null) is never kept, so it is tried again. A scope that has changed, such as a game that was
    /// loaded since, empties it. Main thread only. No KSP access.
    /// </summary>
    internal sealed class SubjectCache<TKey, TValue> where TKey : notnull where TValue : class
    {
        private readonly Dictionary<TKey, (int Version, TValue Value)> _entries =
            new Dictionary<TKey, (int, TValue)>();

        private object? _scope;

        /// <summary>How many readings have been made, which a test counts.</summary>
        public int Reads { get; private set; }

        /// <summary>
        /// The reading for <paramref name="key"/> at <paramref name="version"/>: the kept one where there
        /// is one at that version in this scope, else a new one from <paramref name="read"/>.
        /// </summary>
        public TValue? Get(TKey key, int version, object? scope, Func<TValue?> read)
        {
            if (!ReferenceEquals(scope, _scope))
            {
                _entries.Clear();
                _scope = scope;
            }
            if (_entries.TryGetValue(key, out var kept) && kept.Version == version)
            {
                return kept.Value;
            }
            Reads++;
            var value = read();
            if (value != null)
            {
                _entries[key] = (version, value);
            }
            else
            {
                _entries.Remove(key);
            }
            return value;
        }
    }
}
