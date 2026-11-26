using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>What a batch flown by the native private copy leaves allocated, run against a stand-in library.</summary>
    public class PrincipiaBatchRecoveryTests
    {
        [Theory]
        [InlineData(false, "\"ok\": true")]
        [InlineData(true, "\"caught\": true")]
        public void ABatchLeavesNothingOfItsOwnAllocated(bool fatal, string answer)
        {
            if (!OperatingSystem.IsLinux())
            {
                return; // The native half is built and run on Linux only.
            }
            var directory = Directory.CreateTempSubdirectory("batch-recovery-").FullName;
            try
            {
                var program = Extract("batch_recovery", directory);
                var library = Extract("libprincipia_stub.so", directory);
                File.SetUnixFileMode(program, UnixFileMode.UserRead | UnixFileMode.UserExecute);
                var start = new ProcessStartInfo(program) { RedirectStandardOutput = true, RedirectStandardError = true };
                start.ArgumentList.Add(library);
                start.ArgumentList.Add(directory);
                if (fatal)
                {
                    start.Environment["STUB_FATAL"] = "1";
                }

                using var run = Process.Start(start)!;
                var errors = run.StandardError.ReadToEndAsync();
                var reply = run.StandardOutput.ReadToEnd();
                Assert.True(run.WaitForExit(30_000), "the batch did not finish");

                Assert.Contains(answer, reply);
                Assert.True(run.ExitCode == 0, errors.Result);
            }
            finally
            {
                Directory.Delete(directory, true);
            }
        }

        private static string Extract(string resource, string directory)
        {
            var path = Path.Combine(directory, resource);
            using var from = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource)!;
            using var to = File.Create(path);
            from.CopyTo(to);
            return path;
        }
    }
}
