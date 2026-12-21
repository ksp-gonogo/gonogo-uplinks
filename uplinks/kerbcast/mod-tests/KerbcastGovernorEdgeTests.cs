using System;
using Gonogo.KerbcastUplink;
using Kerbcast.Api;
using Kerbcast.Api.Testing;
using Sitrep.Contract;
using Xunit;

namespace GonogoKerbcastUplink.Tests;

/// <summary>
/// The governor asks Gonogo's <c>craftEdges</c> for each craft's edge on each
/// tick and tells each camera on a loaded craft that time. Without the
/// capability, or with a Kerbcast that cannot be told a time, nothing is told
/// and the lock does not withhold, so every camera shows the present.
/// </summary>
public class KerbcastGovernorEdgeTests
{
    private static readonly Guid Craft = Guid.NewGuid();

    private sealed class Speed : ISignalSpeed
    {
        public string ProviderId => "test-speed";
        public SignalSpeedReading Current => new SignalSpeedReading(SignalSpeedCapability.LightSpeedMetresPerSecond);
        public event Action<SignalSpeedReading>? Changed { add { } remove { } }
    }

    private sealed class Edges : ICraftEdges
    {
        public double? Edge;
        public string? AskedFor;
        public string ProviderId => "test-edges";
        public double? EdgeOf(string vesselId)
        {
            AskedFor = vesselId;
            return Edge;
        }
        public double? EdgeAt(string centreId, string vesselId) => EdgeOf(vesselId);
    }

    private static Kernel KernelWith(Edges? edges)
    {
        var kernel = new Kernel();
        kernel.RegisterCapability(new CapabilityDescriptor { Id = SignalSpeedCapability.Id });
        kernel.RegisterProvider(new ProviderRegistration { Capability = SignalSpeedCapability.Id, Id = "test-speed", Factory = _ => new Speed() });
        if (edges != null)
        {
            kernel.RegisterCapability(new CapabilityDescriptor { Id = CraftEdgesCapability.Id });
            kernel.RegisterProvider(new ProviderRegistration { Capability = CraftEdgesCapability.Id, Id = edges.ProviderId, Factory = _ => edges });
        }
        kernel.Resolve(new ResolveOptions { KernelVersion = "2.2.0" });
        return kernel;
    }

    private static RecordingKerbcast WithCamera()
    {
        var kc = new RecordingKerbcast();
        kc.Cameras.Add(new CameraView
        {
            FlightId = 7, Kind = CameraKind.Part, VesselId = Craft, VesselPersistentId = 99,
            PartFlightId = 507, HasViewers = true,
        });
        return kc;
    }

    private static KerbcastGovernor Governor(RecordingKerbcast kc, Kernel kernel) =>
        new KerbcastGovernor(() => kc, kc.Supports, new CraftLabels(), () => kernel, loadedCraft: () => new[] { Craft });

    [Fact]
    public void A_camera_on_a_loaded_craft_is_told_the_edge_gonogo_gives_for_that_craft()
    {
        var kc = WithCamera();
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));

        governor.Tick(10000, 0);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.Equal(Craft.ToString(), edges.AskedFor);
        Assert.Equal(10000 - 1200, kc.Command.ShownTimes[7]!.ShownUt);
        Assert.Equal(LockOptions.WorldModelRequired | LockOptions.WithholdUnordered, kc.Command.LockOptions);
    }

    [Fact]
    public void A_gonogo_without_craft_edges_tells_no_camera_a_time_and_withholds_nothing()
    {
        var kc = WithCamera();
        using var governor = Governor(kc, KernelWith(null));

        governor.Tick(10000, 0);
        governor.Tick(10001, 1);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);
    }

    [Fact]
    public void A_kerbcast_that_cannot_be_told_a_time_is_told_none_and_withholds_nothing()
    {
        var kc = WithCamera();
        kc.SetSupported(f => f != ApiFeature.ShownTime);
        var edges = new Edges { Edge = 10000 - 1200 };
        using var governor = Governor(kc, KernelWith(edges));

        governor.Tick(10000, 0);
        governor.Tick(10001, 1);

        Assert.Equal(AuthorityState.Governing, governor.State);
        Assert.False(kc.Command.ShownTimes.ContainsKey(7));
        Assert.Equal(LockOptions.WorldModelRequired, kc.Command.LockOptions);
    }
}
