// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Gonogo.KosUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>The <c>kos.scripts</c> Topic's declaration, wire shape and clearing, none of which needs kOS.</summary>
    public class KosScriptsTests
    {
        private static readonly object Program = new object();

        private static KosScriptSample At(string script, object? waitKey = null, KosScriptWait? wait = null) =>
            new KosScriptSample { Program = Program, Script = script, File = script, WaitKey = waitKey, Wait = wait };

        [Fact]
        public void It_is_delivered_as_the_cpu_list_is()
        {
            var channels = new KosExtension().Manifest.Channels;
            var processors = channels.Single(c => c.Topic == KosChannels.ProcessorsTopic);
            var scripts = channels.Single(c => c.Topic == KosChannels.ScriptsTopic);

            Assert.Equal(processors.Delay, scripts.Delay);
            Assert.Equal(DelayRole.Delayed, scripts.Delay);
            Assert.Equal(processors.Delivery, scripts.Delivery);
            Assert.Equal(processors.HeldAtHome, scripts.HeldAtHome);
            Assert.NotEmpty(scripts.Requires!);
        }

        private sealed class Published : IChannelPublisher
        {
            public readonly List<object?> Payloads = new List<object?>();

            public void Publish(object? payload, double ut) => Payloads.Add(payload);
        }

        [Fact]
        public void The_payload_is_built_again_only_when_the_rows_change()
        {
            var uplink = new KosExtension();
            var published = new Published();
            void Sample(double ut) =>
                uplink.HandleScripts(published, new KosExtension.ScriptsCapture { Ut = ut, Rows = uplink.Scripts.Rows });
            uplink.Scripts.Observe(3, At("0:/a.ks"), 1);
            Sample(1);
            uplink.Scripts.Observe(3, At("0:/a.ks"), 2);
            Sample(2);
            uplink.Scripts.Observe(3, new KosScriptSample { Program = new object(), Script = "0:/b.ks" }, 3);
            Sample(3);

            Assert.Equal(3, published.Payloads.Count);
            Assert.Same(published.Payloads[0], published.Payloads[1]);
            Assert.NotSame(published.Payloads[1], published.Payloads[2]);
        }

        [Fact]
        public void A_loaded_save_forgets_every_cpu()
        {
            var uplink = new KosExtension();
            uplink.Scripts.Observe(3, At("0:/a.ks"), 1);
            Assert.Single(uplink.Scripts.Rows);

            uplink.OnTimelineReset(saveChanged: false);

            Assert.Empty(uplink.Scripts.Rows);
        }

        [Fact]
        public void A_cpu_no_longer_loaded_loses_its_row_and_the_others_keep_theirs()
        {
            var tracker = new KosScriptTracker();
            tracker.Observe(5, At("0:/a.ks"), 1);
            tracker.Observe(2, At("0:/b.ks"), 1);
            Assert.Equal(new[] { 2, 5 }, tracker.Rows.Select(r => r.CoreId));

            tracker.Retain(new HashSet<int> { 5 });

            Assert.Equal(5, Assert.Single(tracker.Rows).CoreId);
        }

        [Fact]
        public void A_look_in_a_trigger_changes_nothing_about_the_wait()
        {
            var tracker = new KosScriptTracker();
            var key = new object();
            var wait = new KosScriptWait { Kind = "time" };
            tracker.Observe(1, At("0:/a.ks", key, wait), 1);
            tracker.Observe(1, At("0:/a.ks", key, wait), 2);
            var rows = tracker.Rows;

            tracker.Observe(1, new KosScriptSample { Program = Program, Script = "0:/a.ks", Settled = false }, 3);

            Assert.Same(rows, tracker.Rows);
            Assert.Equal("waiting", rows[0].Activity);
        }

        [Fact]
        public void A_wait_is_said_once_it_has_lasted_a_second()
        {
            var tracker = new KosScriptTracker();
            var key = new object();
            var wait = new KosScriptWait { Kind = "time" };
            tracker.Observe(1, At("0:/a.ks", key, wait), 1);

            tracker.Observe(1, At("0:/a.ks", key, wait), 1.98);
            Assert.Equal("running", tracker.Rows[0].Activity);

            tracker.Observe(1, At("0:/a.ks", key, wait), 2);
            Assert.Equal("waiting", tracker.Rows[0].Activity);
        }

        [Fact]
        public void A_long_message_is_cut()
        {
            var tracker = new KosScriptTracker();
            tracker.Observe(1, At("0:/a.ks"), 1);

            tracker.Fail(1, null, null, new string('x', 900), 2);

            Assert.Equal(KosScriptTracker.MessageKept, tracker.Rows[0].Recent[0].Message!.Length);
        }

        [Fact]
        public void The_rows_reach_the_wire_in_camel_case_with_absent_facts_null()
        {
            var tracker = new KosScriptTracker();
            tracker.Observe(13, At("0:/launch.ks"), 100);
            tracker.Fail(13, "0:/lib/stage.ks", 5, "Tried to push Infinity into the stack.", 100.5);
            var other = new object();
            var key = new object();
            var wait = new KosScriptWait { Kind = "actionGroups", ActionGroups = new List<int> { 1 } };
            var next = new KosScriptSample { Program = other, Script = "1:/boot/land.ks", File = "1:/boot/land.ks", WaitKey = key, Wait = wait };
            tracker.Observe(13, next, 101);
            tracker.Observe(13, next, 102);

            var json = JsonSerializer.Serialize(KosScriptsBuilder.Build(tracker.Rows));

            Assert.Equal(
                "[{\"coreId\":13,\"activity\":\"waiting\",\"script\":\"1:/boot/land.ks\",\"inScript\":null,"
                + "\"waitingFor\":{\"kind\":\"actionGroups\",\"actionGroups\":[1]},"
                + "\"recent\":[{\"script\":\"0:/launch.ks\",\"how\":\"error\",\"at\":100.5,\"errorFile\":\"0:/lib/stage.ks\",\"line\":5,"
                + "\"message\":\"Tried to push Infinity into the stack.\"}]}]",
                json);
        }
    }
}
