using System;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>Packs a block of coefficients as base64 of little-endian 32-bit floats, and unpacks it.</summary>
    internal static class AeroTablePacking
    {
        public static string Pack(float[] values)
        {
            var bytes = new byte[values.Length * 4];
            for (var i = 0; i < values.Length; i++)
            {
                var bits = BitConverter.GetBytes(values[i]);
                if (!BitConverter.IsLittleEndian)
                {
                    Array.Reverse(bits);
                }

                Buffer.BlockCopy(bits, 0, bytes, i * 4, 4);
            }

            return Convert.ToBase64String(bytes);
        }

        public static float[] Unpack(string packed)
        {
            var bytes = Convert.FromBase64String(packed);
            if (bytes.Length % 4 != 0)
            {
                throw new FormatException("a packed block is a whole number of 32-bit floats");
            }

            var values = new float[bytes.Length / 4];
            var four = new byte[4];
            for (var i = 0; i < values.Length; i++)
            {
                Buffer.BlockCopy(bytes, i * 4, four, 0, 4);
                if (!BitConverter.IsLittleEndian)
                {
                    Array.Reverse(four);
                }

                values[i] = BitConverter.ToSingle(four, 0);
            }

            return values;
        }
    }
}
