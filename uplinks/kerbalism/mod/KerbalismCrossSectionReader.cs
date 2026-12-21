using System;
using System.Collections.Generic;
using UnityEngine;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Reads the parts of a loaded craft for <see cref="KerbalismCrossSections"/> and keeps the last
    /// measurement while the parts stand as they did. A part counts where Kerbalism counts it toward the
    /// craft's own areas: it radiates, it has drag cubes and the game keeps thermal data for it. The
    /// parts are taken in the root part's frame, so a craft measures the same however it is turned.
    /// </summary>
    internal sealed class CrossSectionReader
    {
        private long _signature;
        private CrossSectionRange? _range;
        private bool _measured;

        /// <summary><paramref name="thermal"/> with the measured range of <paramref name="vessel"/> filled in. A craft that cannot be measured leaves the three figures null.</summary>
        public VesselThermalRaw? Fill(VesselThermalRaw? thermal, Vessel vessel)
        {
            if (thermal == null) return null;
            try
            {
                var range = Range(vessel);
                if (range == null) return thermal;
                thermal.CrossSectionLeast = range.Least;
                thermal.CrossSectionMost = range.Most;
                thermal.CrossSectionMean = range.Mean;
            }
            catch (Exception)
            {
                _measured = false;
            }
            return thermal;
        }

        private CrossSectionRange? Range(Vessel vessel)
        {
            var root = vessel.rootPart != null ? vessel.rootPart.partTransform : vessel.transform;
            if (root == null) return null;
            var parts = new List<CrossSectionPart>();
            long signature = 17;
            foreach (var part in vessel.parts)
            {
                if (part == null || !(part.radiativeArea > 0) || part.DragCubes == null || part.DragCubes.None || part.ptd == null)
                    continue;
                var faces = part.DragCubes.AreaOccluded;
                if (faces == null || faces.Length < 6) continue;
                var at = root.InverseTransformPoint(part.partTransform.position);
                var right = root.InverseTransformDirection(part.partTransform.right);
                var up = root.InverseTransformDirection(part.partTransform.up);
                var forward = root.InverseTransformDirection(part.partTransform.forward);
                var read = new CrossSectionPart
                {
                    X = at.x,
                    Y = at.y,
                    Z = at.z,
                    Right = new double[] { right.x, right.y, right.z },
                    Up = new double[] { up.x, up.y, up.z },
                    Forward = new double[] { forward.x, forward.y, forward.z },
                    Absorptivity = part.absorptiveConstant,
                };
                for (var i = 0; i < 6; i++) read.Faces[i] = faces[i];
                parts.Add(read);
                unchecked
                {
                    signature = signature * 31 + part.flightID;
                    signature = signature * 31 + Step(part.absorptiveConstant, 0.01);
                    for (var i = 0; i < 6; i++) signature = signature * 31 + Step(faces[i], 0.01);
                    /* A part that moves or turns on a hinge or a rotor changes what shades what. */
                    signature = signature * 31 + Step(at.x, 0.1);
                    signature = signature * 31 + Step(at.y, 0.1);
                    signature = signature * 31 + Step(at.z, 0.1);
                    signature = signature * 31 + Step(up.x, 0.05);
                    signature = signature * 31 + Step(up.y, 0.05);
                    signature = signature * 31 + Step(forward.x, 0.05);
                    signature = signature * 31 + Step(forward.y, 0.05);
                }
            }
            if (_measured && signature == _signature) return _range;
            _range = KerbalismCrossSections.Measure(parts);
            _signature = signature;
            _measured = true;
            return _range;
        }

        private static long Step(double value, double size) => (long)Math.Round(value / size);
    }
}
