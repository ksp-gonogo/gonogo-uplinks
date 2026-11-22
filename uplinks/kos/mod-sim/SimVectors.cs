using kOS.Safe;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;
using kOS.Safe.Function;

namespace Gonogo.KosUplink.Sim
{
    /*
     * kOS keeps its vectors in kOS.dll, on the game's axes with the craft at the
     * origin. These are the prediction's axes instead, the craft at the origin
     * likewise: the angles, lengths and products a script works with come out
     * the same, and no script can tell the axes apart without the game.
     */

    /// <summary>A vector a script reads or works with: positions from the craft, velocities, and their arithmetic.</summary>
    sealed class Vector : Answered
    {
        public readonly Vec Value;
        protected override string Path => "VECTOR";

        public Vector(Vec value)
        {
            Value = value;
            AddSuffix("X", new Suffix<ScalarValue>(() => Value.X));
            AddSuffix("Y", new Suffix<ScalarValue>(() => Value.Y));
            AddSuffix("Z", new Suffix<ScalarValue>(() => Value.Z));
            AddSuffix("MAG", new Suffix<ScalarValue>(() => Value.Length));
            AddSuffix("SQRMAGNITUDE", new Suffix<ScalarValue>(() => Vec.Dot(Value, Value)));
            AddSuffix(new[] { "NORMALIZED", "VEC" }, new Suffix<Vector>(() => new Vector(Value.Normalized)));
        }

        public static Vector operator +(Vector a, Vector b) => new(a.Value + b.Value);
        public static Vector operator -(Vector a, Vector b) => new(a.Value - b.Value);
        public static Vector operator -(Vector a) => new(-a.Value);
        public static Vector operator *(Vector a, ScalarValue k) => new(a.Value * k.GetDoubleValue());
        public static Vector operator *(ScalarValue k, Vector a) => new(a.Value * k.GetDoubleValue());
        public static ScalarValue operator *(Vector a, Vector b) => Vec.Dot(a.Value, b.Value);
        public static Vector operator /(Vector a, ScalarValue k) => new(a.Value * (1 / k.GetDoubleValue()));

        public override string ToString() => $"V({Value.X:0.###}, {Value.Y:0.###}, {Value.Z:0.###})";
    }

    /// <summary>V(x, y, z): a vector from its parts.</summary>
    sealed class VFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var z = GetDouble(PopValueAssert(shared));
            var y = GetDouble(PopValueAssert(shared));
            var x = GetDouble(PopValueAssert(shared));
            AssertArgBottomAndConsume(shared);
            ReturnValue = new Vector(new Vec(x, y, z));
        }
    }

    /// <summary>A function of two vectors: VDOT, VCRS, VANG and VXCL.</summary>
    sealed class TwoVectorFunction : SafeFunctionBase
    {
        readonly System.Func<Vec, Vec, Structure> apply;
        public TwoVectorFunction(System.Func<Vec, Vec, Structure> apply) { this.apply = apply; }

        public override void Execute(SafeSharedObjects shared)
        {
            var b = PopValueAssert(shared) as Vector ?? throw FlightBindings.Unanswered("a vector function given something other than vectors");
            var a = PopValueAssert(shared) as Vector ?? throw FlightBindings.Unanswered("a vector function given something other than vectors");
            AssertArgBottomAndConsume(shared);
            ReturnValue = apply(a.Value, b.Value);
        }

        public static TwoVectorFunction Dot() => new((a, b) => ScalarValue.Create(Vec.Dot(a, b)));
        public static TwoVectorFunction Cross() => new((a, b) => new Vector(Vec.Cross(a, b)));
        public static TwoVectorFunction Angle() => new((a, b) => ScalarValue.Create(Vec.Angle(a, b)));

        /// <summary>VXCL(a, b): b with its part along a taken out.</summary>
        public static TwoVectorFunction Exclude() => new((a, b) =>
        {
            var along = Vec.Dot(a, a);
            return new Vector(along == 0 ? b : b - a * (Vec.Dot(a, b) / along));
        });
    }
}
