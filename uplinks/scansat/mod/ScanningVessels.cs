using System;
using System.Collections.Generic;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// Pure (SCANsat/KSP-type-free) builder for the
    /// <c>scansat.scanningVessels</c> wire payload: one
    /// <c>Dictionary&lt;string, object?&gt;</c> per tracked vessel, keyed with
    /// the exact camelCase field names the client decodes (JsonWriter emits a
    /// dict's keys verbatim; the client's <c>SCANScanningVessel</c> /
    /// <c>GonogoScansatUplink.ScanningVesselEntry</c> mirror these). Kept SCANsat-
    /// type-free: the uplink's <see cref="ScansatUplink.BuildScanningVessels"/>
    /// reads the SCANsat <c>SCANvessel</c>/<c>SCANsensor</c> fields and passes
    /// plain scalars in here: so the whole shaping path (including the
    /// per-side FoV widths via <see cref="GroundTrackFov"/>) is unit-testable
    /// headlessly with no SCANsat/KSP DLLs present, the same headless-test
    /// split as <see cref="GroundTrackFov"/> and <see cref="ScanGrids"/>.
    /// </summary>
    public static class ScanningVessels
    {
        /// <summary>
        /// One vessel's public SCANsat sensor inputs (mirrors
        /// <c>SCANsensor.{sensor,fov,min_alt,max_alt,best_alt,inRange,bestRange}</c>,
        /// <c>SCANcontroller.cs:32-53</c>), as plain scalars.
        /// </summary>
        public readonly struct SensorInput
        {
            /// <summary>Numeric <c>SCANtype</c> bit value ((int)SCANsensor.sensor).</summary>
            public int Type { get; }
            public double Fov { get; }
            public double MinAlt { get; }
            public double MaxAlt { get; }
            public double BestAlt { get; }
            public bool InRange { get; }
            public bool BestRange { get; }

            public SensorInput(int type, double fov, double minAlt, double maxAlt, double bestAlt, bool inRange, bool bestRange)
            {
                Type = type;
                Fov = fov;
                MinAlt = minAlt;
                MaxAlt = maxAlt;
                BestAlt = bestAlt;
                InRange = inRange;
                BestRange = bestRange;
            }
        }

        /// <summary>The longitude-half-width cap SCANsat applies inside its coverage-paint loop.</summary>
        public const double LonHalfWidthCapDeg = 120.0;

        /// <summary>
        /// Builds the wire dict for one tracked vessel. <paramref name="sensors"/>
        /// feeds both the emitted <c>sensors</c> array and the
        /// <c>groundTrackWidthDeg</c> FoV replication. When no sensor is
        /// in-range the FoV is 0, and both <c>groundTrackWidthDeg</c> and
        /// <c>groundTrackLonHalfDeg</c> emit <c>null</c> (nothing to paint):
        /// matching the client contract. The same nulls stand in for an
        /// unread altitude or home radius, which are two of the FoV's inputs:
        /// see the note on those parameters.
        /// </summary>
        /// <param name="vesselName">
        /// v.vessel.GetDisplayName(), or <c>null</c> when SCANsat is tracking a
        /// vessel whose KSP <c>Vessel</c> is not resolvable: the same cause as
        /// an absent <paramref name="altitude"/>, and it takes the same answer.
        /// An empty string was a different claim, that the craft carries no
        /// name, and the widget drew it as "(unnamed)" for a craft whose name
        /// had simply never been read.
        /// </param>
        /// <param name="altitude">
        /// v.vessel.altitude, or <c>null</c> when SCANsat is tracking a vessel
        /// whose KSP <c>Vessel</c> is not resolvable. Emitted as-is, so the
        /// operator reads a blank rather than sea level, and it suppresses the
        /// ground track, which cannot be computed without it.
        /// </param>
        /// <param name="bodyRadius">b.Radius (public).</param>
        /// <param name="bodySoiRadius">b.sphereOfInfluence (public).</param>
        /// <param name="homeRadius">
        /// Planetarium.fetch.Home.Radius (public), or <c>null</c> before
        /// Planetarium is ready. It is the numerator of getFOV's
        /// <c>surfScale</c>, and a substituted 0 does not surface as a zero:
        /// getFOV's own <c>if (surfScale &lt; 1) surfScale = 1</c> clamp
        /// absorbs it, so the swath came out Kerbin-scaled on every body,
        /// ~1.7× too narrow at the Mun, with nothing to show it was invented.
        /// </param>
        public static Dictionary<string, object?> Build(
            string vesselId,
            string? vesselName,
            string bodyName,
            double subLatitude,
            double subLongitude,
            double? altitude,
            IReadOnlyList<SensorInput> sensors,
            double bodyRadius,
            double bodySoiRadius,
            double? homeRadius,
            int trackColorR,
            int trackColorG,
            int trackColorB,
            int trackColorA)
        {
            if (sensors == null) throw new ArgumentNullException(nameof(sensors));

            var sensorDicts = new List<object?>(sensors.Count);
            var fovInputs = new List<SensorFovInputs>(sensors.Count);
            for (int i = 0; i < sensors.Count; i++)
            {
                var s = sensors[i];
                sensorDicts.Add(new Dictionary<string, object?>
                {
                    ["type"] = s.Type,
                    ["fov"] = s.Fov,
                    ["minAlt"] = s.MinAlt,
                    ["maxAlt"] = s.MaxAlt,
                    ["bestAlt"] = s.BestAlt,
                    ["inRange"] = s.InRange,
                    ["bestRange"] = s.BestRange,
                });
                fovInputs.Add(new SensorFovInputs(s.Fov, s.MinAlt, s.MaxAlt, s.BestAlt));
            }

            // A swath needs BOTH the vessel's altitude and the home body's
            // radius. Either one unread and there is no width to state, so both
            // emit the null a vessel with no in-range sensor already emits and
            // the client already reads as nothing to paint.
            object? groundTrackWidthDeg = null;
            object? groundTrackLonHalfDeg = null;
            if (altitude.HasValue && homeRadius.HasValue)
            {
                double widthDeg = GroundTrackFov.Compute(
                    fovInputs, altitude.Value, bodyRadius, bodySoiRadius, homeRadius.Value);
                if (widthDeg > 0)
                {
                    groundTrackWidthDeg = widthDeg;
                    groundTrackLonHalfDeg = LonHalfWidth(widthDeg, subLatitude);
                }
            }

            return new Dictionary<string, object?>
            {
                ["vesselId"] = vesselId,
                ["vesselName"] = vesselName,
                ["body"] = bodyName,
                ["subLatitude"] = subLatitude,
                ["subLongitude"] = subLongitude,
                ["altitude"] = altitude,
                ["sensors"] = sensorDicts,
                ["groundTrackWidthDeg"] = groundTrackWidthDeg,
                ["groundTrackLonHalfDeg"] = groundTrackLonHalfDeg,
                ["trackColor"] = new Dictionary<string, object?>
                {
                    ["r"] = trackColorR,
                    ["g"] = trackColorG,
                    ["b"] = trackColorB,
                    ["a"] = trackColorA,
                },
            };
        }

        /// <summary>
        /// Per-side longitude half-width in degrees:
        /// <c>widthDeg / cos(|subLat|)</c>, capped at
        /// <see cref="LonHalfWidthCapDeg"/>: the 1/cos widening SCANsat
        /// applies inside its coverage-paint loop (near the poles cos → 0, so
        /// the cap is what keeps the band finite). Pure.
        /// </summary>
        public static double LonHalfWidth(double widthDeg, double subLatitude)
        {
            double cos = Math.Cos(Math.Abs(subLatitude) * Math.PI / 180.0);
            if (cos <= 0) return LonHalfWidthCapDeg;
            double lon = widthDeg / cos;
            return lon > LonHalfWidthCapDeg ? LonHalfWidthCapDeg : lon;
        }
    }
}
