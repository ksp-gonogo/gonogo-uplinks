using System;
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
    /// elected. The provider carries no aerodynamics of its own: the id is the
    /// whole answer.</para>
    /// </summary>
    internal sealed class FarAerodynamics : IAerodynamicsModel
    {
        /// <summary>The model's id, as <c>editor.physics</c> publishes it.</summary>
        internal const string ModelId = "far";

        public string ProviderId => ModelId;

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
