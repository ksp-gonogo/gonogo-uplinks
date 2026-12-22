using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// Ferram Aerospace Research as the <c>aerodynamics</c> capability's
    /// provider, so a consumer that simulates the craft, such as the vehicle
    /// editor's predicted flight, learns that the game flies drag and lift with
    /// FAR and not with the stock model.
    ///
    /// <para>Registered only while FAR is readable, ahead of the stock vanilla,
    /// which is what <c>editor.physics</c> publishes when nothing else is
    /// elected. It also gives the drag and lift FAR works out for a craft in flight
    /// and the parachutes FAR keeps apart from them, since the game's own are
    /// switched off under FAR.</para>
    /// </summary>
    internal sealed class FarAerodynamics : IAerodynamicsModel, IMeasuredAirForces
    {
        /// <summary>The model's id, as <c>editor.physics</c> publishes it.</summary>
        internal const string ModelId = "far";

        private readonly AeroReflection _flight = new AeroReflection();
        private readonly FarCanopies _canopies = new FarCanopies();

        public string ProviderId => ModelId;

        /// <summary>The craft's drag in kN as FAR last worked it out, without its parachutes. Null while FAR has no figure for it.</summary>
        public double? DragForceKn(object? vessel)
        {
            return Forces(vessel) is { } raw ? Known(Math.Max(0.0, raw.DragForceKn)) : null;
        }

        /// <summary>The size of the craft's lift in kN, with the sideways force FAR keeps apart from it. Null while FAR has no figure for either.</summary>
        public double? LiftForceKn(object? vessel)
        {
            return Forces(vessel) is { } raw
                ? Known(Math.Sqrt(raw.LiftForceKn * raw.LiftForceKn + raw.SideForceKn * raw.SideForceKn))
                : null;
        }

        /// <summary>
        /// FAR's reading of the craft, or null while it has not worked out the
        /// craft's shape. Until then FAR adds up no parts at all, so every force is
        /// exactly zero in air that is moving past the craft.
        /// </summary>
        private AeroRaw? Forces(object? vessel)
        {
            var raw = _flight.Read(vessel, 0.0);
            if (raw == null)
            {
                return null;
            }
            var noForce = raw.DragForceKn == 0.0 && raw.LiftForceKn == 0.0 && raw.SideForceKn == 0.0;
            return noForce && raw.DynamicPressureKpa > AeroCapture.DynamicPressureFloorKpa ? null : raw;
        }

        private static double? Known(double kn) => double.IsNaN(kn) || double.IsInfinity(kn) ? (double?)null : kn;

        /// <summary>The craft's parachutes. Null where its parts could not be looked through.</summary>
        public IReadOnlyList<CraftCanopy>? Canopies(object? vessel) => _canopies.Read(vessel);

        internal static void Register(Kernel kernel)
        {
            try
            {
                kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = AerodynamicsCapability.Id,
                    Id = ModelId,
                    Factory = _ => new FarAerodynamics(),
                });
            }
            catch (Exception ex)
            {
                // Without the provider the editor reports the stock model.
                Console.Error.WriteLine("[FerramAerospaceResearchUplink] could not register the aerodynamics provider: " + ex.Message);
            }
        }
    }
}
