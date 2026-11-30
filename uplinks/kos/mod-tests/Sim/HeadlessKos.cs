using System;
using System.Collections.Generic;
using kOS.Safe;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>
    /// Starts kOS.Safe in the test process as kOS does at game start: its config,
    /// its logger, its walk of kOS.Safe's own builtins and its instruction tables. In the game the
    /// player's kOS has done this before any session opens, and a session never
    /// does it itself.
    /// </summary>
    static class HeadlessKos
    {
        static readonly object Gate = new();
        static bool started;

        public static void Start()
        {
            lock (Gate)
            {
                if (started)
                {
                    return;
                }
                started = true;
                SafeHouse.Logger = new QuietLogger();
                if (SafeHouse.Config == null)
                {
                    SafeHouse.Init(new TestConfig(), new VersionInfo(1, 6, 0, 1), "https://ksp-kos.github.io/KOS/", false, ".");
                }
                AssemblyWalkAttribute.Walk(new[] { typeof(kOS.Safe.Execution.CPU).Assembly });
                kOS.Safe.Compilation.Opcode.InitMachineCodeData();
                kOS.Safe.Compilation.CompiledObject.InitTypeData();
            }
        }

        sealed class QuietLogger : ILogger
        {
            public void Log(string text) { }
            public void Log(Exception e) { }
            public void SuperVerbose(string s) { }
            public void LogWarning(string s) { }
            public void LogWarningAndScreen(string s) { }
            public void LogException(Exception exception) { }
            public void LogError(string s) { }
        }

        sealed class TestConfig : Structure, IConfig
        {
            public int InstructionsPerUpdate { get; set; } = 200;
            public bool UseCompressedPersistence { get; set; }
            public bool ShowStatistics { get; set; }
            public bool StartOnArchive { get; set; }
            public bool ObeyHideUI { get; set; }
            public bool EnableSafeMode { get; set; } = true;
            public bool VerboseExceptions { get; set; }
            public bool EnableTelnet { get; set; }
            public int TelnetPort { get; set; }
            public bool AudibleExceptions { get; set; }
            public string TelnetIPAddrString { get; set; } = "";
            public bool UseBlizzyToolbarOnly { get; set; }
            public int TerminalFontDefaultSize { get; set; } = 12;
            public string TerminalFontName { get; set; } = "";
            public double TerminalBrightness { get; set; } = 1;
            public int TerminalDefaultWidth { get; set; } = 50;
            public int TerminalDefaultHeight { get; set; } = 36;
            public bool AllowClobberBuiltIns { get; set; }
            public bool SuppressAutopilot { get; set; }
            public DateTime TimeStamp => DateTime.Now;
            public bool DebugEachOpcode { get; set; }
            public void SaveConfig() { }
            public IList<ConfigKey> GetConfigKeys() => new List<ConfigKey>();
        }
    }
}
