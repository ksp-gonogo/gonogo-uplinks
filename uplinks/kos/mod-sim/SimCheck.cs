using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using kOS.Safe;
using kOS.Safe.Compilation;
using kOS.Safe.Compilation.KS;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// A script's text put through the player's own kOS compiler without running
    /// it. kOS stops at the first error it meets, so a check names at most one.
    /// </summary>
    public static class SimCheck
    {
        /* A compile error: "path line:3 col:1 message". */
        static readonly Regex At = new(@"line:(\d+) col:(\d+) ([^\n]*)");
        /* A syntax error: "Syntax: message at line 3", then the line and a caret under the column. */
        static readonly Regex Syntax = new(@"^(?:Syntax: )?(.*?) at line (\d+)(?:\r?\n[^\n]*?)*?\r?\n( *)\^\s*$", RegexOptions.Singleline);

        /// <summary>One problem the compiler found: its 1-based line, its 1-based column when kOS names one, and kOS's message.</summary>
        public sealed class Diagnostic
        {
            public int Line;
            public int? Column;
            public string Message = "";
        }

        /// <summary>The problems kOS's compiler finds in <paramref name="text"/>, compiled as the file at <paramref name="path"/>. Empty when it compiles.</summary>
        public static List<Diagnostic> Diagnose(string text, string path)
        {
            var shared = new SimShared();
            shared.ScriptHandler = new SimScript();
            var functions = new SimFunctionManager(shared);
            functions.Load();
            var options = new CompilerOptions
            {
                LoadProgramsInSameAddressSpace = false,
                FuncManager = functions,
                BindManager = new SimBindingManager(shared),
                AllowClobberBuiltins = SafeHouse.Config?.AllowClobberBuiltIns ?? false,
                IsCalledFromRun = true,
            };
            var found = new List<Diagnostic>();
            try
            {
                shared.ScriptHandler.Compile(new ScriptPath(path, text), 1, text, "program", options);
            }
            catch (Exception e)
            {
                found.Add(Read(e.Message));
            }
            return found;
        }

        static Diagnostic Read(string message)
        {
            var at = At.Match(message);
            if (at.Success)
            {
                return new Diagnostic { Line = int.Parse(at.Groups[1].Value), Column = int.Parse(at.Groups[2].Value), Message = at.Groups[3].Value.Trim() };
            }
            var syntax = Syntax.Match(message);
            if (syntax.Success)
            {
                return new Diagnostic { Line = int.Parse(syntax.Groups[2].Value), Column = syntax.Groups[3].Value.Length + 1, Message = syntax.Groups[1].Value.Trim() };
            }
            return new Diagnostic { Line = 1, Message = message.Trim() };
        }

        /// <summary>The checked text, for kOS to quote a line of in its message.</summary>
        sealed class ScriptPath : InternalPath
        {
            readonly string name;
            readonly string[] lines;
            public ScriptPath(string name, string text)
            {
                this.name = name;
                lines = text.Split('\n');
            }
            public override string Line(int line) => line >= 1 && line <= lines.Length ? lines[line - 1].TrimEnd('\r') : "";
            public override string ToString() => name;
        }
    }
}
