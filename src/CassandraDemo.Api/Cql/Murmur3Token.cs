namespace CassandraDemo.Api.Cql;

/// <summary>
/// Reimplementação do <c>Murmur3Partitioner</c> do Apache Cassandra/ScyllaDB.
///
/// O partitioner é o que transforma a <b>chave de partição</b> em um <b>token</b>
/// (um <see cref="long"/> no anel [-2^63, 2^63)). O token determina em qual nó/vnode
/// o dado vive. Entender isso é entender particionamento: chaves bem distribuídas
/// geram tokens espalhados pelo anel; uma chave constante gera sempre o mesmo token
/// (hot partition).
///
/// A codificação de chave composta segue exatamente o formato do Cassandra
/// (comprimento de 2 bytes + componente + marcador 0x00 por componente), de modo que
/// o token calculado aqui casa com <c>SELECT token(...)</c> no servidor.
/// </summary>
public static class Murmur3Token
{
    /// <summary>Token de uma chave de partição de componente único (bytes já serializados).</summary>
    public static long ForSingle(byte[] key) => Hash(key);

    /// <summary>Token de uma chave de partição composta (usa a codificação do Cassandra).</summary>
    public static long ForComposite(params byte[][] components) => Hash(EncodeComposite(components));

    /// <summary>
    /// Serializa uma chave composta no formato do Cassandra:
    /// para cada componente [len:2 bytes big-endian][bytes][0x00], concatenados.
    /// É o mesmo layout da "routing key" usada pelo driver para roteamento token-aware.
    /// </summary>
    public static byte[] EncodeComposite(params byte[][] components)
    {
        var size = 0;
        foreach (var c in components) size += 2 + c.Length + 1;
        var buffer = new byte[size];
        var offset = 0;
        foreach (var c in components)
        {
            buffer[offset++] = (byte)((c.Length >> 8) & 0xFF);
            buffer[offset++] = (byte)(c.Length & 0xFF);
            Buffer.BlockCopy(c, 0, buffer, offset, c.Length);
            offset += c.Length;
            buffer[offset++] = 0x00; // end-of-component
        }
        return buffer;
    }

    /// <summary>Serializa um <c>text</c> CQL (UTF-8).</summary>
    public static byte[] Text(string value) => System.Text.Encoding.UTF8.GetBytes(value);

    /// <summary>
    /// Converte um token (long) em posição percentual no anel [0..100],
    /// útil para visualizar a distribuição.
    /// </summary>
    public static double RingPositionPct(long token)
    {
        // Mapeia [long.MinValue, long.MaxValue] -> [0, 100].
        var normalized = ((decimal)token - long.MinValue) / ((decimal)long.MaxValue - long.MinValue);
        return (double)(normalized * 100m);
    }

    // ---- MurmurHash3 x64_128, retornando o primeiro long (como o Cassandra) ----

    private static long Hash(byte[] data)
    {
        var hash = MurmurHash3X64_128(data, 0);
        var result = hash;
        // Cassandra normaliza long.MinValue para long.MaxValue (token especial).
        return result == long.MinValue ? long.MaxValue : result;
    }

    private static ulong Rotl64(ulong v, int n) => (v << n) | (v >> (64 - n));

    private static ulong Fmix64(ulong k)
    {
        k ^= k >> 33;
        k *= 0xff51afd7ed558ccdUL;
        k ^= k >> 33;
        k *= 0xc4ceb9fe1a85ec53UL;
        k ^= k >> 33;
        return k;
    }

    private static ulong GetBlock(byte[] data, int i)
    {
        var o = i * 8;
        return data[o]
             | (ulong)data[o + 1] << 8
             | (ulong)data[o + 2] << 16
             | (ulong)data[o + 3] << 24
             | (ulong)data[o + 4] << 32
             | (ulong)data[o + 5] << 40
             | (ulong)data[o + 6] << 48
             | (ulong)data[o + 7] << 56;
    }

    private static long MurmurHash3X64_128(byte[] data, ulong seed)
    {
        var length = data.Length;
        const ulong c1 = 0x87c37b91114253d5UL;
        const ulong c2 = 0x4cf5ad432745937fUL;

        ulong h1 = seed, h2 = seed;
        var nblocks = length / 16;

        for (var i = 0; i < nblocks; i++)
        {
            var k1 = GetBlock(data, i * 2);
            var k2 = GetBlock(data, i * 2 + 1);

            k1 *= c1; k1 = Rotl64(k1, 31); k1 *= c2; h1 ^= k1;
            h1 = Rotl64(h1, 27); h1 += h2; h1 = h1 * 5 + 0x52dce729;

            k2 *= c2; k2 = Rotl64(k2, 33); k2 *= c1; h2 ^= k2;
            h2 = Rotl64(h2, 31); h2 += h1; h2 = h2 * 5 + 0x38495ab5;
        }

        ulong tk1 = 0, tk2 = 0;
        var tail = nblocks * 16;
        var rem = length & 15;

        if (rem >= 15) tk2 ^= (ulong)data[tail + 14] << 48;
        if (rem >= 14) tk2 ^= (ulong)data[tail + 13] << 40;
        if (rem >= 13) tk2 ^= (ulong)data[tail + 12] << 32;
        if (rem >= 12) tk2 ^= (ulong)data[tail + 11] << 24;
        if (rem >= 11) tk2 ^= (ulong)data[tail + 10] << 16;
        if (rem >= 10) tk2 ^= (ulong)data[tail + 9] << 8;
        if (rem >= 9)
        {
            tk2 ^= data[tail + 8];
            tk2 *= c2; tk2 = Rotl64(tk2, 33); tk2 *= c1; h2 ^= tk2;
        }

        if (rem >= 8) tk1 ^= (ulong)data[tail + 7] << 56;
        if (rem >= 7) tk1 ^= (ulong)data[tail + 6] << 48;
        if (rem >= 6) tk1 ^= (ulong)data[tail + 5] << 40;
        if (rem >= 5) tk1 ^= (ulong)data[tail + 4] << 32;
        if (rem >= 4) tk1 ^= (ulong)data[tail + 3] << 24;
        if (rem >= 3) tk1 ^= (ulong)data[tail + 2] << 16;
        if (rem >= 2) tk1 ^= (ulong)data[tail + 1] << 8;
        if (rem >= 1)
        {
            tk1 ^= data[tail];
            tk1 *= c1; tk1 = Rotl64(tk1, 31); tk1 *= c2; h1 ^= tk1;
        }

        h1 ^= (ulong)length; h2 ^= (ulong)length;
        h1 += h2; h2 += h1;
        h1 = Fmix64(h1); h2 = Fmix64(h2);
        h1 += h2; // h2 += h1 não é necessário: só usamos o primeiro long

        return (long)h1;
    }
}
