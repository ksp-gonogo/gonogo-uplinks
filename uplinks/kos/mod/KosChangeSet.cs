// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Applies a CodeMirror <c>ChangeSet</c> in its JSON form to a text, the one
    /// operation the shared-document authority needs. Each screen's editor does
    /// every rebase itself, as <c>@codemirror/collab</c> intends, so the mod
    /// never maps one change through another.
    ///
    /// <para>The JSON is an array of sections in document order. A number keeps
    /// that many characters. An array is a replacement: its first element is how
    /// many characters it removes, and any further elements are the inserted
    /// lines, joined with <c>\n</c>. Lengths count UTF-16 code units, as a C#
    /// string does.</para>
    /// </summary>
    public static class KosChangeSet
    {
        /// <summary>
        /// The text after the change, or null when the JSON is malformed or its
        /// length does not match <paramref name="text"/>, so a change made
        /// against another version can never be applied.
        /// </summary>
        public static string? Apply(string text, string json)
        {
            var sections = KosJson.Parse(json) as List<object?>;
            if (sections == null)
            {
                return null;
            }
            var sb = new StringBuilder(text.Length);
            var pos = 0;
            foreach (var section in sections)
            {
                if (section is double keep)
                {
                    var n = (int)keep;
                    if (n < 0 || n != keep || pos + n > text.Length)
                    {
                        return null;
                    }
                    sb.Append(text, pos, n);
                    pos += n;
                }
                else if (section is List<object?> replace && replace.Count > 0 && replace[0] is double del)
                {
                    var n = (int)del;
                    if (n < 0 || n != del || pos + n > text.Length)
                    {
                        return null;
                    }
                    pos += n;
                    for (var i = 1; i < replace.Count; i++)
                    {
                        if (!(replace[i] is string line))
                        {
                            return null;
                        }
                        if (i > 1)
                        {
                            sb.Append('\n');
                        }
                        sb.Append(line);
                    }
                }
                else
                {
                    return null;
                }
            }
            return pos == text.Length ? sb.ToString() : null;
        }
    }

    /// <summary>
    /// A small JSON reader for the payloads the shared-document commands carry:
    /// objects become <c>Dictionary&lt;string, object?&gt;</c>, arrays
    /// <c>List&lt;object?&gt;</c>, numbers <c>double</c>. Null on malformed input.
    /// </summary>
    public static class KosJson
    {
        public static object? Parse(string json)
        {
            var i = 0;
            try
            {
                var value = Value(json, ref i);
                Skip(json, ref i);
                return i == json.Length ? value : null;
            }
            catch (FormatException)
            {
                return null;
            }
            catch (ArgumentOutOfRangeException)
            {
                return null;
            }
            catch (IndexOutOfRangeException)
            {
                return null;
            }
        }

        private static object? Value(string s, ref int i)
        {
            Skip(s, ref i);
            switch (s[i])
            {
                case '[':
                    {
                        i++;
                        var list = new List<object?>();
                        Skip(s, ref i);
                        if (s[i] == ']')
                        {
                            i++;
                            return list;
                        }
                        while (true)
                        {
                            list.Add(Value(s, ref i));
                            Skip(s, ref i);
                            if (s[i] == ',')
                            {
                                i++;
                                continue;
                            }
                            if (s[i] == ']')
                            {
                                i++;
                                return list;
                            }
                            throw new FormatException();
                        }
                    }
                case '{':
                    {
                        i++;
                        var map = new Dictionary<string, object?>(StringComparer.Ordinal);
                        Skip(s, ref i);
                        if (s[i] == '}')
                        {
                            i++;
                            return map;
                        }
                        while (true)
                        {
                            Skip(s, ref i);
                            if (s[i] != '"')
                            {
                                throw new FormatException();
                            }
                            var key = Str(s, ref i);
                            Skip(s, ref i);
                            if (s[i] != ':')
                            {
                                throw new FormatException();
                            }
                            i++;
                            map[key] = Value(s, ref i);
                            Skip(s, ref i);
                            if (s[i] == ',')
                            {
                                i++;
                                continue;
                            }
                            if (s[i] == '}')
                            {
                                i++;
                                return map;
                            }
                            throw new FormatException();
                        }
                    }
                case '"':
                    return Str(s, ref i);
                case 't':
                    Expect(s, ref i, "true");
                    return true;
                case 'f':
                    Expect(s, ref i, "false");
                    return false;
                case 'n':
                    Expect(s, ref i, "null");
                    return null;
                default:
                    {
                        var start = i;
                        while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0)
                        {
                            i++;
                        }
                        if (i == start)
                        {
                            throw new FormatException();
                        }
                        return double.Parse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture);
                    }
            }
        }

        private static string Str(string s, ref int i)
        {
            i++;
            var sb = new StringBuilder();
            while (s[i] != '"')
            {
                var c = s[i++];
                if (c != '\\')
                {
                    sb.Append(c);
                    continue;
                }
                var e = s[i++];
                switch (e)
                {
                    case '"': sb.Append('"'); break;
                    case '\\': sb.Append('\\'); break;
                    case '/': sb.Append('/'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'u':
                        sb.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                        i += 4;
                        break;
                    default:
                        throw new FormatException();
                }
            }
            i++;
            return sb.ToString();
        }

        private static void Expect(string s, ref int i, string word)
        {
            if (string.CompareOrdinal(s, i, word, 0, word.Length) != 0)
            {
                throw new FormatException();
            }
            i += word.Length;
        }

        private static void Skip(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i]))
            {
                i++;
            }
        }
    }
}
