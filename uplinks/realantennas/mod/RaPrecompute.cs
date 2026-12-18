using System;
using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>A double-precision vector, as RealAntennas' jobs hold positions.</summary>
    public readonly struct RaD3
    {
        public RaD3(double x, double y, double z)
        {
            X = x;
            Y = y;
            Z = z;
        }

        public double X { get; }
        public double Y { get; }
        public double Z { get; }

        public static RaD3 operator -(RaD3 a, RaD3 b) => new RaD3(a.X - b.X, a.Y - b.Y, a.Z - b.Z);

        public static RaD3 operator +(RaD3 a, RaD3 b) => new RaD3(a.X + b.X, a.Y + b.Y, a.Z + b.Z);

        public static RaD3 operator *(RaD3 a, double k) => new RaD3(a.X * k, a.Y * k, a.Z * k);

        public static RaD3 operator *(double k, RaD3 a) => new RaD3(k * a.X, k * a.Y, k * a.Z);

        /// <summary>The vector narrowed to single precision and widened back, as a <c>float3</c> of it reads.</summary>
        public RaD3 AsFloat3() => new RaD3((float)X, (float)Y, (float)Z);
    }

    /// <summary>One antenna's figures, as RealAntennas' <c>Precompute.GatherAllAntennas</c> reads them.</summary>
    public sealed class RaLinkAntenna
    {
        public string Id = "";

        /// <summary>The band, which two antennas must share to talk (<c>RealAntenna.Compatible</c>).</summary>
        public string Band = "";

        public float TxPower;
        public float Frequency;
        public float Gain;
        public float Beamwidth;

        /// <summary>A dish with no target, which RealAntennas points at whichever end it is talking to.</summary>
        public bool IsTracking;

        /// <summary>The receiver's own noise temperature: a station's AMW temperature, otherwise its tech level's receiver noise temperature.</summary>
        public float MicrowaveTemp;

        public int EncoderTechLevel;

        /// <summary>The antenna's own tech level, which the relay gate reads and the link computation does not.</summary>
        public int? TechLevel;
        public float CodingRate;
        public float RequiredEbN0;
        public float MaxSymbolRate;
        public float MinSymbolRate;
        public int ModulationBits;
    }

    /// <summary>
    /// One end of a link at one instant: where it is, its surface normal (a
    /// station's, used for the air above it), and each antenna with the way it
    /// points, which is its target's position less its own (RealAntenna.ToTarget),
    /// zero for an omni or a dish with no target.
    /// </summary>
    public sealed class RaLinkEnd
    {
        public RaD3 Position;
        public RaD3 SurfaceNormal;
        public bool IsGroundStation;
        public bool CanComm = true;
        public List<(RaLinkAntenna Antenna, RaD3 ToTarget)> Antennas = new List<(RaLinkAntenna, RaD3)>();
    }

    /// <summary>A body as RealAntennas' <c>Precompute.SetupOccluders</c> holds it.</summary>
    public readonly struct RaOccluderFacts
    {
        public RaOccluderFacts(RaD3 position, float radius, float temp, bool isStar)
        {
            Position = position;
            Radius = radius;
            Temp = temp;
            IsStar = isStar;
        }

        public RaD3 Position { get; }
        public float Radius { get; }

        /// <summary>The body's base temperature (<c>Physics.BodyBaseTemperature</c>).</summary>
        public float Temp { get; }

        public bool IsStar { get; }
    }

    /// <summary>One direction of a link, as RealAntennas settles it.</summary>
    public readonly struct RaDirection
    {
        public RaDirection(RaLinkAntenna? tx, RaLinkAntenna? rx, float dataRate, float maxDataRate, int rateSteps, int maxSteps, int modulationBits, float symbolRate, float rxPower, float minEb = 0f, float minSymbolRate = 0f)
        {
            MinEb = minEb;
            MinSymbolRate = minSymbolRate;
            Tx = tx;
            Rx = rx;
            DataRate = dataRate;
            MaxDataRate = maxDataRate;
            RateSteps = rateSteps;
            MaxSteps = maxSteps;
            ModulationBits = modulationBits;
            SymbolRate = symbolRate;
            RxPower = rxPower;
        }

        public RaLinkAntenna? Tx { get; }
        public RaLinkAntenna? Rx { get; }

        /// <summary>Bits per second, 0 when the direction does not close.</summary>
        public float DataRate { get; }

        public float MaxDataRate { get; }
        public int RateSteps { get; }
        public int MaxSteps { get; }
        public int ModulationBits { get; }
        public float SymbolRate { get; }

        /// <summary>The power arriving at the receiver, in dBm.</summary>
        public float RxPower { get; }

        /// <summary>The energy per bit the receiver needs, in dBm per hertz of symbol rate, as <c>MinEbJob</c> sets it.</summary>
        public float MinEb { get; }

        /// <summary>The slowest symbol rate both antennas run, in hertz, after <c>RateBoundariesJob</c>; 0 where none does.</summary>
        public float MinSymbolRate { get; }

        /// <summary>
        /// How far above closing at the slowest common rate the direction is, in
        /// decibels: the power arriving, less what that rate needs. Positive where
        /// the direction closes. Null where no slowest rate is known.
        /// </summary>
        public double? HeadroomDb => Tx == null || !(MinSymbolRate > 0f) ? (double?)null : (double)(RxPower - MinEb - (10f * (float)Math.Log10(MinSymbolRate)));

        /// <summary>The metric <c>Precompute.Complete</c> hands <c>MakeLink</c>.</summary>
        public double Metric => 1.0 - (double)((float)RateSteps / (float)(MaxSteps + 1));
    }

    /// <summary>A link between two ends at one instant: whether RealAntennas makes it, and each direction.</summary>
    public readonly struct RaLinkOutcome
    {
        public RaLinkOutcome(bool connected, RaDirection forward, RaDirection reverse)
        {
            Connected = connected;
            Forward = forward;
            Reverse = reverse;
        }

        /// <summary>True when RealAntennas links the two: the pair is valid, unoccluded, and both directions close.</summary>
        public bool Connected { get; }

        /// <summary>From the first end to the second.</summary>
        public RaDirection Forward { get; }

        /// <summary>From the second end to the first.</summary>
        public RaDirection Reverse { get; }
    }

    /// <summary>
    /// RealAntennas 2.12.0.0's link computation (<c>RealAntennas.Precompute</c>:
    /// its jobs from <c>FilterCommNodes</c> to <c>GetBestLinkJob</c>, and the
    /// <c>Physics</c> and <c>MathUtils</c> functions they call) for one pair of
    /// ends, in the same single-precision arithmetic, with Unity.Mathematics'
    /// managed definitions of each function. Pure and KSP-free.
    /// </summary>
    public static class RaPrecompute
    {
        private const float Cmb = 2.725f;

        /// <summary>The link between two ends, given every body.</summary>
        public static RaLinkOutcome Link(RaLinkEnd a, RaLinkEnd b, IReadOnlyList<RaOccluderFacts> occluders, Func<RaLinkAntenna, RaLinkAntenna, bool>? pairs = null)
        {
            var none = new RaLinkOutcome(false, default, default);
            var valid = !(a.IsGroundStation && b.IsGroundStation) && a.CanComm && b.CanComm && !Occluded(a.Position, b.Position, occluders);
            if (!valid)
            {
                return none;
            }

            var forward = Best(a, b, occluders, pairs);
            var reverse = Best(b, a, occluders, pairs);
            var connected = forward.Tx != null && reverse.Tx != null && forward.DataRate > 0f && reverse.DataRate > 0f;
            return new RaLinkOutcome(connected, forward, reverse);
        }

        /// <summary><c>GetBestLinkJob</c>: of every compatible pairing from <paramref name="from"/> to <paramref name="to"/>, the first with the highest rate.</summary>
        private static RaDirection Best(RaLinkEnd from, RaLinkEnd to, IReadOnlyList<RaOccluderFacts> occluders, Func<RaLinkAntenna, RaLinkAntenna, bool>? pairs)
        {
            var best = default(RaDirection);
            var bestRate = -1f;
            var any = false;
            foreach (var (tx, txTarget) in from.Antennas)
            {
                foreach (var (rx, rxTarget) in to.Antennas)
                {
                    if (tx.Band != rx.Band || (pairs != null && !pairs(tx, rx)))
                    {
                        continue;
                    }

                    var d = Direction(from, tx, txTarget, to, rx, rxTarget, occluders);
                    if (d.DataRate > bestRate)
                    {
                        bestRate = d.DataRate;
                        best = d;
                        any = true;
                    }
                }
            }

            return any ? best : default;
        }

        /// <summary>One transmitter to one receiver, through every job in turn.</summary>
        public static RaDirection Direction(RaLinkEnd txEnd, RaLinkAntenna tx, RaD3 txToTarget, RaLinkEnd rxEnd, RaLinkAntenna rx, RaD3 rxToTarget, IReadOnlyList<RaOccluderFacts> occluders)
        {
            var txPos = txEnd.Position;
            var rxPos = rxEnd.Position;

            /* UpdateAllAntennas stores ToTarget as a float3; ExtractDataJob points a tracking dish at the other end. */
            var txDir = tx.IsTracking ? (rxPos - txPos).AsFloat3() : txToTarget.AsFloat3();
            var rxDir = rx.IsTracking ? (txPos - rxPos).AsFloat3() : rxToTarget.AsFloat3();

            /* MatchedEncoderJob: the transmitter's encoder unless the receiver's has a lower tech level. */
            var txKeeps = tx.EncoderTechLevel <= rx.EncoderTechLevel;
            var codingRate = txKeeps ? tx.CodingRate : rx.CodingRate;
            var requiredEbN0 = txKeeps ? tx.RequiredEbN0 : rx.RequiredEbN0;

            /* RateBoundariesJob. */
            var maxSymbol = Min(tx.MaxSymbolRate, rx.MaxSymbolRate);
            var minSymbol = Max(tx.MinSymbolRate, rx.MinSymbolRate);
            var maxBits = tx.ModulationBits >= rx.ModulationBits ? rx.ModulationBits : tx.ModulationBits;
            if (minSymbol > maxSymbol)
            {
                minSymbol = 0f;
                maxSymbol = 0f;
            }

            var maxDataRate = maxSymbol * codingRate * (float)(1 << (maxBits - 1));
            var minDataRate = minSymbol * codingRate;
            var maxSteps = minDataRate > 0f ? (int)Floor(Log2(maxDataRate / minDataRate)) : 0;

            /* PathLossJob, PointingLossJob, RxPowerJob. */
            var distance = Convert.ToSingle(Length(rxPos - txPos));
            var pathLoss = PathLoss(distance, tx.Frequency);
            var txAngle = Angle2(rxPos - txPos, txDir);
            var rxAngle = Angle2(txPos - rxPos, rxDir);
            var pointingLoss = PointingLoss(txAngle, tx.Beamwidth) + PointingLoss(rxAngle, rx.Beamwidth);
            var rxPower = tx.Gain + tx.TxPower + rx.Gain - pointingLoss - pathLoss;

            /* CalcAntennaAtmoNoise, LateCalcAntennaNoise, MinEbJob, MaxTheoreticalBitRateJob. */
            var noiseTemp = ReceiverNoiseTemperature(rxEnd, rx, rxDir, txPos, occluders) + Cmb;
            var n0 = -198.59917f + (10f * Log10(noiseTemp));
            var minEb = requiredEbN0 + n0;
            var maxBitRate = LinearScale(rxPower - minEb);

            /* SelectBitRateJob. */
            var symbolRate = 0f;
            var bits = 0;
            if (!(maxBitRate < minSymbol))
            {
                if (maxBitRate <= maxSymbol)
                {
                    var down = Floor(Log2(maxBitRate / maxSymbol));
                    symbolRate = maxSymbol * Pow(2f, down);
                    bits = 1;
                }
                else
                {
                    var spare = rxPower - minEb - LogScale(maxSymbol);
                    spare = Clamp(spare, 0f, 100f);
                    var upTo = 1 + Convert.ToInt32(Floor(spare / 3f));
                    bits = maxBits >= upTo ? upTo : maxBits;
                    symbolRate = maxSymbol;
                }
            }

            var dataRate = symbolRate * codingRate * (float)(1 << (bits - 1));

            /* CountRateSteps. */
            var rateSteps = dataRate > 0f ? (int)Floor(Log2(maxDataRate / dataRate)) : 0;
            return new RaDirection(tx, rx, dataRate, maxDataRate, rateSteps, maxSteps, bits, symbolRate, rxPower, minEb, minSymbol);
        }

        /// <summary>
        /// The noise temperature a receiver pointing along <paramref name="rxDir"/> hears
        /// <paramref name="txPos"/> with, in kelvin: its own, the bodies in its beam, and at
        /// a ground station the air between. The cosmic background is not included.
        /// </summary>
        public static float ReceiverNoiseTemperature(RaLinkEnd rxEnd, RaLinkAntenna rx, RaD3 rxDir, RaD3 txPos, IReadOnlyList<RaOccluderFacts> occluders)
        {
            var bodyNoise = NoiseFromOccluders(rxEnd.Position, rx.Gain, rxDir, rx.Frequency, rx.Beamwidth, occluders);
            var elevation = ElevationAngle(rxEnd.Position, rxEnd.SurfaceNormal, txPos);
            var atmoNoise = rxEnd.IsGroundStation ? AtmosphereNoiseTemperature(elevation, rx.Frequency) : 0f;
            return bodyNoise + rx.MicrowaveTemp + atmoNoise;
        }

        /// <summary><c>FilterCommNodesByOcclusion.Occluded</c>.</summary>
        public static bool Occluded(RaD3 a, RaD3 b, IReadOnlyList<RaOccluderFacts> occluders)
        {
            if (DistanceSq(a, b) < 1.0)
            {
                return false;
            }

            var ab = b - a;
            var blocked = false;
            for (var i = 0; !blocked && i < occluders.Count; i++)
            {
                var p = occluders[i].Position;
                var pa = p - a;
                var pb = p - b;
                double d;
                if (Dot(pa, ab) < 0.0)
                {
                    d = Length(pa);
                }
                else
                {
                    d = !(Dot(pb, ab) > 0.0) ? Length(Cross(ab, pa)) / Length(ab) : Length(pb);
                }

                blocked |= d <= (double)occluders[i].Radius;
            }

            return blocked;
        }

        /// <summary><c>Precompute.NoiseFromOccluders</c>.</summary>
        public static float NoiseFromOccluders(RaD3 position, float gain, RaD3 dir, float freq, float beamwidth, IReadOnlyList<RaOccluderFacts> occluders)
        {
            var total = 0f;
            foreach (var o in occluders)
            {
                var bodyTemp = o.IsStar ? StarRadioTemp(o.Temp, freq) : o.Temp;
                total += BodyNoiseTemp(position, gain, dir, o.Position, o.Radius, bodyTemp, beamwidth);
            }

            return total;
        }

        /// <summary><c>Physics.PathLoss(float, float)</c>.</summary>
        public static float PathLoss(float distance, float frequency)
        {
            var n = Max(distance * frequency, 0.1f);
            return (20f * Log10(n)) + -147.55243f;
        }

        /// <summary><c>Physics.PointingLoss(double, double)</c>.</summary>
        public static float PointingLoss(double angle, double beamwidth)
        {
            var n = Convert.ToSingle(angle / beamwidth);
            if (n > 1f)
            {
                return 200f;
            }

            if (n < 0.14f)
            {
                return Remap(0f, 0.14f, 0f, 0.25f, n);
            }

            if (n < 0.2f)
            {
                return Remap(0.14f, 0.2f, 0.25f, 0.5f, n);
            }

            if (n < 0.29f)
            {
                return Remap(0.2f, 0.29f, 0.5f, 1f, n);
            }

            if (n < 0.41f)
            {
                return Remap(0.29f, 0.41f, 1f, 2f, n);
            }

            if (n < 0.5f)
            {
                return Remap(0.41f, 0.5f, 2f, 3f, n);
            }

            if (n < 0.57f)
            {
                return Remap(0.5f, 0.57f, 3f, 4f, n);
            }

            if (n < 0.61f)
            {
                return Remap(0.57f, 0.61f, 4f, 4.5f, n);
            }

            if (n < 0.64f)
            {
                return Remap(0.61f, 0.64f, 4.5f, 5f, n);
            }

            if (n < 0.7f)
            {
                return Remap(0.64f, 0.7f, 5f, 6f, n);
            }

            if (n < 0.76f)
            {
                return Remap(0.7f, 0.76f, 6f, 7f, n);
            }

            if (n < 0.81f)
            {
                return Remap(0.76f, 0.81f, 7f, 8f, n);
            }

            return n < 0.86f ? Remap(0.81f, 0.86f, 8f, 9f, n) : Remap(0.86f, 1f, 9f, 10f, n);
        }

        /// <summary><c>Physics.StarRadioTemp</c>.</summary>
        public static float StarRadioTemp(float surfaceTemp, float frequency) => surfaceTemp * Pow(2.998E+11f / frequency, 0.24517f);

        /// <summary><c>Physics.AtmosphereNoiseTemperature</c>.</summary>
        public static float AtmosphereNoiseTemperature(float elevationAngle, float frequency)
        {
            var loss = LinearScale(AtmosphereAttenuation(0.5f, elevationAngle, frequency));
            return (255f + (25f * 0.5f)) * (1f - (1f / loss));
        }

        /// <summary><c>Physics.AtmosphereAttenuation</c>.</summary>
        public static float AtmosphereAttenuation(float cd, float elevationAngle, float frequency)
        {
            var n = 1f / Sin(Radians(Math.Abs(elevationAngle)));
            return AtmosphereZenithAttenuation(cd, frequency) * n;
        }

        /// <summary><c>Physics.AtmosphereZenithAttenuation</c>, with <c>Mathf.Lerp</c>.</summary>
        public static float AtmosphereZenithAttenuation(float cd, float frequency)
        {
            if ((double)frequency < 3000000000.0)
            {
                return 0.035f;
            }

            if ((double)frequency < 10000000000.0)
            {
                return MathfLerp(0.4f, 0.6f, cd);
            }

            return (double)frequency < 27000000000.0 ? MathfLerp(0.121f, 0.384f, cd) : MathfLerp(0.084f, 0.373f, cd);
        }

        /// <summary><c>Physics.BodyNoiseTempOmni</c>.</summary>
        public static float BodyNoiseTempOmni(RaD3 antPos, RaD3 bodyPos, float bodyRadius, float bodyTemp)
        {
            var n = (float)Radians(AngularRadius((double)bodyRadius, Length(bodyPos - antPos)));
            var share = n > (float)Math.PI / 4f ? (1f - Cos(n)) / 2f : n * n / 4f;
            return bodyTemp * share;
        }

        /// <summary><c>Physics.BodyNoiseTemp(double3, float, double3, double3, float, float, float)</c>.</summary>
        public static float BodyNoiseTemp(RaD3 antPos, float gain, RaD3 dir, RaD3 bodyPos, float bodyRadius, float bodyTemp, float beamwidth)
        {
            if (gain < 5f)
            {
                return BodyNoiseTempOmni(antPos, bodyPos, bodyRadius, bodyTemp);
            }

            if (bodyTemp < float.Epsilon)
            {
                return 0f;
            }

            var toBody = bodyPos - antPos;
            var angle = (float)Angle2(toBody, dir);
            var distance = (float)Length(toBody);
            beamwidth = beamwidth < 0f ? Beamwidth(gain) : beamwidth;
            var bodyAngle = distance > 10f * bodyRadius ? Atan2(bodyRadius, distance) : Radians(AngularRadius(bodyRadius, distance));
            var bodyDegrees = Degrees(bodyAngle);
            if (beamwidth < angle - bodyDegrees)
            {
                return 0f;
            }

            var d = Radians(angle);
            var beam = Radians(beamwidth);
            float area;
            float x;
            if (beamwidth < bodyDegrees - angle)
            {
                area = (float)Math.PI * beam * beam;
                x = 0f;
            }
            else if (beamwidth > bodyDegrees + angle)
            {
                area = (float)Math.PI * bodyAngle * bodyAngle;
                x = 0f - PointingLoss(angle, beamwidth);
            }
            else
            {
                area = CircleCircleIntersectionArea(beam, bodyAngle, d);
                x = 0f - PointingLoss(Degrees(CircleCircleIntersectionOffset(beam, bodyAngle, d) + beam) / 2f, beamwidth);
            }

            var beamArea = (float)Math.PI * beam * beam;
            return bodyTemp * (area / beamArea) * LinearScale(x);
        }

        /// <summary><c>Physics.Beamwidth(float)</c>.</summary>
        public static float Beamwidth(float gain) => Sqrt(52525f / LinearScale(gain));

        /// <summary><c>MathUtils.Angle2(double3, double3)</c>, in degrees.</summary>
        public static double Angle2(RaD3 a, RaD3 b) => Angle2(a, b, Math.Atan2);

        /// <summary>
        /// <see cref="Angle2(RaD3, RaD3)"/> with the arctangent it takes, so the
        /// arithmetic around the platform's own <c>atan2</c> can be held to the
        /// bit on any platform.
        /// </summary>
        internal static double Angle2(RaD3 a, RaD3 b, Func<double, double, double> atan2)
        {
            var (y, x) = Angle2Operands(a, b);
            return (2.0 * atan2(y, x)) * (180.0 / Math.PI);
        }

        /// <summary>The two lengths <see cref="Angle2(RaD3, RaD3)"/> hands <c>atan2</c>, as (y, x).</summary>
        internal static (double Y, double X) Angle2Operands(RaD3 a, RaD3 b)
        {
            var u = a * Length(b);
            var v = b * Length(a);
            return (Length(u - v), Length(u + v));
        }

        /// <summary><c>MathUtils.ElevationAngle</c>.</summary>
        public static float ElevationAngle(RaD3 position, RaD3 surfaceNormal, RaD3 origin)
        {
            var angle = (float)Angle2(surfaceNormal, origin - position);
            return Max(0f, 90f - angle);
        }

        /// <summary><c>MathUtils.AngularRadius(double, double)</c>, in degrees.</summary>
        public static double AngularRadius(double radius, double distance)
        {
            var origin = new RaD3(0.0, 0.0, 0.0);
            var far = origin + (distance * new RaD3(1.0, 0.0, 0.0));
            var x = CircleCircleIntersectionOffset(radius, distance / 2.0, distance / 2.0);
            var y = Math.Sqrt(Math.Max(0.0, (radius * radius) - (x * x)));
            return Angle2(origin - far, new RaD3(x, y, 0.0) - far);
        }

        /// <summary><c>MathUtils.AngularRadius(float, float)</c>, in degrees.</summary>
        public static float AngularRadius(float radius, float distance)
        {
            var farX = 0f + (distance * 1f);
            var x = Convert.ToSingle(CircleCircleIntersectionOffset(radius, distance / 2f, distance / 2f));
            var y = Sqrt(Math.Max(0f, (radius * radius) - (x * x)));
            /* float3 arithmetic first, then widened to double3. */
            var a = new RaD3(0f - farX, 0f - 0f, 0f - 0f);
            var b = new RaD3(x - farX, y - 0f, 0f - 0f);
            return (float)Angle2(a, b);
        }

        public static double CircleCircleIntersectionOffset(double bigR, double r, double d) => ((d * d) - (r * r) + (bigR * bigR)) / (2.0 * d);

        public static float CircleCircleIntersectionOffset(float bigR, float r, float d) => ((d * d) - (r * r) + (bigR * bigR)) / (2f * d);

        public static float CircleCircleIntersectionArea(float bigR, float r, float d)
        {
            var n = (r * r * Acos(((d * d) + (r * r) - (bigR * bigR)) / (2f * d * r))) + (bigR * bigR * Acos(((d * d) + (bigR * bigR) - (r * r)) / (2f * d * bigR)));
            var a = 0f - d + r + bigR;
            var b = d + r - bigR;
            var c = d - r + bigR;
            var e = d + r + bigR;
            return n - (Sqrt(a * b * c * e) / 2f);
        }

        /* Unity.Mathematics' managed definitions, and RATools'. */

        public static float LinearScale(float x) => Pow(10f, x / 10f);

        public static float LogScale(float x) => 10f * Log10(x);

        private static float Log2(float x) => (float)Math.Log(x, 2.0);

        private static float Log10(float x) => (float)Math.Log10(x);

        private static float Pow(float x, float y) => (float)Math.Pow(x, y);

        private static float Floor(float x) => (float)Math.Floor(x);

        private static float Sqrt(float x) => (float)Math.Sqrt(x);

        private static float Sin(float x) => (float)Math.Sin(x);

        private static float Cos(float x) => (float)Math.Cos(x);

        private static float Acos(float x) => (float)Math.Acos(x);

        private static float Atan2(float y, float x) => (float)Math.Atan2(y, x);

        private static float Radians(float x) => x * ((float)Math.PI / 180f);

        private static double Radians(double x) => x * (Math.PI / 180.0);

        private static float Degrees(float x) => x * 57.29578f;

        private static float Max(float x, float y) => !float.IsNaN(y) && !(x > y) ? y : x;

        private static float Min(float x, float y) => !float.IsNaN(y) && !(x < y) ? y : x;

        private static float Clamp(float x, float a, float b) => Max(a, Min(b, x));

        private static float Remap(float a, float b, float c, float d, float x)
        {
            var s = (x - a) / (b - a);
            return c + (s * (d - c));
        }

        /* UnityEngine.Mathf.Lerp clamps its parameter. */
        private static float MathfLerp(float a, float b, float t) => a + ((b - a) * Math.Max(0f, Math.Min(1f, t)));

        private static double Dot(RaD3 a, RaD3 b) => (a.X * b.X) + (a.Y * b.Y) + (a.Z * b.Z);

        private static double Length(RaD3 a) => Math.Sqrt(Dot(a, a));

        private static double DistanceSq(RaD3 a, RaD3 b)
        {
            var d = b - a;
            return Dot(d, d);
        }

        /* cross as (x * y.yzx - x.yzx * y).yzx. */
        private static RaD3 Cross(RaD3 x, RaD3 y)
        {
            var t = new RaD3((x.X * y.Y) - (x.Y * y.X), (x.Y * y.Z) - (x.Z * y.Y), (x.Z * y.X) - (x.X * y.Z));
            return new RaD3(t.Y, t.Z, t.X);
        }
    }
}
