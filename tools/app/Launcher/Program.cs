// T-Flight launcher: serves the "app" folder next to this exe on 127.0.0.1 (port 47821) and opens the flight
// sim in an Edge / Chrome app window (own profile, so the process lives exactly as long as the window). Browsers block
// ES modules / textures from file://, which is why a server is needed; this one needs no Node.js and no admin rights.
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;

Console.OutputEncoding = Encoding.UTF8;
Console.Title = "T-Flight";
var root = Path.Combine(AppContext.BaseDirectory, "app");
if (!File.Exists(Path.Combine(root, "flight.html")))
{
    Console.WriteLine($"Oyun dosyaları bulunamadı: {root}\n'app' klasörü T-Flight.exe ile aynı yerde olmalı.");
    Console.ReadLine();
    return 1;
}
Discord.Init(root);
var page = args.FirstOrDefault(a => !a.StartsWith('-')) ?? "flight.html";
var data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
// --no-browser: serve only (tests / opening the URL by hand); --profile=FOLDER --port=N: tests beside the real game
var serveOnly = args.Contains("--no-browser");
var testProfile = args.FirstOrDefault(a => a.StartsWith("--profile="))?[10..];
var profile = testProfile ?? Path.Combine(data, "T-Flight", "browser");
var port = int.TryParse(args.FirstOrDefault(a => a.StartsWith("--port="))?[7..], out var wanted) ? wanted : 47821;
int game = 0; // process id of the browser this launcher has opened

// The browser stores the settings per address, so the port must stay the same from start to start. If it is taken, either the
// game that was closed a moment ago is still ending: wait for it; or the game is already open: its server does for the new window too.
var listener = Listen(port);
for (var w = Stopwatch.StartNew(); listener == null; listener = Listen(port))
{
    var state = Ask(port, root);
    if (state == "open" || (state == "busy" && w.Elapsed.TotalSeconds > 12)) break;
    if (state == null && w.Elapsed.TotalSeconds > 6) port++; // another program has it
    Thread.Sleep(100);
}
var url = $"http://127.0.0.1:{port}/{page}";
_ = Task.Run(async () =>
{
    // (second window: in line to go on serving in case the first launcher ends)
    while (listener == null) { await Task.Delay(100); listener = Listen(port); }
    while (true)
    {
        var client = await listener.AcceptTcpClientAsync();
        _ = Task.Run(() => Serve(client, root, State));
    }
});

Console.WriteLine("T-Flight çalışıyor: " + url);
Console.WriteLine("Oyun penceresi kapanınca bu pencere de kapanır.\n");

if (serveOnly) { Console.WriteLine("Sunucu modu. Çıkmak için Enter."); Console.ReadLine(); return 0; }
var browser = FindBrowser();
if (browser != null)
{
    var oldData = Path.Combine(data, "T-Engine"); // the game's name until December 2026
    try { if (testProfile == null && Directory.Exists(Path.Combine(oldData, "browser")) && !Directory.Exists(Path.Combine(data, "T-Flight"))) Directory.Move(oldData, Path.Combine(data, "T-Flight")); } catch { }
    var psi = new ProcessStartInfo(browser) { UseShellExecute = false };
    foreach (var a in new[] { $"--app={url}", $"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
                              "--start-maximized", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required" })
        psi.ArgumentList.Add(a);
    try
    {
        using var p = Process.Start(psi)!;
        game = p.Id;
        // the browser lives as long as its window: end with it at once, so that the port is free for the next start
        while (!p.WaitForExit(300)) if (HasWindow(p.Id) == true) { p.WaitForExit(); return 0; }
        // it ended without a window of its own: a browser with this profile was already running and has opened the window.
        // Go on serving while that one lives (its profile's lockfile is held), unless the first launcher does it
        Thread.Sleep(3000);
        while (listener != null && ProfileInUse(profile)) Thread.Sleep(1000);
        return 0;
    }
    catch (Exception e) { Console.WriteLine("Tarayıcı açılamadı: " + e.Message); }
}
// fallback: default browser; keep serving until this window is closed
try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
Console.WriteLine("Tarayıcıda şu adresi aç: " + url);
Console.WriteLine("Çıkmak için bu pencereyi kapat (veya Enter'a bas).");
Console.ReadLine();
return 0;

static TcpListener? Listen(int port)
{
    var l = new TcpListener(IPAddress.Loopback, port);
    try { l.Start(); return l; } catch (SocketException) { return null; }
}

// what this launcher tells a second one (GET /launcher): "open", or "busy" while the game window is not there yet or no longer
string State() => (serveOnly || (game != 0 && (HasWindow(game) ?? ProfileInUse(profile))) ? "open " : "busy ") + Key(root);

// the state of the launcher that has the port; null = another program, or another copy of the game
static string? Ask(int port, string root)
{
    try
    {
        using var c = new TcpClient { ReceiveTimeout = 1000, SendTimeout = 1000 };
        if (!c.ConnectAsync(IPAddress.Loopback, port).Wait(500)) return null;
        var s = c.GetStream();
        s.Write("GET /launcher HTTP/1.1\r\n\r\n"u8);
        var t = new StreamReader(s).ReadToEnd();
        return t.EndsWith("\r\n\r\nopen " + Key(root)) ? "open" : t.EndsWith("\r\n\r\nbusy " + Key(root)) ? "busy" : null;
    }
    catch { return null; }
}

// short mark of this copy of the game (its folder)
static string Key(string root)
{
    uint h = 2166136261;
    foreach (var c in root.ToLowerInvariant()) h = unchecked((h ^ c) * 16777619);
    return "T-Flight " + h.ToString("x8");
}

// null = the process is gone
static bool? HasWindow(int id)
{
    try { using var p = Process.GetProcessById(id); return p.MainWindowHandle != IntPtr.Zero; }
    catch { return null; }
}

static bool ProfileInUse(string profile)
{
    var lockFile = Path.Combine(profile, "lockfile");
    if (!File.Exists(lockFile)) return false;
    try { using var f = new FileStream(lockFile, FileMode.Open, FileAccess.ReadWrite, FileShare.None); return false; }
    catch (IOException) { return true; }
    catch { return false; }
}

static string? FindBrowser()
{
    string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
           pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
           local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    string[] c =
    {
        Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"), Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
        Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"), Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
        Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
    };
    return c.FirstOrDefault(File.Exists);
}

static void Serve(TcpClient client, string root, Func<string> state)
{
    using var _ = client;
    try
    {
        var s = client.GetStream();
        s.ReadTimeout = 10000;
        // read the request head
        var buf = new byte[8192];
        int n = 0;
        while (n < buf.Length)
        {
            int r = s.Read(buf, n, buf.Length - n);
            if (r <= 0) break;
            n += r;
            if (Encoding.ASCII.GetString(buf, 0, n).Contains("\r\n\r\n")) break;
        }
        var line = Encoding.ASCII.GetString(buf, 0, n).Split("\r\n")[0].Split(' ');
        if (line.Length < 2) return;
        var head = line[0] == "HEAD";
        if (line[1] == "/presence") { Presence(s, line[0], buf, n); return; }
        if (line[1] == "/launcher")
        {
            var t = state();
            s.Write(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {t.Length}\r\nConnection: close\r\n\r\n{t}"));
            return;
        }
        var rel = Uri.UnescapeDataString(line[1].Split('?', '#')[0]).TrimStart('/');
        if (rel == "" || rel.EndsWith('/')) rel += "index.html";
        var full = Path.GetFullPath(Path.Combine(root, rel));
        if (!full.StartsWith(Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
        {
            var msg = Encoding.UTF8.GetBytes("Not found");
            s.Write(Encoding.ASCII.GetBytes($"HTTP/1.1 404 Not Found\r\nContent-Length: {msg.Length}\r\nConnection: close\r\n\r\n"));
            s.Write(msg);
            return;
        }
        using var f = File.OpenRead(full);
        s.Write(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: {Mime(full)}\r\nContent-Length: {f.Length}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"));
        if (!head) f.CopyTo(s, 1 << 16);
    }
    catch { /* client went away */ }
}

// the game's own page reports aircraft + region for Discord (this computer and this origin only)
static void Presence(NetworkStream s, string method, byte[] buf, int n)
{
    var text = Encoding.Latin1.GetString(buf, 0, n);
    int at = text.IndexOf("\r\n\r\n");
    if (at < 0) return;
    string H(string k) => text[..at].Split("\r\n").Skip(1).FirstOrDefault(l => l.StartsWith(k + ":", StringComparison.OrdinalIgnoreCase))?[(k.Length + 1)..].Trim() ?? "";
    var host = H("Host");
    var ok = method == "POST" && (host.StartsWith("127.0.0.1:") || host.StartsWith("localhost:")) && H("Origin") == "http://" + host;
    var on = false;
    if (ok && int.TryParse(H("Content-Length"), out var len) && len is > 0 and < 2000 && at + 4 + len <= buf.Length)
    {
        while (n < at + 4 + len) { int r = s.Read(buf, n, buf.Length - n); if (r <= 0) return; n += r; }
        try { on = Discord.Report(Encoding.UTF8.GetString(buf, at + 4, len)); } catch { /* bad json */ }
    }
    var body = on ? "{\"on\":true}" : "{\"on\":false}";
    s.Write(Encoding.ASCII.GetBytes($"HTTP/1.1 {(ok ? "200 OK" : "403 Forbidden")}\r\nContent-Type: application/json\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n{body}"));
}

static string Mime(string f) => Path.GetExtension(f).ToLowerInvariant() switch
{
    ".html" => "text/html; charset=utf-8", ".js" or ".mjs" => "text/javascript; charset=utf-8", ".json" => "application/json",
    ".css" => "text/css", ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".svg" => "image/svg+xml",
    ".glb" => "model/gltf-binary", ".gltf" => "model/gltf+json", ".wasm" => "application/wasm", ".ktx2" => "image/ktx2",
    ".mp3" => "audio/mpeg", ".ogg" => "audio/ogg", ".wav" => "audio/wav", ".txt" => "text/plain; charset=utf-8",
    _ => "application/octet-stream",
};
