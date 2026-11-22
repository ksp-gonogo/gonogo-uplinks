using System;
using System.IO;
using Gonogo.MechJebUplink;
using Xunit;

namespace GonogoMechJebUplink.Tests
{
    /// <summary>
    /// The reader of MechJeb's own settings files for the craft in the editor:
    /// the file format, the global-then-craft layering MechJeb loads them in,
    /// and the cache that keeps a settings file from being read every frame.
    /// </summary>
    public class MechJebEditorAscentReaderTests : IDisposable
    {
        private const string Global = @"MechJebModuleAscentSettings
{
	AscentTypeInteger = 0
	AutoPath = True
	AutoTurnPerc = 0.0500000007
	AutoTurnSpdFactor = 18.5
	CorrectiveSteering = False
	LimitQaEnabled = True
	_autostage = True
	TurnShapeExponent
	{
		ValConfig = 0.4
		TextConfig = 0.4
	}
	TurnEndAltitude
	{
		ValConfig = 60000
		TextConfig = 60
	}
	AOALimitFadeoutPressure
	{
		ValConfig = 2500
		TextConfig = 2.5
	}
}
MechJebModuleStagingController
{
	AutostagePostDelay
	{
		ValConfig = 0.5
		TextConfig = 0.5
	}
}
";

        private const string Craft = @"MechJebModuleAscentSettings
{
	AutoPath = False
	CorrectiveSteering = True
	TurnShapeExponent
	{
		ValConfig = 0.6
		TextConfig = 0.6
	}
	TurnStartAltitude
	{
		ValConfig = 1000
		TextConfig = 1
	}
}
";

        private static string Guidance(int type) => type == 0 ? "classic" : "pvg";

        private readonly string _dir = Path.Combine(Path.GetTempPath(), "mechjeb-editor-" + Guid.NewGuid().ToString("N"));

        public void Dispose()
        {
            if (Directory.Exists(_dir)) Directory.Delete(_dir, recursive: true);
        }

        [Fact]
        public void Read_TakesTheGlobalSettings_WhenTheCraftHasNoFileOfItsOwn()
        {
            var read = MechJebEditorAscentReader.Read(Global, null, "2.15.4.0", "", Guidance);

            Assert.Equal("2.15.4.0", read.MechJebVersion);
            Assert.Equal("classic", read.Guidance);
            Assert.True(read.AutoPath);
            Assert.Equal(0.05, read.AutoTurnPercent, 6);
            Assert.Equal(18.5, read.AutoTurnSpeedFactor);
            Assert.Equal(0.4, read.TurnShapeExponent);
            Assert.Equal(60000, read.TurnEndAltitude);
            Assert.Equal(2.5, read.AoaLimitFadeoutPressure);
            Assert.Equal(0.5, read.AutostagePostDelay);
        }

        [Fact]
        public void Read_LaysTheCraftsFileOverTheGlobalOne_KeyByKey()
        {
            var read = MechJebEditorAscentReader.Read(Global, Craft, "2.15.4.0", "Lifter", Guidance);

            Assert.Equal("Lifter", read.CraftName);
            Assert.False(read.AutoPath);
            Assert.True(read.CorrectiveSteering);
            Assert.Equal(0.6, read.TurnShapeExponent);
            Assert.Equal(1000, read.TurnStartAltitude);
            /* Keys the craft's file leaves out come from the global file. */
            Assert.Equal(60000, read.TurnEndAltitude);
            Assert.Equal(18.5, read.AutoTurnSpeedFactor);
        }

        [Fact]
        public void Read_KeepsTheValuesMechJebStartsWith_ForAKeyNeitherFileHolds()
        {
            var read = MechJebEditorAscentReader.Read(null, null, "2.15.4.0", "", Guidance);

            Assert.True(read.AutoPath);
            Assert.Equal(0.4, read.TurnShapeExponent);
            Assert.Equal(60000, read.TurnEndAltitude);
            Assert.Equal(2000, read.LimitQa);
            Assert.Equal(2.5, read.AoaLimitFadeoutPressure);
            Assert.Equal(0.5, read.AutostagePostDelay);
            Assert.True(read.Autostage);
        }

        [Fact]
        public void Read_NamesTheGuidanceTheFileHolds()
        {
            var pvg = Global.Replace("AscentTypeInteger = 0", "AscentTypeInteger = 1");

            Assert.Equal("pvg", MechJebEditorAscentReader.Read(pvg, null, "2.15.4.0", "", Guidance).Guidance);
        }

        [Fact]
        public void TypeFileName_SplitsTheCraftNameAtCharactersAFileNameCannotHold()
        {
            Assert.Equal("mechjeb_settings_type_Kerbal X.cfg", MechJebEditorAscentSource.TypeFileName("Kerbal X"));
            Assert.Equal("mechjeb_settings_type_a_b.cfg", MechJebEditorAscentSource.TypeFileName("a/b"));
        }

        [Fact]
        public void Capture_ReadsTheFiles_AndOnlyAgainWhenOneChanges()
        {
            Directory.CreateDirectory(_dir);
            var globalPath = Path.Combine(_dir, "mechjeb_settings_global.cfg");
            File.WriteAllText(globalPath, Global);
            var source = new MechJebEditorAscentSource(_dir, "2.15.4.0", Guidance);

            Assert.Null(source.Capture(null));
            var first = source.Capture("Lifter");
            Assert.NotNull(first);
            Assert.Equal("", first!.CraftName);
            Assert.Same(first, source.Capture("Lifter"));

            File.WriteAllText(Path.Combine(_dir, MechJebEditorAscentSource.TypeFileName("Lifter")), Craft);
            var second = source.Capture("Lifter");
            Assert.NotSame(first, second);
            Assert.Equal("Lifter", second!.CraftName);
            Assert.False(second.AutoPath);
        }
    }
}
