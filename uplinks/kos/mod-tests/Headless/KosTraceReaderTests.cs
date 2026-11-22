// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Gonogo.KosUplink;
using kOS.Safe.Compilation;
using kOS.Safe.Execution;
using kOS.Safe.Persistence;
using Xunit;

namespace GonogoKosUplink.Tests.Headless
{
    /// <summary>
    /// The error trace read off a kOS CPU: real kOS opcodes and paths, served
    /// by a stand-in for the CPU's call trace.
    /// </summary>
    public class KosTraceReaderTests
    {
        private static Opcode At(object volume, string path, short line, short column)
        {
            var op = new OpcodeNOP
            {
                SourcePath = GlobalPath.FromVolumePath(VolumePath.FromString(path), volume),
                SourceLine = line,
                SourceColumn = column,
            };
            return op;
        }

        [Fact]
        public void EachLevelOfTheCall_InnermostFirst_WithTheArchiveRevision()
        {
            var cpu = FakeCpu.With(
                At(0, "/lib/staging.ks", 5, 7),
                At(1, "/launch.ks", 7, 3),
                At("gonogo", "/run", 1, 1),
                new OpcodeEOF());
            var asked = new List<string>();

            var frames = KosTraceReader.Read(cpu, "gonogo", path =>
            {
                asked.Add(path);
                return (3, 4);
            });

            Assert.Equal(2, frames.Count);
            Assert.Equal("0:/lib/staging.ks", frames[0].Path);
            Assert.Equal(5, frames[0].Line);
            Assert.Equal(7, frames[0].Column);
            Assert.Equal(3, frames[0].Rev);
            Assert.Equal(4, frames[0].SavedDuringRun);
            Assert.Equal("1:/launch.ks", frames[1].Path);
            Assert.Null(frames[1].Rev);
            Assert.Equal(new[] { "lib/staging.ks" }, asked);
        }

        /// <summary>A stand-in for kOS's CPU that answers only the two calls a trace makes.</summary>
        public class FakeCpu : DispatchProxy
        {
            private List<Opcode> _ops = new List<Opcode>();

            public static ICpu With(params Opcode[] ops)
            {
                var cpu = Create<ICpu, FakeCpu>();
                ((FakeCpu)(object)cpu)._ops = ops.ToList();
                return cpu;
            }

            protected override object? Invoke(MethodInfo? method, object?[]? args)
            {
                switch (method?.Name)
                {
                    case "GetCallTrace":
                        return Enumerable.Range(0, _ops.Count).ToList();
                    case "GetOpcodeAt":
                        return _ops[(int)args![0]!];
                    default:
                        throw new NotSupportedException(method?.Name);
                }
            }
        }
    }
}
