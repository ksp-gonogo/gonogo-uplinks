using System.Collections.Generic;
using Gonogo.KosUplink;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// A loadout change made from the design pane undoes and redoes like a stock edit, in the stock editor and
    /// under KSP Community Fixes' BetterEditorUndoRedo. <see cref="Editor"/> models the two undo stacks as the
    /// game's EditorLogic.RestoreState and that patch's prefix run them.
    /// </summary>
    public class KosEditorUndoTests
    {
        /// <summary>The craft's state as a string, its backups, its undo level, and whether the patch is in.</summary>
        private sealed class Editor
        {
            public string Ship = "";
            public readonly List<string> Backups = new List<string>();
            public int UndoLevel;
            public readonly bool Patched;

            public Editor(string loaded, bool patched)
            {
                Patched = patched;
                Ship = loaded;
                SetBackup();
            }

            /* EditorLogic.SetBackup: drop the redo entries, add the craft as it is now. */
            public void SetBackup()
            {
                if (UndoLevel < Backups.Count) Backups.RemoveRange(UndoLevel, Backups.Count - UndoLevel);
                Backups.Add(Ship);
                UndoLevel = Backups.Count;
            }

            /* EditorLogic.RestoreState, with BetterEditorUndoRedo's prefix first when patched. */
            public void RestoreState(int offset)
            {
                if (Patched && offset < 0 && UndoLevel >= Backups.Count) SetBackup();
                var level = System.Math.Max(1, System.Math.Min(UndoLevel + offset, Backups.Count));
                if (level == UndoLevel) return;
                UndoLevel = level;
                Ship = Backups[UndoLevel - 1];
            }

            /* A stock edit: the stock editor backs up after it, the patch before it. */
            public void StockEdit(string next)
            {
                if (Patched) SetBackup();
                Ship = next;
                if (!Patched) SetBackup();
            }

            /* The loadout command's order, as KosExtension.OnLoadoutPart takes it. */
            public void PaneEdit(string next)
            {
                var before = KosEditorUndo.BacksUpBeforeChange(Patched ? new[] { "SomeOtherPatch", KosEditorUndo.BackupBeforePatch } : new string[0]);
                if (before) SetBackup();
                Ship = next;
                if (!before) SetBackup();
            }
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void APaneChangeUndoesAndRedoes(bool patched)
        {
            var editor = new Editor("loaded", patched);
            editor.StockEdit("part added");
            editor.PaneEdit("boot file set");

            editor.RestoreState(-1);
            Assert.Equal("part added", editor.Ship);
            editor.RestoreState(-1);
            Assert.Equal("loaded", editor.Ship);
            editor.RestoreState(1);
            Assert.Equal("part added", editor.Ship);
            editor.RestoreState(1);
            Assert.Equal("boot file set", editor.Ship);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void AStockEditAfterAPaneChangeUndoesOneStepAtATime(bool patched)
        {
            var editor = new Editor("loaded", patched);
            editor.PaneEdit("boot file set");
            editor.StockEdit("part added");

            editor.RestoreState(-1);
            Assert.Equal("boot file set", editor.Ship);
            editor.RestoreState(-1);
            Assert.Equal("loaded", editor.Ship);
        }

        /*
         * BetterEditorUndoRedo's prefix backs up the craft whenever an undo starts at the newest entry,
         * with no check against that entry, and a redo ends at the newest entry. So after a redo the next
         * undo restores a copy of the craft as it is, and a second undo is the one that takes a step: for a
         * stock edit as much as for a pane change. The pane follows the stock path, so it behaves as a
         * stock edit does here.
         */
        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void UnderThePatchAnUndoAfterARedoToTheNewestEntryNeedsTwoPresses_AsForAStockEdit(bool pane)
        {
            var editor = new Editor("loaded", patched: true);
            if (pane) editor.PaneEdit("changed");
            else editor.StockEdit("changed");

            editor.RestoreState(-1);
            editor.RestoreState(1);
            Assert.Equal("changed", editor.Ship);

            editor.RestoreState(-1);
            Assert.Equal("changed", editor.Ship);
            editor.RestoreState(-1);
            Assert.Equal("loaded", editor.Ship);
        }

        [Fact]
        public void TheStockOrderUnderThePatchUndoesToItself()
        {
            var editor = new Editor("loaded", patched: true);
            editor.Ship = "boot file set";
            editor.SetBackup();

            editor.RestoreState(-1);

            Assert.Equal("boot file set", editor.Ship);
        }

        [Fact]
        public void ThePatchIsKnownByItsTypeName()
        {
            Assert.True(KosEditorUndo.BacksUpBeforeChange(new[] { "BetterEditorUndoRedo" }));
            Assert.False(KosEditorUndo.BacksUpBeforeChange(new[] { "SomeOtherPatch" }));
            Assert.False(KosEditorUndo.BacksUpBeforeChange(new string[0]));
        }
    }
}
