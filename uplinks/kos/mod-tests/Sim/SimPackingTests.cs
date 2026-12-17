using System.Collections.Generic;
using System.Linq;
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
        public void A_review_read_tick_by_tick_reads_a_key_only_once_a_tick_needs_it()
        {
            /* The third key is not JSON, which reading it would say. */
            var request = (Dictionary<string, object?>)MiniJson.Parse("{\"states\":[{\"t\":0,\"altitude\":0},{\"t\":2,\"altitude\":4},{oops}]}", "states")!;
            var reader = new SimPacking.Reader((List<object?>)request["states"]!, Parse("[[0,1,5]]"), Parse("[0,2,4]"), null);

            Assert.Equal(5, reader.Count);
            Assert.Equal(0.0, reader.Tick(0)["altitude"]);
            Assert.Equal(2.0, reader.Tick(1)["altitude"]);
            Assert.Equal(4.0, reader.Tick(2)["altitude"]);
            Assert.ThrowsAny<System.Exception>(() => reader.Tick(3));
        }

        [Fact]
        public void The_last_key_of_a_review_stopped_early_is_the_one_all_its_keys_come_to()
        {
            var request = (Dictionary<string, object?>)MiniJson.Parse("{\"states\":[{\"t\":0,\"status\":\"FLYING\",\"altitude\":0},{\"t\":2,\"altitude\":4},{\"t\":4,\"altitude\":9,\"unset\":[\"status\"]}]}", "states")!;
            var reader = new SimPacking.Reader((List<object?>)request["states"]!, Parse("[[0,1,5]]"), Parse("[0,2,4]"), null);
            reader.Tick(0);

            var last = reader.Last()!;

            Assert.Equal(9.0, last["altitude"]);
            Assert.Equal(4.0, last["t"]);
            Assert.False(last.ContainsKey("status"));
        }

        /* The columns the app's pack.test.ts writes of the same numbers. */
        const string RoughColumns = "[{\"field\":\"t\",\"text\":\"Aggggggggggw_H__________n_Hggggggggggk_HggggggggggE__________BggggggggggCAA_________f\"},{\"field\":\"altitude\",\"text\":\"A__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP\"},{\"field\":\"position\",\"n\":3,\"text\":\"A__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xPAgggggggggg4_H__________v_Hggggggggggs_HggggggggggE__________BggggggggggCAA_________fAgggggggggg8_Hgqkv9l88584_Pgs3hl0nmsmygI9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP\"},{\"field\":\"stageResources\",\"names\":[\"LiquidFuel\",\"Oxidizer\"],\"text\":\"A05smz5smz58-Hz5smz5smz50-Hoz5smz5smzx-Hkz5smz5smzBoz5smz5smzBjz5smz5smzBiz5smz5smzBCAA__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP\"}]";
        static readonly double[] Rough = { 0, -1.5, 1e308, -1e308, 5e-324, 0.1, 0.7, 0.30000000000000004, 600072.123456789, -74.55768051024455 };

        static string Columned(string columns) =>
            "{\"states\":[" + string.Join(",", Enumerable.Repeat("{}", 10)) + "],\"columns\":" + columns + "}";

        static SimPacking.Reader ReaderOf(string request)
        {
            var body = (Dictionary<string, object?>)MiniJson.Parse(request, "states")!;
            return new SimPacking.Reader((List<object?>)body["states"]!, Parse("[[0,0.5,10]]"), Parse("[0,1,2,3,4,5,6,7,8,9]"), null, (List<object?>)body["columns"]!);
        }

        [Fact]
        public void Columns_read_back_as_the_doubles_the_app_wrote()
        {
            var reader = ReaderOf(Columned(RoughColumns));

            for (var i = 0; i < Rough.Length; i++)
            {
                var state = reader.Tick(i);
                Assert.Equal(i * 0.5, state["t"]);
                Assert.Equal(Rough[i], state["altitude"]);
                Assert.Equal(new object?[] { Rough[i], (double)i, -Rough[i] }, (List<object?>)state["position"]!);
                var resources = (Dictionary<string, object?>)state["stageResources"]!;
                Assert.Equal(new[] { "LiquidFuel", "Oxidizer" }, resources.Keys);
                Assert.Equal(i * 0.1, resources["LiquidFuel"]);
                Assert.Equal(Rough[i], resources["Oxidizer"]);
            }
        }

        [Fact]
        public void A_scaled_column_reads_back_as_counts_of_a_power_of_two()
        {
            var reader = ReaderOf(Columned("[{\"field\":\"altitude\",\"scale\":20,\"text\":\"ACAAAAAAAA\"}]"));

            for (var i = 0; i < 10; i++)
            {
                Assert.Equal(i / 1048576.0, reader.Tick(i)["altitude"]);
            }
        }

        [Fact]
        public void A_column_with_no_scale_reads_as_the_bits_of_doubles()
        {
            var reader = ReaderOf(Columned("[{\"field\":\"altitude\",\"text\":\"ACAAAAAAAA\"}]"));

            Assert.Equal(System.BitConverter.Int64BitsToDouble(1), reader.Tick(1)["altitude"]);
        }

        [Theory]
        [InlineData("[{\"field\":\"t\",\"text\":\"AAAAAAAAA\"}]")]
        [InlineData("[{\"field\":\"t\",\"text\":\"AAAAAAAAAAA\"}]")]
        [InlineData("[{\"field\":\"t\",\"text\":\"AAAA!AAAAA\"}]")]
        [InlineData("[{\"text\":\"AAAAAAAAAA\"}]")]
        public void A_column_that_does_not_fit_the_keys_is_refused(string columns)
        {
            Assert.Throws<System.FormatException>(() => ReaderOf(Columned(columns)));
        }

        [Fact]
        public void Items_left_unread_are_walked_past_whatever_they_hold()
        {
            var request = (Dictionary<string, object?>)MiniJson.Parse(
                "{\"states\": [ {\"a\":\"]}\\\"[{\",\"b\":[1,{\"c\":[]}]} , 12.5e3,\"x,]\" ,null, [ [ ] ] ],\"after\":{\"states\":[true]},\"n\":1}", "states")!;

            var items = (List<object?>)request["states"]!;
            Assert.Equal(5, items.Count);
            Assert.All(items, i => Assert.IsType<MiniJson.Unread>(i));
            Assert.Equal("]}\"[{", ((Dictionary<string, object?>)((MiniJson.Unread)items[0]!).Read()!)["a"]);
            Assert.Equal(12500.0, ((MiniJson.Unread)items[1]!).Read());
            Assert.Equal("x,]", ((MiniJson.Unread)items[2]!).Read());
            Assert.Null(((MiniJson.Unread)items[3]!).Read());
            Assert.Equal(true, ((MiniJson.Unread)((List<object?>)((Dictionary<string, object?>)request["after"]!)["states"]!)[0]!).Read());
            Assert.Equal(1.0, request["n"]);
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

        [Theory]
        [InlineData(0.0)]
        [InlineData(0.3)]
        [InlineData(1.0)]
        public void Every_field_read_part_way_between_two_states_is_that_field_of_their_blend(double f)
        {
            var a = (Dictionary<string, object?>)MiniJson.Parse(
                "{\"n\":1.5,\"z\":-0,\"same\":7,\"text\":\"A\",\"gone\":3,\"wasText\":\"x\",\"nowText\":4,\"none\":null,"
                + "\"v\":[0,10,-0],\"short\":[1,2,3],\"mixed\":[1,\"b\",3],\"list\":[1,\"s\",{\"q\":1},[1]],"
                + "\"o\":{\"fuel\":4,\"ox\":2,\"deep\":{\"x\":1},\"p\":[1,2,3]},\"wasObject\":{\"x\":1},\"nowObject\":5}")!;
            var b = (Dictionary<string, object?>)MiniJson.Parse(
                "{\"n\":4.25,\"z\":-0,\"same\":7,\"text\":\"B\",\"wasText\":9,\"nowText\":\"y\",\"none\":2,\"more\":1,"
                + "\"v\":[2,20,-0],\"short\":[1,2],\"mixed\":[5,6,7],\"list\":[3,4,{\"q\":5},[2]],"
                + "\"o\":{\"fuel\":0,\"deep\":{\"x\":3},\"p\":[3,2,1],\"extra\":1},\"wasObject\":3,\"nowObject\":{\"x\":2}}")!;
            /* A field a key state leaves out is carried over as the same object. */
            b["carried"] = a["carried"] = new List<object?> { 1.0, -0.0, 3.0 };
            b["kept"] = a["kept"] = -0.0;

            Assert.Equal(Read(new SimPacking.Fields((Dictionary<string, object?>)SimPacking.Blend(a, b, f)!)), Read(new SimPacking.Fields(a, b, f)));
        }

        /* Everything a state's fields can be read as, numbers bit for bit. */
        static List<string> Read(SimPacking.Fields o, string under = "")
        {
            static string Bits(double? d) => d == null ? "null" : System.BitConverter.DoubleToInt64Bits(d.Value).ToString("x");
            var read = new List<string>();
            foreach (var name in o.Names)
            {
                var at = under + "/" + name;
                var v = o.Vector(name);
                read.Add($"{at} number {Bits(o.Maybe(name))} or {Bits(o.Number(name, 9))} text '{o.Text(name)}' vector {Bits(v.X)} {Bits(v.Y)} {Bits(v.Z)}");
                if (o.Object(name) is { } inner)
                {
                    read.AddRange(Read(inner, at));
                }
                if (!o.Items(name, out var xs, out var ys))
                {
                    continue;
                }
                for (var i = 0; i < xs.Count; i++)
                {
                    read.Add($"{at}[{i}] number {Bits(o.Number(xs, ys, i))}");
                    if (o.Object(xs, ys, i) is { } item)
                    {
                        read.AddRange(Read(item, $"{at}[{i}]"));
                    }
                }
            }
            return read;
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
