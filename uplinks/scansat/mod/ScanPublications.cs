using System;
using System.Collections.Generic;

namespace Gonogo.ScansatUplink
{
    /// <summary>Which dynamic SCANsat namespace a <see cref="ScanPublication"/> targets.</summary>
    internal enum ScanChannelKind
    {
        Coverage,
        Mask,
        SavedMask,
        Height,
        Biome,
        Anomalies,
        SavedHeight,
        SavedBiome,
    }

    /// <summary>One "publish this payload to this sub-topic under this namespace at this UT" instruction.</summary>
    internal readonly struct ScanPublication
    {
        public readonly ScanChannelKind Kind;
        public readonly string SubTopic;
        public readonly object? Payload;
        public readonly double Ut;

        public ScanPublication(ScanChannelKind kind, string subTopic, object? payload, double ut)
        {
            Kind = kind;
            SubTopic = subTopic;
            Payload = payload;
            Ut = ut;
        }
    }

    /// <summary>
    /// The COURIER-SIDE half of the SCANsat uplink's capture-on-main /
    /// handle-on-Courier split (see <see cref="ScanCapture"/> and
    /// <see cref="Sitrep.Contract.IUplinkHost.AddSampledSource"/>): the
    /// hashing / keyframe-on-change / packing logic, driven entirely by
    /// the plain <see cref="ScanCapture"/> payload the main thread already
    /// gathered. It touches zero KSP/Unity/SCANsat API: every input is data
    /// on the capture, every output is a <see cref="ScanPublication"/>
    /// descriptor, which is exactly why it lives in its own file and is
    /// exercised headlessly (no SCANsat/KSP DLLs) by
    /// <c>ScanPublicationsTests</c>.
    /// </summary>
    internal static class ScanPublications
    {
        /// <summary>
        /// Computes the set of channel publications for one captured sample,
        /// applying the same per-body coarse-hash gate and per-(body,type)
        /// plane-changed gate the pre-split <c>Sample</c> did.
        /// <paramref name="lastHashByBody"/> and
        /// <paramref name="lastPackedByBodyType"/> are the Courier-owned
        /// keyframe-on-change state and are mutated in place as new keyframes
        /// are emitted. <paramref name="lastPercentByBodyType"/> is the last
        /// coverage percentage published per (body, type): a percentage is
        /// republished whenever it differs from that, whether or not the grid
        /// moved.
        /// Height/biome are emitted once per body visit (when
        /// <see cref="ScanCapture.IncludeHeightBiome"/> is set, which the
        /// main-thread capture already gates).
        /// </summary>
        public static List<ScanPublication> Compute(
            ScanCapture cap,
            Dictionary<string, ulong> lastHashByBody,
            Dictionary<string, byte[]> lastPackedByBodyType,
            Dictionary<string, double?> lastPercentByBodyType)
        {
            var publications = new List<ScanPublication>();

            // Height/biome first: independent of SCANsat coverage (stock
            // PQS/BiomeMap), published once per body visit.
            if (cap.IncludeHeightBiome)
            {
                // No grid, no height keyframe: the capture could not reach the
                // body's PQS controller, and a flat quarter-million cells of
                // sea level is not a terrain reading.
                if (cap.HeightGrid.HasValue)
                {
                    var heightPayload = ScanGrids.BuildHeightPayload(ScanGrids.Width, ScanGrids.Height, cap.HeightGrid.Value);
                    publications.Add(new ScanPublication(ScanChannelKind.Height, ScanChannels.BodySubTopic(cap.BodyName), heightPayload, cap.Ut));
                    // The same grid on the topic that is delivered now, for Planning in a scene with no running clock.
                    publications.Add(new ScanPublication(ScanChannelKind.SavedHeight, ScanChannels.BodySubTopic(cap.BodyName), heightPayload, cap.Ut));
                }

                var biomePayload = ScanGrids.BuildBiomePayload(
                    ScanGrids.Width,
                    ScanGrids.Height,
                    cap.BiomeEntries ?? new List<object?>(),
                    cap.BiomeIndices ?? Array.Empty<byte>());
                publications.Add(new ScanPublication(ScanChannelKind.Biome, ScanChannels.BodySubTopic(cap.BodyName), biomePayload, cap.Ut));
                publications.Add(new ScanPublication(ScanChannelKind.SavedBiome, ScanChannels.BodySubTopic(cap.BodyName), biomePayload, cap.Ut));
            }

            /*
             * SCANsat refreshes its percentage cache on its own schedule, later than the grid changes and not at all
             * on a reset of one type, so a percentage gated on the grid would sit stale beside a moved mask until
             * the grid next changed. Each one is compared against what was last published instead.
             */
            if (cap.CoveragePercents != null && !cap.FromSave)
            {
                foreach (var typeBit in ScanChannels.ClientScanTypes)
                {
                    // Null, not 0.0, for a type whose percentage the capture did not
                    // get: either SCANsat refused the read or the capture carried no
                    // entry for the type at all. 0% is the most consequential figure
                    // this Uplink states, it means "this body is untouched", and an
                    // operator who reads it plans a survey that may already be done.
                    double? percent = cap.CoveragePercents.TryGetValue(typeBit, out var p) ? p : null;
                    var key = cap.BodyName + "|" + typeBit;
                    if (lastPercentByBodyType.TryGetValue(key, out var lastPercent) && Nullable.Equals(lastPercent, percent))
                    {
                        continue;
                    }
                    lastPercentByBodyType[key] = percent;
                    publications.Add(new ScanPublication(
                        ScanChannelKind.Coverage, ScanChannels.BodyTypeSubTopic(cap.BodyName, typeBit), percent, cap.Ut));
                }
            }

            if (cap.Coverage == null)
            {
                return publications; // no SCANdata for this body yet, or a grid the main thread already saw: no mask.
            }

            if (cap.FromSave)
            {
                // The save's own plane, for a scene with no SCANsat controller: the mask alone, on its own namespace.
                if (!(lastHashByBody.TryGetValue(cap.BodyName + "|saved", out var seenSaved)
                    && seenSaved == CoverageHash.Hash(cap.Coverage)))
                {
                    lastHashByBody[cap.BodyName + "|saved"] = CoverageHash.Hash(cap.Coverage);
                    foreach (var typeBit in ScanChannels.ClientScanTypes)
                    {
                        var savedPacked = CoveragePlane.Pack(cap.Coverage, typeBit);
                        publications.Add(new ScanPublication(
                            ScanChannelKind.SavedMask,
                            ScanChannels.BodyTypeSubTopic(cap.BodyName, typeBit),
                            ScanGrids.BuildMaskPayload(cap.Coverage.GetLength(0), cap.Coverage.GetLength(1), typeBit, savedPacked),
                            cap.Ut));
                    }
                }
                return publications;
            }

            // Cheap body-level gate: skip the per-type re-pack entirely when
            // the whole coverage grid's hash is unchanged since last poll.
            var bodyChanged = CoverageHash.HasChanged(
                cap.Coverage,
                lastHashByBody.TryGetValue(cap.BodyName, out var h) ? h : (ulong?)null,
                out var newHash);
            if (!bodyChanged)
            {
                return publications;
            }
            lastHashByBody[cap.BodyName] = newHash;

            // Anomalies ride the SAME body-level hash gate as coverage/mask:
            // SCANdata.Anomalies' Known/Detail flags are derived from the
            // exact same coverage grid this hash covers, so "the grid
            // changed" is already the correct invalidation signal, no
            // separate per-anomaly change tracking needed.
            if (cap.Anomalies != null)
            {
                publications.Add(new ScanPublication(
                    ScanChannelKind.Anomalies,
                    ScanChannels.BodySubTopic(cap.BodyName),
                    cap.Anomalies,
                    cap.Ut));
            }

            foreach (var typeBit in ScanChannels.ClientScanTypes)
            {
                var packed = CoveragePlane.Pack(cap.Coverage, typeBit);
                var key = cap.BodyName + "|" + typeBit;
                var lastPacked = lastPackedByBodyType.TryGetValue(key, out var lp) ? lp : null;
                if (!CoveragePlane.PlaneChanged(lastPacked, packed))
                {
                    continue; // this specific type's plane didn't move, another type's bits changed the body hash.
                }
                lastPackedByBodyType[key] = packed;

                publications.Add(new ScanPublication(
                    ScanChannelKind.Mask,
                    ScanChannels.BodyTypeSubTopic(cap.BodyName, typeBit),
                    ScanGrids.BuildMaskPayload(cap.Coverage.GetLength(0), cap.Coverage.GetLength(1), typeBit, packed),
                    cap.Ut));
            }

            return publications;
        }
    }
}
