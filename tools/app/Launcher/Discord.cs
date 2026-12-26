// Discord Rich Presence over the local named pipe (same behaviour as tools/app/discord.js). The game page reports the
// aircraft + region to POST /presence; the application id comes from app/discord.json.
using System.IO.Pipes;
using System.Text;
using System.Text.Json;

static class Discord
{
    record Status(string? Details, string? State);
    static readonly object Gate = new();
    static string id = "", image = "", sent = "";
    static Status? want;
    static DateTime lastSeen;
    static long start;
    static bool running;

    public static void Init(string root)
    {
        try
        {
            using var d = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, "discord.json")));
            var v = d.RootElement.GetProperty("clientId").GetString() ?? "";
            if (v.Length is >= 15 and <= 22 && v.All(char.IsAsciiDigit)) id = v;
            image = d.RootElement.TryGetProperty("image", out var i) ? i.GetString() ?? "" : "";
        }
        catch { /* no file: feature off */ }
    }

    public static bool Report(string json)
    {
        if (id == "") return false;
        using var d = JsonDocument.Parse(json);
        var r = d.RootElement;
        string? Get(string k)
        {
            if (!r.TryGetProperty(k, out var v) || v.ValueKind != JsonValueKind.String) return null;
            var s = new string(v.GetString()!.Where(c => !char.IsControl(c)).Take(100).ToArray()).Trim();
            return s.Length > 1 ? s : null;
        }
        lock (Gate)
        {
            lastSeen = DateTime.UtcNow;
            var w = r.TryGetProperty("off", out _) ? null : new Status(Get("details"), Get("state"));
            if (w != null && want == null) start = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            want = w;
            if (!running) { running = true; new Thread(Loop) { IsBackground = true }.Start(); }
        }
        return true;
    }

    static void Loop()
    {
        while (true)
        {
            try
            {
                using var p = Open();
                if (p != null) Talk(p);
            }
            catch { /* Discord closed */ }
            Thread.Sleep(20000);
        }
    }

    static NamedPipeClientStream? Open()
    {
        for (int n = 0; n < 10; n++)
        {
            var p = new NamedPipeClientStream(".", (Environment.GetEnvironmentVariable("DISCORD_PIPE") ?? "discord-ipc-") + n, PipeDirection.InOut, PipeOptions.Asynchronous);
            try { p.Connect(200); return p; } catch { p.Dispose(); }
        }
        return null;
    }

    static void Talk(NamedPipeClientStream p)
    {
        Write(p, 0, $"{{\"v\":1,\"client_id\":\"{id}\"}}");
        var ready = false;
        sent = "";
        var reader = Task.Run(() =>
        {
            var head = new byte[8];
            while (true)
            {
                p.ReadExactly(head);
                int op = BitConverter.ToInt32(head, 0), len = BitConverter.ToInt32(head, 4);
                if (len < 0 || len > 1 << 20) return;
                var body = new byte[len];
                p.ReadExactly(body);
                if (op == 3) Write(p, 4, Encoding.UTF8.GetString(body));
                else if (op == 2) return;
                else if (op == 1) Volatile.Write(ref ready, true);
            }
        });
        while (!reader.IsCompleted)
        {
            if (Volatile.Read(ref ready))
            {
                string msg;
                lock (Gate)
                {
                    if (want != null && (DateTime.UtcNow - lastSeen).TotalSeconds > 150) want = null;
                    msg = Activity();
                }
                if (msg != sent) { sent = msg; Write(p, 1, $"{{\"cmd\":\"SET_ACTIVITY\",\"nonce\":\"{Environment.TickCount64}\",\"args\":{{\"pid\":{Environment.ProcessId}{msg}}}}}"); }
            }
            Thread.Sleep(1000);
        }
        _ = reader.Exception;
    }

    static string Activity()
    {
        if (want == null) return "";
        static string Q(string s) => "\"" + JsonEncodedText.Encode(s) + "\"";
        var b = new StringBuilder(",\"activity\":{");
        if (want.Details != null) b.Append("\"details\":").Append(Q(want.Details)).Append(',');
        if (want.State != null) b.Append("\"state\":").Append(Q(want.State)).Append(',');
        if (image != "") b.Append("\"assets\":{\"large_image\":").Append(Q(image)).Append(",\"large_text\":\"T-Flight\"},");
        return b.Append("\"timestamps\":{\"start\":").Append(start).Append("}}").ToString();
    }

    static void Write(Stream s, int op, string json)
    {
        var body = Encoding.UTF8.GetBytes(json);
        var b = new byte[8 + body.Length];
        BitConverter.TryWriteBytes(b.AsSpan(0), op);
        BitConverter.TryWriteBytes(b.AsSpan(4), body.Length);
        body.CopyTo(b, 8);
        lock (s) { s.Write(b); s.Flush(); }
    }
}
