using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoKerbcastUplink.Tests;

/// <summary>A channel as Gonogo keeps it: a value published while no screen reads it is dropped.</summary>
internal sealed class HostChannel : IChannelPublisher
{
    public bool Read;
    public List<object>? Shown;

    public void Publish(object? payload, double ut)
    {
        if (Read)
        {
            Shown = (List<object>?)payload;
        }
    }
}
