using System;
using System.Collections.Generic;
using System.Globalization;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class MiniJsonTests
    {
        [Fact]
        public void Every_number_reads_as_the_double_its_text_parses_to()
        {
            var texts = new List<string>
            {
                "0", "-0", "0.0", "-0.0", "1", "-1", "7", "10", "123456789012345", "1234567890123456", "12345678901234567890",
                "0.1", "0.2", "0.3", "-0.3", "1.5", "3.14159", "0.000001", "0.1234567890123", "12345.6789012345", "123456789.012345",
                "0.30000000000000004", "9007199254740993", "1e5", "1E-7", "-2.5e+3", "1.7976931348623157e308", "5e-324", "71.25", "0.001", "100.000",
            };
            var random = new Random(4);
            for (var n = 0; n < 4000; n++)
            {
                var whole = random.Next(0, 2) == 0 ? random.Next(0, 100000).ToString(CultureInfo.InvariantCulture) : random.Next().ToString(CultureInfo.InvariantCulture);
                var digits = random.Next(0, 13);
                var part = "";
                for (var d = 0; d < digits; d++)
                {
                    part += (char)('0' + random.Next(0, 10));
                }
                texts.Add((random.Next(0, 3) == 0 ? "-" : "") + whole + (digits > 0 ? "." + part : ""));
                texts.Add((random.NextDouble() * Math.Pow(10, random.Next(-8, 9))).ToString("R", CultureInfo.InvariantCulture));
            }

            foreach (var text in texts)
            {
                var read = (double)((List<object?>)MiniJson.Parse("[" + text + "]")!)[0]!;
                Assert.True(
                    BitConverter.DoubleToInt64Bits(double.Parse(text, CultureInfo.InvariantCulture)) == BitConverter.DoubleToInt64Bits(read),
                    $"{text} read as {read:R}");
            }
        }

        [Fact]
        public void A_field_name_seen_before_and_one_with_an_escape_both_read_whole()
        {
            var read = (List<object?>)MiniJson.Parse(
                "[{\"altitude\":1,\"a\\\"b\":2,\"\":3},{\"altitude\":4,\"altitudes\":5,\"a\\u0041\":6,\"s\":\"altitude\"}]")!;

            var first = (Dictionary<string, object?>)read[0]!;
            var second = (Dictionary<string, object?>)read[1]!;
            Assert.Equal(new[] { "altitude", "a\"b", "" }, new List<string>(first.Keys));
            Assert.Equal(new[] { "altitude", "altitudes", "aA", "s" }, new List<string>(second.Keys));
            Assert.Equal(4.0, second["altitude"]);
            Assert.Equal("altitude", second["s"]);
        }

        [Fact]
        public void A_state_left_unread_reads_the_same_whatever_was_read_before_it()
        {
            var states = (List<object?>)((Dictionary<string, object?>)MiniJson.Parse(
                "{\"states\":[{\"a\":1,\"b\":2,\"c\":3,\"d\":4,\"e\":5},{\"a\":6},[1,2],{}]}", "states")!)["states"]!;

            Assert.Equal(5, ((Dictionary<string, object?>)((MiniJson.Unread)states[0]!).Read()!).Count);
            Assert.Equal(6.0, ((Dictionary<string, object?>)((MiniJson.Unread)states[1]!).Read()!)["a"]);
            Assert.Equal(new List<object?> { 1.0, 2.0 }, ((MiniJson.Unread)states[2]!).Read());
            Assert.Empty((Dictionary<string, object?>)((MiniJson.Unread)states[3]!).Read()!);
        }
    }
}
