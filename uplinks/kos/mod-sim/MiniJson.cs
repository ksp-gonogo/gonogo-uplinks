using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// JSON for the simulation's requests and answers: objects read as
    /// dictionaries, arrays as lists, numbers as doubles. The simulation
    /// references kOS.Safe alone, so it carries its own.
    /// </summary>
    static class MiniJson
    {
        /// <summary>
        /// A value left unread where it stands in a request: found by walking
        /// past it, and read only when asked for.
        /// </summary>
        public sealed class Unread
        {
            readonly string text;
            readonly int from;

            public Unread(string text, int from)
            {
                this.text = text;
                this.from = from;
            }

            public object? Read()
            {
                var i = from;
                if (text[i] != '{')
                {
                    return Value(text, ref i, null);
                }
                /* The states of one request have the same fields, so each is given room for as many as the last had. */
                var o = Object(text, ref i, null, fields);
                fields = o.Count;
                return o;
            }
        }

        [ThreadStatic] static int fields;
        [ThreadStatic] static string?[]? names;

        /*
         * The name of a field, between the quote at `i` and the next. The same
         * few names come in every state, so a name already read on this thread
         * is found again by its characters and no new string is made for it.
         */
        static string Name(string s, ref int i)
        {
            var end = i + 1;
            var hash = 17;
            while (end < s.Length && s[end] != '"' && s[end] != '\\')
            {
                hash = hash * 31 + s[end++];
            }
            var length = end - i - 1;
            if (end >= s.Length || s[end] != '"' || length > 40)
            {
                return String(s, ref i);
            }
            var pool = names ??= new string?[512];
            var slot = hash & 511;
            var known = pool[slot];
            if (known == null || known.Length != length || string.CompareOrdinal(known, 0, s, i + 1, length) != 0)
            {
                pool[slot] = known = s.Substring(i + 1, length);
            }
            i = end + 1;
            return known;
        }

        static readonly double[] Tens =
        {
            1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
        };

        /*
         * A number written with no exponent and at most fifteen digits, which
         * is one whole number over a power of ten, both held exactly, so their
         * quotient is the nearest double to what was written. False for every
         * other number, and for a zero, whose sign the text may carry.
         */
        static bool Short(string s, int from, int to, out double value)
        {
            value = 0;
            var i = from;
            var negative = s[i] == '-';
            if (negative)
            {
                i++;
            }
            long digits = 0;
            var count = 0;
            var after = -1;
            for (; i < to; i++)
            {
                var c = s[i];
                if (c == '.' && after < 0)
                {
                    after = 0;
                    continue;
                }
                if (c < '0' || c > '9' || ++count > 15)
                {
                    return false;
                }
                digits = digits * 10 + (c - '0');
                if (after >= 0)
                {
                    after++;
                }
            }
            if (count == 0 || digits == 0 || after == 0)
            {
                return false;
            }
            value = after > 0 ? digits / Tens[after] : digits;
            if (negative)
            {
                value = -value;
            }
            return true;
        }

        /// <summary>
        /// Reads <paramref name="text"/>. With <paramref name="later"/>, the
        /// items of every array under a field of that name are left as
        /// <see cref="Unread"/>, each read when it is asked for.
        /// </summary>
        public static object? Parse(string text, string? later = null)
        {
            var i = 0;
            var value = Value(text, ref i, later);
            Space(text, ref i);
            if (i != text.Length)
            {
                throw new FormatException($"unexpected text at {i}");
            }
            return value;
        }

        static void Space(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i]))
            {
                i++;
            }
        }

        static object? Value(string s, ref int i, string? later)
        {
            Space(s, ref i);
            if (i >= s.Length)
            {
                throw new FormatException("unexpected end");
            }
            switch (s[i])
            {
                case '{':
                    return Object(s, ref i, later);
                case '[':
                    return Array(s, ref i, later);
                case '"':
                    return String(s, ref i);
                case 't':
                    i += 4;
                    return true;
                case 'f':
                    i += 5;
                    return false;
                case 'n':
                    i += 4;
                    return null;
                default:
                    var start = i;
                    while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0)
                    {
                        i++;
                    }
                    return Short(s, start, i, out var number) ? number : double.Parse(s.Substring(start, i - start), CultureInfo.InvariantCulture);
            }
        }

        static Dictionary<string, object?> Object(string s, ref int i, string? later, int room = 0)
        {
            var o = new Dictionary<string, object?>(room);
            i++;
            Space(s, ref i);
            if (s[i] == '}')
            {
                i++;
                return o;
            }
            while (true)
            {
                Space(s, ref i);
                var key = Name(s, ref i);
                Space(s, ref i);
                i++;
                Space(s, ref i);
                o[key] = later != null && key == later && s[i] == '[' ? Later(s, ref i) : Value(s, ref i, later);
                Space(s, ref i);
                if (s[i++] == '}')
                {
                    return o;
                }
            }
        }

        static List<object?> Array(string s, ref int i, string? later)
        {
            var a = new List<object?>();
            i++;
            Space(s, ref i);
            if (s[i] == ']')
            {
                i++;
                return a;
            }
            while (true)
            {
                a.Add(Value(s, ref i, later));
                Space(s, ref i);
                if (s[i++] == ']')
                {
                    return a;
                }
            }
        }

        /* An array whose items are walked past and left unread. */
        static List<object?> Later(string s, ref int i)
        {
            var a = new List<object?>();
            i++;
            Space(s, ref i);
            if (s[i] == ']')
            {
                i++;
                return a;
            }
            while (true)
            {
                Space(s, ref i);
                a.Add(new Unread(s, i));
                Skip(s, ref i);
                Space(s, ref i);
                if (s[i++] == ']')
                {
                    return a;
                }
            }
        }

        /* Moves past one value without reading it. */
        static void Skip(string s, ref int i)
        {
            var depth = 0;
            do
            {
                var c = s[i++];
                if (c == '"')
                {
                    while (s[i] != '"')
                    {
                        i += s[i] == '\\' ? 2 : 1;
                    }
                    i++;
                }
                else if (c == '{' || c == '[')
                {
                    depth++;
                }
                else if (c == '}' || c == ']')
                {
                    depth--;
                }
                else if (depth == 0)
                {
                    while (i < s.Length && s[i] != ',' && s[i] != ']' && s[i] != '}' && !char.IsWhiteSpace(s[i]))
                    {
                        i++;
                    }
                }
            }
            while (depth > 0);
        }

        static string String(string s, ref int i)
        {
            /* Most strings have no escape in them and are a piece of the text as it stands. */
            var end = i + 1;
            while (s[end] != '"' && s[end] != '\\')
            {
                end++;
            }
            if (s[end] == '"')
            {
                var whole = s.Substring(i + 1, end - i - 1);
                i = end + 1;
                return whole;
            }
            var b = new StringBuilder();
            i++;
            while (s[i] != '"')
            {
                var c = s[i++];
                if (c != '\\')
                {
                    b.Append(c);
                    continue;
                }
                var e = s[i++];
                switch (e)
                {
                    case 'n': b.Append('\n'); break;
                    case 't': b.Append('\t'); break;
                    case 'r': b.Append('\r'); break;
                    case 'b': b.Append('\b'); break;
                    case 'f': b.Append('\f'); break;
                    case 'u':
                        b.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber));
                        i += 4;
                        break;
                    default: b.Append(e); break;
                }
            }
            i++;
            return b.ToString();
        }

        public static string Write(object? value)
        {
            var b = new StringBuilder();
            Write(b, value);
            return b.ToString();
        }

        static void Write(StringBuilder b, object? value)
        {
            switch (value)
            {
                case null:
                    b.Append("null");
                    break;
                case bool x:
                    b.Append(x ? "true" : "false");
                    break;
                case string x:
                    Quote(b, x);
                    break;
                case double x:
                    b.Append(double.IsNaN(x) || double.IsInfinity(x) ? "null" : x.ToString("R", CultureInfo.InvariantCulture));
                    break;
                case int x:
                    b.Append(x.ToString(CultureInfo.InvariantCulture));
                    break;
                case IDictionary<string, object?> o:
                    b.Append('{');
                    var first = true;
                    foreach (var kv in o)
                    {
                        if (!first)
                        {
                            b.Append(',');
                        }
                        first = false;
                        Quote(b, kv.Key);
                        b.Append(':');
                        Write(b, kv.Value);
                    }
                    b.Append('}');
                    break;
                case System.Collections.IEnumerable a:
                    b.Append('[');
                    var head = true;
                    foreach (var x in a)
                    {
                        if (!head)
                        {
                            b.Append(',');
                        }
                        head = false;
                        Write(b, x);
                    }
                    b.Append(']');
                    break;
                default:
                    Quote(b, Convert.ToString(value, CultureInfo.InvariantCulture) ?? "");
                    break;
            }
        }

        static void Quote(StringBuilder b, string s)
        {
            b.Append('"');
            foreach (var c in s)
            {
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < ' ')
                        {
                            b.Append("\\u").Append(((int)c).ToString("x4"));
                        }
                        else
                        {
                            b.Append(c);
                        }
                        break;
                }
            }
            b.Append('"');
        }
    }
}
