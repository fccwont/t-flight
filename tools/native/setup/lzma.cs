// One block of LZMA (lc 3, lp 0, pb 2, no header; what tools/native/setup/pack.py writes with Python's lzma), after the public description
// of the format in the LZMA SDK (public domain). A damaged block ends with an exception, never with a write outside the memory.
using System.IO;

public static unsafe class Lzma
{
    const int IsRep = 192, IsRepG0 = 204, IsRepG1 = 216, IsRepG2 = 228, IsRep0Long = 240, PosSlot = 432, SpecPos = 688, Align = 802, LenCoder = 818, RepLenCoder = 1332, Literal = 1846;
    const int All = Literal + (0x300 << 3);
    const uint Top = 1u << 24;
    public const int Spare = 64;                                      // zeros behind the packed data, room behind the unpacked data

    public static void Unpack(byte* src, int n, byte* dst, int size)
    {
        ushort* p = stackalloc ushort[All];
        for (int i = 0; i < All; i++) p[i] = 1024;
        byte* s = src + 5, end = src + n + 8;
        uint code = ((uint)src[1] << 24) | ((uint)src[2] << 16) | ((uint)src[3] << 8) | src[4], range = 0xFFFFFFFF, bound, t;
        uint rep0 = 1, rep1 = 1, rep2 = 1, rep3 = 1;
        int state = 0, pos = 0;
        ushort* q;
        while (pos < size)
        {
            if (s > end) throw new InvalidDataException();
            int ps = pos & 3;
            if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
            q = p + (state << 4) + ps; t = *q; bound = (range >> 11) * t;
            if (code < bound)
            {
                range = bound; *q = (ushort)(t + ((2048 - t) >> 5));
                ushort* lit = p + Literal + 0x300 * ((pos > 0 ? dst[pos - 1] : 0) >> 5);
                uint sym = 1;
                if (state >= 7)
                {
                    uint match = dst[pos - (int)rep0], off = 0x100;
                    do
                    {
                        match <<= 1; uint bit = match & off;
                        if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                        q = lit + off + bit + sym; t = *q; bound = (range >> 11) * t;
                        if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); sym <<= 1; off &= ~bit; }
                        else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); sym = (sym << 1) | 1; off &= bit; }
                    } while (sym < 0x100);
                }
                else
                    do
                    {
                        if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                        q = lit + sym; t = *q; bound = (range >> 11) * t;
                        if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); sym <<= 1; }
                        else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); sym = (sym << 1) | 1; }
                    } while (sym < 0x100);
                dst[pos++] = (byte)sym;
                state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
                continue;
            }
            range -= bound; code -= bound; *q = (ushort)(t - (t >> 5));
            ushort* lc;
            bool rep;
            if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
            q = p + IsRep + state; t = *q; bound = (range >> 11) * t;
            if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); rep = false; lc = p + LenCoder; }
            else
            {
                range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); rep = true; lc = p + RepLenCoder;
                if (rep0 > (uint)pos) throw new InvalidDataException();
                if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                q = p + IsRepG0 + state; t = *q; bound = (range >> 11) * t;
                if (code < bound)
                {
                    range = bound; *q = (ushort)(t + ((2048 - t) >> 5));
                    if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                    q = p + IsRep0Long + (state << 4) + ps; t = *q; bound = (range >> 11) * t;
                    if (code < bound)
                    {
                        range = bound; *q = (ushort)(t + ((2048 - t) >> 5));
                        dst[pos] = dst[pos - (int)rep0]; pos++; state = state < 7 ? 9 : 11;
                        continue;
                    }
                    range -= bound; code -= bound; *q = (ushort)(t - (t >> 5));
                }
                else
                {
                    range -= bound; code -= bound; *q = (ushort)(t - (t >> 5));
                    uint far;
                    if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                    q = p + IsRepG1 + state; t = *q; bound = (range >> 11) * t;
                    if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); far = rep1; }
                    else
                    {
                        range -= bound; code -= bound; *q = (ushort)(t - (t >> 5));
                        if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                        q = p + IsRepG2 + state; t = *q; bound = (range >> 11) * t;
                        if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); far = rep2; }
                        else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); far = rep3; rep3 = rep2; }
                        rep2 = rep1;
                    }
                    rep1 = rep0; rep0 = far;
                }
            }
            // how long
            int less, limit, len;
            ushort* tree;
            if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
            q = lc; t = *q; bound = (range >> 11) * t;
            if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); tree = lc + 2 + (ps << 3); less = 8 - 2; limit = 8; }
            else
            {
                range -= bound; code -= bound; *q = (ushort)(t - (t >> 5));
                if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                q = lc + 1; t = *q; bound = (range >> 11) * t;
                if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); tree = lc + 130 + (ps << 3); less = 0 - 2; limit = 8; }
                else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); tree = lc + 258; less = 256 - 16 - 2; limit = 256; }
            }
            int m = 1;
            do
            {
                if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                q = tree + m; t = *q; bound = (range >> 11) * t;
                if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); m <<= 1; }
                else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); m = (m << 1) | 1; }
            } while (m < limit);
            len = m - less;
            if (rep) state = state < 7 ? 8 : 11;
            else
            {
                // how far back
                rep3 = rep2; rep2 = rep1; rep1 = rep0;
                state = state < 7 ? 7 : 10;
                tree = p + PosSlot + ((len < 6 ? len - 2 : 3) << 6);
                m = 1;
                do
                {
                    if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                    q = tree + m; t = *q; bound = (range >> 11) * t;
                    if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); m <<= 1; }
                    else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); m = (m << 1) | 1; }
                } while (m < 64);
                int slot = m - 64;
                uint dist = (uint)slot;
                if (slot >= 4)
                {
                    int bits = (slot >> 1) - 1;
                    dist = (2u | ((uint)slot & 1)) << bits;
                    if (slot < 14) tree = p + SpecPos + dist - slot - 1;
                    else
                    {
                        uint d = 0;
                        for (bits -= 4; bits > 0; bits--)
                        {
                            if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                            range >>= 1; code -= range; uint no = 0 - (code >> 31); code += range & no; d = (d << 1) + (no + 1);
                        }
                        dist += d << 4; bits = 4; tree = p + Align;
                    }
                    uint one = 1; m = 1;
                    for (; bits > 0; bits--)
                    {
                        if (range < Top) { range <<= 8; code = (code << 8) | *s++; }
                        q = tree + m; t = *q; bound = (range >> 11) * t;
                        if (code < bound) { range = bound; *q = (ushort)(t + ((2048 - t) >> 5)); m <<= 1; }
                        else { range -= bound; code -= bound; *q = (ushort)(t - (t >> 5)); m = (m << 1) | 1; dist |= one; }
                        one <<= 1;
                    }
                    if (dist == 0xFFFFFFFF) break;                    // the mark for the end
                }
                rep0 = dist + 1;
                if (rep0 > (uint)pos) throw new InvalidDataException();
            }
            if (len > size - pos) len = size - pos;
            byte* to = dst + pos, from = to - (int)rep0, stop = to + len;
            pos += len;
            if (rep0 >= 8) do { *(ulong*)to = *(ulong*)from; to += 8; from += 8; } while (to < stop);
            else do *to++ = *from++; while (to < stop);
        }
        if (pos != size) throw new InvalidDataException();
    }

    static readonly uint[] table = Table();
    static uint[] Table()
    {
        var t = new uint[8 * 256];
        for (uint i = 0; i < 256; i++) { uint c = i; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? (c >> 1) ^ 0xEDB88320u : c >> 1; t[i] = c; }
        for (int i = 256; i < t.Length; i++) t[i] = (t[i - 256] >> 8) ^ t[t[i - 256] & 255];
        return t;
    }
    // CRC-32 as in zip files; c = the sum so far (0 at the beginning).
    public static uint Sum(byte* b, long n, uint c)
    {
        fixed (uint* t = table)
        {
            c = ~c;
            for (; n >= 8; n -= 8, b += 8)
            {
                uint x = *(uint*)b ^ c, y = *(uint*)(b + 4);
                c = t[1792 + (x & 255)] ^ t[1536 + ((x >> 8) & 255)] ^ t[1280 + ((x >> 16) & 255)] ^ t[1024 + (x >> 24)]
                  ^ t[768 + (y & 255)] ^ t[512 + ((y >> 8) & 255)] ^ t[256 + ((y >> 16) & 255)] ^ t[y >> 24];
            }
            for (; n > 0; n--) c = (c >> 8) ^ t[(c ^ *b++) & 255];
            return ~c;
        }
    }
}
