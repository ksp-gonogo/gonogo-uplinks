// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using kOS.Safe.Compilation;
using kOS.Safe.Execution;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Reads where a stopped script was, at each level of the call, off a kOS
    /// CPU. Uses kOS.Safe only, so it runs in the headless tests.
    /// </summary>
    public static class KosTraceReader
    {
        /// <param name="cpu">The CPU kOS stopped, read before it unwinds the program.</param>
        /// <param name="hiddenVolume">The volume of the line this Uplink types to start a run, which is not the operator's script.</param>
        /// <param name="revisionOf">For an Archive path such as <c>lib/x.ks</c>, the revision that ran and any saved since.</param>
        public static List<KosTraceFrame> Read(ICpu cpu, string hiddenVolume, Func<string, (int? Rev, int? SavedDuringRun)> revisionOf)
        {
            var frames = new List<KosTraceFrame>();
            foreach (var ip in cpu.GetCallTrace() ?? new List<int>())
            {
                var opcode = cpu.GetOpcodeAt(ip);
                if (opcode == null || opcode is OpcodeEOF || opcode.SourcePath == null
                    || opcode.SourcePath is InternalPath
                    || Equals(opcode.SourcePath.VolumeId, hiddenVolume) || opcode.SourceLine <= 0)
                {
                    continue;
                }
                var frame = new KosTraceFrame
                {
                    Path = opcode.SourcePath.ToString(),
                    Line = opcode.SourceLine,
                    Column = Math.Max(0, (int)opcode.SourceColumn),
                };
                var archivePath = KosTrace.ArchivePathOf(frame.Path);
                if (archivePath != null)
                {
                    var (rev, during) = revisionOf(archivePath);
                    frame.Rev = rev;
                    frame.SavedDuringRun = during;
                }
                frames.Add(frame);
            }
            return frames;
        }
    }
}
