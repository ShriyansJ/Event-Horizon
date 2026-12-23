namespace EventHorizon.Core.Similar;

/// <summary>
/// What a picture looks like, in 304 bytes: how bright each of 16 by 16 fields is, and the colour of 4 by 4 larger ones. Two shots
/// of the same thing come out nearly equal, whatever their size, format or quality.
/// </summary>
public sealed class Print
{
    const int Side = 16, Patch = 4;
    public byte[] Bytes { get; }
    /// <summary>Brightness with the average taken out and the contrast evened, so that a darker copy still matches.</summary>
    readonly float[] _light = new float[Side * Side];
    /// <summary>One bit for each step from field to field: brighter or darker. Quick to compare, and enough to rule nearly everything out.</summary>
    readonly ulong _steps;
    /// <summary>How much there is to see. A blank page looks like every other blank page.</summary>
    public float Contrast { get; }

    public Print(byte[] bytes)
    {
        if (bytes.Length != Side * Side + Patch * Patch * 3) throw new ArgumentException("That is not a print.");
        Bytes = bytes;
        float mean = 0;
        for (int i = 0; i < _light.Length; i++) mean += _light[i] = bytes[i];
        mean /= _light.Length;
        for (int i = 0; i < _light.Length; i++) _light[i] -= mean;
        float length = MathF.Sqrt(Dot(_light, _light));
        Contrast = length / Side;
        if (length > 0) for (int i = 0; i < _light.Length; i++) _light[i] /= length;
        // fields of two by two, eight a side, each compared with the next one along
        for (int y = 0; y < 8; y++)
            for (int x = 0; x < 8; x++)
                if (Field(x, y) > Field((x + 1) % 8, y)) _steps |= 1UL << (y * 8 + x);
    }

    float Field(int x, int y) => _light[y * 2 * Side + x * 2] + _light[y * 2 * Side + x * 2 + 1] + _light[(y * 2 + 1) * Side + x * 2] + _light[(y * 2 + 1) * Side + x * 2 + 1];

    static float Dot(float[] a, float[] b)
    {
        var sum = System.Numerics.Vector<float>.Zero;
        int n = System.Numerics.Vector<float>.Count, i = 0;
        for (; i <= a.Length - n; i += n) sum += new System.Numerics.Vector<float>(a, i) * new System.Numerics.Vector<float>(b, i);
        float s = System.Numerics.Vector.Sum(sum);
        for (; i < a.Length; i++) s += a[i] * b[i];
        return s;
    }

    /// <param name="pixels">Blue, green, red and one unused byte for each pixel, from the top down.</param>
    public static Print Of(int width, int height, ReadOnlySpan<byte> pixels)
    {
        var to = new byte[Side * Side + Patch * Patch * 3];
        for (int y = 0; y < Side; y++)
            for (int x = 0; x < Side; x++)
            {
                var (r, g, b) = Mean(pixels, width, height, x, y, Side);
                to[y * Side + x] = (byte)Math.Clamp(.299f * r + .587f * g + .114f * b + .5f, 0, 255);
            }
        for (int y = 0; y < Patch; y++)
            for (int x = 0; x < Patch; x++)
            {
                var (r, g, b) = Mean(pixels, width, height, x, y, Patch);
                int at = Side * Side + (y * Patch + x) * 3;
                (to[at], to[at + 1], to[at + 2]) = ((byte)r, (byte)g, (byte)b);
            }
        return new Print(to);
    }

    static (float R, float G, float B) Mean(ReadOnlySpan<byte> p, int w, int h, int x, int y, int side)
    {
        int x0 = x * w / side, x1 = Math.Max(x0 + 1, (x + 1) * w / side), y0 = y * h / side, y1 = Math.Max(y0 + 1, (y + 1) * h / side);
        long r = 0, g = 0, b = 0;
        for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) { int at = (Math.Min(j, h - 1) * w + Math.Min(i, w - 1)) * 4; b += p[at]; g += p[at + 1]; r += p[at + 2]; }
        float n = (x1 - x0) * (y1 - y0);
        return (r / n, g / n, b / n);
    }

    /// <summary>1 when they look the same, about 0 when they have nothing to do with each other. Stops early, at 0, when the steps already differ too much.</summary>
    public float Like(Print o, int steps = 18) => System.Numerics.BitOperations.PopCount(_steps ^ o._steps) > steps ? 0 : Dot(_light, o._light);

    /// <summary>How far the colours are apart on average, from 0 to 255.</summary>
    public float Colour(Print o)
    {
        int sum = 0;
        for (int i = Side * Side; i < Bytes.Length; i++) sum += Math.Abs(Bytes[i] - o.Bytes[i]);
        return sum / (Patch * Patch * 3f);
    }
}
