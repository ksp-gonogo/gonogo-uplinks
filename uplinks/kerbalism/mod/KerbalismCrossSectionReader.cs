using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Reads the parts of a loaded craft for <see cref="KerbalismCrossSections"/> and keeps the last
    /// measurement while the parts stand as they did. Every part the game keeps thermal data for is
    /// read, since each one shades the others. A part's faces count where Kerbalism counts it toward
    /// the craft's own areas: it radiates and it has drag cubes. Each part is taken where the craft's
    /// own record places it against the root part, which holds still as the craft turns and bends and
    /// follows a hinge or a rotor. A craft is measured off the main thread, and its three figures are
    /// not given until that is done.
    /// </summary>
    internal sealed class CrossSectionReader
    {
        private long _signature;
        private CrossSectionRange? _range;
        private bool _measured;
        private long _pendingSignature;
        private Task<CrossSectionRange?>? _pending;

        /// <summary><paramref name="thermal"/> with the measured range of <paramref name="vessel"/> filled in. A craft that cannot be measured, or is still being measured, leaves the three figures null.</summary>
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
            var parts = new List<CrossSectionPart>();
            long signature = 17;
            foreach (var part in vessel.parts)
            {
                if (part == null || part.ptd == null) continue;
                var cubes = part.DragCubes;
                var sized = cubes != null && !cubes.None;
                var faces = sized && part.radiativeArea > 0 ? cubes!.AreaOccluded : null;
                var centre = sized ? cubes!.WeightedCenter : Vector3.zero;
                var size = sized ? cubes!.WeightedSize : Vector3.zero;
                var at = part.orgPos;
                var right = part.orgRot * Vector3.right;
                var up = part.orgRot * Vector3.up;
                var forward = part.orgRot * Vector3.forward;
                var read = new CrossSectionPart
                {
                    X = at.x,
                    Y = at.y,
                    Z = at.z,
                    Right = new double[] { right.x, right.y, right.z },
                    Up = new double[] { up.x, up.y, up.z },
                    Forward = new double[] { forward.x, forward.y, forward.z },
                    BoundsCentre = new double[] { centre.x, centre.y, centre.z },
                    BoundsSize = new double[] { size.x, size.y, size.z },
                    Absorptivity = part.absorptiveConstant,
                };
                if (faces != null && faces.Length >= 6)
                    for (var i = 0; i < 6; i++) read.Faces[i] = faces[i];
                parts.Add(read);
                unchecked
                {
                    signature = signature * 31 + part.flightID;
                    signature = signature * 31 + Step(part.absorptiveConstant, 0.01);
                    for (var i = 0; i < 6; i++) signature = signature * 31 + Step(read.Faces[i], 0.01);
                    for (var i = 0; i < 3; i++)
                    {
                        signature = signature * 31 + Step(read.BoundsCentre[i], 0.01);
                        signature = signature * 31 + Step(read.BoundsSize[i], 0.01);
                    }
                    /* A part that moves or turns on a hinge or a rotor changes what shades what. */
                    signature = signature * 31 + Step(at.x, 0.05);
                    signature = signature * 31 + Step(at.y, 0.05);
                    signature = signature * 31 + Step(at.z, 0.05);
                    signature = signature * 31 + Step(up.x, 0.05);
                    signature = signature * 31 + Step(up.y, 0.05);
                    signature = signature * 31 + Step(forward.x, 0.05);
                    signature = signature * 31 + Step(forward.y, 0.05);
                }
            }
            if (_pending != null && _pending.IsCompleted)
            {
                _range = _pending.Status == TaskStatus.RanToCompletion ? _pending.Result : null;
                _signature = _pendingSignature;
                _measured = true;
                _pending = null;
            }
            if (_measured && signature == _signature) return _range;
            if (_pending == null)
            {
                _pendingSignature = signature;
                _pending = Task.Run(() => KerbalismCrossSections.Measure(parts));
            }
            return null;
        }

        private static long Step(double value, double size) => (long)Math.Round(value / size);
    }
}
