using System.Collections.Generic;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    public class SimCheckTests
    {
        public SimCheckTests() => HeadlessKos.Start();

        static List<object?> Diagnostics(string text)
        {
            var answer = (Dictionary<string, object?>)MiniJson.Parse(KosSimEntry.Handle(
                "{\"op\":\"check\",\"path\":\"0:/launch.ks\",\"text\":" + MiniJson.Write(text) + "}")!)!;
            Assert.False(answer.ContainsKey("error"), answer.TryGetValue("error", out var e) ? e as string : null);
            return (List<object?>)answer["diagnostics"]!;
        }

        [Fact]
        public void A_script_that_compiles_has_no_diagnostics()
        {
            Assert.Empty(Diagnostics("lock throttle to 1.\nwait 1.\nprint \"done\".\n"));
        }

        [Fact]
        public void A_syntax_error_is_named_by_its_line_column_and_kOS_message()
        {
            var found = Diagnostics("print \"one\".\nset x to .\nprint x.\n");

            var d = (Dictionary<string, object?>)Assert.Single(found)!;
            Assert.Equal(2.0, d["line"]);
            Assert.Equal(10.0, d["column"]);
            Assert.StartsWith("Unexpected token '.' found.", (string)d["message"]!);
            Assert.DoesNotContain("at line", (string)d["message"]!);
        }

        [Fact]
        public void An_error_the_compiler_raises_after_parsing_is_named_too()
        {
            var found = Diagnostics("print 1.\nreturn 5.\n");

            var d = (Dictionary<string, object?>)Assert.Single(found)!;
            Assert.Equal(2.0, d["line"]);
            Assert.Equal(1.0, d["column"]);
            Assert.Equal("'RETURN' command found outside a FUNCTION. It only works in a FUNCTION body.", d["message"]);
        }

        [Fact]
        public void An_unclosed_block_is_named_at_the_end_of_the_text()
        {
            var d = (Dictionary<string, object?>)Assert.Single(Diagnostics("print 1.\nuntil false {\nprint 2.\n"))!;
            Assert.Equal(4.0, d["line"]);
            Assert.Equal(1.0, d["column"]);
        }

        [Fact]
        public void A_check_needs_no_session_and_runs_nothing()
        {
            Assert.Empty(Diagnostics("print 1/0.\n"));
        }
    }
}
