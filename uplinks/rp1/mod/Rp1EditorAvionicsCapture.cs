using System;
using System.Collections.Generic;
using System.Linq;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// Pure mapper: turns one <see cref="Rp1EditorAvionicsRaw"/> reading into the
    /// <c>rp1.editorAvionics</c> dict. KSP-free and side-effect-free, so it is
    /// unit tested headless.
    /// </summary>
    /// <remarks>
    /// No arithmetic and no verdict: the figures are RP-1's own, per part, and
    /// the prediction in the client weighs them against the craft as it stages.
    /// A null reading publishes no payload, which withdraws the Topic outside the
    /// editor.
    /// </remarks>
    public static class Rp1EditorAvionicsCapture
    {
        public static Dictionary<string, object?>? Build(Rp1EditorAvionicsRaw? raw)
        {
            if (raw == null)
            {
                return null;
            }
            return new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["nearBody"] = raw.NearBody,
                ["nearAltitude"] = raw.NearAltitudeMetres,
                ["units"] = raw.Units
                    .Select(u => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["partId"] = u.PartId,
                        ["massLimit"] = u.MassLimitTons,
                        ["enabledPower"] = u.EnabledKilowatts,
                        ["disabledPower"] = u.DisabledKilowatts,
                        ["toggleable"] = u.Toggleable,
                        ["interplanetary"] = u.Interplanetary,
                        ["allowsAxial"] = u.AllowsAxial,
                        ["crewed"] = u.Crewed,
                        ["systemEnabled"] = u.SystemEnabled,
                        ["dead"] = u.Dead,
                    })
                    .ToList(),
                ["commandPartIds"] = raw.CommandPartIds.Cast<object>().ToList(),
                ["unknownCommandPartIds"] = raw.UnknownCommandPartIds.Cast<object>().ToList(),
            };
        }

        /// <summary>
        /// Whether the reading is published now: while there is one, and once
        /// more after the last, so leaving the editor withdraws the Topic.
        /// </summary>
        public static bool ShouldPublish(bool wasLive, bool hasReading) => hasReading || wasLive;
    }
}
