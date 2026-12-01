using System;
using System.Collections.Generic;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class AeroStateRestoreTests
    {
        [Fact]
        public void Shields_go_first_then_values_then_the_wing_groups_are_invalidated()
        {
            var order = new List<string>();
            var restore = new AeroStateRestore();
            var value = 1;
            restore.Remember(() => value, v => { order.Add("value"); value = (int)v!; });
            restore.RememberShield(() => { order.Add("shield"); return true; });
            value = 99;
            var result = restore.Run(() => order.Add("groups"));
            Assert.Equal(new[] { "shield", "value", "groups" }, order);
            Assert.Equal(1, value);
            Assert.Equal(0, result.FailedWrites);
            Assert.Equal(1, result.ShieldsMoved);
        }

        [Fact]
        public void A_write_that_throws_is_counted_and_the_rest_still_run()
        {
            var restore = new AeroStateRestore();
            var a = 1;
            var b = 2;
            restore.Remember(() => a, _ => throw new InvalidOperationException());
            restore.Remember(() => b, v => b = (int)v!);
            b = 7;
            var result = restore.Run(() => { });
            Assert.Equal(1, result.FailedWrites);
            Assert.Equal(2, b);
        }

        [Fact]
        public void A_shield_that_did_not_move_is_not_counted_as_moved()
        {
            var restore = new AeroStateRestore();
            restore.RememberShield(() => false);
            Assert.Equal(0, restore.Run(() => { }).ShieldsMoved);
        }

        [Fact]
        public void The_wing_groups_are_invalidated_even_with_nothing_to_restore()
        {
            var invalidated = 0;
            new AeroStateRestore().Run(() => invalidated++);
            Assert.Equal(1, invalidated);
        }
    }
}
