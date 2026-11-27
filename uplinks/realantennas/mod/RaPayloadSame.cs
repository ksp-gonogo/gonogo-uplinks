using System.Collections;
using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>Whether two wire payloads built of dictionaries, lists, strings, numbers and booleans say the same, so an unchanged one is not published again.</summary>
    public static class RaPayloadSame
    {
        public static bool Equal(object? a, object? b)
        {
            if (ReferenceEquals(a, b))
            {
                return true;
            }

            if (a == null || b == null)
            {
                return false;
            }

            if (a is IDictionary<string, object?> da && b is IDictionary<string, object?> db)
            {
                if (da.Count != db.Count)
                {
                    return false;
                }

                foreach (var pair in da)
                {
                    if (!db.TryGetValue(pair.Key, out var other) || !Equal(pair.Value, other))
                    {
                        return false;
                    }
                }

                return true;
            }

            if (a is IList la && b is IList lb)
            {
                if (la.Count != lb.Count)
                {
                    return false;
                }

                for (var i = 0; i < la.Count; i++)
                {
                    if (!Equal(la[i], lb[i]))
                    {
                        return false;
                    }
                }

                return true;
            }

            return a.Equals(b);
        }
    }
}
