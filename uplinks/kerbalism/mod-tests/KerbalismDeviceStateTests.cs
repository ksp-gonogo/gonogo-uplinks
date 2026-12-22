using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests;

/// <summary>
/// Kerbalism lists a device with a status text and no on/off flag, and a switch
/// drawn from a guess would light the wrong side.
/// </summary>
public class KerbalismDeviceStateTests
{
    private static readonly IReadOnlyDictionary<string, bool> Words = KerbalismDeviceState.Words(
        new[] { "on", "enabled", "running", "extended", null },
        new[] { "off", "disabled", "stopped", "retracted", "" });

    [Theory]
    [InlineData("on", true)]
    [InlineData("extended", true)]
    [InlineData("off", false)]
    [InlineData("retracted", false)]
    [InlineData("extending", null)]
    [InlineData("always on", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Reads_the_status_text_and_guesses_at_nothing_else(string? status, bool? expected) =>
        Assert.Equal(expected, KerbalismDeviceState.On(null, status, Words));

    [Fact]
    public void A_running_experiment_with_an_issue_is_still_on()
    {
        Assert.Equal("Running", KerbalismDeviceState.FlagOf("ExperimentDevice"));
        Assert.True(KerbalismDeviceState.On(true, "no storage space", Words));
        Assert.False(KerbalismDeviceState.On(false, "stopped", Words));
    }

    [Fact]
    public void A_device_with_no_flag_of_its_own_is_read_from_its_text() =>
        Assert.Null(KerbalismDeviceState.FlagOf("LightDevice"));

    [Fact]
    public void A_word_a_translation_uses_for_both_says_neither()
    {
        var words = KerbalismDeviceState.Words(new[] { "aktiv", "same" }, new[] { "aus", "same" });
        Assert.Null(KerbalismDeviceState.On(null, "same", words));
        Assert.True(KerbalismDeviceState.On(null, "aktiv", words));
    }
}
