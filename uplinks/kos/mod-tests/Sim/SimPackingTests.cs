using System.Collections.Generic;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class SimPackingTests
    {
        static List<object?> Parse(string json) => (List<object?>)MiniJson.Parse(json)!;

        [Fact]
        public void A_key_takes_the_fields_it_leaves_out_from_the_key_before_and_drops_those_it_unsets()
        {
            Dictionary<string, object?>? last = new() { ["status"] = "FLYING", ["start"] = "x", ["altitude"] = 1.0 };

            var states = SimPacking.Unpack(
                Parse("[{\"t\":0,\"unset\":[\"start\"]},{\"t\":2,\"altitude\":5}]"),
                Parse("[[0,1,3]]"),
                Parse("[0,2]"),
                ref last);

            Assert.Equal(3, states.Count);
            Assert.False(states[0].ContainsKey("start"));
            Assert.Equal("FLYING", states[1]["status"]);
            Assert.Equal(3.0, states[1]["altitude"]);
            Assert.Equal(1.0, states[1]["t"]);
            Assert.Same(states[2], last);
        }

        [Fact]
        public void Lists_and_objects_of_one_shape_blend_number_by_number()
        {
            var a = MiniJson.Parse("{\"p\":[0,10,0],\"r\":{\"fuel\":4},\"s\":\"A\"}");
            var b = MiniJson.Parse("{\"p\":[2,20,0],\"r\":{\"fuel\":0},\"s\":\"A\"}");

            var mid = (Dictionary<string, object?>)SimPacking.Blend(a, b, 0.5)!;

            Assert.Equal(new List<object?> { 1.0, 15.0, 0.0 }, mid["p"]);
            Assert.Equal(2.0, ((Dictionary<string, object?>)mid["r"]!)["fuel"]);
            Assert.Equal("A", mid["s"]);
        }

        [Fact]
        public void Keys_that_miss_the_first_or_last_tick_are_refused()
        {
            Dictionary<string, object?>? last = null;
            Assert.Throws<System.FormatException>(() =>
                SimPacking.Unpack(Parse("[{\"t\":0}]"), Parse("[[0,1,3]]"), Parse("[0]"), ref last));
        }
    }
}
